use std::collections::VecDeque;
use std::fs;
use std::io::{self, Read, Write};
use std::path::Path;
use std::time::Instant;

use crate::fsguard;

pub const DEFAULT_TAIL_LINES: usize = 32;
pub const MAX_TAIL_LINES: usize = 256;
const CHUNK_SIZE: usize = 64 * 1024;

// 模式字面量与对应稀有锚字节下标，与 Node 侧纯 JS 回退保持逐字节一致
const NEEDLE_COMPACT_XML: &[u8] = b"<CONTEXT_SUMMARY>";
const ANCHOR_COMPACT_XML: usize = 0; // '<'

const NEEDLE_COMPACT_QUOTED: &[u8] = b"\"compacted\"";
const ANCHOR_COMPACT_QUOTED: usize = 4; // 'p'

const NEEDLE_COMPACT_SNAKE: &[u8] = b"context_compaction";
const ANCHOR_COMPACT_SNAKE: usize = 5; // 'x'

const NEEDLE_TOOL_CALLS: &[u8] = b"\"toolCalls\"";
const ANCHOR_TOOL_CALLS: usize = 5; // 'C'

const NEEDLE_TOOL_NAME: &[u8] = b"\"toolName\"";
const ANCHOR_TOOL_NAME: usize = 5; // 'N'

const NEEDLE_SUBAGENT: &[u8] = b"\"invoke_subagent\"";
const ANCHOR_SUBAGENT: usize = 5; // 'k'

// 最长模式为 context_compaction (18 字节)，跨块边界保留末尾 17 字节即可覆盖所有跨界匹配
const CARRY_CAP: usize = 17;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionDigest {
    pub file_bytes: u64,
    pub total_lines: u64,
    pub non_empty_lines: u64,
    pub compaction_count: u64,
    pub tool_call_count: u64,
    pub subagent_count: u64,
    pub tail_offsets: Vec<[u64; 2]>,
    pub elapsed_us: u64,
}

#[inline(always)]
fn has_byte_mask(word: u64, byte: u8) -> u64 {
    const LO: u64 = 0x0101_0101_0101_0101;
    const HI: u64 = 0x8080_8080_8080_8080;
    let x = word ^ u64::from_ne_bytes([byte; 8]);
    x.wrapping_sub(LO) & !x & HI
}

#[inline]
fn find_byte(haystack: &[u8], needle: u8) -> Option<usize> {
    let chunks = haystack.chunks_exact(8);
    let rem = chunks.remainder();
    let rem_base = haystack.len() - rem.len();
    let mask = u64::from_ne_bytes([needle; 8]);
    const LO: u64 = 0x0101_0101_0101_0101;
    const HI: u64 = 0x8080_8080_8080_8080;

    for (ci, chunk) in chunks.enumerate() {
        let word = u64::from_ne_bytes([
            chunk[0], chunk[1], chunk[2], chunk[3], chunk[4], chunk[5], chunk[6], chunk[7],
        ]);
        let x = word ^ mask;
        let hit = x.wrapping_sub(LO) & !x & HI;
        if hit != 0 {
            #[cfg(target_endian = "little")]
            {
                return Some(ci * 8 + ((hit.trailing_zeros() >> 3) as usize));
            }
            #[cfg(target_endian = "big")]
            {
                for (j, &b) in chunk.iter().enumerate() {
                    if b == needle {
                        return Some(ci * 8 + j);
                    }
                }
            }
        }
    }
    for (j, &b) in rem.iter().enumerate() {
        if b == needle {
            return Some(rem_base + j);
        }
    }
    None
}

#[inline(always)]
fn match_at_anchor(hay: &[u8], pos: usize, needle: &[u8], anchor_idx: usize) -> bool {
    if pos < anchor_idx {
        return false;
    }
    let start = pos - anchor_idx;
    let end = start + needle.len();
    end <= hay.len() && &hay[start..end] == needle
}

#[inline]
fn slice_has_non_ws(slice: &[u8]) -> bool {
    slice
        .iter()
        .any(|&b| !matches!(b, b' ' | b'\t' | b'\r' | 0x0b | 0x0c))
}

struct LineScanState {
    line_start: u64,
    line_len: u64,
    last_byte: Option<u8>,
    has_non_ws: bool,
    hit_compaction: bool,
    hit_tool_call: bool,
    hit_subagent: bool,
    carry: [u8; CARRY_CAP],
    carry_len: usize,
}

impl LineScanState {
    fn new() -> Self {
        Self {
            line_start: 0,
            line_len: 0,
            last_byte: None,
            has_non_ws: false,
            hit_compaction: false,
            hit_tool_call: false,
            hit_subagent: false,
            carry: [0u8; CARRY_CAP],
            carry_len: 0,
        }
    }

    #[inline]
    fn check_pos(&mut self, slice: &[u8], pos: usize, b: u8) {
        match b {
            b'<' if !self.hit_compaction => {
                if match_at_anchor(slice, pos, NEEDLE_COMPACT_XML, ANCHOR_COMPACT_XML) {
                    self.hit_compaction = true;
                }
            }
            b'p' if !self.hit_compaction => {
                if match_at_anchor(slice, pos, NEEDLE_COMPACT_QUOTED, ANCHOR_COMPACT_QUOTED) {
                    self.hit_compaction = true;
                }
            }
            b'x' if !self.hit_compaction => {
                if match_at_anchor(slice, pos, NEEDLE_COMPACT_SNAKE, ANCHOR_COMPACT_SNAKE) {
                    self.hit_compaction = true;
                }
            }
            b'k' if !self.hit_subagent => {
                if match_at_anchor(slice, pos, NEEDLE_SUBAGENT, ANCHOR_SUBAGENT) {
                    self.hit_subagent = true;
                    self.hit_tool_call = true;
                }
            }
            b'C' if !self.hit_tool_call => {
                if match_at_anchor(slice, pos, NEEDLE_TOOL_CALLS, ANCHOR_TOOL_CALLS) {
                    self.hit_tool_call = true;
                }
            }
            b'N' if !self.hit_tool_call => {
                if match_at_anchor(slice, pos, NEEDLE_TOOL_NAME, ANCHOR_TOOL_NAME) {
                    self.hit_tool_call = true;
                }
            }
            _ => {}
        }
    }

    #[inline]
    fn scan_patterns_in_slice(&mut self, slice: &[u8]) {
        if slice.len() < 10 || (self.hit_compaction && self.hit_tool_call && self.hit_subagent) {
            return;
        }
        let chunks = slice.chunks_exact(8);
        let rem = chunks.remainder();
        let rem_base = slice.len() - rem.len();

        for (ci, chunk) in chunks.enumerate() {
            let word = u64::from_ne_bytes([
                chunk[0], chunk[1], chunk[2], chunk[3], chunk[4], chunk[5], chunk[6], chunk[7],
            ]);
            let mut combined = 0u64;
            if !self.hit_compaction {
                combined |= has_byte_mask(word, b'<')
                    | has_byte_mask(word, b'p')
                    | has_byte_mask(word, b'x');
            }
            if !self.hit_subagent {
                combined |= has_byte_mask(word, b'k');
            }
            if !self.hit_tool_call {
                combined |= has_byte_mask(word, b'C') | has_byte_mask(word, b'N');
            }
            if combined != 0 {
                let base = ci * 8;
                for (j, &b) in chunk.iter().enumerate() {
                    self.check_pos(slice, base + j, b);
                }
                if self.hit_compaction && self.hit_tool_call && self.hit_subagent {
                    return;
                }
            }
        }
        for (j, &b) in rem.iter().enumerate() {
            self.check_pos(slice, rem_base + j, b);
        }
    }

    #[inline]
    fn feed_segment(&mut self, seg: &[u8], is_line_ending: bool) {
        if seg.is_empty() {
            return;
        }
        if !self.has_non_ws && slice_has_non_ws(seg) {
            self.has_non_ws = true;
        }
        if self.carry_len > 0 {
            let take = seg.len().min(CARRY_CAP);
            let mut seam = [0u8; CARRY_CAP * 2];
            seam[..self.carry_len].copy_from_slice(&self.carry[..self.carry_len]);
            seam[self.carry_len..self.carry_len + take].copy_from_slice(&seg[..take]);
            self.scan_patterns_in_slice(&seam[..self.carry_len + take]);
        }
        self.scan_patterns_in_slice(seg);

        self.line_len += seg.len() as u64;
        self.last_byte = Some(seg[seg.len() - 1]);

        if !is_line_ending {
            if seg.len() >= CARRY_CAP {
                self.carry.copy_from_slice(&seg[seg.len() - CARRY_CAP..]);
                self.carry_len = CARRY_CAP;
            } else {
                let total = self.carry_len + seg.len();
                if total <= CARRY_CAP {
                    self.carry[self.carry_len..total].copy_from_slice(seg);
                    self.carry_len = total;
                } else {
                    let drop_n = total - CARRY_CAP;
                    self.carry.copy_within(drop_n..self.carry_len, 0);
                    let kept = self.carry_len - drop_n;
                    self.carry[kept..CARRY_CAP].copy_from_slice(seg);
                    self.carry_len = CARRY_CAP;
                }
            }
        }
    }

    #[inline]
    fn finish_line(
        &mut self,
        next_line_start: u64,
        tail_limit: usize,
        total_lines: &mut u64,
        non_empty_lines: &mut u64,
        compaction_count: &mut u64,
        tool_call_count: &mut u64,
        subagent_count: &mut u64,
        tail_ring: &mut VecDeque<[u64; 2]>,
    ) {
        *total_lines += 1;
        if self.has_non_ws {
            *non_empty_lines += 1;
            if self.hit_compaction {
                *compaction_count += 1;
            }
            if self.hit_tool_call {
                *tool_call_count += 1;
            }
            if self.hit_subagent {
                *subagent_count += 1;
            }
            if tail_limit > 0 {
                let content_end = if self.last_byte == Some(b'\r') && self.line_len > 0 {
                    self.line_start + self.line_len - 1
                } else {
                    self.line_start + self.line_len
                };
                if tail_ring.len() == tail_limit {
                    tail_ring.pop_front();
                }
                tail_ring.push_back([self.line_start, content_end]);
            }
        }
        self.line_start = next_line_start;
        self.line_len = 0;
        self.last_byte = None;
        self.has_non_ws = false;
        self.hit_compaction = false;
        self.hit_tool_call = false;
        self.hit_subagent = false;
        self.carry_len = 0;
    }
}

pub fn scan_reader<R: Read>(mut reader: R, tail_lines: usize) -> io::Result<SessionDigest> {
    let started = Instant::now();
    let tail_limit = tail_lines.min(MAX_TAIL_LINES);
    let mut buf = vec![0u8; CHUNK_SIZE];
    let mut file_bytes: u64 = 0;
    let mut total_lines: u64 = 0;
    let mut non_empty_lines: u64 = 0;
    let mut compaction_count: u64 = 0;
    let mut tool_call_count: u64 = 0;
    let mut subagent_count: u64 = 0;
    let mut tail_ring: VecDeque<[u64; 2]> = VecDeque::with_capacity(tail_limit);
    let mut state = LineScanState::new();

    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        let mut cursor = 0usize;
        while cursor < n {
            if let Some(rel_lf) = find_byte(&chunk[cursor..], b'\n') {
                let lf_idx = cursor + rel_lf;
                state.feed_segment(&chunk[cursor..lf_idx], true);
                let next_start = file_bytes + (lf_idx as u64) + 1;
                state.finish_line(
                    next_start,
                    tail_limit,
                    &mut total_lines,
                    &mut non_empty_lines,
                    &mut compaction_count,
                    &mut tool_call_count,
                    &mut subagent_count,
                    &mut tail_ring,
                );
                cursor = lf_idx + 1;
            } else {
                state.feed_segment(&chunk[cursor..], false);
                cursor = n;
            }
        }
        file_bytes += n as u64;
    }

    if state.line_len > 0 {
        state.finish_line(
            file_bytes,
            tail_limit,
            &mut total_lines,
            &mut non_empty_lines,
            &mut compaction_count,
            &mut tool_call_count,
            &mut subagent_count,
            &mut tail_ring,
        );
    }

    let elapsed_us = started.elapsed().as_micros().min(u64::MAX as u128) as u64;
    Ok(SessionDigest {
        file_bytes,
        total_lines,
        non_empty_lines,
        compaction_count,
        tool_call_count,
        subagent_count,
        tail_offsets: tail_ring.into_iter().collect(),
        elapsed_us,
    })
}

pub fn scan_session_file(raw_path: &str, tail_lines: usize) -> Result<SessionDigest, &'static str> {
    if raw_path.is_empty() || !fsguard::safe_abs_path(raw_path) {
        return Err("invalid_path");
    }
    let path = Path::new(raw_path);
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if fsguard::is_link(path) {
                return Err("symlink_not_allowed");
            }
            if meta.file_type().is_dir() {
                return Err("is_directory");
            }
            if !meta.file_type().is_file() {
                return Err("not_regular_file");
            }
        }
        Err(err) => {
            return Err(match err.kind() {
                io::ErrorKind::NotFound => "file_not_found",
                io::ErrorKind::PermissionDenied => "permission_denied",
                _ => "stat_failed",
            });
        }
    }

    let file = fsguard::open_rb_nofollow(path).map_err(|err| match err.kind() {
        io::ErrorKind::NotFound => "file_not_found",
        io::ErrorKind::PermissionDenied => "permission_denied",
        io::ErrorKind::InvalidInput => "not_regular_file",
        _ => "open_failed",
    })?;

    scan_reader(file, tail_lines).map_err(|_| "read_failed")
}

fn format_digest_json(d: &SessionDigest) -> String {
    let mut out = String::with_capacity(200 + d.tail_offsets.len() * 18);
    use std::fmt::Write as _;
    let _ = write!(
        out,
        "{{\"ok\":true,\"fileBytes\":{},\"totalLines\":{},\"nonEmptyLines\":{},\"compactionCount\":{},\"toolCallCount\":{},\"subagentCount\":{},\"tailOffsets\":[",
        d.file_bytes,
        d.total_lines,
        d.non_empty_lines,
        d.compaction_count,
        d.tool_call_count,
        d.subagent_count
    );
    for (idx, pair) in d.tail_offsets.iter().enumerate() {
        if idx > 0 {
            out.push(',');
        }
        let _ = write!(out, "[{},{}]", pair[0], pair[1]);
    }
    let _ = write!(out, "],\"elapsedUs\":{}}}", d.elapsed_us);
    out
}

fn format_error_json(code: &str) -> String {
    let mut out = String::with_capacity(32 + code.len());
    out.push_str("{\"ok\":false,\"error\":\"");
    for ch in code.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write as _;
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push_str("\"}");
    out
}

pub fn run_session_digest(file: Option<&str>, tail_lines: usize) -> i32 {
    let mut out = io::stdout().lock();
    let Some(raw_path) = file else {
        let line = format_error_json("missing_file");
        let _ = out.write_all(line.as_bytes());
        let _ = out.write_all(b"\n");
        let _ = out.flush();
        return 1;
    };

    match scan_session_file(raw_path, tail_lines) {
        Ok(digest) => {
            let line = format_digest_json(&digest);
            let _ = out.write_all(line.as_bytes());
            let _ = out.write_all(b"\n");
            let _ = out.flush();
            0
        }
        Err(err_code) => {
            let line = format_error_json(err_code);
            let _ = out.write_all(line.as_bytes());
            let _ = out.write_all(b"\n");
            let _ = out.flush();
            1
        }
    }
}

use fancy_regex::Regex as FancyRegex;
use regex::Regex;
use std::collections::{HashMap, VecDeque};
use std::io::BufReader;
use std::path::Path;
use std::sync::OnceLock;
use std::time::Instant;

use serde_json::{Map, Value};

use crate::fsguard::{open_rb_nofollow, safe_abs_path};
use crate::hook::rehydrate::redact::redact;
use crate::hook::rehydrate::render::open_fence;
use crate::hook::rehydrate::scan::{
    bytes_contains, cp_uid, find_step_index_hint, read_bounded_line, BoundedLineRead,
    DEADLINE_CHECK_BYTES, MAX_LINE_BYTES,
};
use crate::hook::Abort;
use crate::py::json::{parse_json_py, py_is_no_error, py_str, py_truthy, strict_int};
use crate::py::strs::{py_bytes_is_blank, py_lstrip, py_strip};

pub const READ_TOOLS: &[&str] = &["read_file", "view_file"];
pub const MODIFY_TOOLS: &[&str] = &[
    "edit_file",
    "write_file",
    "write_to_file",
    "replace_file_content",
    "multi_replace_file_content",
];
pub const BATCH_MODIFY_TOOLS: &[&str] = &["apply_edits", "mcp_agy-fast_fast_apply_edits"];
pub const PATH_KEYS: &[&str] = &[
    "Path",
    "path",
    "AbsolutePath",
    "TargetFile",
    "file_path",
    "target_file",
    "FilePath",
];
pub const ERR_PREFIXES: &[&str] = &[
    "Error:",
    "Failed to ",
    "Cannot ",
    "Permission denied",
    "Encountered error",
];

struct StreamRegexes {
    meta_re: Regex,
    req_re: Regex,
    ts_hdr_re: Regex,
    nonzero_exit_re: FancyRegex,
}

static STREAM_RES: OnceLock<StreamRegexes> = OnceLock::new();

fn stream_res() -> &'static StreamRegexes {
    STREAM_RES.get_or_init(|| StreamRegexes {
        meta_re: Regex::new(r"(?s)<ADDITIONAL_METADATA>.*?</ADDITIONAL_METADATA>").unwrap(),
        req_re: Regex::new(r"(?s)<USER_REQUEST>(.*?)</USER_REQUEST>").unwrap(),
        ts_hdr_re: Regex::new(r"^(?:(?:Created|Completed) At: [^\r\n]*\r?\n)+").unwrap(),
        nonzero_exit_re: FancyRegex::new(r"^Command exited with code (?!0\b)\d+").unwrap(),
    })
}

fn is_non_visible_dict_block(map: &Map<String, Value>, include_tool_types: bool) -> bool {
    if matches!(map.get("thought"), Some(Value::Bool(true))) {
        return true;
    }
    if let Some(Value::String(t)) = map.get("type") {
        if matches!(t.as_str(), "thinking" | "thought" | "reasoning") {
            return true;
        }
        if include_tool_types && matches!(t.as_str(), "tool_use" | "tool_call" | "function_call") {
            return true;
        }
    }
    false
}

pub fn extract_text(content: Option<&Value>) -> String {
    let Some(v) = content else {
        return String::new();
    };
    match v {
        Value::String(s) => s.clone(),
        Value::Object(map) => {
            if is_non_visible_dict_block(map, false) {
                return String::new();
            }
            match map.get("text") {
                Some(Value::String(s)) => s.clone(),
                _ => String::new(),
            }
        }
        Value::Array(arr) => {
            let mut parts: Vec<&str> = Vec::new();
            for x in arr {
                match x {
                    Value::String(s) => parts.push(s.as_str()),
                    Value::Object(m) => {
                        if is_non_visible_dict_block(m, true) {
                            continue;
                        }
                        if let Some(Value::String(s)) = m.get("text") {
                            parts.push(s.as_str());
                        }
                    }
                    _ => {}
                }
            }
            parts.join("\n")
        }
        _ => String::new(),
    }
}

fn first_truthy<'a>(map: &'a Map<String, Value>, keys: &[&str]) -> Option<&'a Value> {
    for k in keys {
        if let Some(v) = map.get(*k) {
            if py_truthy(v) {
                return Some(v);
            }
        }
    }
    None
}

fn get_function_field<'a>(
    tc: &'a Map<String, Value>,
    field: &str,
) -> Result<Option<&'a Value>, Abort> {
    match tc.get("function") {
        Some(v) if py_truthy(v) => match v {
            Value::Object(fmap) => Ok(fmap.get(field)),
            _ => Err(Abort),
        },
        _ => Ok(None),
    }
}

pub fn tool_args(tc: &Map<String, Value>) -> Result<Map<String, Value>, Abort> {
    let raw_opt = match first_truthy(tc, &["arguments", "args", "input", "parameters"]) {
        Some(v) => Some(v),
        None => get_function_field(tc, "arguments")?,
    };
    let Some(raw) = raw_opt else {
        return Ok(Map::new());
    };
    match raw {
        Value::String(s) => match parse_json_py(s) {
            Ok(Value::Object(m)) => Ok(m),
            _ => Ok(Map::new()),
        },
        Value::Object(m) => Ok(m.clone()),
        _ => Ok(Map::new()),
    }
}

fn resolve_tool_name<'a>(tc: &'a Map<String, Value>) -> Result<Option<&'a Value>, Abort> {
    if let Some(v) = tc.get("name") {
        if py_truthy(v) {
            return Ok(Some(v));
        }
    }
    if let Some(v) = get_function_field(tc, "name")? {
        if py_truthy(v) {
            return Ok(Some(v));
        }
    }
    Ok(None)
}

fn resolve_tool_name_str(tc: &Map<String, Value>) -> Result<String, Abort> {
    let raw = match resolve_tool_name(tc)? {
        Some(v) => py_str(v),
        None => "tool".to_string(),
    };
    let trimmed = py_strip(&raw);
    if trimmed.is_empty() {
        Ok("tool".to_string())
    } else {
        Ok(trimmed.to_string())
    }
}

fn extract_batch_mod_paths(args: &Map<String, Value>, fallback_cwd: &str) -> Vec<String> {
    if matches!(args.get("dryRun"), Some(Value::Bool(true))) {
        return Vec::new();
    }
    let Some(Value::Array(edits)) = args.get("edits") else {
        return Vec::new();
    };
    let base_raw = match args.get("cwd") {
        Some(v) if py_truthy(v) => py_str(v),
        _ => fallback_cwd.to_string(),
    };
    let base = py_strip(&base_raw).to_string();
    let mut out = Vec::new();
    for item in edits {
        let Value::Object(map) = item else {
            continue;
        };
        let p_raw = match map.get("path") {
            Some(v) if py_truthy(v) => py_str(v),
            _ => String::new(),
        };
        let mut p = py_strip(&p_raw).to_string();
        if p.is_empty() {
            continue;
        }
        if !safe_abs_path(&p) && !base.is_empty() && safe_abs_path(&base) {
            p = Path::new(&base).join(&p).to_string_lossy().into_owned();
        }
        if safe_abs_path(&p) {
            out.push(p);
        }
    }
    out
}

fn summarize_tools_compact(tcs: &[Value], include_cmd: bool) -> Result<String, Abort> {
    let mut counts: Vec<(String, usize)> = Vec::new();
    let mut cmds: Vec<String> = Vec::new();

    for item in tcs {
        let Value::Object(tc) = item else {
            continue;
        };
        let name = resolve_tool_name_str(tc)?;
        if let Some(entry) = counts.iter_mut().find(|(k, _)| *k == name) {
            entry.1 += 1;
        } else {
            counts.push((name.clone(), 1));
        }
        if include_cmd && name == "run_command" {
            let args = tool_args(tc)?;
            let summary_raw = first_truthy(&args, &["toolSummary", "Description"])
                .map(py_str)
                .unwrap_or_else(|| "run_command".to_string());
            let s = redact(py_strip(&summary_raw))?;
            let cmd = match args.get("CommandLine") {
                Some(Value::String(c)) => redact(c)?,
                _ => String::new(),
            };
            if !cmd.is_empty() {
                cmds.push(format!("{} | cmd: {}", s, cmd));
            }
        }
    }

    if counts.is_empty() {
        return Ok(String::new());
    }
    let parts: Vec<String> = counts
        .into_iter()
        .map(|(k, v)| if v > 1 { format!("{} x{}", k, v) } else { k })
        .collect();
    let mut summary = format!("[tools: {}]", parts.join(", "));
    if !cmds.is_empty() {
        let cmd_lines: Vec<String> = cmds.into_iter().map(|c| format!("[cmd: {}]", c)).collect();
        summary.push('\n');
        summary.push_str(&cmd_lines.join("\n"));
    }
    Ok(summary)
}

struct ToolStreak {
    start: i64,
    end: i64,
    total: usize,
    counts: HashMap<String, usize>,
    cmds: Vec<String>,
}

fn format_tool_streak(streak: &ToolStreak) -> String {
    let mut items: Vec<(&String, &usize)> = streak.counts.iter().collect();
    items.sort_by(|a, b| b.1.cmp(a.1).then_with(|| a.0.cmp(b.0)));
    let detail: String = items
        .into_iter()
        .take(6)
        .map(|(k, v)| format!("{} x{}", k, v))
        .collect::<Vec<_>>()
        .join(", ");
    let step_span = if streak.start == streak.end {
        format!("step {}", streak.start)
    } else {
        format!("steps {}-{}", streak.start, streak.end)
    };
    let plural = if streak.total != 1 { "s" } else { "" };
    let mut line = format!(
        "[Tool streak | {}: {} call{} ({})]",
        step_span, streak.total, plural, detail
    );
    if !streak.cmds.is_empty() {
        let tail_start = streak.cmds.len().saturating_sub(3);
        let cmd_lines: Vec<String> = streak.cmds[tail_start..]
            .iter()
            .map(|c| format!("[cmd: {}]", c))
            .collect();
        line.push('\n');
        line.push_str(&cmd_lines.join("\n"));
    }
    line
}

pub fn is_confirmed_result(rec: &Map<String, Value>) -> bool {
    if !matches!(rec.get("status"), Some(Value::String(s)) if s == "DONE") {
        return false;
    }
    if !py_is_no_error(rec.get("error")) {
        return false;
    }
    let res = stream_res();
    let raw = extract_text(rec.get("content"));
    let stripped = py_lstrip(&raw);
    let after_hdr = res.ts_hdr_re.replacen(stripped, 1, "");
    let txt = py_lstrip(&after_hdr);
    if ERR_PREFIXES.iter().any(|p| txt.starts_with(p)) {
        return false;
    }
    !res.nonzero_exit_re.is_match(txt).unwrap_or(false)
}

#[derive(Debug, Clone)]
pub struct Segment {
    pub cid: String,
    pub first_step: Option<i64>,
    pub first_rec: Option<Map<String, Value>>,
    pub prompts: Vec<String>,
    pub entries: Vec<String>,
    pub reads: Vec<String>,
    pub mods: Vec<String>,
    pub found_target: bool,
    pub already_done: bool,
    pub max_step: i64,
    pub timed_out: bool,
}

impl Segment {
    pub fn empty() -> Self {
        Self {
            cid: String::new(),
            first_step: None,
            first_rec: None,
            prompts: Vec::new(),
            entries: Vec::new(),
            reads: Vec::new(),
            mods: Vec::new(),
            found_target: false,
            already_done: false,
            max_step: -1,
            timed_out: false,
        }
    }
}

fn flush_streak(streak: &mut Option<ToolStreak>, entries: &mut Vec<String>) {
    if let Some(st) = streak.take() {
        if st.total > 0 {
            entries.push(format_tool_streak(&st));
        }
    }
}

pub fn stream_full(
    full_path: &Path,
    target_cp: Option<i64>,
    target_uid: &str,
    max_collect: i64,
    check_post: bool,
    deadline: Instant,
    fallback_cwd: &str,
) -> Result<Segment, Abort> {
    let mut res = Segment::empty();
    let mut by_id: HashMap<String, (&'static str, Vec<String>)> = HashMap::new();
    let mut batch: VecDeque<(&'static str, Vec<String>)> = VecDeque::new();
    let mut batch_file = false;
    let inc_cmd = std::env::var("AGY_REHYDRATE_INCLUDE_CMD")
        .map(|v| py_strip(&v) == "1")
        .unwrap_or(false);
    let mut bytes_chk: usize = 0;
    let mut streak: Option<ToolStreak> = None;

    let cp_check_re = target_cp.map(|cp| Regex::new(&format!(r"checkpoint={}\b", cp)).unwrap());
    let sres = stream_res();

    let f = open_rb_nofollow(full_path).map_err(|_| Abort)?;
    let mut reader = BufReader::new(f);
    let mut line = Vec::new();
    let mut idx: u64 = 0;

    loop {
        if (idx & 63) == 0 || bytes_chk >= DEADLINE_CHECK_BYTES {
            bytes_chk = 0;
            if Instant::now() > deadline {
                res.timed_out = true;
                return Ok(res);
            }
        }
        match read_bounded_line(&mut reader, &mut line, MAX_LINE_BYTES, deadline)? {
            BoundedLineRead::Eof | BoundedLineRead::Incomplete { .. } => break,
            BoundedLineRead::TimedOut { .. } => {
                res.timed_out = true;
                return Ok(res);
            }
            BoundedLineRead::Line {
                bytes_read,
                truncated,
            } => {
                bytes_chk = bytes_chk
                    .saturating_add(bytes_read.min(DEADLINE_CHECK_BYTES as u64) as usize);
                idx += 1;
                if truncated {
                    continue;
                }
            }
        }

        if py_bytes_is_blank(&line) {
            continue;
        }

        if res.found_target && check_post {
            if bytes_contains(&line, b"[POST-COMPACT REHYDRATION v")
                && bytes_contains(&line, b"SYSTEM_MESSAGE")
            {
                let line_str = String::from_utf8_lossy(&line);
                if let Ok(Value::Object(rec)) = parse_json_py(&line_str) {
                    if matches!(rec.get("type"), Some(Value::String(t)) if t == "SYSTEM_MESSAGE") {
                        if let Some(ref re) = cp_check_re {
                            if re.is_match(&extract_text(rec.get("content"))) {
                                res.already_done = true;
                                return Ok(res);
                            }
                        }
                    }
                }
            }
            continue;
        }

        let si_hint = find_step_index_hint(&line);
        if let Some(h) = si_hint {
            if h > res.max_step {
                res.max_step = h;
            }
        }

        let is_first = res.first_rec.is_none();
        let should_parse = is_first
            || bytes_contains(&line, b"\"USER_INPUT\"")
            || bytes_contains(&line, b"\"PLANNER_RESPONSE\"")
            || (target_cp.is_some() && bytes_contains(&line, b"\"CHECKPOINT\""))
            || !by_id.is_empty()
            || (!batch.is_empty() && batch_file)
            || (!check_post && si_hint.map(|h| h > max_collect).unwrap_or(false));
        if !should_parse {
            continue;
        }

        let line_str = String::from_utf8_lossy(&line);
        let Ok(Value::Object(rec)) = parse_json_py(&line_str) else {
            continue;
        };
        let Some(si) = strict_int(rec.get("step_index")) else {
            continue;
        };
        if si > res.max_step {
            res.max_step = si;
        }
        if is_first {
            res.first_rec = Some(rec.clone());
            res.first_step = Some(si);
        }
        if !check_post && si > max_collect {
            break;
        }

        let rtype = match rec.get("type") {
            Some(Value::String(s)) => Some(s.as_str()),
            _ => None,
        };

        if rtype == Some("CHECKPOINT") && target_cp == Some(si) {
            if cp_uid(si, rec.get("created_at")) == target_uid {
                flush_streak(&mut streak, &mut res.entries);
                res.found_target = true;
                by_id.clear();
                batch.clear();
                batch_file = false;
            }
            continue;
        }
        if si > max_collect {
            continue;
        }

        if rtype == Some("USER_INPUT") {
            flush_streak(&mut streak, &mut res.entries);
            by_id.clear();
            batch.clear();
            batch_file = false;
            let raw_txt = extract_text(rec.get("content"));
            let mut txt = sres.meta_re.replace_all(&raw_txt, "").into_owned();
            if let Some(caps) = sres.req_re.captures(&txt) {
                if let Some(m1) = caps.get(1) {
                    txt = m1.as_str().to_string();
                }
            }
            let prompt = redact(py_strip(&txt))?;
            if !prompt.is_empty() {
                res.prompts.push(prompt.clone());
                res.entries.push(format!("[User | step {}]\n{}", si, prompt));
            }
        } else if rtype == Some("PLANNER_RESPONSE") {
            batch.clear();
            batch_file = false;
            if matches!(
                rec.get("status"),
                Some(Value::String(s)) if s == "ERROR" || s == "CANCELED"
            ) {
                continue;
            }
            let mut body = redact(py_strip(&extract_text(rec.get("content"))))?;
            let tcs_slice: &[Value] = match rec.get("tool_calls") {
                Some(Value::Array(arr)) => arr.as_slice(),
                _ => &[],
            };
            for item in tcs_slice {
                let Value::Object(tc) = item else {
                    continue;
                };
                let tn_val = resolve_tool_name(tc)?;
                let tn = match tn_val {
                    Some(Value::String(s)) => s.as_str(),
                    _ => "",
                };
                let kind: &'static str = if MODIFY_TOOLS.contains(&tn)
                    || BATCH_MODIFY_TOOLS.contains(&tn)
                {
                    "mod"
                } else if READ_TOOLS.contains(&tn) {
                    "read"
                } else {
                    ""
                };
                let mut fps: Vec<String> = Vec::new();
                if !kind.is_empty() {
                    let args = tool_args(tc)?;
                    if BATCH_MODIFY_TOOLS.contains(&tn) {
                        fps = extract_batch_mod_paths(&args, fallback_cwd);
                    } else {
                        for k in PATH_KEYS {
                            if let Some(Value::String(sv)) = args.get(*k) {
                                let st = py_strip(sv);
                                if !st.is_empty() {
                                    fps.push(st.to_string());
                                    break;
                                }
                            }
                        }
                    }
                }

                let cid_val = first_truthy(tc, &["id", "call_id", "tool_call_id", "toolCallId"]);
                if let Some(Value::String(cid)) = cid_val {
                    if !cid.is_empty() {
                        if !kind.is_empty() && !fps.is_empty() {
                            by_id.insert(cid.clone(), (kind, fps));
                        }
                    } else {
                        batch_file = batch_file || (!kind.is_empty() && !fps.is_empty());
                        batch.push_back((kind, fps));
                    }
                } else {
                    batch_file = batch_file || (!kind.is_empty() && !fps.is_empty());
                    batch.push_back((kind, fps));
                }
            }
            if !body.is_empty() {
                flush_streak(&mut streak, &mut res.entries);
                let closer = open_fence(&body);
                if !closer.is_empty() {
                    body = format!("{}\n{}", body, closer);
                }
                let tool_note = if !tcs_slice.is_empty() {
                    summarize_tools_compact(tcs_slice, inc_cmd)?
                } else {
                    String::new()
                };
                let combined = if !tool_note.is_empty() {
                    format!("{}\n{}", body, tool_note)
                } else {
                    body
                };
                res.entries
                    .push(format!("[Assistant | step {}]\n{}", si, combined));
            } else if !tcs_slice.is_empty() {
                let st = streak.get_or_insert_with(|| ToolStreak {
                    start: si,
                    end: si,
                    total: 0,
                    counts: HashMap::new(),
                    cmds: Vec::new(),
                });
                st.end = si;
                for item in tcs_slice {
                    let Value::Object(tc) = item else {
                        continue;
                    };
                    let tn = resolve_tool_name_str(tc)?;
                    st.total += 1;
                    *st.counts.entry(tn.clone()).or_insert(0) += 1;
                    if inc_cmd && tn == "run_command" {
                        let args = tool_args(tc)?;
                        let summary_raw = first_truthy(&args, &["toolSummary", "Description"])
                            .map(py_str)
                            .unwrap_or_else(|| "run_command".to_string());
                        let s = redact(py_strip(&summary_raw))?;
                        let cmd = match args.get("CommandLine") {
                            Some(Value::String(c)) => redact(c)?,
                            _ => String::new(),
                        };
                        if !cmd.is_empty() {
                            st.cmds.push(format!("{} | cmd: {}", s, cmd));
                        }
                    }
                }
            }
        } else if !matches!(rtype, Some("CHECKPOINT") | Some("SYSTEM_MESSAGE")) {
            let mut cid_opt: Option<String> = match first_truthy(
                &rec,
                &["tool_call_id", "call_id", "toolCallId", "callId"],
            ) {
                Some(Value::String(s)) => Some(s.clone()),
                _ => None,
            };
            if cid_opt.is_none() {
                let any_truthy_cid =
                    first_truthy(&rec, &["tool_call_id", "call_id", "toolCallId", "callId"])
                        .is_some();
                if !any_truthy_cid {
                    if let Some(Value::String(id_str)) = rec.get("id") {
                        if by_id.contains_key(id_str) {
                            cid_opt = Some(id_str.clone());
                        }
                    }
                }
            }
            if let Some(ref cid) = cid_opt {
                if let Some((kind, fps)) = by_id.remove(cid) {
                    if !kind.is_empty() && !fps.is_empty() && is_confirmed_result(&rec) {
                        if kind == "mod" {
                            res.mods.extend(fps);
                        } else {
                            res.reads.extend(fps);
                        }
                    }
                    continue;
                }
            }
            if let Some((kind, fps)) = batch.pop_front() {
                batch_file = batch.iter().any(|(k, p)| !k.is_empty() && !p.is_empty());
                if !kind.is_empty() && !fps.is_empty() && is_confirmed_result(&rec) {
                    if kind == "mod" {
                        res.mods.extend(fps);
                    } else {
                        res.reads.extend(fps);
                    }
                }
            }
        }
    }

    flush_streak(&mut streak, &mut res.entries);
    Ok(res)
}

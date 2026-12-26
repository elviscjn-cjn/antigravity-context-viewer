use miniz_oxide::inflate::decompress_to_vec_zlib;
use regex::bytes::Regex;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
#[cfg(test)]
use std::path::Path;
use std::sync::OnceLock;

#[cfg(test)]
use crate::fsguard::open_rb_nofollow;

const MAX_PDF_DEPTH: usize = 64;
const MAX_OBJSTM_DECOMP: usize = 32 * 1024 * 1024;
#[cfg(test)]
const MAX_PDF_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PdfPageResult {
    Pages(u64),
    EncryptedUnknown,
    Unrecognized,
}

struct PdfRegexes {
    obj_start: Regex,
    root_ref: Regex,
    pages_ref: Regex,
    type_pages: Regex,
    type_page: Regex,
    type_objstm: Regex,
    parent_key: Regex,
    count_val: Regex,
    kids_arr: Regex,
    ind_ref: Regex,
    first_val: Regex,
    n_val: Regex,
    encrypt_key: Regex,
}

static PDF_RES: OnceLock<PdfRegexes> = OnceLock::new();

fn pdf_res() -> &'static PdfRegexes {
    PDF_RES.get_or_init(|| PdfRegexes {
        obj_start: Regex::new(r"(?m)(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b").unwrap(),
        root_ref: Regex::new(r"/Root\s+(\d+)\s+(\d+)\s+R\b").unwrap(),
        pages_ref: Regex::new(r"/Pages\s+(\d+)\s+(\d+)\s+R\b").unwrap(),
        type_pages: Regex::new(r"/Type\s*/Pages\b").unwrap(),
        type_page: Regex::new(r"/Type\s*/Page(?:[^A-Za-z0-9]|$)").unwrap(),
        type_objstm: Regex::new(r"/Type\s*/ObjStm\b").unwrap(),
        parent_key: Regex::new(r"/Parent\s+\d+\s+\d+\s+R\b").unwrap(),
        count_val: Regex::new(r"/Count\s+(\d+)\b").unwrap(),
        kids_arr: Regex::new(r"(?s)/Kids\s*\[(.*?)\]").unwrap(),
        ind_ref: Regex::new(r"(\d+)\s+(\d+)\s+R\b").unwrap(),
        first_val: Regex::new(r"/First\s+(\d+)\b").unwrap(),
        n_val: Regex::new(r"/N\s+(\d+)\b").unwrap(),
        encrypt_key: Regex::new(r"/Encrypt\b").unwrap(),
    })
}

fn parse_u64_ascii(b: &[u8]) -> Option<u64> {
    std::str::from_utf8(b).ok()?.parse::<u64>().ok()
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn strip_stream_payload(obj_body: &[u8]) -> &[u8] {
    if let Some(pos) = find_subslice(obj_body, b"stream") {
        &obj_body[..pos]
    } else {
        obj_body
    }
}

fn extract_objstm_objects(obj_body: &[u8], out: &mut HashMap<u64, Vec<u8>>) {
    let re = pdf_res();
    let Some(stream_kw) = find_subslice(obj_body, b"stream") else {
        return;
    };
    let dict = &obj_body[..stream_kw];
    if !re.type_objstm.is_match(dict) {
        return;
    }
    let Some(first) = re
        .first_val
        .captures(dict)
        .and_then(|c| c.get(1))
        .and_then(|m| parse_u64_ascii(m.as_bytes()))
        .map(|v| v as usize)
    else {
        return;
    };
    let Some(n_objs) = re
        .n_val
        .captures(dict)
        .and_then(|c| c.get(1))
        .and_then(|m| parse_u64_ascii(m.as_bytes()))
        .map(|v| v as usize)
    else {
        return;
    };
    if n_objs == 0 || n_objs > 100_000 {
        return;
    }

    let mut data_start = stream_kw + 6;
    if data_start < obj_body.len() && obj_body[data_start] == b'\r' {
        data_start += 1;
    }
    if data_start < obj_body.len() && obj_body[data_start] == b'\n' {
        data_start += 1;
    }
    let Some(end_rel) = find_subslice(&obj_body[data_start..], b"endstream") else {
        return;
    };
    let raw_stream = &obj_body[data_start..data_start + end_rel];
    let trimmed_stream = raw_stream
        .strip_suffix(b"\r\n")
        .or_else(|| raw_stream.strip_suffix(b"\n"))
        .or_else(|| raw_stream.strip_suffix(b"\r"))
        .unwrap_or(raw_stream);

    let decomp = if find_subslice(dict, b"/FlateDecode").is_some() {
        match decompress_to_vec_zlib(trimmed_stream) {
            Ok(v) if v.len() <= MAX_OBJSTM_DECOMP => v,
            _ => return,
        }
    } else if find_subslice(dict, b"/Filter").is_none() {
        trimmed_stream.to_vec()
    } else {
        return;
    };

    if first > decomp.len() {
        return;
    }
    let header_str = String::from_utf8_lossy(&decomp[..first]);
    let nums: Vec<u64> = header_str
        .split_whitespace()
        .filter_map(|t| t.parse::<u64>().ok())
        .collect();
    if nums.len() < n_objs * 2 {
        return;
    }
    let mut pairs: Vec<(u64, usize)> = Vec::with_capacity(n_objs);
    for i in 0..n_objs {
        let obj_num = nums[i * 2];
        let rel_off = nums[i * 2 + 1] as usize;
        pairs.push((obj_num, first.saturating_add(rel_off)));
    }
    for i in 0..pairs.len() {
        let (obj_num, start) = pairs[i];
        let end = if i + 1 < pairs.len() {
            pairs[i + 1].1.min(decomp.len())
        } else {
            decomp.len()
        };
        if start < end && end <= decomp.len() {
            out.insert(obj_num, decomp[start..end].to_vec());
        }
    }
}

fn count_pages_recursive(
    obj_num: u64,
    objects: &HashMap<u64, Vec<u8>>,
    visited: &mut HashSet<u64>,
    depth: usize,
) -> Option<u64> {
    if depth > MAX_PDF_DEPTH || !visited.insert(obj_num) {
        return None;
    }
    let body = objects.get(&obj_num)?;
    let dict = strip_stream_payload(body);
    let re = pdf_res();

    if re.type_pages.is_match(dict) {
        if let Some(kids_cap) = re.kids_arr.captures(dict) {
            let kids_bytes = kids_cap.get(1)?.as_bytes();
            let mut total: u64 = 0;
            let mut resolved_any = false;
            let mut all_resolved = true;
            for cap in re.ind_ref.captures_iter(kids_bytes) {
                if let Some(kid_num) = cap.get(1).and_then(|m| parse_u64_ascii(m.as_bytes())) {
                    if let Some(sub) = count_pages_recursive(kid_num, objects, visited, depth + 1) {
                        total = total.saturating_add(sub);
                        resolved_any = true;
                    } else {
                        all_resolved = false;
                    }
                }
            }
            if resolved_any && all_resolved {
                return Some(total);
            }
        }
        if let Some(c) = re
            .count_val
            .captures(dict)
            .and_then(|c| c.get(1))
            .and_then(|m| parse_u64_ascii(m.as_bytes()))
        {
            if c > 0 {
                return Some(c);
            }
        }
        return None;
    }

    if re.type_page.is_match(dict) {
        return Some(1);
    }

    None
}

pub fn count_pdf_pages_file(f: &mut File, max_bytes: u64) -> PdfPageResult {
    if f.seek(SeekFrom::Start(0)).is_err() {
        return PdfPageResult::Unrecognized;
    }
    let mut raw = Vec::new();
    let cap = max_bytes.saturating_add(1);
    if f.take(cap).read_to_end(&mut raw).is_err() || (raw.len() as u64) > max_bytes {
        return PdfPageResult::Unrecognized;
    }
    count_pdf_pages_bytes(&raw)
}

#[cfg(test)]
pub fn count_pdf_pages(path: &Path) -> PdfPageResult {
    let Ok(mut f) = open_rb_nofollow(path) else {
        return PdfPageResult::Unrecognized;
    };
    count_pdf_pages_file(&mut f, MAX_PDF_BYTES)
}

fn count_pdf_pages_bytes(raw: &[u8]) -> PdfPageResult {
    if raw.len() < 8 || !raw[..raw.len().min(1024)].windows(5).any(|w| w == b"%PDF-") {
        return PdfPageResult::Unrecognized;
    }

    let re = pdf_res();
    let is_encrypted = re.encrypt_key.is_match(&raw);

    let mut objects: HashMap<u64, Vec<u8>> = HashMap::new();
    let starts: Vec<(u64, usize)> = re
        .obj_start
        .captures_iter(&raw)
        .filter_map(|cap| {
            let full = cap.get(0)?;
            let num = parse_u64_ascii(cap.get(1)?.as_bytes())?;
            Some((num, full.end()))
        })
        .collect();

    for (idx, &(obj_num, body_start)) in starts.iter().enumerate() {
        let search_end = if idx + 1 < starts.len() {
            starts[idx + 1].1
        } else {
            raw.len()
        };
        let slice = &raw[body_start..search_end];
        let body = if let Some(eo) = find_subslice(slice, b"endobj") {
            &slice[..eo]
        } else {
            slice
        };
        objects.insert(obj_num, body.to_vec());
    }

    if !is_encrypted {
        let mut objstm_extracted: HashMap<u64, Vec<u8>> = HashMap::new();
        for body in objects.values() {
            extract_objstm_objects(body, &mut objstm_extracted);
        }
        for (k, v) in objstm_extracted {
            objects.entry(k).or_insert(v);
        }
    }

    let last_root = re
        .root_ref
        .captures_iter(&raw)
        .filter_map(|c| c.get(1).and_then(|m| parse_u64_ascii(m.as_bytes())))
        .last();

    if let Some(root_num) = last_root {
        if let Some(cat_body) = objects.get(&root_num) {
            let cat_dict = strip_stream_payload(cat_body);
            if let Some(pages_num) = re
                .pages_ref
                .captures(cat_dict)
                .and_then(|c| c.get(1))
                .and_then(|m| parse_u64_ascii(m.as_bytes()))
            {
                let mut visited = HashSet::new();
                if let Some(n) = count_pages_recursive(pages_num, &objects, &mut visited, 0) {
                    if n > 0 {
                        return PdfPageResult::Pages(n);
                    }
                }
            }
        }
    }

    let mut best_root_count: u64 = 0;
    for body in objects.values() {
        let dict = strip_stream_payload(body);
        if re.type_pages.is_match(dict) && !re.parent_key.is_match(dict) {
            if let Some(c) = re
                .count_val
                .captures(dict)
                .and_then(|c| c.get(1))
                .and_then(|m| parse_u64_ascii(m.as_bytes()))
            {
                if c > best_root_count {
                    best_root_count = c;
                }
            }
        }
    }
    if best_root_count > 0 {
        return PdfPageResult::Pages(best_root_count);
    }

    let mut heuristic_pages: u64 = 0;
    for body in objects.values() {
        let dict = strip_stream_payload(body);
        if re.type_page.is_match(dict) {
            heuristic_pages += 1;
        }
    }
    if heuristic_pages > 0 {
        return PdfPageResult::Pages(heuristic_pages);
    }

    if is_encrypted {
        PdfPageResult::EncryptedUnknown
    } else {
        PdfPageResult::Unrecognized
    }
}

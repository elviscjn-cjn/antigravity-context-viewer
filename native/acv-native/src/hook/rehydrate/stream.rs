use fancy_regex::Regex as FancyRegex;
use regex::Regex;
use std::collections::{HashMap, VecDeque};
use std::io::BufReader;
use std::path::Path;
use std::sync::OnceLock;
use std::time::Instant;

use serde_json::{Map, Value};

use crate::fsguard::open_rb_nofollow;
use crate::hook::rehydrate::redact::redact;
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

pub fn extract_text(content: Option<&Value>) -> String {
    let Some(v) = content else {
        return String::new();
    };
    match v {
        Value::String(s) => s.clone(),
        Value::Object(map) => match map.get("text") {
            Some(Value::String(s)) => s.clone(),
            _ => String::new(),
        },
        Value::Array(arr) => {
            let mut parts: Vec<&str> = Vec::new();
            for x in arr {
                match x {
                    Value::String(s) => parts.push(s.as_str()),
                    Value::Object(m) => {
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

pub fn summarize_tools(tcs: &[Value], include_cmd: bool) -> Result<Vec<String>, Abort> {
    let mut out = Vec::new();
    for item in tcs {
        let Value::Object(tc) = item else {
            continue;
        };
        let name_val = resolve_tool_name(tc)?;
        let is_run_cmd = matches!(name_val, Some(Value::String(s)) if s == "run_command");
        let name_str = match name_val {
            Some(v) => py_str(v),
            None => "tool".to_string(),
        };
        let args = tool_args(tc)?;
        if is_run_cmd {
            let summary_raw = first_truthy(&args, &["toolSummary", "Description"])
                .map(py_str)
                .unwrap_or_else(|| "run_command".to_string());
            let s = redact(py_strip(&summary_raw))?;
            let cmd = if include_cmd {
                match args.get("CommandLine") {
                    Some(Value::String(c)) => redact(c)?,
                    _ => String::new(),
                }
            } else {
                String::new()
            };
            if !cmd.is_empty() {
                out.push(format!("[tool: run_command \u{2014} {} | cmd: {}]", s, cmd));
            } else {
                out.push(format!("[tool: run_command \u{2014} {}]", s));
            }
        } else {
            let mut tgt = String::new();
            for k in PATH_KEYS {
                if let Some(Value::String(sv)) = args.get(*k) {
                    let st = py_strip(sv);
                    if !st.is_empty() {
                        tgt = st.to_string();
                        break;
                    }
                }
            }
            if tgt.is_empty() {
                let q = first_truthy(&args, &["query", "Query"])
                    .map(py_str)
                    .unwrap_or_default();
                tgt = py_strip(&q).to_string();
            }
            if !tgt.is_empty() {
                out.push(format!("[tool: {}({})]", name_str, redact(&tgt)?));
            } else {
                out.push(format!("[tool: {}]", name_str));
            }
        }
    }
    Ok(out)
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

pub fn stream_full(
    full_path: &Path,
    target_cp: Option<i64>,
    target_uid: &str,
    max_collect: i64,
    check_post: bool,
    deadline: Instant,
) -> Result<Segment, Abort> {
    let mut res = Segment::empty();
    let mut by_id: HashMap<String, (&'static str, String)> = HashMap::new();
    let mut batch: VecDeque<(&'static str, String)> = VecDeque::new();
    let mut batch_file = false;
    let inc_cmd = std::env::var("AGY_REHYDRATE_INCLUDE_CMD")
        .map(|v| py_strip(&v) == "1")
        .unwrap_or(false);
    let mut bytes_chk: usize = 0;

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
            let body = redact(py_strip(&extract_text(rec.get("content"))))?;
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
                let kind: &'static str = if MODIFY_TOOLS.contains(&tn) {
                    "mod"
                } else if READ_TOOLS.contains(&tn) {
                    "read"
                } else {
                    ""
                };
                let fp = if !kind.is_empty() {
                    let args = tool_args(tc)?;
                    let mut found = String::new();
                    for k in PATH_KEYS {
                        if let Some(Value::String(sv)) = args.get(*k) {
                            let st = py_strip(sv);
                            if !st.is_empty() {
                                found = st.to_string();
                                break;
                            }
                        }
                    }
                    found
                } else {
                    String::new()
                };

                let cid_val = first_truthy(tc, &["id", "call_id", "tool_call_id", "toolCallId"]);
                if let Some(Value::String(cid)) = cid_val {
                    if !cid.is_empty() {
                        if !kind.is_empty() && !fp.is_empty() {
                            by_id.insert(cid.clone(), (kind, fp));
                        }
                    } else {
                        batch_file = batch_file || (!kind.is_empty() && !fp.is_empty());
                        batch.push_back((kind, fp));
                    }
                } else {
                    batch_file = batch_file || (!kind.is_empty() && !fp.is_empty());
                    batch.push_back((kind, fp));
                }
            }
            let tool_lines = summarize_tools(tcs_slice, inc_cmd)?.join("\n");
            let combined = match (!body.is_empty(), !tool_lines.is_empty()) {
                (true, true) => format!("{}\n{}", body, tool_lines),
                (true, false) => body,
                (false, true) => tool_lines,
                (false, false) => String::new(),
            };
            if !combined.is_empty() {
                res.entries
                    .push(format!("[Assistant | step {}]\n{}", si, combined));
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
                if let Some((kind, fp)) = by_id.remove(cid) {
                    if !kind.is_empty() && is_confirmed_result(&rec) {
                        if kind == "mod" {
                            res.mods.push(fp);
                        } else {
                            res.reads.push(fp);
                        }
                    }
                    continue;
                }
            }
            if let Some((kind, fp)) = batch.pop_front() {
                batch_file = batch.iter().any(|(k, p)| !k.is_empty() && !p.is_empty());
                if !kind.is_empty() && is_confirmed_result(&rec) {
                    if kind == "mod" {
                        res.mods.push(fp);
                    } else {
                        res.reads.push(fp);
                    }
                }
            }
        }
    }

    Ok(res)
}

use serde_json::{json, Map, Value};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::emit::{emit_hook_empty_once, emit_hook_once, to_py_pretty_json};
use crate::fsguard::{file_identity, is_reg_nosym, open_rb_nofollow, save_state_atomic};
use crate::hook::{read_stdin_payload, resolve_transcript, Abort};
use crate::py::int::env_int;
use crate::py::json::{parse_json_py, py_str, py_truthy, strict_int};
use crate::py::strs::{py_bytes_is_blank, py_bytes_splitlines, py_strip};

const TAIL_BYTES: u64 = 262_144;
const NUDGE_MARKER: &str = "[进度轻推]";
const NUDGE_ALT_MARKER: &str = "[ANTI-SILENCE NUDGE]";
pub const NUDGE_MESSAGE: &str = "[进度轻推] 已连续多步静默调用工具，下一回合请随工具调用同步输出 1~2 句简短进展汇报，勿空正文闷头连跑，也勿只说话停下工具执行.";

/// 对齐 silent_turn_nudge.py `_extract_visible_text`
pub fn extract_visible_text(content: Option<&Value>) -> String {
    let Some(val) = content else {
        return String::new();
    };
    match val {
        Value::String(s) => py_strip(s).to_string(),
        Value::Object(map) => {
            if matches!(map.get("thought"), Some(Value::Bool(true))) {
                return String::new();
            }
            if let Some(Value::String(t)) = map.get("type") {
                if matches!(t.as_str(), "thinking" | "thought" | "reasoning") {
                    return String::new();
                }
            }
            for k in ["text", "systemMessage", "message"] {
                if let Some(v) = map.get(k) {
                    if let Value::String(s) = v {
                        let st = py_strip(s);
                        if !st.is_empty() {
                            return st.to_string();
                        }
                    } else if v.is_object() {
                        let sub = extract_visible_text(Some(v));
                        if !sub.is_empty() {
                            return sub;
                        }
                    }
                }
            }
            String::new()
        }
        Value::Array(arr) => {
            let mut parts: Vec<String> = Vec::new();
            for item in arr {
                match item {
                    Value::String(s) => {
                        let st = py_strip(s);
                        if !st.is_empty() {
                            parts.push(st.to_string());
                        }
                    }
                    Value::Object(m) => {
                        if matches!(m.get("thought"), Some(Value::Bool(true))) {
                            continue;
                        }
                        if let Some(Value::String(t)) = m.get("type") {
                            if matches!(
                                t.as_str(),
                                "thinking"
                                    | "thought"
                                    | "reasoning"
                                    | "tool_use"
                                    | "tool_call"
                                    | "function_call"
                            ) {
                                continue;
                            }
                        }
                        if let Some(Value::String(txt)) = m.get("text") {
                            let st = py_strip(txt);
                            if !st.is_empty() {
                                parts.push(st.to_string());
                            }
                        }
                    }
                    _ => {}
                }
            }
            py_strip(&parts.join("\n")).to_string()
        }
        _ => String::new(),
    }
}

/// 对齐 silent_turn_nudge.py `_has_tool_calls`
pub fn has_tool_calls(rec: &Map<String, Value>) -> bool {
    for key in ["tool_calls", "toolCalls", "function_calls", "functionCalls"] {
        if let Some(Value::Array(arr)) = rec.get(key) {
            if !arr.is_empty() {
                return true;
            }
        }
    }
    if let Some(Value::Array(arr)) = rec.get("content") {
        for item in arr {
            if let Value::Object(m) = item {
                if let Some(Value::String(t)) = m.get("type") {
                    if matches!(t.as_str(), "tool_use" | "tool_call" | "function_call") {
                        return true;
                    }
                }
            }
        }
    }
    false
}

fn is_leap_year(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0)
}

fn days_in_month(y: i64, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(y) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Howard Hinnant 公历转 Unix 天数（1970-01-01 为 0）
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let d = d as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

fn parse_digits(bytes: &[u8]) -> Option<u32> {
    if bytes.is_empty() || !bytes.iter().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let mut acc: u32 = 0;
    for &b in bytes {
        acc = acc.checked_mul(10)?.checked_add((b - b'0') as u32)?;
    }
    Some(acc)
}

/// 解析对齐 CPython 3.12 `datetime.fromisoformat` 的 ISO-8601 时间戳（返回 UTC 秒）
pub fn parse_iso_timestamp(raw: &str) -> Option<f64> {
    let s0 = py_strip(raw);
    if s0.is_empty() {
        return None;
    }
    // 严格对齐 silent_turn_nudge.py：仅替换大写末尾 'Z'，小写 'z' 拒绝
    let owned;
    let s = if let Some(prefix) = s0.strip_suffix('Z') {
        owned = format!("{}+00:00", prefix);
        owned.as_str()
    } else {
        s0
    };

    let b = s.as_bytes();
    // 1. 解析日期：YYYY-MM-DD 或 YYYYMMDD
    let (year, month, day, mut pos) = if b.len() >= 10 && b[4] == b'-' && b[7] == b'-' {
        let y = parse_digits(&b[0..4])? as i64;
        let m = parse_digits(&b[5..7])?;
        let d = parse_digits(&b[8..10])?;
        (y, m, d, 10usize)
    } else if b.len() >= 8 && b[0..8].iter().all(|c| c.is_ascii_digit()) {
        let y = parse_digits(&b[0..4])? as i64;
        let m = parse_digits(&b[4..6])?;
        let d = parse_digits(&b[6..8])?;
        (y, m, d, 8usize)
    } else {
        return None;
    };

    if !(1..=9999).contains(&year) || !(1..=12).contains(&month) {
        return None;
    }
    let dim = days_in_month(year, month);
    if day < 1 || day > dim {
        return None;
    }

    let mut hour: u32 = 0;
    let mut minute: u32 = 0;
    let mut second: u32 = 0;
    let mut micro: u32 = 0;
    let mut tz_offset_secs: i64 = 0;

    if pos < b.len() {
        // 分隔符：支持 T / t / 空格
        if !matches!(b[pos], b'T' | b't' | b' ') {
            return None;
        }
        pos += 1;
        // 切出可选时区后缀（+ 或 -）
        let time_and_tz = &b[pos..];
        let tz_idx = time_and_tz
            .iter()
            .position(|&ch| ch == b'+' || ch == b'-');
        let (time_bytes, tz_bytes) = match tz_idx {
            Some(i) => (&time_and_tz[..i], Some(&time_and_tz[i..])),
            None => (time_and_tz, None),
        };

        // 切出可选小数部分 (. 或 ,)
        let frac_idx = time_bytes.iter().position(|&ch| ch == b'.' || ch == b',');
        let (hms_bytes, frac_bytes) = match frac_idx {
            Some(i) => (&time_bytes[..i], Some(&time_bytes[i + 1..])),
            None => (time_bytes, None),
        };

        // 解析 HH[:MM[:SS]] 或 HH[MM[SS]]
        match hms_bytes.len() {
            2 => {
                hour = parse_digits(&hms_bytes[0..2])?;
            }
            4 => {
                hour = parse_digits(&hms_bytes[0..2])?;
                minute = parse_digits(&hms_bytes[2..4])?;
            }
            5 if hms_bytes[2] == b':' => {
                hour = parse_digits(&hms_bytes[0..2])?;
                minute = parse_digits(&hms_bytes[3..5])?;
            }
            6 => {
                hour = parse_digits(&hms_bytes[0..2])?;
                minute = parse_digits(&hms_bytes[2..4])?;
                second = parse_digits(&hms_bytes[4..6])?;
            }
            8 if hms_bytes[2] == b':' && hms_bytes[5] == b':' => {
                hour = parse_digits(&hms_bytes[0..2])?;
                minute = parse_digits(&hms_bytes[3..5])?;
                second = parse_digits(&hms_bytes[6..8])?;
            }
            _ => return None,
        }
        if hour > 23 || minute > 59 || second > 59 {
            return None;
        }

        if let Some(fb) = frac_bytes {
            if fb.is_empty() || !fb.iter().all(|c| c.is_ascii_digit()) {
                return None;
            }
            // CPython 3.12：截取/补零到 6 位微秒（与 123456789 -> 123456 实测一致）
            let mut val: u32 = 0;
            for i in 0..6 {
                let d = if i < fb.len() { (fb[i] - b'0') as u32 } else { 0 };
                val = val * 10 + d;
            }
            micro = val;
        }

        if let Some(tzb) = tz_bytes {
            let sign: i64 = if tzb[0] == b'+' { 1 } else { -1 };
            let rest = &tzb[1..];
            let (tzh, tzm, tzs) = match rest.len() {
                2 => (parse_digits(&rest[0..2])?, 0u32, 0u32),
                4 => (parse_digits(&rest[0..2])?, parse_digits(&rest[2..4])?, 0u32),
                5 if rest[2] == b':' => {
                    (parse_digits(&rest[0..2])?, parse_digits(&rest[3..5])?, 0u32)
                }
                6 => (
                    parse_digits(&rest[0..2])?,
                    parse_digits(&rest[2..4])?,
                    parse_digits(&rest[4..6])?,
                ),
                8 if rest[2] == b':' && rest[5] == b':' => (
                    parse_digits(&rest[0..2])?,
                    parse_digits(&rest[3..5])?,
                    parse_digits(&rest[6..8])?,
                ),
                _ => return None,
            };
            if tzh > 23 || tzm > 59 || tzs > 59 {
                return None;
            }
            tz_offset_secs = sign * ((tzh as i64) * 3600 + (tzm as i64) * 60 + (tzs as i64));
        }
    }

    let days = days_from_civil(year, month, day);
    let secs = days
        .checked_mul(86_400)?
        .checked_add((hour as i64) * 3600 + (minute as i64) * 60 + (second as i64))?
        .checked_sub(tz_offset_secs)?;
    Some(secs as f64 + (micro as f64) / 1_000_000.0)
}

/// 对齐 silent_turn_nudge.py `_parse_ts`
pub fn parse_ts(val: Option<&Value>) -> Option<f64> {
    let v = val?;
    match v {
        Value::Number(n) => {
            let mut num = n.as_f64()?;
            if !num.is_finite() {
                return None;
            }
            if num > 1e12 {
                num /= 1000.0;
            }
            if num > 0.0 {
                Some(num)
            } else {
                None
            }
        }
        Value::String(s) => parse_iso_timestamp(s),
        _ => None,
    }
}

/// 对齐 silent_turn_nudge.py `_read_tail_records`
fn read_tail_records(t_path: &Path) -> Result<Vec<Map<String, Value>>, Abort> {
    let mut f = open_rb_nofollow(t_path).map_err(|_| Abort)?;
    let id = file_identity(&f).map_err(|_| Abort)?;
    let size = id.size;
    if size == 0 {
        return Ok(Vec::new());
    }
    let truncated = size > TAIL_BYTES;
    if truncated {
        f.seek(SeekFrom::Start(size - TAIL_BYTES))
            .map_err(|_| Abort)?;
    }
    let to_read = if truncated { TAIL_BYTES } else { size } as usize;
    let mut raw = vec![0u8; to_read];
    let mut got = 0usize;
    while got < to_read {
        let n = f.read(&mut raw[got..]).map_err(|_| Abort)?;
        if n == 0 {
            break;
        }
        got += n;
    }
    raw.truncate(got);

    let slice = if truncated {
        let Some(nl) = raw.iter().position(|&b| b == b'\n') else {
            return Ok(Vec::new());
        };
        &raw[nl + 1..]
    } else {
        &raw[..]
    };

    let mut records = Vec::new();
    for line in py_bytes_splitlines(slice) {
        if py_bytes_is_blank(line) {
            continue;
        }
        let line_str = String::from_utf8_lossy(line);
        if let Ok(Value::Object(obj)) = parse_json_py(&line_str) {
            records.push(obj);
        }
    }
    Ok(records)
}

fn load_state(path: &Path) -> Map<String, Value> {
    if !is_reg_nosym(path) {
        return Map::new();
    }
    let Ok(mut f) = open_rb_nofollow(path) else {
        return Map::new();
    };
    let mut raw = Vec::new();
    if f.read_to_end(&mut raw).is_err() {
        return Map::new();
    }
    let s = String::from_utf8_lossy(&raw);
    match parse_json_py(&s) {
        Ok(Value::Object(map)) => map,
        _ => Map::new(),
    }
}

fn first_truthy<'a>(rec: &'a Map<String, Value>, keys: &[&str]) -> Option<&'a Value> {
    for k in keys {
        if let Some(v) = rec.get(*k) {
            if py_truthy(v) {
                return Some(v);
            }
        }
    }
    None
}

struct SilenceEval {
    silent_turns: i64,
    silent_seconds: f64,
    already_nudged: bool,
    anchor: String,
}

fn now_unix_f64() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

/// 对齐 silent_turn_nudge.py `_evaluate_silence`
fn evaluate_silence(records: &[Map<String, Value>], now_ts: f64) -> SilenceEval {
    let mut silent_turns: i64 = 0;
    let mut already_nudged = false;
    let mut earliest_silent_ts: Option<f64> = None;
    let mut latest_any_ts: Option<f64> = None;
    let mut boundary_step = "start".to_string();
    let mut first_silent_step: Option<String> = None;

    for idx in (0..records.len()).rev() {
        let rec = &records[idx];
        let rtype = first_truthy(rec, &["type"])
            .map(py_str)
            .unwrap_or_default()
            .to_uppercase();
        let role = first_truthy(rec, &["role"])
            .map(py_str)
            .unwrap_or_default()
            .to_lowercase();

        let ts_val = first_truthy(rec, &["completed_at", "created_at", "timestamp"]);
        if let Some(ts) = parse_ts(ts_val) {
            latest_any_ts = Some(match latest_any_ts {
                Some(prev) => prev.max(ts),
                None => ts,
            });
        }

        if matches!(rtype.as_str(), "USER_INPUT" | "CHECKPOINT") || role == "user" {
            boundary_step = match strict_int(rec.get("step_index")) {
                Some(si) => si.to_string(),
                None => format!("idx:{}", idx),
            };
            break;
        }

        if rtype == "SYSTEM_MESSAGE" || role == "system" {
            let mut sys_txt = extract_visible_text(rec.get("content"));
            if sys_txt.is_empty() {
                sys_txt = extract_visible_text(rec.get("systemMessage"));
            }
            if sys_txt.contains(NUDGE_MARKER) || sys_txt.contains(NUDGE_ALT_MARKER) {
                already_nudged = true;
            }
            continue;
        }

        if matches!(
            rtype.as_str(),
            "PLANNER_RESPONSE" | "ASSISTANT" | "MODEL_RESPONSE"
        ) || matches!(role.as_str(), "assistant" | "model")
        {
            let status = first_truthy(rec, &["status"])
                .map(py_str)
                .unwrap_or_default()
                .to_uppercase();
            if matches!(status.as_str(), "ERROR" | "CANCELED" | "CANCELLED") {
                continue;
            }
            let mut visible = extract_visible_text(rec.get("content"));
            if visible.is_empty() {
                visible = extract_visible_text(rec.get("text"));
            }
            if !visible.is_empty() {
                boundary_step = match strict_int(rec.get("step_index")) {
                    Some(si) => si.to_string(),
                    None => format!("idx:{}", idx),
                };
                break;
            }
            if has_tool_calls(rec) {
                silent_turns += 1;
                first_silent_step = Some(match strict_int(rec.get("step_index")) {
                    Some(si) => si.to_string(),
                    None => format!("idx:{}", idx),
                });
                let rec_ts_val = first_truthy(rec, &["created_at", "timestamp"]);
                if let Some(rec_ts) = parse_ts(rec_ts_val) {
                    earliest_silent_ts = Some(match earliest_silent_ts {
                        Some(prev) => prev.min(rec_ts),
                        None => rec_ts,
                    });
                    latest_any_ts = Some(match latest_any_ts {
                        Some(prev) => prev.max(rec_ts),
                        None => rec_ts,
                    });
                }
            }
        }
    }

    let mut silent_seconds = 0.0;
    if let Some(earliest) = earliest_silent_ts {
        let ref_ts = latest_any_ts.unwrap_or(earliest);
        let wall_delta = now_ts - ref_ts;
        if (0.0..=600.0).contains(&wall_delta) {
            silent_seconds = (now_ts - earliest).max(0.0);
        } else {
            silent_seconds = (ref_ts - earliest).max(0.0);
        }
    }

    let first_str = first_silent_step.unwrap_or_else(|| "None".to_string());
    let anchor = format!("{}:{}", boundary_step, first_str);
    SilenceEval {
        silent_turns,
        silent_seconds,
        already_nudged,
        anchor,
    }
}

fn run_inner() -> Result<(), Abort> {
    let Some(payload) = read_stdin_payload() else {
        emit_hook_empty_once();
        return Ok(());
    };
    let Some((t_path, _)) = resolve_transcript(&payload) else {
        emit_hook_empty_once();
        return Ok(());
    };

    let records = read_tail_records(&t_path)?;
    if records.is_empty() {
        emit_hook_empty_once();
        return Ok(());
    }

    let now_ts = now_unix_f64();
    let info = evaluate_silence(&records, now_ts);
    let turn_threshold = env_int("AG_NUDGE_TURN_THRESHOLD", 5, 1, 200);
    let sec_threshold = env_int("AG_NUDGE_SECONDS_THRESHOLD", 60, 1, 86_400) as f64;

    if info.already_nudged || info.silent_turns < 1 {
        emit_hook_empty_once();
        return Ok(());
    }
    if info.silent_turns < turn_threshold && info.silent_seconds < sec_threshold {
        emit_hook_empty_once();
        return Ok(());
    }

    let Some(parent) = t_path.parent() else {
        emit_hook_empty_once();
        return Ok(());
    };
    let state_path = parent.join("anti_silence_nudge_state.json");
    let state = load_state(&state_path);
    if matches!(state.get("last_nudged_anchor"), Some(Value::String(s)) if s == &info.anchor) {
        emit_hook_empty_once();
        return Ok(());
    }

    let mut next_state = Map::new();
    next_state.insert(
        "last_nudged_anchor".to_string(),
        Value::String(info.anchor.clone()),
    );
    next_state.insert("silent_turns".to_string(), json!(info.silent_turns));
    next_state.insert("nudged_at".to_string(), json!(now_unix_f64() as i64));
    let raw_state = to_py_pretty_json(&Value::Object(next_state));
    let _ = save_state_atomic(
        &state_path,
        "anti_silence_nudge_state",
        raw_state.as_bytes(),
    );

    emit_hook_once(&json!({
        "injectSteps": [{
            "systemMessage": {
                "systemMessage": NUDGE_MESSAGE
            }
        }]
    }));
    Ok(())
}

pub fn run_silent_nudge() {
    if run_inner().is_err() {
        emit_hook_empty_once();
    }
}

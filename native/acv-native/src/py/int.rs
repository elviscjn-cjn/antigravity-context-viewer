use crate::py::strs::py_strip;

/// 对齐 Python `int(s.strip())` 的常见整数解析（支持可选 +/- 与数字间单下划线）
pub fn py_int_parse(raw: &str) -> Option<i64> {
    let s = py_strip(raw);
    if s.is_empty() {
        return None;
    }
    let bytes = s.as_bytes();
    let mut idx = 0;
    let mut neg = false;
    if bytes[idx] == b'+' {
        idx += 1;
    } else if bytes[idx] == b'-' {
        neg = true;
        idx += 1;
    }
    if idx >= bytes.len() {
        return None;
    }
    let body = &bytes[idx..];
    if body.first() == Some(&b'_') || body.last() == Some(&b'_') {
        return None;
    }
    let mut clean = String::with_capacity(body.len() + 1);
    if neg {
        clean.push('-');
    }
    let mut prev_underscore = false;
    let mut has_digit = false;
    for &b in body {
        if b == b'_' {
            if prev_underscore {
                return None;
            }
            prev_underscore = true;
        } else if b.is_ascii_digit() {
            prev_underscore = false;
            has_digit = true;
            clean.push(b as char);
        } else {
            return None;
        }
    }
    if !has_digit {
        return None;
    }
    clean.parse::<i64>().ok()
}

/// 对齐 rehydrate_after_compact.py `_env_int` 与 silent_turn_nudge.py `_env_int`
pub fn env_int(name: &str, default: i64, lo: i64, hi: i64) -> i64 {
    match std::env::var(name) {
        Ok(raw) => match py_int_parse(&raw) {
            Some(v) => v.clamp(lo, hi),
            None => default,
        },
        Err(_) => default,
    }
}

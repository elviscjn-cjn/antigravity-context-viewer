use serde::Deserialize;
use serde_json::{Deserializer, Value};
use std::borrow::Cow;

pub const MAX_JSON_DEPTH: usize = 990;

#[inline]
fn hex_val(b: u8) -> Option<u16> {
    match b {
        b'0'..=b'9' => Some((b - b'0') as u16),
        b'a'..=b'f' => Some((b - b'a' + 10) as u16),
        b'A'..=b'F' => Some((b - b'A' + 10) as u16),
        _ => None,
    }
}

#[inline]
fn parse_u4(bytes: &[u8]) -> Option<u16> {
    if bytes.len() < 4 {
        return None;
    }
    let a = hex_val(bytes[0])?;
    let b = hex_val(bytes[1])?;
    let c = hex_val(bytes[2])?;
    let d = hex_val(bytes[3])?;
    Some((a << 12) | (b << 8) | (c << 4) | d)
}

/// 扫描 JSON 文本：
/// 1) 统计结构最大嵌套深度（大于 MAX_JSON_DEPTH 时返回 Err 模拟 Python RecursionError）；
/// 2) 将字符串字面量内的孤立代理转义 (\uD800..\uDFFF) 替换为 \uFFFD，合法代理对与 \\uXXXX 保持原样.
pub fn preprocess_json_str(raw: &str) -> Result<Cow<'_, str>, ()> {
    let bytes = raw.as_bytes();
    let mut in_string = false;
    let mut depth: usize = 0;
    let mut max_depth: usize = 0;
    let mut out: Option<Vec<u8>> = None;
    let mut last_copy = 0usize;
    let mut i = 0usize;

    while i < bytes.len() {
        let b = bytes[i];
        if !in_string {
            match b {
                b'"' => {
                    in_string = true;
                    i += 1;
                }
                b'{' | b'[' => {
                    depth += 1;
                    if depth > max_depth {
                        max_depth = depth;
                        if max_depth > MAX_JSON_DEPTH {
                            return Err(());
                        }
                    }
                    i += 1;
                }
                b'}' | b']' => {
                    depth = depth.saturating_sub(1);
                    i += 1;
                }
                _ => {
                    i += 1;
                }
            }
        } else if b == b'"' {
            in_string = false;
            i += 1;
        } else if b == b'\\' {
            if i + 1 >= bytes.len() {
                i += 1;
                continue;
            }
            if bytes[i + 1] == b'u' && i + 6 <= bytes.len() {
                if let Some(code) = parse_u4(&bytes[i + 2..i + 6]) {
                    if (0xD800..=0xDBFF).contains(&code) {
                        // 检查后面是否紧跟合法低代理 \uDC00..\uDFFF
                        let has_low = i + 12 <= bytes.len()
                            && bytes[i + 6] == b'\\'
                            && bytes[i + 7] == b'u'
                            && parse_u4(&bytes[i + 8..i + 12])
                                .map(|lo| (0xDC00..=0xDFFF).contains(&lo))
                                .unwrap_or(false);
                        if has_low {
                            i += 12;
                        } else {
                            let buf = out.get_or_insert_with(|| Vec::with_capacity(bytes.len()));
                            buf.extend_from_slice(&bytes[last_copy..i]);
                            buf.extend_from_slice(b"\\uFFFD");
                            i += 6;
                            last_copy = i;
                        }
                        continue;
                    } else if (0xDC00..=0xDFFF).contains(&code) {
                        let buf = out.get_or_insert_with(|| Vec::with_capacity(bytes.len()));
                        buf.extend_from_slice(&bytes[last_copy..i]);
                        buf.extend_from_slice(b"\\uFFFD");
                        i += 6;
                        last_copy = i;
                        continue;
                    }
                }
            }
            // 普通转义（含 \\ \" \/ \n 等），消费 2 字节
            i += 2;
        } else {
            i += 1;
        }
    }

    match out {
        Some(mut buf) => {
            buf.extend_from_slice(&bytes[last_copy..]);
            String::from_utf8(buf).map(Cow::Owned).map_err(|_| ())
        }
        None => Ok(Cow::Borrowed(raw)),
    }
}

/// 兼容 Python 深度限制与孤立代理清洗的 JSON 解析入口
pub fn parse_json_py(raw: &str) -> Result<Value, ()> {
    let cleaned = preprocess_json_str(raw)?;
    let mut de = Deserializer::from_str(&cleaned);
    de.disable_recursion_limit();
    let val = Value::deserialize(&mut de).map_err(|_| ())?;
    de.end().map_err(|_| ())?;
    Ok(val)
}

/// 对齐 Python `_strict_int`: JSON 整数（排除 bool 与浮点）
#[inline]
pub fn strict_int(v: Option<&Value>) -> Option<i64> {
    match v {
        Some(Value::Number(n)) => {
            if let Some(i) = n.as_i64() {
                Some(i)
            } else {
                n.as_u64().and_then(|u| i64::try_from(u).ok())
            }
        }
        _ => None,
    }
}

#[allow(dead_code)]
#[inline]
pub fn is_strict_int(v: Option<&Value>) -> bool {
    strict_int(v).is_some()
}

/// 对齐 Python 真值判定 (bool(v))
pub fn py_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i != 0
            } else if let Some(u) = n.as_u64() {
                u != 0
            } else if let Some(f) = n.as_f64() {
                f != 0.0
            } else {
                false
            }
        }
        Value::String(s) => !s.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(m) => !m.is_empty(),
    }
}

/// 对齐 Python `v in (None, False, "")`（注意 0 == False 且 0.0 == False）
pub fn py_is_no_error(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => true,
        Some(Value::Bool(false)) => true,
        Some(Value::String(s)) => s.is_empty(),
        Some(Value::Number(n)) => {
            if let Some(i) = n.as_i64() {
                i == 0
            } else if let Some(u) = n.as_u64() {
                u == 0
            } else if let Some(f) = n.as_f64() {
                f == 0.0
            } else {
                false
            }
        }
        _ => false,
    }
}

fn py_repr_str(s: &str) -> String {
    let use_double = s.contains('\'') && !s.contains('"');
    let q = if use_double { '"' } else { '\'' };
    let mut out = String::with_capacity(s.len() + 2);
    out.push(q);
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c == q => {
                out.push('\\');
                out.push(q);
            }
            c if (c as u32) < 0x20 || c as u32 == 0x7f => {
                out.push_str(&format!("\\x{:02x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push(q);
    out
}

fn py_float_str(f: f64) -> String {
    if f.is_nan() {
        return "nan".to_string();
    }
    if f.is_infinite() {
        return if f.is_sign_negative() {
            "-inf".to_string()
        } else {
            "inf".to_string()
        };
    }
    if f == 0.0 {
        return if f.is_sign_negative() {
            "-0.0".to_string()
        } else {
            "0.0".to_string()
        };
    }
    let abs = f.abs();
    if abs >= 1e16 || abs < 1e-4 {
        let s = format!("{:e}", f);
        if let Some((mant, exp)) = s.split_once('e') {
            if let Ok(e_num) = exp.parse::<i32>() {
                let sign = if e_num >= 0 { '+' } else { '-' };
                let e_abs = e_num.abs();
                return format!("{}e{}{:02}", mant, sign, e_abs);
            }
        }
        return s;
    }
    let s = f.to_string();
    if !s.contains('.') && !s.contains('e') && !s.contains('E') {
        format!("{}.0", s)
    } else {
        s
    }
}

fn py_repr_value(v: &Value) -> String {
    match v {
        Value::Null => "None".to_string(),
        Value::Bool(true) => "True".to_string(),
        Value::Bool(false) => "False".to_string(),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                i.to_string()
            } else if let Some(u) = n.as_u64() {
                u.to_string()
            } else if let Some(f) = n.as_f64() {
                py_float_str(f)
            } else {
                n.to_string()
            }
        }
        Value::String(s) => py_repr_str(s),
        Value::Array(arr) => {
            let parts: Vec<String> = arr.iter().map(py_repr_value).collect();
            format!("[{}]", parts.join(", "))
        }
        Value::Object(map) => {
            let parts: Vec<String> = map
                .iter()
                .map(|(k, val)| format!("{}: {}", py_repr_str(k), py_repr_value(val)))
                .collect();
            format!("{{{}}}", parts.join(", "))
        }
    }
}

/// 对齐 Python `str(x)`
pub fn py_str(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => py_repr_value(other),
    }
}

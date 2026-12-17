use serde::Serialize;
use serde_json::ser::{Formatter, PrettyFormatter, Serializer};
use serde_json::Value;
use std::io::{self, Write};
use std::sync::atomic::{AtomicBool, Ordering};

pub static EMITTED: AtomicBool = AtomicBool::new(false);

/// 匹配 Python `json.dumps(obj, ensure_ascii=False)` 的紧凑格式器
/// 键值分隔符为 `": "`，元素分隔符为 `", "`，非 ASCII 原样输出
pub struct PyCompactFormatter {
    ensure_ascii: bool,
}

impl PyCompactFormatter {
    pub fn new(ensure_ascii: bool) -> Self {
        Self { ensure_ascii }
    }
}

fn write_py_escaped_str<W: ?Sized + Write>(
    writer: &mut W,
    value: &str,
    ensure_ascii: bool,
) -> io::Result<()> {
    for ch in value.chars() {
        match ch {
            '"' => writer.write_all(b"\\\"")?,
            '\\' => writer.write_all(b"\\\\")?,
            '\x08' => writer.write_all(b"\\b")?,
            '\x0c' => writer.write_all(b"\\f")?,
            '\n' => writer.write_all(b"\\n")?,
            '\r' => writer.write_all(b"\\r")?,
            '\t' => writer.write_all(b"\\t")?,
            c if (c as u32) < 0x20 => {
                write!(writer, "\\u{:04x}", c as u32)?;
            }
            c if ensure_ascii && (c as u32) >= 0x80 => {
                let code = c as u32;
                if code <= 0xFFFF {
                    write!(writer, "\\u{:04x}", code)?;
                } else {
                    let adj = code - 0x10000;
                    let hi = 0xD800 + (adj >> 10);
                    let lo = 0xDC00 + (adj & 0x3FF);
                    write!(writer, "\\u{:04x}\\u{:04x}", hi, lo)?;
                }
            }
            c => {
                let mut buf = [0u8; 4];
                writer.write_all(c.encode_utf8(&mut buf).as_bytes())?;
            }
        }
    }
    Ok(())
}

impl Formatter for PyCompactFormatter {
    fn begin_array_value<W: ?Sized + Write>(
        &mut self,
        writer: &mut W,
        first: bool,
    ) -> io::Result<()> {
        if first {
            Ok(())
        } else {
            writer.write_all(b", ")
        }
    }

    fn begin_object_key<W: ?Sized + Write>(
        &mut self,
        writer: &mut W,
        first: bool,
    ) -> io::Result<()> {
        if first {
            Ok(())
        } else {
            writer.write_all(b", ")
        }
    }

    fn begin_object_value<W: ?Sized + Write>(&mut self, writer: &mut W) -> io::Result<()> {
        writer.write_all(b": ")
    }

    fn write_string_fragment<W: ?Sized + Write>(
        &mut self,
        writer: &mut W,
        fragment: &str,
    ) -> io::Result<()> {
        write_py_escaped_str(writer, fragment, self.ensure_ascii)
    }

    fn write_char_escape<W: ?Sized + Write>(
        &mut self,
        writer: &mut W,
        char_escape: serde_json::ser::CharEscape,
    ) -> io::Result<()> {
        use serde_json::ser::CharEscape::*;
        match char_escape {
            Quote => writer.write_all(b"\\\""),
            ReverseSolidus => writer.write_all(b"\\\\"),
            Solidus => writer.write_all(b"/"),
            Backspace => writer.write_all(b"\\b"),
            FormFeed => writer.write_all(b"\\f"),
            LineFeed => writer.write_all(b"\\n"),
            CarriageReturn => writer.write_all(b"\\r"),
            Tab => writer.write_all(b"\\t"),
            AsciiControl(byte) => write!(writer, "\\u{:04x}", byte),
        }
    }
}

/// 标准紧凑格式 (serde_json 默认 `:` `,` 无空格)，用于 version --json
pub fn to_compact_json(val: &Value) -> String {
    serde_json::to_string(val).unwrap_or_else(|_| "{}".to_string())
}

/// Python `json.dumps(val, ensure_ascii=False)` 兼容格式
pub fn to_py_json(val: &Value) -> String {
    let mut buf = Vec::new();
    let mut ser = Serializer::with_formatter(&mut buf, PyCompactFormatter::new(false));
    if val.serialize(&mut ser).is_err() {
        return "{}".to_string();
    }
    String::from_utf8(buf).unwrap_or_else(|_| "{}".to_string())
}

/// Python `json.dumps(val, ensure_ascii=True)` 兼容格式 (用于 attachment-scan)
pub fn to_py_json_ascii(val: &Value) -> String {
    let mut buf = Vec::new();
    let mut ser = Serializer::with_formatter(&mut buf, PyCompactFormatter::new(true));
    if val.serialize(&mut ser).is_err() {
        return "{}".to_string();
    }
    String::from_utf8(buf).unwrap_or_else(|_| "{}".to_string())
}

/// Python `json.dumps(val, ensure_ascii=False, indent=2) + "\n"` 兼容格式
pub fn to_py_pretty_json(val: &Value) -> String {
    let mut buf = Vec::new();
    let mut ser = Serializer::with_formatter(&mut buf, PrettyFormatter::with_indent(b"  "));
    if val.serialize(&mut ser).is_err() {
        return "{}\n".to_string();
    }
    buf.push(b'\n');
    String::from_utf8(buf).unwrap_or_else(|_| "{}\n".to_string())
}

/// Hook 专用单次 stdout 输出器：保证整个进程生命周期最多写一行 JSON
pub fn emit_hook_once(val: &Value) {
    if EMITTED
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    let line = to_py_json(val);
    let mut out = io::stdout().lock();
    let _ = out.write_all(line.as_bytes());
    let _ = out.write_all(b"\n");
    let _ = out.flush();
}

pub fn emit_hook_empty_once() {
    if EMITTED
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    let mut out = io::stdout().lock();
    let _ = out.write_all(b"{}\n");
    let _ = out.flush();
}

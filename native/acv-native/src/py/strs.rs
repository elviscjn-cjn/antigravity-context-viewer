/// 对齐 Python `str.isspace()`：在 Rust `char::is_whitespace()` 基础上补齐 U+001C..=U+001F
#[inline]
pub fn py_isspace(c: char) -> bool {
    c.is_whitespace() || matches!(c, '\x1c' | '\x1d' | '\x1e' | '\x1f')
}

#[inline]
pub fn py_strip(s: &str) -> &str {
    s.trim_matches(py_isspace)
}

#[inline]
pub fn py_lstrip(s: &str) -> &str {
    s.trim_start_matches(py_isspace)
}

#[allow(dead_code)]
#[inline]
pub fn py_rstrip(s: &str) -> &str {
    s.trim_end_matches(py_isspace)
}

/// 对齐 Python `str.splitlines()` (keepends=False)
/// 识别分隔符: \n, \r, \r\n, \x0b(\v), \x0c(\f), \x1c, \x1d, \x1e, \x85, \u2028, \u2029
pub fn py_splitlines(s: &str) -> Vec<&str> {
    let mut lines = Vec::new();
    let mut start = 0;
    let mut iter = s.char_indices().peekable();
    while let Some((idx, ch)) = iter.next() {
        let is_break = matches!(
            ch,
            '\n' | '\r'
                | '\x0b'
                | '\x0c'
                | '\x1c'
                | '\x1d'
                | '\x1e'
                | '\u{0085}'
                | '\u{2028}'
                | '\u{2029}'
        );
        if is_break {
            lines.push(&s[start..idx]);
            let mut next_start = idx + ch.len_utf8();
            if ch == '\r' {
                if let Some(&(_, '\n')) = iter.peek() {
                    iter.next();
                    next_start += 1;
                }
            }
            start = next_start;
        }
    }
    if start < s.len() {
        lines.push(&s[start..]);
    }
    lines
}

/// 对齐 Python `bytes.splitlines()` (keepends=False)：只识别 \n, \r, \r\n
pub fn py_bytes_splitlines(raw: &[u8]) -> Vec<&[u8]> {
    let mut lines = Vec::new();
    let mut start = 0;
    let mut i = 0;
    while i < raw.len() {
        match raw[i] {
            b'\n' => {
                lines.push(&raw[start..i]);
                i += 1;
                start = i;
            }
            b'\r' => {
                lines.push(&raw[start..i]);
                if i + 1 < raw.len() && raw[i + 1] == b'\n' {
                    i += 2;
                } else {
                    i += 1;
                }
                start = i;
            }
            _ => i += 1,
        }
    }
    if start < raw.len() {
        lines.push(&raw[start..]);
    }
    lines
}

/// 对齐 Python `not line.strip()` (bytes)：只剥 ASCII 空白 \t \n \x0b \x0c \r ' '
#[inline]
pub fn py_bytes_is_blank(line: &[u8]) -> bool {
    line.iter()
        .all(|&b| matches!(b, b' ' | b'\t' | b'\n' | b'\r' | 0x0b | 0x0c))
}

/// 按码点取子串 [start_cp..end_cp]
pub fn py_char_slice(s: &str, start_cp: usize, end_cp: usize) -> &str {
    if start_cp >= end_cp {
        return "";
    }
    let mut start_byte = s.len();
    let mut end_byte = s.len();
    let mut count = 0;
    for (idx, _) in s.char_indices() {
        if count == start_cp {
            start_byte = idx;
        }
        if count == end_cp {
            end_byte = idx;
            break;
        }
        count += 1;
    }
    if count < start_cp {
        return "";
    }
    &s[start_byte..end_byte]
}

/// 按码点取前 n 个字符
pub fn py_prefix_chars(s: &str, max_chars: usize) -> &str {
    py_char_slice(s, 0, max_chars)
}

/// 对齐 rehydrate_after_compact.py `_u8len`
#[inline]
pub fn u8len(s: &str) -> usize {
    s.len()
}

/// 对齐 rehydrate_after_compact.py `_u8slice`
/// 截断到 <= limit 的最大 UTF-8 字符边界（等价于 raw[:limit].decode('utf-8', errors='ignore')）
pub fn u8slice(s: &str, limit: usize) -> &str {
    if limit == 0 {
        return "";
    }
    if s.len() <= limit {
        return s;
    }
    let mut end = limit;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

/// 对齐 Python `PurePath.suffix`（例如 `.env` -> `""`，`foo.` -> `""`，`a.tar.gz` -> `".gz"`）
pub fn py_purepath_suffix(filename: &str) -> &str {
    let trimmed = filename.trim_start_matches('.');
    if trimmed.is_empty() {
        return "";
    }
    let lead = filename.len() - trimmed.len();
    match trimmed.rfind('.') {
        Some(pos) if pos + 1 < trimmed.len() => &filename[lead + pos..],
        _ => "",
    }
}

/// 对齐 Python `PurePath.stem`
pub fn py_purepath_stem(filename: &str) -> &str {
    let suffix = py_purepath_suffix(filename);
    if suffix.is_empty() {
        filename
    } else {
        &filename[..filename.len() - suffix.len()]
    }
}

/// 对齐 Python `os.path.splitext`（注意 `file.` 返回 `("file", ".")`，`.bashrc` 返回 `(".bashrc", "")`）
pub fn py_splitext(path_str: &str) -> (&str, &str) {
    let sep_pos = path_str.rfind(|c| c == '/' || c == '\\');
    let base_start = sep_pos.map(|i| i + 1).unwrap_or(0);
    let base = &path_str[base_start..];
    let lead_dots = base.bytes().take_while(|&b| b == b'.').count();
    if lead_dots == base.len() {
        return (path_str, "");
    }
    match base[lead_dots..].rfind('.') {
        Some(rel_dot) => {
            let abs_dot = base_start + lead_dots + rel_dot;
            (&path_str[..abs_dot], &path_str[abs_dot..])
        }
        None => (path_str, ""),
    }
}

use encoding_rs::GB18030;

fn try_decode_utf16_py(raw: &[u8]) -> Option<String> {
    if raw.len() % 2 != 0 {
        return None;
    }
    let (is_be, slice) = if raw.len() >= 2 && raw[0] == 0xFF && raw[1] == 0xFE {
        (false, &raw[2..])
    } else if raw.len() >= 2 && raw[0] == 0xFE && raw[1] == 0xFF {
        (true, &raw[2..])
    } else {
        // 对齐 CPython `raw.decode('utf-16')`: 无 BOM 按主机端序（x86/arm64 为 LE）
        (cfg!(target_endian = "big"), raw)
    };
    let mut units = Vec::with_capacity(slice.len() / 2);
    for chunk in slice.chunks_exact(2) {
        let u = if is_be {
            u16::from_be_bytes([chunk[0], chunk[1]])
        } else {
            u16::from_le_bytes([chunk[0], chunk[1]])
        };
        units.push(u);
    }
    String::from_utf16(&units).ok()
}

/// 对齐 attachment_scan.py 文本解码链:
/// utf-8-sig -> utf-16 -> gb18030 (-> gbk/utf-8 同构跳过) -> latin1
pub fn decode_text_bytes(raw: &[u8]) -> String {
    // 1. utf-8-sig
    let utf8_slice = raw.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(raw);
    if let Ok(s) = std::str::from_utf8(utf8_slice) {
        return s.to_string();
    }
    // 2. utf-16 (含 BOM 与无 BOM 行为均对齐 CPython)
    if let Some(s) = try_decode_utf16_py(raw) {
        return s;
    }
    // 3. gb18030 (无替换严格模式)
    if let Some(cow) = GB18030.decode_without_bom_handling_and_without_replacement(raw) {
        return cow.into_owned();
    }
    // 4. latin1 兜底
    raw.iter().map(|&b| b as char).collect()
}

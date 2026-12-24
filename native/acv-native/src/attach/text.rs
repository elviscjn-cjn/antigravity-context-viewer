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

pub fn decode_text_bytes(raw: &[u8]) -> String {
    let utf8_slice = raw.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(raw);
    if let Ok(s) = std::str::from_utf8(utf8_slice) {
        return s.to_string();
    }
    if let Some(s) = try_decode_utf16_py(raw) {
        return s;
    }
    if let Some(cow) = GB18030.decode_without_bom_handling_and_without_replacement(raw) {
        return cow.into_owned();
    }
    raw.iter().map(|&b| b as char).collect()
}

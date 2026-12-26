use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
#[cfg(test)]
use std::path::Path;

#[cfg(test)]
use crate::fsguard::open_rb_nofollow;

const MAX_JPEG_SCAN_BYTES: u64 = 16 * 1024 * 1024;

fn read_exact_at(f: &mut File, offset: u64, buf: &mut [u8]) -> bool {
    if f.seek(SeekFrom::Start(offset)).is_err() {
        return false;
    }
    let mut got = 0;
    while got < buf.len() {
        match f.read(&mut buf[got..]) {
            Ok(0) => return false,
            Ok(n) => got += n,
            Err(_) => return false,
        }
    }
    true
}

fn parse_png(head: &[u8]) -> Option<(u32, u32)> {
    if head.len() >= 24 && &head[0..8] == b"\x89PNG\r\n\x1a\n" && &head[12..16] == b"IHDR" {
        let w = u32::from_be_bytes([head[16], head[17], head[18], head[19]]);
        let h = u32::from_be_bytes([head[20], head[21], head[22], head[23]]);
        if w > 0 && h > 0 {
            return Some((w, h));
        }
    }
    None
}

fn parse_gif(head: &[u8]) -> Option<(u32, u32)> {
    if head.len() >= 10 && (&head[0..6] == b"GIF87a" || &head[0..6] == b"GIF89a") {
        let w = u16::from_le_bytes([head[6], head[7]]) as u32;
        let h = u16::from_le_bytes([head[8], head[9]]) as u32;
        if w > 0 && h > 0 {
            return Some((w, h));
        }
    }
    None
}

fn parse_bmp(head: &[u8]) -> Option<(u32, u32)> {
    if head.len() >= 22 && &head[0..2] == b"BM" {
        let dib_len = u32::from_le_bytes([head[14], head[15], head[16], head[17]]);
        if dib_len == 12 {
            let w = u16::from_le_bytes([head[18], head[19]]) as u32;
            let h = u16::from_le_bytes([head[20], head[21]]) as u32;
            if w > 0 && h > 0 {
                return Some((w, h));
            }
        } else if head.len() >= 26 {
            let w = i32::from_le_bytes([head[18], head[19], head[20], head[21]]).unsigned_abs();
            let h = i32::from_le_bytes([head[22], head[23], head[24], head[25]]).unsigned_abs();
            if w > 0 && h > 0 {
                return Some((w, h));
            }
        }
    }
    None
}

fn parse_webp(head: &[u8]) -> Option<(u32, u32)> {
    if head.len() >= 16 && &head[0..4] == b"RIFF" && &head[8..12] == b"WEBP" {
        let chunk = &head[12..16];
        if chunk == b"VP8 " && head.len() >= 30 {
            if (head[20] & 0x01) == 0 && head[23] == 0x9D && head[24] == 0x01 && head[25] == 0x2A {
                let w = (u16::from_le_bytes([head[26], head[27]]) & 0x3FFF) as u32;
                let h = (u16::from_le_bytes([head[28], head[29]]) & 0x3FFF) as u32;
                if w > 0 && h > 0 {
                    return Some((w, h));
                }
            }
        } else if chunk == b"VP8L" && head.len() >= 25 && head[20] == 0x2F {
            let packed = u32::from_le_bytes([head[21], head[22], head[23], head[24]]);
            let w = (packed & 0x3FFF) + 1;
            let h = ((packed >> 14) & 0x3FFF) + 1;
            if w > 0 && h > 0 {
                return Some((w, h));
            }
        } else if chunk == b"VP8X" && head.len() >= 30 {
            let w = (head[24] as u32) | ((head[25] as u32) << 8) | ((head[26] as u32) << 16);
            let h = (head[27] as u32) | ((head[28] as u32) << 8) | ((head[29] as u32) << 16);
            if w + 1 > 0 && h + 1 > 0 {
                return Some((w + 1, h + 1));
            }
        }
    }
    None
}

fn parse_jpeg(f: &mut File, file_len: u64) -> Option<(u32, u32)> {
    let limit = file_len.min(MAX_JPEG_SCAN_BYTES);
    let mut pos: u64 = 2;
    let mut b = [0u8; 1];

    while pos < limit {
        if !read_exact_at(f, pos, &mut b) {
            return None;
        }
        pos += 1;
        if b[0] != 0xFF {
            continue;
        }
        let marker = loop {
            if pos >= limit || !read_exact_at(f, pos, &mut b) {
                return None;
            }
            pos += 1;
            if b[0] != 0xFF {
                break b[0];
            }
        };

        if marker == 0x00 || marker == 0x01 || (0xD0..=0xD9).contains(&marker) {
            if marker == 0xD9 {
                return None;
            }
            continue;
        }

        let mut len_buf = [0u8; 2];
        if !read_exact_at(f, pos, &mut len_buf) {
            return None;
        }
        let seg_len = u16::from_be_bytes(len_buf) as u64;
        if seg_len < 2 {
            return None;
        }

        let is_sof = matches!(
            marker,
            0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF
        );
        if is_sof && seg_len >= 7 {
            let mut sof = [0u8; 7];
            if !read_exact_at(f, pos, &mut sof) {
                return None;
            }
            let h = u16::from_be_bytes([sof[3], sof[4]]) as u32;
            let w = u16::from_be_bytes([sof[5], sof[6]]) as u32;
            if w > 0 && h > 0 {
                return Some((w, h));
            }
            return None;
        }

        pos = pos.checked_add(seg_len)?;
    }
    None
}

fn parse_tiff(f: &mut File, head: &[u8]) -> Option<(u32, u32)> {
    if head.len() < 8 {
        return None;
    }
    let le = if &head[0..2] == b"II" {
        true
    } else if &head[0..2] == b"MM" {
        false
    } else {
        return None;
    };

    let read_u16 = |b: &[u8]| -> u16 {
        if le {
            u16::from_le_bytes([b[0], b[1]])
        } else {
            u16::from_be_bytes([b[0], b[1]])
        }
    };
    let read_u32 = |b: &[u8]| -> u32 {
        if le {
            u32::from_le_bytes([b[0], b[1], b[2], b[3]])
        } else {
            u32::from_be_bytes([b[0], b[1], b[2], b[3]])
        }
    };
    let read_u64 = |b: &[u8]| -> u64 {
        if le {
            u64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]])
        } else {
            u64::from_be_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]])
        }
    };

    let magic = read_u16(&head[2..4]);
    let mut width: Option<u32> = None;
    let mut height: Option<u32> = None;

    if magic == 42 {
        let ifd_off = read_u32(&head[4..8]) as u64;
        let mut cnt_buf = [0u8; 2];
        if !read_exact_at(f, ifd_off, &mut cnt_buf) {
            return None;
        }
        let count = read_u16(&cnt_buf) as u64;
        let mut entry = [0u8; 12];
        for i in 0..count.min(4096) {
            let Some(entry_off) = i
                .checked_mul(12)
                .and_then(|delta| ifd_off.checked_add(2).and_then(|base| base.checked_add(delta)))
            else {
                break;
            };
            if !read_exact_at(f, entry_off, &mut entry) {
                break;
            }
            let tag = read_u16(&entry[0..2]);
            let typ = read_u16(&entry[2..4]);
            if tag == 256 || tag == 257 {
                let val = match typ {
                    3 => read_u16(&entry[8..10]) as u32,
                    4 => read_u32(&entry[8..12]),
                    _ => continue,
                };
                if tag == 256 {
                    width = Some(val);
                } else {
                    height = Some(val);
                }
                if width.is_some() && height.is_some() {
                    break;
                }
            }
        }
    } else if magic == 43 && head.len() >= 16 {
        let ifd_off = read_u64(&head[8..16]);
        let mut cnt_buf = [0u8; 8];
        if !read_exact_at(f, ifd_off, &mut cnt_buf) {
            return None;
        }
        let count = read_u64(&cnt_buf);
        let mut entry = [0u8; 20];
        for i in 0..count.min(4096) {
            let Some(entry_off) = i
                .checked_mul(20)
                .and_then(|delta| ifd_off.checked_add(8).and_then(|base| base.checked_add(delta)))
            else {
                break;
            };
            if !read_exact_at(f, entry_off, &mut entry) {
                break;
            }
            let tag = read_u16(&entry[0..2]);
            let typ = read_u16(&entry[2..4]);
            if tag == 256 || tag == 257 {
                let val = match typ {
                    3 => read_u16(&entry[12..14]) as u32,
                    4 => read_u32(&entry[12..16]),
                    16 => u32::try_from(read_u64(&entry[12..20])).ok()?,
                    _ => continue,
                };
                if tag == 256 {
                    width = Some(val);
                } else {
                    height = Some(val);
                }
                if width.is_some() && height.is_some() {
                    break;
                }
            }
        }
    } else {
        return None;
    }

    match (width, height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => Some((w, h)),
        _ => None,
    }
}

pub fn parse_image_dimensions_file(f: &mut File) -> Option<(u32, u32)> {
    let file_len = f.metadata().ok()?.len();
    if file_len < 8 {
        return None;
    }
    f.seek(SeekFrom::Start(0)).ok()?;
    let mut head = [0u8; 64];
    let n = f.read(&mut head).ok()?;
    let h = &head[..n];

    if let Some(d) = parse_png(h) {
        return Some(d);
    }
    if let Some(d) = parse_gif(h) {
        return Some(d);
    }
    if let Some(d) = parse_bmp(h) {
        return Some(d);
    }
    if let Some(d) = parse_webp(h) {
        return Some(d);
    }
    if h.len() >= 2 && h[0] == 0xFF && h[1] == 0xD8 {
        return parse_jpeg(f, file_len);
    }
    if h.len() >= 8 && (&h[0..2] == b"II" || &h[0..2] == b"MM") {
        return parse_tiff(f, h);
    }
    None
}

#[cfg(test)]
pub fn parse_image_dimensions(path: &Path) -> Option<(u32, u32)> {
    let mut f = open_rb_nofollow(path).ok()?;
    parse_image_dimensions_file(&mut f)
}

pub fn calc_image_tokens(w: u32, h: u32) -> (u64, u64) {
    let tok = if w <= 384 && h <= 384 {
        258u64
    } else {
        let tx = (w as f64 / 768.0).ceil() as u64;
        let ty = (h as f64 / 768.0).ceil() as u64;
        tx.saturating_mul(ty).saturating_mul(258)
    };
    let floor = if w > 384 || h > 384 { 1120 } else { 258 };
    (tok, tok.max(floor))
}

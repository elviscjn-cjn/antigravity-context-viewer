pub mod counter;
pub mod image;
pub mod pdf;
pub mod text;

use serde_json::{json, Map, Value};
use std::io::{self, Read, Write};
use std::path::Path;

use crate::attach::counter::Counter;
use crate::attach::image::{calc_image_tokens, parse_image_dimensions_file};
use crate::attach::pdf::{count_pdf_pages_file, PdfPageResult};
use crate::attach::text::decode_text_bytes;
use crate::emit::to_py_json_ascii;
use crate::fsguard::open_rb_nofollow;
use crate::py::json::parse_json_py;
use crate::py::strs::{py_prefix_chars, py_splitext};

const MAX_BYTES: u64 = 256 * 1024 * 1024;

const IMAGE_EXTS: &[&str] = &[
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tiff", ".tif",
];
const TEXT_EXTS: &[&str] = &[
    ".txt", ".csv", ".tsv", ".md", ".json", ".jsonl", ".xml", ".yaml", ".yml", ".html", ".htm",
    ".log", ".py", ".js", ".ts", ".css", ".sql", ".rtf",
];
const OFFICE_EXTS: &[&str] = &[
    ".xlsx", ".xlsm", ".xltx", ".xltm", ".xls", ".xlsb", ".docx", ".pptx",
];

fn push_unique(list: &mut Vec<String>, msg: &str) {
    if !list.iter().any(|x| x == msg) {
        list.push(msg.to_string());
    }
}

pub fn scan_item(item: &Value) -> Value {
    let key = item.get("key").cloned().unwrap_or(Value::Null);
    let mut res = Map::new();
    res.insert("key".to_string(), key);
    res.insert("status".to_string(), Value::String("parsed".to_string()));
    res.insert("unknownParts".to_string(), json!([]));
    res.insert("chars".to_string(), json!(0));
    res.insert("bytes".to_string(), json!(0));
    res.insert("low".to_string(), json!(0));
    res.insert("high".to_string(), json!(0));

    let Some(path_str) = item
        .as_object()
        .and_then(|m| m.get("path"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    else {
        res.insert("status".to_string(), Value::String("unknown".to_string()));
        res.insert("unknownParts".to_string(), json!(["附件条目缺少路径"]));
        return Value::Object(res);
    };

    let ext = py_splitext(path_str).1.to_lowercase();
    let mut counter = Counter::new();
    let mut unknown_parts: Vec<String> = Vec::new();
    let mut is_image_with_low = false;
    let mut is_pdf_partial = false;
    let mut file_bytes_opt: Option<u64> = None;

    let path = Path::new(path_str);
    let scan_res: Result<(), String> = (|| {
        let mut file = open_rb_nofollow(path).map_err(|e| e.to_string())?;
        let meta = file.metadata().map_err(|e| e.to_string())?;
        let size = meta.len();
        file_bytes_opt = Some(size);
        res.insert("fileBytes".to_string(), json!(size));
        if size > MAX_BYTES {
            return Err("附件超过 256 MiB，本地扫描未完成".to_string());
        }

        if IMAGE_EXTS.contains(&ext.as_str()) {
            if let Some((w, h)) = parse_image_dimensions_file(&mut file) {
                let (low, high) = calc_image_tokens(w, h);
                res.insert("width".to_string(), json!(w));
                res.insert("height".to_string(), json!(h));
                res.insert("chars".to_string(), json!(0));
                res.insert("dimensions".to_string(), Value::String(format!("{}×{}", w, h)));
                res.insert("low".to_string(), json!(low));
                res.insert("high".to_string(), json!(high));
            } else {
                res.insert("low".to_string(), json!(258));
                res.insert("high".to_string(), json!(1120));
                res.insert("chars".to_string(), json!(0));
                res.insert("dimensions".to_string(), Value::String("图像".to_string()));
            }
            res.insert("status".to_string(), Value::String("parsed".to_string()));
            is_image_with_low = true;
            Ok(())
        } else if TEXT_EXTS.contains(&ext.as_str()) {
            let mut raw = Vec::new();
            (&mut file)
                .take(MAX_BYTES.saturating_add(1))
                .read_to_end(&mut raw)
                .map_err(|e| e.to_string())?;
            if (raw.len() as u64) > MAX_BYTES {
                return Err("附件超过 256 MiB，本地扫描未完成".to_string());
            }
            let text = decode_text_bytes(&raw);
            counter.add(&text).map_err(|e| e.to_string())?;
            Ok(())
        } else if ext == ".pdf" {
            match count_pdf_pages_file(&mut file, MAX_BYTES) {
                PdfPageResult::Pages(pages) => {
                    res.insert("pages".to_string(), json!(pages));
                    res.insert("chars".to_string(), json!(0));
                    res.insert("bytes".to_string(), json!(size));
                    res.insert("low".to_string(), json!(pages.saturating_mul(258)));
                    res.insert("high".to_string(), json!(pages.saturating_mul(1120)));
                    push_unique(&mut unknown_parts, "原生引擎仅统计 PDF 页数，文本层未提取");
                    is_pdf_partial = true;
                    Ok(())
                }
                PdfPageResult::EncryptedUnknown => {
                    push_unique(&mut unknown_parts, "PDF 已加密，页数未知");
                    Ok(())
                }
                PdfPageResult::Unrecognized => {
                    push_unique(&mut unknown_parts, "PDF 结构无法识别，页数未知");
                    Ok(())
                }
            }
        } else if OFFICE_EXTS.contains(&ext.as_str()) {
            push_unique(&mut unknown_parts, "本地 Python 解析环境不可用");
            Ok(())
        } else {
            Err("此附件类型暂不支持内容解析，明确列为未知".to_string())
        }
    })();

    if let Err(err_msg) = scan_res {
        let clipped = py_prefix_chars(&err_msg, 180);
        push_unique(&mut unknown_parts, clipped);
    }

    let c_res = counter.result();
    if is_image_with_low {
        let b = file_bytes_opt.filter(|&v| v > 0).unwrap_or(c_res.bytes);
        res.insert("bytes".to_string(), json!(b));
    } else if !is_pdf_partial {
        res.insert("chars".to_string(), json!(c_res.chars));
        res.insert("bytes".to_string(), json!(c_res.bytes));
        res.insert("low".to_string(), json!(c_res.low));
        res.insert("high".to_string(), json!(c_res.high));
    }

    res.insert(
        "unknownParts".to_string(),
        Value::Array(unknown_parts.iter().cloned().map(Value::String).collect()),
    );

    if is_pdf_partial {
        res.insert("status".to_string(), Value::String("partial".to_string()));
    } else if !unknown_parts.is_empty() {
        let st = if counter.chars > 0 { "partial" } else { "unknown" };
        res.insert("status".to_string(), Value::String(st.to_string()));
    }

    Value::Object(res)
}

pub fn run_attachment_scan(json_lines: bool) -> i32 {
    let mut raw_bytes = Vec::new();
    if io::stdin().read_to_end(&mut raw_bytes).is_err() {
        return 64;
    }
    let raw_str = String::from_utf8_lossy(&raw_bytes);
    let stripped = raw_str.trim_start_matches('\u{feff}');
    let Ok(Value::Array(items)) = parse_json_py(stripped) else {
        return 64;
    };

    let mut out = io::stdout().lock();
    if json_lines {
        for item in &items {
            let result = scan_item(item);
            let line = to_py_json_ascii(&result);
            let _ = out.write_all(line.as_bytes());
            let _ = out.write_all(b"\n");
            let _ = out.flush();
        }
    } else {
        let results: Vec<Value> = items.iter().map(scan_item).collect();
        let line = to_py_json_ascii(&Value::Array(results));
        let _ = out.write_all(line.as_bytes());
        let _ = out.flush();
    }
    0
}

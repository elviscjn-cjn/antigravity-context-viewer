pub mod nudge;
pub mod rehydrate;

use serde_json::{Map, Value};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use crate::fsguard::{home_dir, is_link, is_reg_nosym, safe_abs_path, safe_cid};
use crate::py::json::parse_json_py;
use crate::py::strs::py_strip;

pub const HOSTS: [&str; 3] = ["antigravity-cli", "antigravity", "antigravity-ide"];

/// Python 未捕获异常的镜像信号，顶层统一输出 `{}`
#[derive(Debug, Clone, Copy)]
pub struct Abort;

/// 读取全部 stdin（UTF-8 lossy），剥离所有前导 BOM，解析为顶层 JSON 对象
pub fn read_stdin_payload() -> Option<Map<String, Value>> {
    let mut raw_bytes = Vec::new();
    if io::stdin().read_to_end(&mut raw_bytes).is_err() {
        return None;
    }
    let raw_cow = String::from_utf8_lossy(&raw_bytes);
    let stripped_bom = raw_cow.trim_start_matches('\u{feff}');
    if py_strip(stripped_bom).is_empty() {
        return None;
    }
    match parse_json_py(stripped_bom) {
        Ok(Value::Object(map)) => Some(map),
        _ => None,
    }
}

fn non_blank_str<'a>(map: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    match map.get(key) {
        Some(Value::String(s)) if !py_strip(s).is_empty() => Some(s.as_str()),
        _ => None,
    }
}

/// 对齐 `_resolve_transcript`（回水与防静默共用）
/// 返回 `(transcript_path, inferred_cid)`
pub fn resolve_transcript(payload: &Map<String, Value>) -> Option<(PathBuf, String)> {
    let raw_tp = non_blank_str(payload, "transcriptPath");
    let raw_art = non_blank_str(payload, "artifactDirectoryPath");
    let raw_cid = non_blank_str(payload, "conversationId");

    // 三个字段只要是非空白字符串就先做安全校验，任一不通过即放弃
    if let Some(tp) = raw_tp {
        if !safe_abs_path(tp) {
            return None;
        }
    }
    if let Some(art) = raw_art {
        if !safe_abs_path(art) {
            return None;
        }
    }
    if let Some(cid) = raw_cid {
        if !safe_cid(cid) {
            return None;
        }
    }

    if let Some(tp) = raw_tp {
        let p = PathBuf::from(tp);
        if p.exists() || is_link(&p) {
            if !is_reg_nosym(&p) {
                return None;
            }
            let mut cid = String::new();
            if let Some(p1) = p.parent() {
                if p1.file_name().and_then(|s| s.to_str()) == Some("logs") {
                    if let Some(p2) = p1.parent() {
                        if p2.file_name().and_then(|s| s.to_str()) == Some(".system_generated") {
                            if let Some(p3) = p2.parent() {
                                if let Some(name) = p3.file_name().and_then(|s| s.to_str()) {
                                    if safe_cid(name) {
                                        cid = name.to_string();
                                    }
                                }
                            }
                        }
                    }
                }
            }
            return Some((p, cid));
        }
    }

    if let Some(art) = raw_art {
        let art_path = Path::new(art);
        let p = art_path
            .join(".system_generated")
            .join("logs")
            .join("transcript.jsonl");
        if p.exists() || is_link(&p) {
            if !is_reg_nosym(&p) {
                return None;
            }
            let cid = art_path
                .file_name()
                .and_then(|s| s.to_str())
                .filter(|name| safe_cid(name))
                .unwrap_or("")
                .to_string();
            return Some((p, cid));
        }
    }

    if let Some(cid) = raw_cid {
        if let Some(home) = home_dir() {
            for host in HOSTS {
                let p = home
                    .join(".gemini")
                    .join(host)
                    .join("brain")
                    .join(cid)
                    .join(".system_generated")
                    .join("logs")
                    .join("transcript.jsonl");
                if p.exists() || is_link(&p) {
                    return if is_reg_nosym(&p) {
                        Some((p, cid.to_string()))
                    } else {
                        None
                    };
                }
            }
        }
    }

    None
}

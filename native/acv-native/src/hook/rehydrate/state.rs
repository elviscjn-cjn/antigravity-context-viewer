use serde_json::{Map, Value};
use std::io::Read;
use std::path::Path;

use crate::emit::to_py_pretty_json;
use crate::fsguard::{is_reg_nosym, open_rb_nofollow, save_state_atomic};
use crate::py::json::parse_json_py;

/// 对齐 rehydrate_after_compact.py `_load_state`（第 241-249 行）
pub fn load_state(path: &Path) -> (Map<String, Value>, bool) {
    if !is_reg_nosym(path) {
        return (Map::new(), false);
    }
    let Ok(mut f) = open_rb_nofollow(path) else {
        return (Map::new(), false);
    };
    let mut raw = Vec::new();
    if f.read_to_end(&mut raw).is_err() {
        return (Map::new(), false);
    }
    let s = String::from_utf8_lossy(&raw);
    match parse_json_py(&s) {
        Ok(Value::Object(map)) => (map, true),
        Ok(_) => (Map::new(), true),
        Err(_) => (Map::new(), false),
    }
}

/// 对齐 rehydrate_after_compact.py `_save_state`（第 252-275 行）
pub fn save_state(path: &Path, state: &Map<String, Value>) -> bool {
    let raw = to_py_pretty_json(&Value::Object(state.clone()));
    save_state_atomic(path, "rehydrate_state", raw.as_bytes())
}

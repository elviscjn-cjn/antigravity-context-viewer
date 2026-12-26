pub mod ancestors;
pub mod files;
pub mod redact;
pub mod render;
pub mod scan;
pub mod state;
pub mod stream;

use serde_json::{json, Map, Value};
use std::time::{Duration, Instant};

use crate::emit::{emit_hook_empty_once, emit_hook_once};
use crate::fsguard::{is_link, is_reg_nosym, safe_cid};
use crate::hook::rehydrate::ancestors::walk_ancestors;
use crate::hook::rehydrate::render::build_message;
use crate::hook::rehydrate::scan::scan_transcript;
use crate::hook::rehydrate::state::{load_state, save_state};
use crate::hook::rehydrate::stream::{stream_full, Segment};
use crate::hook::{read_stdin_payload, resolve_transcript, Abort};
use crate::py::int::env_int;
use crate::py::json::{py_str, py_truthy, strict_int};
use crate::py::strs::py_strip;

fn clear_waits(sb: &mut Map<String, Value>, tok: &str) {
    sb.shift_remove("pending_cp_token");
    if let Some(Value::Object(mw)) = sb.get_mut("missing_waits") {
        mw.shift_remove(tok);
    }
    if let Some(Value::Object(pw)) = sb.get_mut("parent_waits") {
        let prefix = format!("{}:", tok);
        let keys: Vec<String> = pw
            .keys()
            .filter(|k| k.starts_with(&prefix))
            .cloned()
            .collect();
        for k in keys {
            pw.shift_remove(&k);
        }
    }
}

fn keep_last_16_map(map: Map<String, Value>) -> Map<String, Value> {
    if map.len() <= 16 {
        return map;
    }
    let skip = map.len() - 16;
    let mut out = Map::new();
    for (k, v) in map.into_iter().skip(skip) {
        out.insert(k, v);
    }
    out
}

fn value_eq_u64(v: Option<&Value>, target: u64) -> bool {
    match v {
        Some(Value::Number(n)) => n
            .as_u64()
            .map(|u| u == target)
            .or_else(|| n.as_i64().map(|i| i >= 0 && i as u64 == target))
            .unwrap_or(false),
        _ => false,
    }
}

fn run_inner(deadline: Instant) -> Result<(), Abort> {
    let Some(payload) = read_stdin_payload() else {
        emit_hook_empty_once();
        return Ok(());
    };
    let Some((t_path, inf_cid)) = resolve_transcript(&payload) else {
        emit_hook_empty_once();
        return Ok(());
    };
    let Some(logs_dir) = t_path.parent() else {
        emit_hook_empty_once();
        return Ok(());
    };
    let full_path = logs_dir.join("transcript_full.jsonl");
    let state_path = logs_dir.join("rehydrate_state.json");
    let (mut state, existed) = load_state(&state_path);
    let scan = scan_transcript(&t_path, &state, deadline)?;

    if scan.timed_out {
        if scan.offset > 0 {
            state.insert("checked_offset".to_string(), json!(scan.offset));
            state.insert("checked_ino".to_string(), json!(scan.ino));
            state.insert("checked_dev".to_string(), json!(scan.dev));
            state.insert("checked_mtime_ns".to_string(), json!(scan.mtime_ns));
            state.insert("checked_digest".to_string(), Value::String(scan.digest.clone()));
            state.insert("max_step".to_string(), json!(scan.max_step));
            if let Some(cp) = scan.latest_cp {
                state.insert(
                    "latest_cp_token".to_string(),
                    Value::String(format!("{}:{}", cp, scan.latest_uid)),
                );
            }
        }
        let tok_out = if let Some(cp) = scan.latest_cp {
            Some(format!("{}:{}", cp, scan.latest_uid))
        } else {
            match state.get("pending_cp_token") {
                Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
                _ => None,
            }
        };
        if let Some(ref to) = tok_out {
            state.insert("done_cp_token".to_string(), Value::String(to.clone()));
            state.shift_remove("pending_cp_token");
        }
        if scan.offset > 0 || tok_out.is_some() {
            let _ = save_state(&state_path, &state);
        }
        emit_hook_empty_once();
        return Ok(());
    }

    let mut sb = state.clone();
    sb.insert("checked_offset".to_string(), json!(scan.offset));
    sb.insert("checked_ino".to_string(), json!(scan.ino));
    sb.insert("checked_dev".to_string(), json!(scan.dev));
    sb.insert("checked_mtime_ns".to_string(), json!(scan.mtime_ns));
    sb.insert("checked_digest".to_string(), Value::String(scan.digest.clone()));
    sb.insert("max_step".to_string(), json!(scan.max_step));

    let Some(cp) = scan.latest_cp else {
        let _ = save_state(&state_path, &sb);
        emit_hook_empty_once();
        return Ok(());
    };
    let uid = scan.latest_uid;
    let tok = format!("{}:{}", cp, uid);
    sb.insert("latest_cp_token".to_string(), Value::String(tok.clone()));
    sb.shift_remove("in_progress_cp_token");

    let finish_done = |sb: &mut Map<String, Value>| {
        sb.insert("done_cp_token".to_string(), Value::String(tok.clone()));
        clear_waits(sb, &tok);
        let _ = save_state(&state_path, sb);
        emit_hook_empty_once();
    };

    if matches!(state.get("done_cp_token"), Some(Value::String(s)) if s == &tok) {
        if !value_eq_u64(state.get("checked_offset"), scan.offset) || !existed {
            let _ = save_state(&state_path, &sb);
        }
        emit_hook_empty_once();
        return Ok(());
    }
    if matches!(state.get("in_progress_cp_token"), Some(Value::String(s)) if s == &tok) {
        finish_done(&mut sb);
        return Ok(());
    }
    let pending_is_tok = matches!(state.get("pending_cp_token"), Some(Value::String(s)) if s == &tok);
    if !existed && !pending_is_tok && scan.max_step - cp > 16 {
        finish_done(&mut sb);
        return Ok(());
    }

    let first_ws = match payload.get("workspacePaths") {
        Some(Value::Array(arr)) => arr.first().and_then(|v| v.as_str()).unwrap_or(""),
        Some(Value::String(s)) => s.as_str(),
        _ => "",
    };
    let fallback_cwd_raw = match payload.get("cwd") {
        Some(v) if py_truthy(v) => py_str(v),
        _ => first_ws.to_string(),
    };
    let fallback_cwd = py_strip(&fallback_cwd_raw).to_string();

    let mut seg = if !is_reg_nosym(&full_path) {
        if is_link(&full_path) || is_link(logs_dir) {
            emit_hook_empty_once();
            return Ok(());
        }
        Segment::empty()
    } else {
        let mut sb_in_prog = sb.clone();
        sb_in_prog.insert("in_progress_cp_token".to_string(), Value::String(tok.clone()));
        let _ = save_state(&state_path, &sb_in_prog);
        stream_full(&full_path, Some(cp), &uid, cp - 1, true, deadline, &fallback_cwd)?
    };

    if seg.timed_out || seg.already_done {
        finish_done(&mut sb);
        return Ok(());
    }

    if !seg.found_target {
        let mut mw = Map::new();
        if let Some(Value::Object(existing)) = sb.get("missing_waits") {
            for (k, v) in existing {
                if let Some(iv) = strict_int(Some(v)) {
                    if iv >= 0 {
                        mw.insert(k.clone(), json!(iv));
                    }
                }
            }
        }
        let raw_mc = strict_int(mw.get(&tok)).filter(|&v| v >= 0).unwrap_or(0);
        let cnt = raw_mc + 1;
        if cnt <= 3 {
            mw.insert(tok.clone(), json!(cnt));
            sb.insert(
                "missing_waits".to_string(),
                Value::Object(keep_last_16_map(mw)),
            );
            sb.insert("pending_cp_token".to_string(), Value::String(tok.clone()));
            let _ = save_state(&state_path, &sb);
            emit_hook_empty_once();
            return Ok(());
        }
        sb.insert("missing_waits".to_string(), Value::Object(mw));
        finish_done(&mut sb);
        return Ok(());
    }

    let brain_opt = if logs_dir.file_name().and_then(|s| s.to_str()) == Some("logs") {
        logs_dir
            .parent()
            .filter(|p| p.file_name().and_then(|s| s.to_str()) == Some(".system_generated"))
            .and_then(|p| p.parent())
            .and_then(|p| p.parent())
    } else {
        None
    };

    let cand_cid_val: Option<String> = if !inf_cid.is_empty() {
        Some(inf_cid)
    } else {
        match payload.get("conversationId") {
            Some(Value::String(s)) if py_truthy(&Value::String(s.clone())) => Some(s.clone()),
            _ => None,
        }
    };
    seg.cid = match cand_cid_val {
        Some(c) if safe_cid(&c) => c,
        _ => "session".to_string(),
    };

    let cid_for_walk = seg.cid.clone();
    let (segs, diag, hold) = walk_ancestors(
        seg,
        brain_opt,
        &cid_for_walk,
        &tok,
        &mut sb,
        deadline,
        &fallback_cwd,
    )?;
    if hold {
        sb.insert("pending_cp_token".to_string(), Value::String(tok.clone()));
        let _ = save_state(&state_path, &sb);
        emit_hook_empty_once();
        return Ok(());
    }
    if diag == "timed_out" {
        finish_done(&mut sb);
        return Ok(());
    }

    let max_bytes = env_int("AGY_REHYDRATE_MAX_BYTES", 14_000, 4_096, 48_000) as isize;
    let msg = build_message(&segs, cp, &uid, diag, &payload, max_bytes, deadline)?;
    if Instant::now() > deadline {
        finish_done(&mut sb);
        return Ok(());
    }

    sb.insert("done_cp_token".to_string(), Value::String(tok.clone()));
    clear_waits(&mut sb, &tok);
    let _ = save_state(&state_path, &sb);
    emit_hook_once(&json!({
        "injectSteps": [{
            "systemMessage": {
                "systemMessage": msg
            }
        }]
    }));
    Ok(())
}

pub fn run_rehydrate() {
    let deadline = Instant::now() + Duration::from_secs(7);
    if run_inner(deadline).is_err() {
        emit_hook_empty_once();
    }
}

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::Path;
use std::time::Instant;

use crate::fsguard::{is_link, is_reg_nosym, open_rb_nofollow, paths_equal, realpath, safe_cid};
use crate::hook::rehydrate::stream::{stream_full, Segment};
use crate::hook::Abort;
use crate::py::int::env_int;
use crate::py::json::{parse_json_py, strict_int};
use crate::py::strs::py_strip;

pub const PARENT_KEYS: &[&str] = &[
    "parentConversationId",
    "parent_conversation_id",
    "forkedFromConversationId",
];

fn keep_last_16(map: Map<String, Value>) -> Map<String, Value> {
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

/// 对齐 rehydrate_after_compact.py `_walk_ancestors`（第 495-546 行）
pub fn walk_ancestors(
    child_seg: Segment,
    brain_dir: Option<&Path>,
    child_cid: &str,
    latest_tok: &str,
    state: &mut Map<String, Value>,
    deadline: Instant,
) -> Result<(Vec<Segment>, &'static str, bool), Abort> {
    let fork_mode = std::env::var("AGY_REHYDRATE_FORK_MODE")
        .unwrap_or_else(|_| "explicit".to_string());
    let Some(brain) = brain_dir else {
        return Ok((vec![child_seg], "", false));
    };
    let Some(child_first) = child_seg.first_step else {
        return Ok((vec![child_seg], "", false));
    };
    if py_strip(&fork_mode).to_lowercase() == "off" || child_first <= 0 {
        return Ok((vec![child_seg], "", false));
    }

    let mut lineage: HashMap<String, String> = HashMap::new();
    let lp = brain.join("fork_lineage.json");
    if !is_link(brain) && is_reg_nosym(&lp) {
        if let Ok(mut f) = open_rb_nofollow(&lp) {
            let mut raw = Vec::new();
            if f.read_to_end(&mut raw).is_ok() {
                let s = String::from_utf8_lossy(&raw);
                if let Ok(Value::Object(obj)) = parse_json_py(&s) {
                    for (k, v) in obj {
                        if let Value::String(vs) = v {
                            lineage.insert(k, vs);
                        }
                    }
                }
            }
        }
    }

    let max_waits = env_int("AGY_REHYDRATE_MAX_PARENT_WAITS", 2, 0, 20);
    let mut p_waits = Map::new();
    if let Some(Value::Object(existing)) = state.get("parent_waits") {
        for (k, v) in existing {
            if let Some(iv) = strict_int(Some(v)) {
                if iv >= 0 {
                    p_waits.insert(k.clone(), json!(iv));
                }
            }
        }
    }
    state.insert("parent_waits".to_string(), Value::Object(p_waits.clone()));

    let child_backup = child_seg.clone();
    let mut segs: Vec<Segment> = vec![child_seg];
    let mut cur_cid = child_cid.to_string();
    let mut cur_rec = segs[0].first_rec.clone();
    let mut need = child_first - 1;

    let mut visited: HashSet<String> = HashSet::new();
    if !cur_cid.is_empty() {
        visited.insert(cur_cid.clone());
    }
    let brain_real = realpath(brain).unwrap_or_else(|_| brain.to_path_buf());

    for _ in 0..8 {
        if Instant::now() > deadline {
            segs.reverse();
            return Ok((segs, "timed_out", false));
        }

        let mut rvals: Vec<String> = Vec::new();
        if let Some(ref rec) = cur_rec {
            for k in PARENT_KEYS {
                if let Some(Value::String(sv)) = rec.get(*k) {
                    let st = py_strip(sv);
                    if !st.is_empty() && !rvals.iter().any(|x| x == st) {
                        rvals.push(st.to_string());
                    }
                }
            }
        }
        let lin_p = lineage
            .get(&cur_cid)
            .map(|s| py_strip(s).to_string())
            .unwrap_or_default();

        if rvals.len() > 1 || (!rvals.is_empty() && !lin_p.is_empty() && rvals[0] != lin_p) {
            return Ok((vec![child_backup], "parent_conflict", false));
        }

        let p_cid = if !rvals.is_empty() {
            rvals[0].clone()
        } else {
            lin_p
        };
        if !safe_cid(&p_cid) || visited.contains(&p_cid) {
            break;
        }
        visited.insert(p_cid.clone());

        let p_cid_dir = brain.join(&p_cid);
        let p_sys = p_cid_dir.join(".system_generated");
        let p_dir = p_sys.join("logs");
        let p_full = p_dir.join("transcript_full.jsonl");

        if is_link(&p_cid_dir)
            || is_link(&p_sys)
            || is_link(&p_dir)
            || !is_reg_nosym(&p_full)
        {
            break;
        }
        let Ok(p_full_real) = realpath(&p_full) else {
            break;
        };
        let expected_real = brain_real
            .join(&p_cid)
            .join(".system_generated")
            .join("logs")
            .join("transcript_full.jsonl");
        if !paths_equal(&p_full_real, &expected_real) {
            break;
        }

        let mut p_seg = stream_full(&p_full, None, "", need, false, deadline)?;
        if p_seg.timed_out {
            segs.reverse();
            return Ok((segs, "timed_out", false));
        }
        if p_seg.max_step < need {
            let wk = format!("{}:{}", latest_tok, p_cid);
            let wc = strict_int(p_waits.get(&wk)).filter(|&v| v >= 0).unwrap_or(0);
            if wc < max_waits {
                p_waits.insert(wk, json!(wc + 1));
                state.insert(
                    "parent_waits".to_string(),
                    Value::Object(keep_last_16(p_waits)),
                );
                return Ok((segs, "", true));
            }
            segs.reverse();
            return Ok((segs, "parent_timeout", false));
        }
        p_seg.cid = p_cid.clone();
        let next_first = p_seg.first_step;
        let next_rec = p_seg.first_rec.clone();
        segs.push(p_seg);
        match next_first {
            Some(fs) if fs > 0 => {
                cur_cid = p_cid;
                cur_rec = next_rec;
                need = fs - 1;
            }
            _ => break,
        }
    }

    segs.reverse();
    Ok((segs, "", false))
}

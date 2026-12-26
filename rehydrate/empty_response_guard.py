#!/usr/bin/env python3
# SPDX-License-Identifier: MIT

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time

HOSTS = ("antigravity-cli", "antigravity", "antigravity-ide")
TAIL_BYTES = 262144
MAX_TRACKED_SESSIONS = 128
MAX_TURN_COUNTS = 32
RESERVED_NAMES = frozenset(
    {"CON", "PRN", "AUX", "NUL"}
    | {f"COM{i}" for i in range(1, 10)}
    | {f"LPT{i}" for i in range(1, 10)}
)
STATE_FILENAME = "empty_response_guard_state.json"
RECOVERY_GUARD_TAG = "[EMPTY-RESPONSE RECOVERY GUARD]"
TERMINAL_HANDOFF_TOOLS = frozenset({
    "send_message",
    "finish",
    "invoke_subagent",
    "schedule",
    "delegate_task",
    "swarm",
})
ASYNC_DELEGATION_TOOL_RE = re.compile(
    r"(?:^|_)(?:delegate_task|invoke_subagent|schedule|swarm)$",
    re.IGNORECASE,
)
BG_TASK_RESULT_PATTERNS = (
    "tool is running as a background task",
    "running as a background task",
    "background task with task id",
    "running in the background",
)
RECOVERY_REASON = (
    "[EMPTY-RESPONSE RECOVERY GUARD] The previous turn ended with an empty visible response "
    "(no text and no tool calls). Please output your concrete response or continue the remaining "
    "task now without repeating earlier messages."
)


def _strict_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _env_int(name: str, default: int, lo: int, hi: int) -> int:
    try:
        raw = os.environ.get(name)
        if raw is None or not str(raw).strip():
            return default
        return max(lo, min(hi, int(str(raw).strip())))
    except (ValueError, TypeError):
        return default


def _is_disabled_by_env() -> bool:
    raw = str(os.environ.get("AGY_EMPTY_GUARD_DISABLED") or "").strip().lower()
    return raw in ("1", "true", "yes", "on")


def _safe_cid(cid: object) -> bool:
    return (
        isinstance(cid, str)
        and bool(cid)
        and "\x00" not in cid
        and cid == cid.strip()
        and "/" not in cid
        and "\\" not in cid
        and cid not in (".", "..")
        and cid.split(".", 1)[0].rstrip(" .").upper() not in RESERVED_NAMES
    )


def _safe_abs_path(raw: object) -> bool:
    if not isinstance(raw, str) or not raw or "\x00" in raw or raw.startswith(("//", "\\\\")):
        return False
    if os.name == "nt":
        drv, tail = os.path.splitdrive(raw)
        if not (len(drv) == 2 and drv[0].isalpha() and drv[1] == ":" and tail.startswith(("/", "\\"))):
            return False
    elif not raw.startswith("/"):
        return False
    for idx, part in enumerate(p for p in re.split(r"[\\/]+", raw) if p):
        if idx == 0 and os.name == "nt" and len(part) == 2 and part[1] == ":":
            continue
        if part == ".." or part.split(".", 1)[0].rstrip(" .").upper() in RESERVED_NAMES:
            return False
    return True


def _is_link(p: Path) -> bool:
    try:
        if p.is_symlink():
            return True
        return getattr(p.lstat(), "st_reparse_tag", 0) in (0xA000000C, 0xA0000003)
    except OSError:
        return False


def _is_reg_nosym(path: Path) -> bool:
    try:
        if _is_link(path) or _is_link(path.parent):
            return False
        return stat.S_ISREG(path.lstat().st_mode)
    except OSError:
        return False


def _open_rb(path: Path):
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0))
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError("not regular")
        return os.fdopen(fd, "rb")
    except Exception:
        os.close(fd)
        raise


def _resolve_transcript(payload: dict) -> Path | None:
    raw_tp = payload.get("transcriptPath")
    raw_art = payload.get("artifactDirectoryPath")
    raw_cid = payload.get("conversationId")
    for val, fn in ((raw_tp, _safe_abs_path), (raw_art, _safe_abs_path), (raw_cid, _safe_cid)):
        if isinstance(val, str) and val.strip() and not fn(val):
            return None
    if isinstance(raw_tp, str) and raw_tp.strip():
        p = Path(raw_tp)
        if p.exists() or _is_link(p):
            return p if _is_reg_nosym(p) else None
    if isinstance(raw_art, str) and raw_art.strip():
        p = Path(raw_art) / ".system_generated" / "logs" / "transcript.jsonl"
        if p.exists() or _is_link(p):
            return p if _is_reg_nosym(p) else None
    if isinstance(raw_cid, str) and raw_cid.strip():
        for host in HOSTS:
            p = Path.home() / ".gemini" / host / "brain" / raw_cid / ".system_generated" / "logs" / "transcript.jsonl"
            if p.exists() or _is_link(p):
                return p if _is_reg_nosym(p) else None
    return None


def _resolve_session_key(payload: dict, t_path: Path) -> str:
    for key in ("conversationId", "conversation_id", "cascadeId", "cascade_id", "sessionId", "session_id"):
        val = payload.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()[:128]
    if t_path.parent.name == "logs" and t_path.parent.parent.name == ".system_generated":
        inferred = t_path.parent.parent.parent.name.strip()
        if inferred:
            return inferred[:128]
    return "default"


def _extract_visible_text(content: object) -> str:
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, dict):
        if content.get("thought") is True or content.get("type") in ("thinking", "thought", "reasoning"):
            return ""
        for k in ("text", "message"):
            v = content.get(k)
            if isinstance(v, str) and v.strip():
                return v.strip()
            if isinstance(v, dict):
                sub = _extract_visible_text(v)
                if sub:
                    return sub
        return ""
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                if item.strip():
                    parts.append(item.strip())
            elif isinstance(item, dict):
                if item.get("thought") is True or item.get("type") in (
                    "thinking", "thought", "reasoning", "tool_use", "tool_call", "function_call"
                ):
                    continue
                txt = item.get("text")
                if isinstance(txt, str) and txt.strip():
                    parts.append(txt.strip())
        return "\n".join(parts).strip()
    return ""


def _record_visible_text(rec: dict) -> str:
    return _extract_visible_text(rec.get("content")) or _extract_visible_text(rec.get("text"))


def _is_synthetic_recovery_prompt(rec: dict) -> bool:
    for field in ("content", "text", "reason", "message"):
        txt = _extract_visible_text(rec.get(field))
        if txt and RECOVERY_GUARD_TAG in txt:
            return True
    return False


def _record_digest_anchor(rec: dict, prefix: str) -> str:
    norm_text = " ".join(_record_visible_text(rec).split())[:512]
    payload = [
        str(rec.get("type") or "").strip().upper(),
        str(rec.get("role") or "").strip().lower(),
        str(rec.get("created_at") or rec.get("completed_at") or rec.get("timestamp") or "").strip(),
        norm_text,
    ]
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8", errors="replace")
    return f"{prefix}:{hashlib.blake2s(raw, digest_size=16).hexdigest()}"


def _iter_tool_call_items(rec: dict):
    for key in ("tool_calls", "toolCalls", "function_calls", "functionCalls"):
        val = rec.get(key)
        if isinstance(val, list):
            for item in val:
                if isinstance(item, dict):
                    yield item
    content = rec.get("content")
    if isinstance(content, list):
        for item in content:
            if isinstance(item, dict) and item.get("type") in ("tool_use", "tool_call", "function_call"):
                yield item


def _tool_call_names(rec: dict) -> set[str]:
    names: set[str] = set()
    for item in _iter_tool_call_items(rec):
        nm = item.get("name") or (item.get("function") or {}).get("name")
        if isinstance(nm, str) and nm.strip():
            names.add(nm.strip())
    return names


def _has_tool_calls(rec: dict) -> bool:
    for _ in _iter_tool_call_items(rec):
        return True
    return False


def _is_handoff_or_async_tool(name: str) -> bool:
    return name in TERMINAL_HANDOFF_TOOLS or bool(ASYNC_DELEGATION_TOOL_RE.search(name))


def _parse_tool_call_args(item: dict) -> dict:
    raw_args = (
        item.get("arguments")
        or item.get("args")
        or item.get("input")
        or item.get("parameters")
        or (item.get("function") or {}).get("arguments")
    )
    if isinstance(raw_args, str):
        try:
            raw_args = json.loads(raw_args)
        except Exception:
            return {}
    return raw_args if isinstance(raw_args, dict) else {}


def _has_async_background_command(rec: dict) -> bool:
    for item in _iter_tool_call_items(rec):
        nm = str(item.get("name") or (item.get("function") or {}).get("name") or "").strip()
        if nm != "run_command":
            continue
        args = _parse_tool_call_args(item)
        if args.get("IsDaemon") is True:
            return True
    return False


def _has_background_task_result(rec: dict) -> bool:
    for field in ("content", "output", "result", "text"):
        txt = _extract_visible_text(rec.get(field))
        if not txt:
            continue
        low = txt.lower()
        if any(pat in low for pat in BG_TASK_RESULT_PATTERNS):
            return True
    return False


def _read_tail_records(t_path: Path) -> list[dict]:
    with _open_rb(t_path) as f:
        st = os.fstat(f.fileno())
        size = st.st_size
        if size <= 0:
            return []
        truncated = size > TAIL_BYTES
        if truncated:
            f.seek(size - TAIL_BYTES)
        raw = f.read(TAIL_BYTES if truncated else size)
    if truncated:
        nl = raw.find(b"\n")
        if nl == -1:
            return []
        raw = raw[nl + 1:]
    records: list[dict] = []
    for line in raw.splitlines():
        if not line.strip():
            continue
        try:
            obj = json.loads(line.decode("utf-8", errors="replace"))
        except Exception:
            continue
        if isinstance(obj, dict):
            records.append(obj)
    return records


def _load_state(path: Path) -> dict:
    if not _is_reg_nosym(path):
        return {}
    try:
        with _open_rb(path) as f:
            data = json.loads(f.read().decode("utf-8", errors="replace"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_state(path: Path, state: dict) -> bool:
    if _is_link(path) or _is_link(path.parent):
        return False
    tmp = path.parent / f".empty_response_guard.{os.getpid()}.{time.monotonic_ns()}.tmp"
    try:
        raw = (json.dumps(state, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o600)
        with os.fdopen(fd, "wb") as wf:
            wf.write(raw)
            wf.flush()
        if _is_link(path) or _is_link(path.parent):
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
            return False
        os.replace(tmp, path)
        return True
    except Exception:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        return False


def _is_assistant_record(rtype: str, role: str) -> bool:
    return rtype in ("PLANNER_RESPONSE", "ASSISTANT", "MODEL_RESPONSE") or role in ("assistant", "model")


def _is_user_record(rtype: str, role: str) -> bool:
    return rtype == "USER_INPUT" or role == "user"


def _is_system_record(rtype: str, role: str) -> bool:
    return rtype == "SYSTEM_MESSAGE" or role == "system"


def _inspect_trailing_empty_response(records: list[dict]) -> dict | None:
    target_idx = -1
    target_rec: dict | None = None
    for idx in range(len(records) - 1, -1, -1):
        rec = records[idx]
        rtype = str(rec.get("type") or "").upper()
        role = str(rec.get("role") or "").lower()
        if _is_system_record(rtype, role):
            if _is_synthetic_recovery_prompt(rec):
                return None
            continue
        if _is_assistant_record(rtype, role):
            target_idx = idx
            target_rec = rec
        break

    if target_rec is None:
        return None

    status = str(target_rec.get("status") or "").strip().upper()
    if status != "DONE":
        return None
    if target_rec.get("error") not in (None, False, ""):
        return None
    trunc = target_rec.get("truncated_fields")
    if isinstance(trunc, list) and "content" in trunc:
        return None
    if _has_tool_calls(target_rec):
        return None
    if _record_visible_text(target_rec):
        return None

    turn_anchor: str = "start"
    cp_fallback: str | None = None
    crossed_checkpoint = False

    for idx in range(target_idx - 1, -1, -1):
        rec = records[idx]
        rtype = str(rec.get("type") or "").upper()
        role = str(rec.get("role") or "").lower()
        if _is_synthetic_recovery_prompt(rec):
            return None
        if _is_user_record(rtype, role):
            si = rec.get("step_index")
            turn_anchor = str(si) if _strict_int(si) else _record_digest_anchor(rec, "u")
            break
        if rtype == "CHECKPOINT":
            crossed_checkpoint = True
            if cp_fallback is None:
                si = rec.get("step_index")
                cp_fallback = f"cp:{si}" if _strict_int(si) else _record_digest_anchor(rec, "cp")
            continue
        if crossed_checkpoint:
            continue
        if _is_assistant_record(rtype, role):
            names = _tool_call_names(rec)
            if any(_is_handoff_or_async_tool(n) for n in names) or _has_async_background_command(rec):
                return None
            if _record_visible_text(rec):
                return None
        elif not _is_system_record(rtype, role):
            if _has_background_task_result(rec):
                return None

    if turn_anchor == "start" and cp_fallback is not None:
        turn_anchor = cp_fallback

    latest_visible_key = ""
    for vidx in range(target_idx - 1, -1, -1):
        vrec = records[vidx]
        vrtype = str(vrec.get("type") or "").upper()
        vrole = str(vrec.get("role") or "").lower()
        if _is_assistant_record(vrtype, vrole) and _record_visible_text(vrec):
            vsi = vrec.get("step_index")
            vanchor = str(vsi) if _strict_int(vsi) else _record_digest_anchor(vrec, "v")
            vcreated = str(vrec.get("created_at") or vrec.get("completed_at") or "").strip()
            latest_visible_key = f"{vanchor}|{vcreated}"
            break

    resp_step = (
        str(target_rec.get("step_index"))
        if _strict_int(target_rec.get("step_index"))
        else _record_digest_anchor(target_rec, "s")
    )
    resp_created = str(target_rec.get("created_at") or target_rec.get("completed_at") or "").strip()
    return {
        "step_key": f"{resp_step}|{resp_created}",
        "turn_key": f"turn:{turn_anchor}",
        "has_real_user_anchor": not str(turn_anchor).startswith(("start", "cp:")),
        "latest_visible_key": latest_visible_key,
    }


def _sanitize_turn_counts(raw_counts: object) -> dict[str, int]:
    if not isinstance(raw_counts, dict):
        return {}
    return {
        k: v
        for k, v in raw_counts.items()
        if isinstance(k, str) and _strict_int(v) and v >= 0
    }


def _run(emit) -> None:
    if _is_disabled_by_env():
        return emit({})
    raw = sys.stdin.read().lstrip("\ufeff")
    if not raw.strip():
        return emit({})
    try:
        payload = json.loads(raw)
    except Exception:
        return emit({})
    if not isinstance(payload, dict):
        return emit({})

    hook_event = str(payload.get("hookEventName") or "").strip()
    if hook_event and hook_event != "Stop":
        return emit({})

    term_reason = str(payload.get("terminationReason") or "").strip().upper()
    if term_reason != "NO_TOOL_CALL":
        return emit({})
    if payload.get("fullyIdle") is False or payload.get("continuationActive") is True:
        return emit({})

    t_path = _resolve_transcript(payload)
    if t_path is None:
        return emit({})

    records = _read_tail_records(t_path)
    if not records:
        return emit({})

    hit = _inspect_trailing_empty_response(records)
    if hit is None:
        return emit({})

    state_path = t_path.parent / STATE_FILENAME
    if _is_link(state_path) or _is_link(state_path.parent):
        return emit({})
    state = _load_state(state_path)

    session_key = _resolve_session_key(payload, t_path)
    raw_sessions = state.get("sessions")
    sessions: dict[str, dict] = (
        {k: v for k, v in raw_sessions.items() if isinstance(k, str) and isinstance(v, dict)}
        if isinstance(raw_sessions, dict)
        else {}
    )
    sess = sessions.get(session_key)
    if sess is None:
        if not sessions and (state.get("last_recovered_step") or state.get("turn_counts")):
            sess = {
                "last_recovered_step": state.get("last_recovered_step"),
                "last_recovered_turn": state.get("last_recovered_turn"),
                "last_recovered_at": state.get("last_recovered_at"),
                "last_visible_key": str(state.get("last_visible_key") or ""),
                "consecutive_recoveries": state.get("consecutive_recoveries", 1 if state.get("last_recovered_step") else 0),
                "turn_counts": _sanitize_turn_counts(state.get("turn_counts")),
            }
        else:
            sess = {}

    step_key = hit["step_key"]
    turn_key = hit["turn_key"]
    latest_visible_key = hit["latest_visible_key"]
    max_retries = _env_int("AGY_EMPTY_GUARD_MAX_RETRIES_PER_TURN", 1, 1, 2)

    if sess.get("last_recovered_step") == step_key:
        return emit({})

    prev_visible_key = str(sess.get("last_visible_key") or "")
    raw_consec = sess.get("consecutive_recoveries")
    consecutive = raw_consec if _strict_int(raw_consec) and raw_consec >= 0 else 0
    if latest_visible_key and latest_visible_key != prev_visible_key:
        consecutive = 0
    if consecutive >= 1:
        return emit({})

    turn_counts = _sanitize_turn_counts(sess.get("turn_counts"))
    used_for_turn = turn_counts.get(turn_key, 0)
    if used_for_turn >= max_retries:
        return emit({})

    turn_counts[turn_key] = used_for_turn + 1
    now_ts = int(time.time())
    next_sess = {
        "last_recovered_step": step_key,
        "last_recovered_turn": turn_key,
        "last_recovered_at": now_ts,
        "last_visible_key": latest_visible_key,
        "consecutive_recoveries": consecutive + 1,
        "turn_counts": dict(list(turn_counts.items())[-MAX_TURN_COUNTS:]),
    }
    sessions.pop(session_key, None)
    sessions[session_key] = next_sess
    trimmed_sessions = dict(list(sessions.items())[-MAX_TRACKED_SESSIONS:])

    next_state = {
        "last_recovered_step": step_key,
        "last_recovered_turn": turn_key,
        "last_recovered_at": now_ts,
        "last_visible_key": latest_visible_key,
        "consecutive_recoveries": consecutive + 1,
        "turn_counts": next_sess["turn_counts"],
        "sessions": trimmed_sessions,
    }
    if not _save_state(state_path, next_state):
        return emit({})

    emit({"decision": "continue", "reason": RECOVERY_REASON})


def main() -> None:
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace", newline="\n")
    wrote_stdout = False

    def emit(obj: dict) -> None:
        nonlocal wrote_stdout
        if wrote_stdout:
            return
        line = json.dumps(obj, ensure_ascii=False) + "\n"
        wrote_stdout = True
        sys.stdout.write(line)
        sys.stdout.flush()

    try:
        _run(emit)
    except Exception:
        if not wrote_stdout:
            emit({})


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Clean-room Stop hook for 1-shot empty visible response recovery."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import stat
import sys
import time

HOSTS = ("antigravity-cli", "antigravity", "antigravity-ide")
TAIL_BYTES = 262144  # 256 KB
RESERVED_NAMES = frozenset(
    {"CON", "PRN", "AUX", "NUL"}
    | {f"COM{i}" for i in range(1, 10)}
    | {f"LPT{i}" for i in range(1, 10)}
)
STATE_FILENAME = "empty_response_guard_state.json"
TERMINAL_HANDOFF_TOOLS = frozenset({"send_message", "finish"})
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


def _tool_call_names(rec: dict) -> set[str]:
    names: set[str] = set()
    for key in ("tool_calls", "toolCalls", "function_calls", "functionCalls"):
        val = rec.get(key)
        if isinstance(val, list):
            for item in val:
                if isinstance(item, dict):
                    nm = item.get("name") or (item.get("function") or {}).get("name")
                    if isinstance(nm, str) and nm.strip():
                        names.add(nm.strip())
    content = rec.get("content")
    if isinstance(content, list):
        for item in content:
            if isinstance(item, dict) and item.get("type") in ("tool_use", "tool_call", "function_call"):
                nm = item.get("name") or (item.get("function") or {}).get("name")
                if isinstance(nm, str) and nm.strip():
                    names.add(nm.strip())
    return names


def _has_tool_calls(rec: dict) -> bool:
    for key in ("tool_calls", "toolCalls", "function_calls", "functionCalls"):
        val = rec.get(key)
        if isinstance(val, list) and len(val) > 0:
            return True
    content = rec.get("content")
    if isinstance(content, list):
        for item in content:
            if isinstance(item, dict) and item.get("type") in ("tool_use", "tool_call", "function_call"):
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


def _inspect_trailing_empty_response(records: list[dict]) -> dict | None:
    target_idx = -1
    target_rec: dict | None = None
    for idx in range(len(records) - 1, -1, -1):
        rec = records[idx]
        rtype = str(rec.get("type") or "").upper()
        role = str(rec.get("role") or "").lower()
        if rtype == "SYSTEM_MESSAGE" or role == "system":
            continue
        if rtype in ("PLANNER_RESPONSE", "ASSISTANT", "MODEL_RESPONSE") or role in ("assistant", "model"):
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
    visible = _extract_visible_text(target_rec.get("content")) or _extract_visible_text(target_rec.get("text"))
    if visible:
        return None

    turn_anchor: object = "start"
    cp_fallback: object = None
    for idx in range(target_idx - 1, -1, -1):
        rec = records[idx]
        rtype = str(rec.get("type") or "").upper()
        role = str(rec.get("role") or "").lower()
        if rtype == "USER_INPUT" or role == "user":
            si = rec.get("step_index")
            turn_anchor = si if _strict_int(si) else f"idx:{idx}"
            break
        if rtype in ("PLANNER_RESPONSE", "ASSISTANT", "MODEL_RESPONSE") or role in ("assistant", "model"):
            if _tool_call_names(rec) & TERMINAL_HANDOFF_TOOLS:
                return None
        if cp_fallback is None and rtype == "CHECKPOINT":
            si = rec.get("step_index")
            cp_fallback = f"cp:{si}" if _strict_int(si) else f"cp_idx:{idx}"
    if turn_anchor == "start" and cp_fallback is not None:
        turn_anchor = cp_fallback

    resp_step = target_rec.get("step_index") if _strict_int(target_rec.get("step_index")) else f"idx:{target_idx}"
    resp_created = str(target_rec.get("created_at") or target_rec.get("completed_at") or "").strip()
    return {
        "step_key": f"{resp_step}|{resp_created}",
        "turn_key": f"turn:{turn_anchor}",
        "resp_step": resp_step,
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

    step_key = hit["step_key"]
    turn_key = hit["turn_key"]
    max_retries = _env_int("AGY_EMPTY_GUARD_MAX_RETRIES_PER_TURN", 1, 1, 2)

    if state.get("last_recovered_step") == step_key:
        return emit({})

    raw_counts = state.get("turn_counts")
    turn_counts: dict[str, int] = (
        {k: v for k, v in raw_counts.items() if isinstance(k, str) and _strict_int(v) and v >= 0}
        if isinstance(raw_counts, dict)
        else {}
    )
    used_for_turn = turn_counts.get(turn_key, 0)
    if used_for_turn >= max_retries:
        return emit({})

    turn_counts[turn_key] = used_for_turn + 1
    next_state = {
        "last_recovered_step": step_key,
        "last_recovered_turn": turn_key,
        "last_recovered_at": int(time.time()),
        "turn_counts": dict(list(turn_counts.items())[-32:]),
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

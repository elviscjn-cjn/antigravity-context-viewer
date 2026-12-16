#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Clean-room PreInvocation hook for anti-silence progress nudging."""

from __future__ import annotations

from datetime import datetime, timezone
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
NUDGE_MARKER = "[进度轻推]"
NUDGE_ALT_MARKER = "[ANTI-SILENCE NUDGE]"
NUDGE_MESSAGE = (
    "[进度轻推] 已连续多步静默调用工具，下一回合请随工具调用同步输出 1~2 句简短进展汇报，"
    "勿空正文闷头连跑，也勿只说话停下工具执行."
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
        for k in ("text", "systemMessage", "message"):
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
                if item.get("thought") is True or item.get("type") in ("thinking", "thought", "reasoning", "tool_use", "tool_call", "function_call"):
                    continue
                txt = item.get("text")
                if isinstance(txt, str) and txt.strip():
                    parts.append(txt.strip())
        return "\n".join(parts).strip()
    return ""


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


def _parse_ts(val: object) -> float | None:
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        num = float(val)
        if num > 1e12:
            num /= 1000.0
        return num if num > 0 else None
    if not isinstance(val, str):
        return None
    s = val.strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return None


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
    tmp = path.parent / f".anti_silence_nudge_state.{os.getpid()}.{time.monotonic_ns()}.tmp"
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


def _evaluate_silence(records: list[dict]) -> dict:
    silent_turns = 0
    already_nudged = False
    earliest_silent_ts: float | None = None
    latest_any_ts: float | None = None
    boundary_step: object = "start"
    first_silent_step: object = None

    for idx in range(len(records) - 1, -1, -1):
        rec = records[idx]
        rtype = str(rec.get("type") or "").upper()
        role = str(rec.get("role") or "").lower()
        ts = _parse_ts(rec.get("completed_at") or rec.get("created_at") or rec.get("timestamp"))
        if ts is not None:
            latest_any_ts = ts if latest_any_ts is None else max(latest_any_ts, ts)

        if rtype in ("USER_INPUT", "CHECKPOINT") or role == "user":
            boundary_step = rec.get("step_index") if _strict_int(rec.get("step_index")) else f"idx:{idx}"
            break

        if rtype == "SYSTEM_MESSAGE" or role == "system":
            sys_txt = _extract_visible_text(rec.get("content")) or _extract_visible_text(rec.get("systemMessage"))
            if NUDGE_MARKER in sys_txt or NUDGE_ALT_MARKER in sys_txt:
                already_nudged = True
            continue

        if rtype in ("PLANNER_RESPONSE", "ASSISTANT", "MODEL_RESPONSE") or role in ("assistant", "model"):
            status = str(rec.get("status") or "").upper()
            if status in ("ERROR", "CANCELED", "CANCELLED"):
                continue
            visible = _extract_visible_text(rec.get("content")) or _extract_visible_text(rec.get("text"))
            if visible:
                boundary_step = rec.get("step_index") if _strict_int(rec.get("step_index")) else f"idx:{idx}"
                break
            if _has_tool_calls(rec):
                silent_turns += 1
                first_silent_step = rec.get("step_index") if _strict_int(rec.get("step_index")) else f"idx:{idx}"
                rec_ts = _parse_ts(rec.get("created_at") or rec.get("timestamp"))
                if rec_ts is not None:
                    earliest_silent_ts = rec_ts if earliest_silent_ts is None else min(earliest_silent_ts, rec_ts)
                    latest_any_ts = rec_ts if latest_any_ts is None else max(latest_any_ts, rec_ts)

    silent_seconds = 0.0
    if earliest_silent_ts is not None:
        now_ts = time.time()
        ref_ts = latest_any_ts if latest_any_ts is not None else earliest_silent_ts
        wall_delta = now_ts - ref_ts
        if 0.0 <= wall_delta <= 600.0:
            silent_seconds = max(0.0, now_ts - earliest_silent_ts)
        else:
            silent_seconds = max(0.0, ref_ts - earliest_silent_ts)

    anchor = f"{boundary_step}:{first_silent_step}"
    return {
        "silent_turns": silent_turns,
        "silent_seconds": silent_seconds,
        "already_nudged": already_nudged,
        "anchor": anchor,
    }


def _run(emit) -> None:
    raw = sys.stdin.read().lstrip("\ufeff")
    if not raw.strip():
        return emit({})
    try:
        payload = json.loads(raw)
    except Exception:
        return emit({})
    if not isinstance(payload, dict):
        return emit({})
    t_path = _resolve_transcript(payload)
    if t_path is None:
        return emit({})

    records = _read_tail_records(t_path)
    if not records:
        return emit({})

    info = _evaluate_silence(records)
    turn_threshold = _env_int("AG_NUDGE_TURN_THRESHOLD", 5, 1, 200)
    sec_threshold = _env_int("AG_NUDGE_SECONDS_THRESHOLD", 60, 1, 86400)

    if info["already_nudged"] or info["silent_turns"] < 1:
        return emit({})
    if info["silent_turns"] < turn_threshold and info["silent_seconds"] < sec_threshold:
        return emit({})

    state_path = t_path.parent / "anti_silence_nudge_state.json"
    state = _load_state(state_path)
    if state.get("last_nudged_anchor") == info["anchor"]:
        return emit({})

    _save_state(
        state_path,
        {
            "last_nudged_anchor": info["anchor"],
            "silent_turns": info["silent_turns"],
            "nudged_at": int(time.time()),
        },
    )
    emit({"injectSteps": [{"systemMessage": {"systemMessage": NUDGE_MESSAGE}}]})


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

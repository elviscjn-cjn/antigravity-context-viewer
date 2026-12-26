use serde_json::json;
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

use crate::attach::text::decode_text_bytes;
use crate::emit::to_py_json;
use crate::fsguard::{safe_abs_path, safe_cid};
use crate::hook::nudge::parse_iso_timestamp;
use crate::hook::rehydrate::files::{
    BINARY_EXTS, BLOCKED_DIRS, BLOCKED_EXTS, BLOCKED_NAMES, SENSITIVE_ROOTS,
};
use crate::hook::rehydrate::redact::redact;
use crate::hook::rehydrate::render::{close_fences, open_fence};
use crate::hook::rehydrate::scan::{anchor_digest, cp_uid, find_step_index_hint, parse_tok};
use crate::hook::rehydrate::stream::{
    BATCH_MODIFY_TOOLS, ERR_PREFIXES, MODIFY_TOOLS, PATH_KEYS, READ_TOOLS,
};
use crate::py::json::{parse_json_py, py_is_no_error, py_truthy};
use crate::py::strs::{py_purepath_stem, py_purepath_suffix, py_splitlines, py_strip, u8slice};

#[test]
fn t1_py_splitlines_matches_python() {
    let s = "a\nb\rc\r\nd\x0be\x0cf\x1cg\x1dh\x1ei\u{0085}j\u{2028}k\u{2029}l";
    let got = py_splitlines(s);
    assert_eq!(
        got,
        vec!["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"]
    );
    assert_eq!(py_splitlines("a\r\n"), vec!["a"]);
    assert_eq!(py_splitlines(""), Vec::<&str>::new());
}

#[test]
fn t2_py_strip_matches_python() {
    assert_eq!(py_strip("\x1c\x1d\x1e\x1f hello \x1c\x1f"), "hello");
    assert_eq!(py_strip("\u{200b}abc\u{200b}"), "\u{200b}abc\u{200b}");
}

#[test]
fn t3_surrogate_json_preprocessing() {
    let v = parse_json_py(r#"{"a":"\ud83d","b":"\ud83d\ude00","c":"\\ud83d","\udc00":"low"}"#)
        .expect("should parse");
    assert_eq!(v["a"].as_str(), Some("\u{FFFD}"));
    assert_eq!(v["b"].as_str(), Some("😀"));
    assert_eq!(v["c"].as_str(), Some("\\ud83d"));
    assert_eq!(v["\u{FFFD}"].as_str(), Some("low"));
}

#[test]
fn t4_json_nesting_depth_989_ok_991_err() {
    let handle = std::thread::Builder::new()
        .stack_size(64 * 1024 * 1024)
        .spawn(|| {
            let make_nested = |depth: usize| -> String {
                let mut s = String::with_capacity(depth * 2 + 1);
                for _ in 0..depth {
                    s.push('[');
                }
                s.push('1');
                for _ in 0..depth {
                    s.push(']');
                }
                s
            };
            assert!(parse_json_py(&make_nested(989)).is_ok());
            assert!(parse_json_py(&make_nested(990)).is_ok());
            assert!(parse_json_py(&make_nested(991)).is_err());
        })
        .unwrap();
    handle.join().unwrap();
}

#[test]
fn t5_blake2s_vectors_match_cpython() {
    assert_eq!(cp_uid(10, Some(&json!("2026-12-17T00:00:00Z"))), "b356e204bdbd");

    let tmp_dir = std::env::temp_dir().join("acv-native-unit-tests");
    fs::create_dir_all(&tmp_dir).unwrap();
    let p = tmp_dir.join(format!("acv_b2s_test_{}.bin", std::process::id()));
    let mut data = vec![b'a'; 65_535];
    data.push(b'\n');
    fs::write(&p, &data).unwrap();
    {
        let mut f = fs::File::open(&p).unwrap();
        assert_eq!(
            anchor_digest(&mut f, 65_536),
            "52cf75a492ce50b5395e9dec8526b538"
        );
    }
    fs::write(&p, b"hello\n").unwrap();
    {
        let mut f2 = fs::File::open(&p).unwrap();
        assert_eq!(
            anchor_digest(&mut f2, 6),
            "2ddbc3cbb24b7492fb9772efc6f67980"
        );
    }
    let _ = fs::remove_file(&p);
}

#[test]
fn t6_py_compact_formatter_matches_json_dumps() {
    let v = json!({
        "a": 1,
        "b": ["中文", "😀", "\x08\x0c\n\r\t\x01", {}, []]
    });
    assert_eq!(
        to_py_json(&v),
        r#"{"a": 1, "b": ["中文", "😀", "\b\f\n\r\t\u0001", {}, []]}"#
    );
}

#[test]
fn test_py_truthy_and_no_error() {
    assert!(!py_truthy(&json!(null)));
    assert!(!py_truthy(&json!(false)));
    assert!(!py_truthy(&json!(0)));
    assert!(!py_truthy(&json!(0.0)));
    assert!(!py_truthy(&json!("")));
    assert!(!py_truthy(&json!([])));
    assert!(!py_truthy(&json!({})));
    assert!(py_truthy(&json!(1)));
    assert!(py_truthy(&json!("0")));

    assert!(py_is_no_error(None));
    assert!(py_is_no_error(Some(&json!(null))));
    assert!(py_is_no_error(Some(&json!(false))));
    assert!(py_is_no_error(Some(&json!(""))));
    assert!(py_is_no_error(Some(&json!(0))));
    assert!(py_is_no_error(Some(&json!(0.0))));
    assert!(!py_is_no_error(Some(&json!(1))));
    assert!(!py_is_no_error(Some(&json!("err"))));
}

#[test]
fn test_step_re_and_parse_tok() {
    assert_eq!(find_step_index_hint(br#"{"step_index": 42}"#), Some(42));
    assert_eq!(
        find_step_index_hint(br#"{"text": "\"step_index\": 99", "step_index": -3}"#),
        Some(-3)
    );
    assert_eq!(parse_tok(Some(&json!("12:abcdef"))).unwrap(), Some((12, "abcdef".to_string())));
    assert_eq!(parse_tok(Some(&json!("-5:abc"))).unwrap(), Some((-5, "abc".to_string())));
    assert!(parse_tok(Some(&json!("--5:abc"))).is_err());
}

#[test]
fn test_fences_and_u8slice() {
    assert_eq!(open_fence("```rust\nfn main() {}"), "```");
    assert_eq!(open_fence("```rust\nfn main() {}\n```"), "");
    assert_eq!(u8slice("你好世界", 4), "你");
    let closed = close_fences("```js\nconst x = 1234567890;", 20);
    assert!(closed.len() <= 20);
    assert!(closed.ends_with("\n```"));
}

#[test]
fn test_parse_iso_timestamp_matches_cpython312() {
    assert_eq!(parse_iso_timestamp("2026-12-17T06:46:30Z"), Some(1797489990.0));
    assert_eq!(parse_iso_timestamp("2026-12-17T06:46:30.123456789Z"), Some(1797489990.123456));
    assert_eq!(parse_iso_timestamp("2026-12-17T06:46:30+08:00"), Some(1797461190.0));
    assert_eq!(parse_iso_timestamp("2026-12-17T06:46:30+0800"), Some(1797461190.0));
    assert_eq!(parse_iso_timestamp("2026-12-17 06:46:30"), Some(1797489990.0));
    assert_eq!(parse_iso_timestamp("2026-12-17"), Some(1797465600.0));
    assert_eq!(parse_iso_timestamp("2026-12-17T06:46:30z"), None);
    assert_eq!(parse_iso_timestamp("not-a-date"), None);
}

#[test]
fn test_path_guards_and_suffix() {
    assert!(safe_cid("abc-123"));
    assert!(!safe_cid("CON"));
    assert!(!safe_cid("nul.txt"));
    assert!(!safe_cid("a/b"));
    assert!(!safe_cid(" abc"));
    assert!(!safe_abs_path("\\\\server\\share\\x"));
    assert!(!safe_abs_path("//server/share/x"));
    assert!(!safe_abs_path("relative/path"));
    assert_eq!(py_purepath_suffix("foo."), "");
    assert_eq!(py_purepath_suffix(".env"), "");
    assert_eq!(py_purepath_stem(".env"), ".env");
    assert_eq!(py_purepath_suffix("a.tar.gz"), ".gz");
}

#[test]
fn test_redact_core_cases() {
    assert_eq!(redact("Bearer abc.def_123==").unwrap(), "Bearer [REDACTED]");
    assert_eq!(redact("password=hunter22").unwrap(), "password=[REDACTED]");
    assert_eq!(redact("const password = getPw()").unwrap(), "const password = getPw()");
    assert_eq!(redact("token: process.env.X").unwrap(), "token: process.env.X");
    assert_eq!(redact("api_key=$VAR").unwrap(), "api_key=$VAR");
    assert_eq!(redact("fn(secret=value)").unwrap(), "fn(secret=value)");
    assert_eq!(redact("export TOKEN=abcdef123").unwrap(), "export TOKEN=[REDACTED]");
    assert_eq!(
        redact(r#""client_secret": "xyz123456""#).unwrap(),
        r#""client_secret": "[REDACTED]""#
    );
}

#[test]
fn test_text_decode_utf16_compat() {
    let utf8_bom = b"\xEF\xBB\xBFhello";
    assert_eq!(decode_text_bytes(utf8_bom), "hello");
    let utf16_le = b"\xFF\xFEh\x00i\x00";
    assert_eq!(decode_text_bytes(utf16_le), "hi");
    let utf16_be = b"\xFE\xFF\x00h\x00i";
    assert_eq!(decode_text_bytes(utf16_be), "hi");
}

#[test]
fn test_constant_sets_match_python_source() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let py_path = manifest_dir
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("rehydrate")
        .join("rehydrate_after_compact.py");
    let py_src = fs::read_to_string(&py_path).expect("read rehydrate_after_compact.py");

    let extract_strings = |name: &str| -> HashSet<String> {
        let marker = format!("{} = ", name);
        let start = py_src.find(&marker).expect(name) + marker.len();
        let rest = &py_src[start..];
        let end = if rest.starts_with("frozenset({") {
            rest.find("})").unwrap() + 2
        } else if rest.starts_with('(') {
            rest.find(')').unwrap() + 1
        } else {
            rest.find('\n').unwrap()
        };
        let block = &rest[..end];
        let re = regex::Regex::new(r#""([^"]+)""#).unwrap();
        re.captures_iter(block)
            .map(|c| c.get(1).unwrap().as_str().to_string())
            .collect()
    };

    let check = |name: &str, rust_slice: &[&str]| {
        let py_set = extract_strings(name);
        let rs_set: HashSet<String> = rust_slice.iter().map(|s| s.to_string()).collect();
        assert_eq!(rs_set, py_set, "constant set mismatch for {}", name);
    };

    check("READ_TOOLS", READ_TOOLS);
    check("MODIFY_TOOLS", MODIFY_TOOLS);
    check("BATCH_MODIFY_TOOLS", BATCH_MODIFY_TOOLS);
    check("PATH_KEYS", PATH_KEYS);
    check("ERR_PREFIXES", ERR_PREFIXES);
    check("BLOCKED_DIRS", BLOCKED_DIRS);
    check("BLOCKED_NAMES", BLOCKED_NAMES);
    check("BLOCKED_EXTS", BLOCKED_EXTS);
    check("BINARY_EXTS", BINARY_EXTS);

    let mut expected_sr = extract_strings("BLOCKED_DIRS");
    for rm in ["node_modules", "__pycache__", "tmp", "temp"] {
        expected_sr.remove(rm);
    }
    let rs_sr: HashSet<String> = SENSITIVE_ROOTS.iter().map(|s| s.to_string()).collect();
    assert_eq!(rs_sr, expected_sr);
}

#[test]
fn test_session_digest_cli_and_streaming_boundaries() {
    use crate::cli::{parse_args, Command};
    use crate::digest::{scan_reader, scan_session_file, DEFAULT_TAIL_LINES, MAX_TAIL_LINES};
    use std::io::Cursor;

    assert_eq!(
        parse_args(vec![
            "acv-native".into(),
            "session-digest".into(),
            "--file".into(),
            "C:\\tmp\\t.jsonl".into(),
        ]),
        Command::SessionDigest {
            file: Some("C:\\tmp\\t.jsonl".into()),
            tail_lines: DEFAULT_TAIL_LINES,
        }
    );
    assert_eq!(
        parse_args(vec![
            "acv-native".into(),
            "session-digest".into(),
            "--file=C:\\tmp\\a.jsonl".into(),
            "--tail-lines=999".into(),
        ]),
        Command::SessionDigest {
            file: Some("C:\\tmp\\a.jsonl".into()),
            tail_lines: MAX_TAIL_LINES,
        }
    );
    assert_eq!(
        parse_args(vec![
            "acv-native".into(),
            "session-digest".into(),
            "--file".into(),
            "C:\\tmp\\a.jsonl".into(),
            "--tail-lines".into(),
            "0".into(),
        ]),
        Command::SessionDigest {
            file: Some("C:\\tmp\\a.jsonl".into()),
            tail_lines: 0,
        }
    );

    let empty = scan_reader(Cursor::new(b""), 32).unwrap();
    assert_eq!(empty.file_bytes, 0);
    assert_eq!(empty.total_lines, 0);
    assert_eq!(empty.non_empty_lines, 0);
    assert!(empty.tail_offsets.is_empty());

    let pad = "中".repeat(21842);
    let l1 = format!(r#"{{"msg":"{}<CONTEXT_SUMMARY>压缩完成"}}"#, pad);
    let l2 = r#"{"type":"context_compaction","state":"compacted","toolCalls":[{"toolName":"read_file"}]}"#;
    let l3 = r#"{"toolName":"invoke_subagent","note":"触发子代理"}"#;
    let l4 = r#"{"msg":"末尾无换行多字节中文🚀"}"#;
    let payload = format!("{}\r\n   \t \n{}\n{}\r\n{}", l1, l2, l3, l4);
    let bytes = payload.as_bytes();

    let d = scan_reader(Cursor::new(bytes), 2).unwrap();
    assert_eq!(d.file_bytes, bytes.len() as u64);
    assert_eq!(d.total_lines, 5);
    assert_eq!(d.non_empty_lines, 4);
    assert_eq!(d.compaction_count, 2);
    assert_eq!(d.tool_call_count, 2);
    assert_eq!(d.subagent_count, 1);
    assert_eq!(d.tail_offsets.len(), 2);

    let [s0, e0] = d.tail_offsets[0];
    let [s1, e1] = d.tail_offsets[1];
    assert_eq!(std::str::from_utf8(&bytes[s0 as usize..e0 as usize]).unwrap(), l3);
    assert_eq!(std::str::from_utf8(&bytes[s1 as usize..e1 as usize]).unwrap(), l4);

    assert_eq!(scan_session_file("", 8).unwrap_err(), "invalid_path");
    assert_eq!(scan_session_file("relative/t.jsonl", 8).unwrap_err(), "invalid_path");
    assert_eq!(scan_session_file("C:\\tmp\\NUL", 8).unwrap_err(), "invalid_path");
    let tmp_dir = std::env::temp_dir().join("acv-native-unit-tests");
    fs::create_dir_all(&tmp_dir).unwrap();
    let dir_str = tmp_dir.to_string_lossy().to_string();
    assert_eq!(scan_session_file(&dir_str, 8).unwrap_err(), "is_directory");
    let missing = tmp_dir.join(format!("acv_missing_digest_{}.jsonl", std::process::id()));
    assert_eq!(
        scan_session_file(&missing.to_string_lossy(), 8).unwrap_err(),
        "file_not_found"
    );

    let sample_file = tmp_dir.join(format!("acv_digest_ok_{}.jsonl", std::process::id()));
    fs::write(&sample_file, bytes).unwrap();
    let from_file = scan_session_file(&sample_file.to_string_lossy(), 4).unwrap();
    let _ = fs::remove_file(&sample_file);
    assert_eq!(from_file.file_bytes, d.file_bytes);
    assert_eq!(from_file.total_lines, d.total_lines);
    assert_eq!(from_file.non_empty_lines, d.non_empty_lines);
    assert_eq!(from_file.compaction_count, d.compaction_count);
    assert_eq!(from_file.tool_call_count, d.tool_call_count);
    assert_eq!(from_file.subagent_count, d.subagent_count);
    assert_eq!(from_file.tail_offsets.len(), 4);
}

#[test]
fn test_r9_05_open_rb_nofollow_allows_atomic_rename_while_open() {
    use crate::fsguard::open_rb_nofollow;
    use std::io::Read;

    let tmp_dir = std::env::temp_dir().join(format!(
        "acv-r905-share-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&tmp_dir).unwrap();
    let target = tmp_dir.join("transcript.jsonl");
    let replacement = tmp_dir.join("transcript.jsonl.tmp");
    fs::write(&target, b"{\"step_index\":1}\n").unwrap();
    fs::write(&replacement, b"{\"step_index\":1}\n{\"step_index\":2}\n").unwrap();

    let mut held = open_rb_nofollow(&target).expect("open_rb_nofollow should succeed");
    fs::rename(&replacement, &target).expect("atomic rename must not fail with os error 32");

    let mut old_content = String::new();
    held.read_to_string(&mut old_content).unwrap();
    assert!(old_content.contains("\"step_index\":1"));
    drop(held);

    let new_content = fs::read_to_string(&target).unwrap();
    assert!(new_content.contains("\"step_index\":2"));
    let _ = fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_r9_05_attach_tiff_checked_overflow_and_nofollow_guard() {
    use crate::attach::image::parse_image_dimensions;
    use crate::attach::pdf::{count_pdf_pages, PdfPageResult};
    use crate::attach::scan_item;

    let tmp_dir = std::env::temp_dir().join(format!(
        "acv-r905-attach-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&tmp_dir).unwrap();

    let mut bigtiff = Vec::new();
    bigtiff.extend_from_slice(b"II");
    bigtiff.extend_from_slice(&43u16.to_le_bytes());
    bigtiff.extend_from_slice(&8u16.to_le_bytes());
    bigtiff.extend_from_slice(&0u16.to_le_bytes());
    bigtiff.extend_from_slice(&(u64::MAX - 4).to_le_bytes());
    let bigtiff_path = tmp_dir.join("overflow-big.tif");
    fs::write(&bigtiff_path, &bigtiff).unwrap();
    assert_eq!(parse_image_dimensions(&bigtiff_path), None);

    let mut classic_tiff = Vec::new();
    classic_tiff.extend_from_slice(b"MM");
    classic_tiff.extend_from_slice(&42u16.to_be_bytes());
    classic_tiff.extend_from_slice(&u32::MAX.to_be_bytes());
    let classic_path = tmp_dir.join("overflow-classic.tif");
    fs::write(&classic_path, &classic_tiff).unwrap();
    assert_eq!(parse_image_dimensions(&classic_path), None);

    let dir_item = scan_item(&json!({ "key": "dir-k", "path": tmp_dir.to_string_lossy() }));
    assert_eq!(dir_item["status"], "unknown");
    assert_eq!(count_pdf_pages(&tmp_dir), PdfPageResult::Unrecognized);

    let real_png = tmp_dir.join("real.png");
    let mut png_bytes = Vec::new();
    png_bytes.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    png_bytes.extend_from_slice(&13u32.to_be_bytes());
    png_bytes.extend_from_slice(b"IHDR");
    png_bytes.extend_from_slice(&128u32.to_be_bytes());
    png_bytes.extend_from_slice(&64u32.to_be_bytes());
    fs::write(&real_png, &png_bytes).unwrap();
    assert_eq!(parse_image_dimensions(&real_png), Some((128, 64)));

    let link_png = tmp_dir.join("link.png");
    let symlink_created = {
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&real_png, &link_png).is_ok()
        }
        #[cfg(windows)]
        {
            std::os::windows::fs::symlink_file(&real_png, &link_png).is_ok()
        }
    };
    if symlink_created {
        assert_eq!(parse_image_dimensions(&link_png), None);
        let sym_res = scan_item(&json!({ "key": "sym-k", "path": link_png.to_string_lossy() }));
        assert_eq!(sym_res["status"], "unknown");
    }

    let _ = fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_r9_06_bounded_line_reader_deadline_giant_line_and_incomplete_tail() {
    use crate::hook::rehydrate::scan::{
        read_bounded_line, scan_transcript, BoundedLineRead, DEADLINE_CHECK_BYTES, MAX_LINE_BYTES,
    };
    use crate::hook::rehydrate::stream::stream_full;
    use serde_json::Map;
    use std::io::{BufReader, Cursor};
    use std::time::{Duration, Instant};

    let giant_line = format!("{}\n{}", "x".repeat(DEADLINE_CHECK_BYTES * 3), "{\"ok\":1}\n");
    let mut br = BufReader::with_capacity(8192, Cursor::new(giant_line.as_bytes()));
    let mut buf = Vec::new();
    let far = Instant::now() + Duration::from_secs(10);
    let r1 = read_bounded_line(&mut br, &mut buf, 1024, far).unwrap();
    assert_eq!(
        r1,
        BoundedLineRead::Line {
            bytes_read: (DEADLINE_CHECK_BYTES * 3 + 1) as u64,
            truncated: true
        }
    );
    assert!(buf.is_empty());
    let r2 = read_bounded_line(&mut br, &mut buf, 1024, far).unwrap();
    assert_eq!(
        r2,
        BoundedLineRead::Line {
            bytes_read: 9,
            truncated: false
        }
    );
    assert_eq!(buf, b"{\"ok\":1}\n");

    let mut br_expired = BufReader::with_capacity(8192, Cursor::new(giant_line.as_bytes()));
    let past = Instant::now().checked_sub(Duration::from_secs(1)).unwrap_or_else(Instant::now);
    let rt = read_bounded_line(&mut br_expired, &mut buf, 1024, past).unwrap();
    assert!(matches!(rt, BoundedLineRead::TimedOut { .. }));

    let tmp_dir = std::env::temp_dir().join(format!(
        "acv-r906-stream-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&tmp_dir).unwrap();

    let stream_path = tmp_dir.join("transcript_full.jsonl");
    let complete_u1 = r#"{"step_index":1,"type":"USER_INPUT","content":"first complete"}"#;
    let partial_u2 = r#"{"step_index":2,"type":"USER_INPUT","content":"incomplete tail without newline"}"#;
    fs::write(&stream_path, format!("{}\n{}", complete_u1, partial_u2)).unwrap();

    let seg = stream_full(
        &stream_path,
        None,
        "",
        10,
        false,
        Instant::now() + Duration::from_secs(10),
        "",
    )
    .unwrap();
    assert_eq!(seg.prompts, vec!["first complete".to_string()]);
    assert_eq!(seg.max_step, 1);

    let giant_path = tmp_dir.join("giant_transcript.jsonl");
    {
        use std::io::Write;
        let mut wf = fs::File::create(&giant_path).unwrap();
        wf.write_all(b"{\"step_index\":1,\"type\":\"USER_INPUT\",\"content\":\"before giant\"}\n")
            .unwrap();
        let chunk = vec![b'A'; 1024 * 1024];
        for _ in 0..17 {
            wf.write_all(&chunk).unwrap();
        }
        wf.write_all(b"\n").unwrap();
        wf.write_all(
            b"{\"step_index\":5,\"type\":\"CHECKPOINT\",\"created_at\":\"2026-12-24T00:00:00Z\"}\n",
        )
        .unwrap();
        wf.write_all(b"{\"step_index\":9,\"type\":\"USER_INPUT\",\"content\":\"half tail\"}")
            .unwrap();
        wf.flush().unwrap();
    }

    assert_eq!(MAX_LINE_BYTES, 16 * 1024 * 1024);
    let scan_res = scan_transcript(
        &giant_path,
        &Map::new(),
        Instant::now() + Duration::from_secs(10),
    )
    .unwrap();
    assert!(!scan_res.timed_out);
    assert_eq!(scan_res.latest_cp, Some(5));
    assert_eq!(scan_res.max_step, 5);

    let seg_giant = stream_full(
        &giant_path,
        Some(5),
        &cp_uid(5, Some(&json!("2026-12-24T00:00:00Z"))),
        4,
        true,
        Instant::now() + Duration::from_secs(10),
        "",
    )
    .unwrap();
    assert!(!seg_giant.timed_out);
    assert_eq!(seg_giant.prompts, vec!["before giant".to_string()]);
    assert_eq!(seg_giant.max_step, 5);
    assert!(seg_giant.found_target);

    let _ = fs::remove_dir_all(&tmp_dir);
}

#[test]
fn test_r9_06_nudge_lookback_one_byte_preserves_aligned_first_line() {
    use crate::hook::nudge::read_tail_records_with_window;

    let tmp_dir = std::env::temp_dir().join(format!(
        "acv-r906-nudge-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&tmp_dir).unwrap();
    let p = tmp_dir.join("transcript.jsonl");

    let l1 = r#"{"step_index":1,"type":"USER_INPUT","content":"head"}"#;
    let l2 = r#"{"step_index":2,"type":"PLANNER_RESPONSE","content":"aligned first"}"#;
    let l3 = r#"{"step_index":3,"type":"PLANNER_RESPONSE","content":"last"}"#;
    let body = format!("{}\n{}\n{}\n", l1, l2, l3);
    fs::write(&p, &body).unwrap();

    let aligned_window = (l2.len() + 1 + l3.len() + 1) as u64;
    let recs_aligned = read_tail_records_with_window(&p, aligned_window).unwrap();
    assert_eq!(recs_aligned.len(), 2);
    assert_eq!(recs_aligned[0]["step_index"], 2);
    assert_eq!(recs_aligned[1]["step_index"], 3);

    let mid_line_window = aligned_window - 5;
    let recs_mid = read_tail_records_with_window(&p, mid_line_window).unwrap();
    assert_eq!(recs_mid.len(), 1);
    assert_eq!(recs_mid[0]["step_index"], 3);

    let _ = fs::remove_dir_all(&tmp_dir);
}

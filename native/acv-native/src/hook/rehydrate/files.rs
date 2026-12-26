use regex::Regex;
use serde_json::{Map, Value};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Instant;

use crate::fsguard::{
    file_identity, is_link, is_reg_nosym, open_rb_nofollow, paths_equal, realpath,
    relative_parts_within, safe_abs_path,
};
use crate::hook::rehydrate::redact::redact;
use crate::hook::rehydrate::stream::Segment;
use crate::hook::Abort;
use crate::py::strs::{py_purepath_stem, py_purepath_suffix, py_splitlines, py_strip, u8slice};

pub const BLOCKED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "__pycache__",
    ".ssh",
    ".aws",
    ".gnupg",
    ".kube",
    ".docker",
    ".azure",
    ".pki",
    ".vault",
    ".system_generated",
    "tmp",
    "temp",
];

pub const SENSITIVE_ROOTS: &[&str] = &[
    ".git",
    ".ssh",
    ".aws",
    ".gnupg",
    ".kube",
    ".docker",
    ".azure",
    ".pki",
    ".vault",
    ".system_generated",
];

pub const BLOCKED_NAMES: &[&str] = &[
    ".env",
    ".envrc",
    ".npmrc",
    ".pypirc",
    ".netrc",
    ".git-credentials",
    ".pgpass",
    ".my.cnf",
    ".htpasswd",
    "kubeconfig",
    "token.json",
    "credentials.json",
    "application_default_credentials.json",
    "gcloud_credentials.json",
    "master.key",
    ".vault-token",
    ".bash_history",
    ".zsh_history",
    ".python_history",
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ed25519",
    "id_ecdsa_sk",
    "id_ed25519_sk",
];

pub const BLOCKED_EXTS: &[&str] = &[
    ".env",
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".ppk",
    ".p8",
    ".gpg",
    ".age",
    ".asc",
    ".jks",
    ".keystore",
    ".kdbx",
    ".crt",
    ".cer",
    ".der",
    ".csr",
    ".ovpn",
    ".tfvars",
    ".tfstate",
];

pub const BINARY_EXTS: &[&str] = &[
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".bmp",
    ".ico",
    ".tiff",
    ".tif",
    ".avif",
    ".mp3",
    ".wav",
    ".flac",
    ".ogg",
    ".aac",
    ".m4a",
    ".mp4",
    ".mov",
    ".avi",
    ".mkv",
    ".webm",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".eot",
    ".zip",
    ".tar",
    ".gz",
    ".tgz",
    ".bz2",
    ".xz",
    ".7z",
    ".rar",
    ".asar",
    ".exe",
    ".dll",
    ".so",
    ".dylib",
    ".bin",
    ".dat",
    ".wasm",
    ".class",
    ".jar",
    ".war",
    ".pyc",
    ".pyo",
    ".o",
    ".a",
    ".lib",
    ".obj",
    ".msi",
    ".dmg",
    ".pkg",
    ".deb",
    ".rpm",
    ".apk",
    ".ipa",
    ".iso",
    ".pdf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".sqlite",
    ".sqlite3",
    ".db",
    ".db-wal",
    ".db-shm",
    ".mdb",
    ".duckdb",
    ".parquet",
    ".pt",
    ".pth",
    ".onnx",
    ".safetensors",
    ".gguf",
    ".ckpt",
    ".pb",
    ".tflite",
    ".h5",
    ".hdf5",
    ".pkl",
    ".pickle",
    ".npy",
    ".npz",
];

const SSH_PREFIXES: &[&str] = &[
    "id_rsa.",
    "id_dsa.",
    "id_ecdsa.",
    "id_ed25519.",
    "id_ecdsa_sk.",
    "id_ed25519_sk.",
];

const SENSITIVE_STEM_PARTS: &[&str] = &[
    "secret",
    "credential",
    "service-account",
    "service_account",
    "firebase-adminsdk",
];

const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const POINTER_PROBE_BYTES: usize = 4096;
const POINTER_SPEC_CAP_BYTES: usize = 65536;

pub type FileSlot = (String, String);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RestoreFilesMode {
    Off,
    Pointers,
    Full,
}

pub fn restore_files_mode() -> RestoreFilesMode {
    let raw = std::env::var("AGY_REHYDRATE_RESTORE_FILES")
        .unwrap_or_else(|_| "pointers".to_string());
    let norm = py_strip(&raw).to_lowercase();
    match norm.as_str() {
        "0" | "off" | "none" | "false" => RestoreFilesMode::Off,
        "1" | "full" | "body" | "inline" | "true" => RestoreFilesMode::Full,
        _ => RestoreFilesMode::Pointers,
    }
}

struct InlineSanitizers {
    injection_tag_re: Regex,
    ctrl_char_re: Regex,
}

static INLINE_SAN: OnceLock<InlineSanitizers> = OnceLock::new();

fn inline_san() -> &'static InlineSanitizers {
    INLINE_SAN.get_or_init(|| InlineSanitizers {
        injection_tag_re: Regex::new(
            r"(?i)</?(?:system(?:message)?|user_request|additional_metadata|context_summary)\b[^>]*>|\[(?:LATEST ACTIVE USER TURN|POST-COMPACT REHYDRATION|EMPTY-RESPONSE RECOVERY GUARD)[^\]]*\]",
        )
        .unwrap(),
        ctrl_char_re: Regex::new(r"[\x00-\x1f\x7f]").unwrap(),
    })
}

pub fn clean_inline(s: &str, limit: usize) -> String {
    let san = inline_san();
    let step1 = san.injection_tag_re.replace_all(s, "");
    let step2 = san.ctrl_char_re.replace_all(&step1, " ");
    let replaced = step2.replace('`', "'");
    let trimmed = py_strip(&replaced);
    u8slice(trimmed, limit).to_string()
}

fn first_heading(txt: &str) -> String {
    for line in py_splitlines(txt) {
        let st = py_strip(line);
        if st.starts_with('#') {
            let stripped = py_strip(st.trim_start_matches('#'));
            let h = clean_inline(stripped, 96);
            if !h.is_empty() {
                return h;
            }
        }
    }
    String::new()
}

fn summarize_plan_pointer(disp: &str, txt: &str) -> String {
    let safe_disp = clean_inline(disp, 240);
    let h1 = first_heading(txt);
    let mut open_items: Vec<String> = Vec::new();
    for line in py_splitlines(txt) {
        let st = py_strip(line);
        if st.starts_with("- [ ]")
            || st.starts_with("* [ ]")
            || st.starts_with("- [/]")
            || st.starts_with("* [/]")
        {
            let cleaned_item = clean_inline(st, 110);
            if !cleaned_item.is_empty() {
                open_items.push(cleaned_item);
                if open_items.len() >= 4 {
                    break;
                }
            }
        }
    }
    let head = if h1.is_empty() {
        format!("- `{}`", safe_disp)
    } else {
        format!("- `{}` \u{2014} {}", safe_disp, h1)
    };
    if open_items.is_empty() {
        head
    } else {
        let body = open_items
            .into_iter()
            .map(|item| format!("  {}", item))
            .collect::<Vec<_>>()
            .join("\n");
        format!("{}\n{}", head, body)
    }
}

fn is_plan_doc(fname: &str, suffix_low: &str) -> bool {
    let nm = fname.to_lowercase();
    matches!(nm.as_str(), "plan.md" | "active-plan.md" | "implementation_plan.md")
        || (suffix_low == ".md" && nm.contains("plan"))
}

fn decode_utf8_incremental_strict(bytes: &[u8], is_final: bool) -> Option<String> {
    match std::str::from_utf8(bytes) {
        Ok(s) => Some(s.to_string()),
        Err(e) => {
            if !is_final && e.error_len().is_none() {
                std::str::from_utf8(&bytes[..e.valid_up_to()])
                    .ok()
                    .map(|s| s.to_string())
            } else {
                None
            }
        }
    }
}

fn path_as_posix(p: &Path) -> String {
    let raw = p.to_string_lossy();
    #[cfg(windows)]
    {
        raw.replace('\\', "/")
    }
    #[cfg(not(windows))]
    {
        raw.into_owned()
    }
}

pub fn eligible_files(
    segments: &[Segment],
    payload: &Map<String, Value>,
    do_redact: bool,
    mode: RestoreFilesMode,
    deadline: Instant,
) -> Result<(Vec<FileSlot>, Vec<FileSlot>, Vec<FileSlot>), Abort> {
    let mut raw_roots: Vec<String> = Vec::new();
    match payload.get("workspacePaths") {
        Some(Value::Array(arr)) => {
            for x in arr {
                if let Value::String(s) = x {
                    raw_roots.push(s.clone());
                }
            }
        }
        Some(Value::String(s)) => {
            raw_roots.push(s.clone());
        }
        _ => {}
    }

    if let Ok(allow) = std::env::var("AGY_REHYDRATE_ALLOW_DIRS") {
        let sep = if cfg!(windows) { ';' } else { ':' };
        for x in allow.split(sep) {
            if !py_strip(x).is_empty() {
                raw_roots.push(x.to_string());
            }
        }
    }

    let mut roots: Vec<PathBuf> = Vec::new();
    for raw in &raw_roots {
        if Instant::now() > deadline {
            break;
        }
        let p = Path::new(raw);
        if safe_abs_path(raw) && !is_link(p) && p.is_dir() {
            if let Ok(rp) = realpath(p) {
                let name_low = rp
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_lowercase())
                    .unwrap_or_default();
                if !SENSITIVE_ROOTS.contains(&name_low.as_str())
                    && !roots.iter().any(|r| paths_equal(r, &rp))
                {
                    roots.push(rp);
                }
            }
        }
    }

    let mut art_roots: Vec<PathBuf> = Vec::new();
    if let Some(Value::String(raw_art)) = payload.get("artifactDirectoryPath") {
        if !py_strip(raw_art).is_empty()
            && safe_abs_path(raw_art)
            && !is_link(Path::new(raw_art))
            && Path::new(raw_art).is_dir()
        {
            if let Ok(arp) = realpath(Path::new(raw_art)) {
                let name_low = arp
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_lowercase())
                    .unwrap_or_default();
                if !SENSITIVE_ROOTS.contains(&name_low.as_str()) {
                    art_roots.push(arp);
                }
            }
        }
    }

    let mut seen: Vec<PathBuf> = Vec::new();
    let mut specs: Vec<FileSlot> = Vec::new();
    let mut mods: Vec<FileSlot> = Vec::new();
    let mut reads: Vec<FileSlot> = Vec::new();
    let plan_limit: usize = 2;
    let spec_limit: usize = if mode == RestoreFilesMode::Pointers { 6 } else { 3 };
    let ws_limit: usize = if mode == RestoreFilesMode::Pointers { 8 } else { 3 };

    let mut try_add = |raw: &str,
                       specs_ref: &mut Vec<FileSlot>,
                       bucket: &mut Vec<FileSlot>,
                       limit: usize,
                       allow_art: bool|
     -> Result<(), Abort> {
        if (roots.is_empty() && !(allow_art && !art_roots.is_empty()))
            || !safe_abs_path(raw)
            || !is_reg_nosym(Path::new(raw))
            || Instant::now() > deadline
        {
            return Ok(());
        }
        let Ok(rp) = realpath(Path::new(raw)) else {
            return Ok(());
        };
        let mut ws_rel: Option<Vec<String>> = None;
        for r in &roots {
            if let Some(parts) = relative_parts_within(&rp, r) {
                ws_rel = Some(parts);
                break;
            }
        }
        let mut art_rel: Option<Vec<String>> = None;
        if ws_rel.is_none() && allow_art {
            for r in &art_roots {
                if let Some(parts) = relative_parts_within(&rp, r) {
                    art_rel = Some(parts);
                    break;
                }
            }
        }
        let is_from_art = ws_rel.is_none() && art_rel.is_some();
        let Some(parts) = ws_rel.or(art_rel) else {
            return Ok(());
        };
        if seen.iter().any(|s| paths_equal(s, &rp)) {
            return Ok(());
        }

        let dir_parts_low: Vec<String> = parts[..parts.len().saturating_sub(1)]
            .iter()
            .map(|p| p.to_lowercase())
            .collect();
        if dir_parts_low
            .iter()
            .any(|p| BLOCKED_DIRS.contains(&p.as_str()))
        {
            return Ok(());
        }
        if dir_parts_low
            .windows(2)
            .any(|w| w[0] == ".config" && w[1] == "gcloud")
        {
            return Ok(());
        }

        let fname = rp.file_name().and_then(|s| s.to_str()).unwrap_or("");
        let nm = fname.to_lowercase();
        let suffix = py_purepath_suffix(fname).to_lowercase();
        let stem = py_purepath_stem(fname).to_lowercase();

        if BLOCKED_NAMES.contains(&nm.as_str())
            || nm.starts_with(".env.")
            || nm.contains(".tfstate")
            || SSH_PREFIXES.iter().any(|p| nm.starts_with(p))
            || SENSITIVE_STEM_PARTS.iter().any(|s| stem.contains(s))
            || BLOCKED_EXTS.contains(&suffix.as_str())
            || BINARY_EXTS.contains(&suffix.as_str())
        {
            return Ok(());
        }

        let is_plan = is_plan_doc(fname, &suffix);
        let upper_name = fname.to_uppercase();
        let is_spec = upper_name == "SKILL.MD"
            || (suffix == ".md" && (upper_name.contains("SPEC") || upper_name.contains("PLAN")));
        if is_from_art && !(is_plan || is_spec) {
            return Ok(());
        }
        let is_spec_or_plan = is_spec || is_plan;
        let cap = if is_spec_or_plan { spec_limit } else { limit };
        let dst = if is_spec_or_plan { specs_ref } else { bucket };
        if dst.len() >= cap {
            return Ok(());
        }

        let disp = if is_from_art {
            path_as_posix(&rp)
        } else {
            parts.join("/")
        };

        if mode == RestoreFilesMode::Pointers && !is_spec_or_plan {
            let Ok(mut f) = open_rb_nofollow(&rp) else {
                return Ok(());
            };
            let Ok(id) = file_identity(&f) else {
                return Ok(());
            };
            if id.size > MAX_FILE_BYTES {
                return Ok(());
            }
            let mut head = Vec::new();
            if f.by_ref()
                .take(POINTER_PROBE_BYTES as u64)
                .read_to_end(&mut head)
                .is_err()
            {
                return Ok(());
            }
            if head.contains(&0u8) {
                return Ok(());
            }
            if decode_utf8_incremental_strict(&head, id.size <= POINTER_PROBE_BYTES as u64).is_none()
            {
                return Ok(());
            }
            seen.push(rp);
            dst.push((disp, String::new()));
            return Ok(());
        }

        let read_cap: usize = if mode == RestoreFilesMode::Pointers {
            POINTER_SPEC_CAP_BYTES
        } else {
            MAX_FILE_BYTES as usize
        };
        let Ok(mut f) = open_rb_nofollow(&rp) else {
            return Ok(());
        };
        let Ok(id) = file_identity(&f) else {
            return Ok(());
        };
        if id.size > MAX_FILE_BYTES {
            return Ok(());
        }
        let mut buf = Vec::new();
        if f.by_ref()
            .take((read_cap as u64) + 1)
            .read_to_end(&mut buf)
            .is_err()
        {
            return Ok(());
        }
        if (mode != RestoreFilesMode::Pointers && (buf.len() as u64) > MAX_FILE_BYTES)
            || buf.contains(&0u8)
        {
            return Ok(());
        }
        let slice_len = buf.len().min(read_cap);
        let decoded_opt = if mode == RestoreFilesMode::Pointers {
            decode_utf8_incremental_strict(&buf[..slice_len], buf.len() <= read_cap)
        } else {
            std::str::from_utf8(&buf[..slice_len])
                .ok()
                .map(|s| s.to_string())
        };
        let Some(txt) = decoded_opt else {
            return Ok(());
        };
        let clean_txt = if do_redact { redact(&txt)? } else { txt };
        seen.push(rp);
        if mode == RestoreFilesMode::Pointers {
            let summary = if is_plan {
                summarize_plan_pointer(&disp, &clean_txt)
            } else {
                let h1 = first_heading(&clean_txt);
                let safe_disp = clean_inline(&disp, 240);
                if h1.is_empty() {
                    format!("- `{}`", safe_disp)
                } else {
                    format!("- `{}` \u{2014} {}", safe_disp, h1)
                }
            };
            dst.push((disp, summary));
        } else {
            dst.push((disp, clean_txt));
        }
        Ok(())
    };

    if mode == RestoreFilesMode::Pointers {
        let mut probes: Vec<PathBuf> = Vec::new();
        for wr in &roots {
            probes.push(wr.join(".agents").join("active-plan.md"));
            probes.push(wr.join("PLAN.md"));
        }
        for ar in &art_roots {
            probes.push(ar.join("PLAN.md"));
            probes.push(ar.join("implementation_plan.md"));
        }
        let mut dummy_bucket: Vec<FileSlot> = Vec::new();
        for probe in &probes {
            if specs.len() >= plan_limit {
                break;
            }
            if is_reg_nosym(probe) {
                if let Some(raw_s) = probe.to_str() {
                    try_add(raw_s, &mut specs, &mut dummy_bucket, plan_limit, true)?;
                }
            }
        }
    }

    let allow_art_segs = mode == RestoreFilesMode::Pointers;
    let all_mods: Vec<&str> = segments
        .iter()
        .flat_map(|s| s.mods.iter().map(|x| x.as_str()))
        .collect();
    for raw in all_mods.into_iter().rev() {
        try_add(raw, &mut specs, &mut mods, ws_limit, allow_art_segs)?;
    }

    let all_reads: Vec<&str> = segments
        .iter()
        .flat_map(|s| s.reads.iter().map(|x| x.as_str()))
        .collect();
    for raw in all_reads.into_iter().rev() {
        try_add(raw, &mut specs, &mut reads, ws_limit, allow_art_segs)?;
    }

    Ok((specs, mods, reads))
}

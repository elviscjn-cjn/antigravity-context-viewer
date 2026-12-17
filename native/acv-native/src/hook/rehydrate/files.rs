use serde_json::{Map, Value};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Instant;

use crate::fsguard::{
    file_identity, is_link, is_reg_nosym, open_rb_nofollow, paths_equal, realpath,
    relative_parts_within, safe_abs_path,
};
use crate::hook::rehydrate::redact::redact;
use crate::hook::rehydrate::stream::Segment;
use crate::hook::Abort;
use crate::py::strs::{py_purepath_stem, py_purepath_suffix, py_strip};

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

pub type FileSlot = (String, String);

/// 对齐 rehydrate_after_compact.py `_eligible_files`（第 549-601 行）
pub fn eligible_files(
    segments: &[Segment],
    payload: &Map<String, Value>,
    do_redact: bool,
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

    let mut seen: Vec<PathBuf> = Vec::new();
    let mut specs: Vec<FileSlot> = Vec::new();
    let mut mods: Vec<FileSlot> = Vec::new();
    let mut reads: Vec<FileSlot> = Vec::new();

    let mut try_add = |raw: &str,
                       specs_ref: &mut Vec<FileSlot>,
                       bucket: &mut Vec<FileSlot>,
                       limit: usize|
     -> Result<(), Abort> {
        if roots.is_empty()
            || !safe_abs_path(raw)
            || !is_reg_nosym(Path::new(raw))
            || Instant::now() > deadline
        {
            return Ok(());
        }
        let Ok(rp) = realpath(Path::new(raw)) else {
            return Ok(());
        };
        let mut rel_parts: Option<Vec<String>> = None;
        for r in &roots {
            if let Some(parts) = relative_parts_within(&rp, r) {
                rel_parts = Some(parts);
                break;
            }
        }
        let Some(parts) = rel_parts else {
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

        let fname = rp
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("");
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

        let upper_name = fname.to_uppercase();
        let is_spec = upper_name == "SKILL.MD"
            || (suffix == ".md" && (upper_name.contains("SPEC") || upper_name.contains("PLAN")));
        let dst = if is_spec { specs_ref } else { bucket };
        if dst.len() >= limit {
            return Ok(());
        }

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
            .take(MAX_FILE_BYTES + 1)
            .read_to_end(&mut buf)
            .is_err()
        {
            return Ok(());
        }
        if buf.len() as u64 > MAX_FILE_BYTES || buf.contains(&0u8) {
            return Ok(());
        }
        let Ok(txt) = String::from_utf8(buf) else {
            return Ok(());
        };
        let final_txt = if do_redact { redact(&txt)? } else { txt };
        seen.push(rp);
        dst.push((parts.join("/"), final_txt));
        Ok(())
    };

    let all_mods: Vec<&str> = segments
        .iter()
        .flat_map(|s| s.mods.iter().map(|x| x.as_str()))
        .collect();
    for raw in all_mods.into_iter().rev() {
        try_add(raw, &mut specs, &mut mods, 3)?;
    }

    let all_reads: Vec<&str> = segments
        .iter()
        .flat_map(|s| s.reads.iter().map(|x| x.as_str()))
        .collect();
    for raw in all_reads.into_iter().rev() {
        try_add(raw, &mut specs, &mut reads, 3)?;
    }

    Ok((specs, mods, reads))
}

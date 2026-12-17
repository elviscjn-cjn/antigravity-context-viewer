use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn lf_sha256(path: &Path) -> Option<String> {
    let raw = fs::read(path).ok()?;
    let mut normalized = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        if raw[i] == b'\r' && i + 1 < raw.len() && raw[i + 1] == b'\n' {
            normalized.push(b'\n');
            i += 2;
        } else {
            normalized.push(raw[i]);
            i += 1;
        }
    }
    let mut hasher = Sha256::new();
    hasher.update(&normalized);
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        hex.push_str(&format!("{:02x}", b));
    }
    Some(hex)
}

fn read_product_version(pkg_path: &Path) -> String {
    let Ok(raw) = fs::read_to_string(pkg_path) else {
        return "0.0.0-dev".to_string();
    };
    // 简单解析 package.json 顶层 "version": "..." 字段，避免引入构建期 JSON 依赖
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("\"version\"") {
            let rest = rest.trim_start();
            if let Some(rest) = rest.strip_prefix(':') {
                let rest = rest.trim_start();
                if let Some(rest) = rest.strip_prefix('"') {
                    if let Some(end) = rest.find('"') {
                        return rest[..end].to_string();
                    }
                }
            }
        }
    }
    "0.0.0-dev".to_string()
}

fn read_const_pin(version_rs: &Path, const_name: &str) -> Option<String> {
    let raw = fs::read_to_string(version_rs).ok()?;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.contains(const_name) && trimmed.contains('=') {
            if let Some(first_q) = trimmed.find('"') {
                let after = &trimmed[first_q + 1..];
                if let Some(second_q) = after.find('"') {
                    return Some(after[..second_q].to_string());
                }
            }
        }
    }
    None
}

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap_or_default());
    let repo_root = manifest_dir
        .parent()
        .and_then(|p| p.parent())
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| manifest_dir.clone());

    let target = env::var("TARGET").unwrap_or_else(|_| "unknown".to_string());
    let profile = env::var("PROFILE").unwrap_or_else(|_| "debug".to_string());
    let git_sha = env::var("ACV_GIT_SHA").unwrap_or_else(|_| "unknown".to_string());

    let pkg_path = repo_root.join("package.json");
    let rehydrate_py = repo_root.join("rehydrate").join("rehydrate_after_compact.py");
    let nudge_py = repo_root.join("rehydrate").join("silent_turn_nudge.py");
    let attach_py = repo_root.join("lib").join("attachment_scan.py");
    let version_rs = manifest_dir.join("src").join("version.rs");

    println!("cargo:rerun-if-changed={}", pkg_path.display());
    println!("cargo:rerun-if-changed={}", rehydrate_py.display());
    println!("cargo:rerun-if-changed={}", nudge_py.display());
    println!("cargo:rerun-if-changed={}", attach_py.display());
    println!("cargo:rerun-if-changed={}", version_rs.display());
    println!("cargo:rerun-if-env-changed=ACV_GIT_SHA");

    let product_version = read_product_version(&pkg_path);
    println!("cargo:rustc-env=ACV_TARGET={}", target);
    println!("cargo:rustc-env=ACV_PROFILE={}", profile);
    println!("cargo:rustc-env=ACV_GIT_SHA={}", git_sha);
    println!("cargo:rustc-env=ACV_PRODUCT_VERSION={}", product_version);

    let checks = [
        ("rehydrate_after_compact.py", &rehydrate_py, "PINNED_REHYDRATE"),
        ("silent_turn_nudge.py", &nudge_py, "PINNED_NUDGE"),
        ("attachment_scan.py", &attach_py, "PINNED_ATTACH"),
    ];
    for (label, py_path, const_name) in checks {
        if let (Some(actual), Some(pinned)) = (lf_sha256(py_path), read_const_pin(&version_rs, const_name)) {
            if actual != pinned {
                println!(
                    "cargo:warning=Parity pin mismatch for {}: src/version.rs has {}, current file LF sha256 is {}",
                    label, pinned, actual
                );
            }
        }
    }
}

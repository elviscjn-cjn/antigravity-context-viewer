use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::time::Instant;

use crate::py::strs::py_strip;

pub fn is_reserved_name(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or("");
    let trimmed = base.trim_end_matches(|c| c == ' ' || c == '.');
    let upper = trimmed.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

pub fn safe_cid(cid: &str) -> bool {
    if cid.is_empty() || cid.contains('\0') {
        return false;
    }
    if cid != py_strip(cid) {
        return false;
    }
    if cid.contains('/') || cid.contains('\\') || cid == "." || cid == ".." {
        return false;
    }
    !is_reserved_name(cid)
}

pub fn safe_abs_path(raw: &str) -> bool {
    if raw.is_empty() || raw.contains('\0') || raw.starts_with("//") || raw.starts_with("\\\\") {
        return false;
    }
    #[cfg(windows)]
    {
        let bytes = raw.as_bytes();
        if bytes.len() < 3
            || !bytes[0].is_ascii_alphabetic()
            || bytes[1] != b':'
            || !(bytes[2] == b'/' || bytes[2] == b'\\')
        {
            return false;
        }
    }
    #[cfg(not(windows))]
    {
        if !raw.starts_with('/') {
            return false;
        }
    }
    for (idx, part) in raw
        .split(|c| c == '/' || c == '\\')
        .filter(|p| !p.is_empty())
        .enumerate()
    {
        #[cfg(windows)]
        {
            let pb = part.as_bytes();
            if idx == 0 && pb.len() == 2 && pb[1] == b':' {
                continue;
            }
        }
        #[cfg(not(windows))]
        let _ = idx;
        if part == ".." || is_reserved_name(part) {
            return false;
        }
    }
    true
}

pub fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        if let Ok(up) = std::env::var("USERPROFILE") {
            if !up.is_empty() {
                return Some(PathBuf::from(up));
            }
        }
        let drive = std::env::var("HOMEDRIVE").unwrap_or_default();
        let hpath = std::env::var("HOMEPATH").unwrap_or_default();
        if !hpath.is_empty() {
            return Some(PathBuf::from(format!("{}{}", drive, hpath)));
        }
        None
    }
    #[cfg(not(windows))]
    {
        std::env::var("HOME")
            .ok()
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
    }
}

pub fn is_link(p: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(p) else {
        return false;
    };
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            return true;
        }
    }
    false
}

pub fn is_reg_nosym(path: &Path) -> bool {
    if is_link(path) {
        return false;
    }
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && is_link(parent) {
            return false;
        }
    }
    match fs::symlink_metadata(path) {
        Ok(meta) => meta.file_type().is_file(),
        Err(_) => false,
    }
}

pub fn open_rb_nofollow(path: &Path) -> io::Result<File> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let file = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW)
            .open(path)?;
        let meta = file.metadata()?;
        if !meta.file_type().is_file() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "not regular"));
        }
        Ok(file)
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        const FILE_SHARE_ALL: u32 = 0x7;
        let file = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_ALL)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path)?;
        let meta = file.metadata()?;
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 || !meta.file_type().is_file()
        {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "not regular"));
        }
        Ok(file)
    }
}

pub fn realpath(p: &Path) -> io::Result<PathBuf> {
    dunce::canonicalize(p)
}

#[derive(Debug, Clone, Copy)]
pub struct FileIdentity {
    pub size: u64,
    pub ino: u64,
    pub dev: u64,
    pub mtime_ns: i64,
}

pub fn file_identity(file: &File) -> io::Result<FileIdentity> {
    let meta = file.metadata()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let mtime_ns = meta
            .mtime()
            .saturating_mul(1_000_000_000)
            .saturating_add(meta.mtime_nsec());
        Ok(FileIdentity {
            size: meta.len(),
            ino: meta.ino(),
            dev: meta.dev(),
            mtime_ns,
        })
    }
    #[cfg(windows)]
    {
        use std::mem::MaybeUninit;
        use std::os::windows::fs::MetadataExt;
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
        };

        let mut info = MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::zeroed();
        let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, info.as_mut_ptr()) };
        if ok == 0 {
            return Err(io::Error::last_os_error());
        }
        let info = unsafe { info.assume_init() };
        let ino = ((info.nFileIndexHigh as u64) << 32) | (info.nFileIndexLow as u64);
        let dev = info.dwVolumeSerialNumber as u64;
        let ticks = meta.last_write_time() as i128;
        let unix_ticks = ticks - 116_444_736_000_000_000i128;
        let mtime_ns = (unix_ticks * 100) as i64;
        Ok(FileIdentity {
            size: meta.len(),
            ino,
            dev,
            mtime_ns,
        })
    }
}

fn path_components_norm(p: &Path) -> Vec<String> {
    p.components()
        .map(|c| {
            let s = match c {
                Component::Prefix(pre) => pre.as_os_str().to_string_lossy().into_owned(),
                Component::RootDir => "/".to_string(),
                Component::CurDir => ".".to_string(),
                Component::ParentDir => "..".to_string(),
                Component::Normal(n) => n.to_string_lossy().into_owned(),
            };
            #[cfg(windows)]
            {
                s.to_lowercase()
            }
            #[cfg(not(windows))]
            {
                s
            }
        })
        .collect()
}

pub fn paths_equal(a: &Path, b: &Path) -> bool {
    path_components_norm(a) == path_components_norm(b)
}

pub fn relative_parts_within(target: &Path, root: &Path) -> Option<Vec<String>> {
    let t_norm = path_components_norm(target);
    let r_norm = path_components_norm(root);
    if t_norm.len() <= r_norm.len() {
        return None;
    }
    if t_norm[..r_norm.len()] != r_norm[..] {
        return None;
    }
    let orig: Vec<String> = target
        .components()
        .skip(r_norm.len())
        .filter_map(|c| match c {
            Component::Normal(n) => Some(n.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    if orig.is_empty() {
        None
    } else {
        Some(orig)
    }
}

static MONO_BASE: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();

fn monotonic_ns_approx() -> u128 {
    let base = MONO_BASE.get_or_init(Instant::now);
    base.elapsed().as_nanos()
}

pub fn save_state_atomic(path: &Path, tmp_prefix: &str, content: &[u8]) -> bool {
    let Some(parent) = path.parent() else {
        return false;
    };
    if is_link(path) || is_link(parent) {
        return false;
    }
    let pid = std::process::id();
    let ns = monotonic_ns_approx();
    let tmp = parent.join(format!(".{}.{}.{}.tmp", tmp_prefix, pid, ns));
    let res = (|| -> io::Result<()> {
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut wf = opts.open(&tmp)?;
        wf.write_all(content)?;
        wf.flush()?;
        drop(wf);

        if is_link(path) || is_link(parent) {
            let _ = fs::remove_file(&tmp);
            return Err(io::Error::new(io::ErrorKind::PermissionDenied, "symlink"));
        }
        fs::rename(&tmp, path)?;
        Ok(())
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
        false
    } else {
        true
    }
}

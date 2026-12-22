use crate::digest::{DEFAULT_TAIL_LINES, MAX_TAIL_LINES};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    Version { json: bool },
    HookRehydrate,
    HookSilentNudge,
    AttachmentScan { json_lines: bool },
    SessionDigest { file: Option<String>, tail_lines: usize },
    #[cfg(feature = "parity-dev")]
    Dev { func: String },
    Unknown,
}

impl Command {
    pub fn is_hook(&self) -> bool {
        matches!(self, Command::HookRehydrate | Command::HookSilentNudge)
    }
}

fn parse_tail_lines(raw: &str) -> usize {
    match raw.trim().parse::<usize>() {
        Ok(v) => v.min(MAX_TAIL_LINES),
        Err(_) => DEFAULT_TAIL_LINES,
    }
}

/// 手写参数解析：未知参数均被忽略，确保 Hook 子命令不会因扩展标志失败
pub fn parse_args<I: IntoIterator<Item = String>>(iter: I) -> Command {
    let args: Vec<String> = iter.into_iter().skip(1).collect();
    if args.is_empty() {
        return Command::Unknown;
    }
    match args[0].as_str() {
        "version" | "--version" | "-V" => {
            let json = args[1..].iter().any(|a| a == "--json");
            Command::Version { json }
        }
        "hook" => match args.get(1).map(|s| s.as_str()) {
            Some("rehydrate") => Command::HookRehydrate,
            Some("silent-nudge") => Command::HookSilentNudge,
            _ => Command::Unknown,
        },
        "attachment-scan" => {
            let json_lines = args[1..].iter().any(|a| a == "--json-lines");
            Command::AttachmentScan { json_lines }
        }
        "session-digest" => {
            let mut file: Option<String> = None;
            let mut tail_lines: usize = DEFAULT_TAIL_LINES;
            let mut i = 1usize;
            while i < args.len() {
                let a = args[i].as_str();
                if a == "--file" {
                    if let Some(val) = args.get(i + 1) {
                        file = Some(val.clone());
                        i += 2;
                        continue;
                    }
                } else if let Some(val) = a.strip_prefix("--file=") {
                    file = Some(val.to_string());
                } else if a == "--tail-lines" {
                    if let Some(val) = args.get(i + 1) {
                        tail_lines = parse_tail_lines(val);
                        i += 2;
                        continue;
                    }
                } else if let Some(val) = a.strip_prefix("--tail-lines=") {
                    tail_lines = parse_tail_lines(val);
                }
                i += 1;
            }
            Command::SessionDigest { file, tail_lines }
        }
        #[cfg(feature = "parity-dev")]
        "dev" => {
            let func = args.get(1).cloned().unwrap_or_default();
            Command::Dev { func }
        }
        _ => Command::Unknown,
    }
}

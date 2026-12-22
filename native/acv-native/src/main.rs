mod attach;
mod cli;
mod digest;
mod emit;
mod fsguard;
mod hook;
mod py;
mod version;
#[cfg(test)]
mod unit_tests;

use std::process;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use cli::{parse_args, Command};
use emit::emit_hook_empty_once;

static IS_HOOK_CMD: AtomicBool = AtomicBool::new(false);

fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        if std::env::var("ACV_NATIVE_DEBUG").as_deref() == Ok("1") {
            eprintln!("acv-native panic: {}", info);
        }
        if IS_HOOK_CMD.load(Ordering::SeqCst) {
            emit_hook_empty_once();
            process::exit(0);
        } else {
            process::exit(70);
        }
    }));
}

#[cfg(feature = "parity-dev")]
fn run_dev(func: &str) -> i32 {
    use std::io::{self, Read, Write};
    if func == "redact" {
        let mut raw = Vec::new();
        if io::stdin().read_to_end(&mut raw).is_err() {
            return 1;
        }
        let s = String::from_utf8_lossy(&raw);
        match hook::rehydrate::redact::redact(&s) {
            Ok(out) => {
                let mut w = io::stdout().lock();
                let _ = w.write_all(out.as_bytes());
                let _ = w.flush();
                0
            }
            Err(_) => 2,
        }
    } else {
        64
    }
}

fn dispatch(cmd: Command) -> i32 {
    #[cfg(feature = "parity-dev")]
    if std::env::var("ACV_NATIVE_TEST_PANIC").as_deref() == Ok("1") {
        panic!("intentional parity-dev panic test");
    }

    match cmd {
        Command::Version { json } => {
            version::run_version(json);
            0
        }
        Command::HookRehydrate => {
            hook::rehydrate::run_rehydrate();
            0
        }
        Command::HookSilentNudge => {
            hook::nudge::run_silent_nudge();
            0
        }
        Command::AttachmentScan { json_lines } => attach::run_attachment_scan(json_lines),
        Command::SessionDigest {
            ref file,
            tail_lines,
        } => digest::run_session_digest(file.as_deref(), tail_lines),
        #[cfg(feature = "parity-dev")]
        Command::Dev { ref func } => run_dev(func),
        Command::Unknown => {
            // 未知子命令安全退出
            0
        }
    }
}

fn main() {
    let cmd = parse_args(std::env::args());
    IS_HOOK_CMD.store(cmd.is_hook(), Ordering::SeqCst);
    install_panic_hook();

    // 在 64 MiB 栈的工作线程上执行业务，避免 990 层嵌套 JSON 触发默认栈溢出
    let handle = thread::Builder::new()
        .name("acv-worker".to_string())
        .stack_size(64 * 1024 * 1024)
        .spawn(move || dispatch(cmd));

    let code = match handle {
        Ok(h) => match h.join() {
            Ok(c) => c,
            Err(_) => {
                if IS_HOOK_CMD.load(Ordering::SeqCst) {
                    emit_hook_empty_once();
                    0
                } else {
                    70
                }
            }
        },
        Err(_) => {
            if IS_HOOK_CMD.load(Ordering::SeqCst) {
                emit_hook_empty_once();
                0
            } else {
                70
            }
        }
    };
    process::exit(code);
}

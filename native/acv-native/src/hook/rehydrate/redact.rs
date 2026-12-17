use fancy_regex::{Captures, Regex as FancyRegex, RegexBuilder as FancyRegexBuilder};
use regex::Regex;
use std::sync::OnceLock;

use crate::hook::Abort;
use crate::py::strs::py_prefix_chars;

const BACKTRACK_LIMIT: usize = 50_000_000;

struct RedactMatchers {
    simple: Vec<(Regex, &'static str)>,
    quoted_kv: FancyRegex,
    unquoted_kv: FancyRegex,
    code_decl: Regex,
    code_prop: Regex,
    ident_full: Regex,
}

static MATCHERS: OnceLock<RedactMatchers> = OnceLock::new();

fn matchers() -> &'static RedactMatchers {
    MATCHERS.get_or_init(|| {
        let simple = vec![
            (
                Regex::new(r"(?i)\bBearer\s+[A-Za-z0-9\-._~+/]+=*").unwrap(),
                "Bearer [REDACTED]",
            ),
            (
                Regex::new(r"\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b").unwrap(),
                "[REDACTED_KEY]",
            ),
            (
                Regex::new(r"\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]{16,}\b").unwrap(),
                "[REDACTED_TOKEN]",
            ),
            (
                Regex::new(r"\bAKIA[0-9A-Z]{16}\b").unwrap(),
                "[REDACTED_AWS_KEY]",
            ),
            (
                Regex::new(r"\bAIza[0-9A-Za-z\-_]{20,}\b").unwrap(),
                "[REDACTED_GCP_KEY]",
            ),
            (
                Regex::new(r"\bxox[baprs]-[0-9A-Za-z\-]{10,}\b").unwrap(),
                "[REDACTED_SLACK_TOKEN]",
            ),
            (
                Regex::new(r"\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b")
                    .unwrap(),
                "[REDACTED_JWT]",
            ),
        ];

        // 对齐 rehydrate_after_compact.py 第 55 行
        let quoted_kv = FancyRegexBuilder::new(
            r#"(?i)(["']?\b(?:[A-Za-z0-9_.-]*?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer[_-]?token|id[_-]?token|client[_-]?secret|private[_-]?key|secret[_-]?key|password|passwd)|token|secret)\b["']?\s*(?<![=!<>])[:=](?!=)\s*)(["'])(?!\[REDACTED)([^"'\r\n]{6,})\2"#,
        )
        .backtrack_limit(BACKTRACK_LIMIT)
        .build()
        .unwrap();

        // 对齐 rehydrate_after_compact.py 第 57-59 行
        let unquoted_kv = FancyRegexBuilder::new(
            r#"(?im)(\b(?:[A-Za-z0-9_.-]*?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer[_-]?token|id[_-]?token|client[_-]?secret|private[_-]?key|secret[_-]?key|password|passwd)|[A-Za-z0-9_.-]+[_.-](?:key|token|secret))\s*(?<![=!<>])[:=](?!=)\s*|^(?:export\s+)?(?:token|secret)\s*(?<![=!<>])[:=](?!=)\s*)(?!\[REDACTED)([^\s"',;}{()\[\]\r\n]{6,})"#,
        )
        .backtrack_limit(BACKTRACK_LIMIT)
        .build()
        .unwrap();

        let code_decl =
            Regex::new(r"^\s*(?:const|let|var|val|final|def|fn|func|return)\b").unwrap();
        let code_prop = Regex::new(
            r"^(?:self|this|req|request|ctx|config|cfg|settings|options|opts|args|params|body|user|account|env|process\.env|os\.environ)\.[A-Za-z_$][A-Za-z0-9_$.]*$",
        )
        .unwrap();
        let ident_full = Regex::new(r"^[A-Za-z_$][A-Za-z0-9_$]*$").unwrap();

        RedactMatchers {
            simple,
            quoted_kv,
            unquoted_kv,
            code_decl,
            code_prop,
            ident_full,
        }
    })
}

fn is_skip_unquoted_val(val_lower: &str) -> bool {
    matches!(
        val_lower,
        "true"
            | "false"
            | "null"
            | "none"
            | "undefined"
            | "string"
            | "number"
            | "boolean"
            | "required"
            | "optional"
    )
}

fn replace_fancy_all<F>(re: &FancyRegex, input: &str, mut replacer: F) -> Result<String, Abort>
where
    F: FnMut(&Captures<'_>, &str) -> String,
{
    let mut out = String::with_capacity(input.len());
    let mut last = 0usize;
    let mut search_from = 0usize;

    while search_from <= input.len() {
        let cap_opt = re.captures_from_pos(input, search_from).map_err(|_| Abort)?;
        let Some(caps) = cap_opt else {
            break;
        };
        let Some(m) = caps.get(0) else {
            break;
        };
        out.push_str(&input[last..m.start()]);
        out.push_str(&replacer(&caps, input));
        last = m.end();
        if m.start() == m.end() {
            if let Some(ch) = input[m.end()..].chars().next() {
                search_from = m.end() + ch.len_utf8();
            } else {
                break;
            }
        } else {
            search_from = m.end();
        }
    }
    out.push_str(&input[last..]);
    Ok(out)
}

/// 对齐 rehydrate_after_compact.py `_redact`（第 198-216 行）
/// 回溯超限时返回 Err(Abort)，由顶层输出 `{}`，不泄露未脱敏内容
pub fn redact(text: &str) -> Result<String, Abort> {
    let m = matchers();
    let mut out = text.to_string();
    for (pat, repl) in &m.simple {
        out = pat.replace_all(&out, *repl).into_owned();
    }
    out = replace_fancy_all(&m.quoted_kv, &out, |caps, _| {
        let g1 = caps.get(1).map(|x| x.as_str()).unwrap_or("");
        let g2 = caps.get(2).map(|x| x.as_str()).unwrap_or("");
        format!("{}{}[REDACTED]{}", g1, g2, g2)
    })?;

    out = replace_fancy_all(&m.unquoted_kv, &out, |caps, full| {
        let full_m = caps.get(0).unwrap();
        let prefix = caps.get(1).map(|x| x.as_str()).unwrap_or("");
        let val = caps.get(2).map(|x| x.as_str()).unwrap_or("");

        // 对齐: rest = m.string[m.end():m.end() + 8].lstrip(" \t")
        let after_slice = &full[full_m.end()..];
        let rest_8 = py_prefix_chars(after_slice, 8);
        let rest = rest_8.trim_start_matches(|c| c == ' ' || c == '\t');

        if rest.starts_with('(')
            || rest.starts_with('[')
            || is_skip_unquoted_val(&val.to_lowercase())
            || val.starts_with('$')
            || m.code_prop.is_match(val)
        {
            return full_m.as_str().to_string();
        }

        // 对齐: before = m.string[m.string.rfind("\n", 0, m.start()) + 1:m.start()]
        let before_start = full[..full_m.start()]
            .rfind('\n')
            .map(|p| p + 1)
            .unwrap_or(0);
        let before = &full[before_start..full_m.start()];

        if m.code_decl.is_match(before) {
            return full_m.as_str().to_string();
        }
        if before.contains('(')
            && !before.contains(')')
            && m.ident_full.is_match(val)
            && (rest.starts_with(')') || rest.starts_with(','))
        {
            return full_m.as_str().to_string();
        }
        format!("{}[REDACTED]", prefix)
    })?;

    Ok(out)
}

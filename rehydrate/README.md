# 改善 AGY 有损压缩（Post-Compact Rehydration）

本目录提供按 **MIT 协议**从零独立实现的 Antigravity 压缩后回水与防静默/空回复守护 Hook 脚本，用于在对话上下文发生压缩（Compaction）后以锚定增量、高信号方式恢复工作脉络，降低长会话失忆、误重复读盘与压缩后空回复/瞬态中断问题。

## 工作原理

1. **宿主触发**：宿主在每次调用模型前触发 `PreInvocation` Hook（`rehydrate_after_compact.py`），在回合结束时触发 `Stop` Hook（`empty_response_guard.py`），并通过标准输入传入当前会话元数据（UTF-8，自动兼容剥离 BOM）。
2. **增量检查与 O(delta) 阶段扫描**：
   - `rehydrate_after_compact.py` 使用向后兼容的 `schema_version: 2` 状态文件 `rehydrate_state.json`，校验 inode/dev 与偏移锚点（`_anchor_digest`），在常规轮次中可在数毫秒内完成 `transcript.jsonl` 尾扫描，仅对包含 `"CHECKPOINT"` 的记录按 `step_index|created_at` 计算 12 位 `blake2s` 校验码。
   - 多次压缩的长会话中，通过持久化的 `full_scan_offset` 锚点直接 `seek` 到上次检查点之后，仅增量扫描 `[prev_cp_offset, cur_cp_offset]`，文件轮转或截断时自动安全回退到从头扫描；同时通过 `phase_anchors`（最多保留最近 4 个检查点，每条 `<= 300B`）保留跨阶段原始意图。
   - 区分当前阶段（Current Phase）与前序阶段（Prior Phase）的文件及错误轨迹，防止已完成任务中的历史文件污染当前活跃文件列表。
3. **冷启动保护与双截止降级锚点**：
   - 首次启用时若 `rehydrate_state.json` 尚不存在且最新检查点距当前步数已超过 16 步，仅记录为已处理并跳过历史注入。
   - 当检测到新 `CHECKPOINT` 但 `transcript_full.jsonl` 尚未落盘时，先执行有界微退避重试（默认 `80ms / 150ms / 250ms`，总计 `<= 0.5s`）减少 `cp+1` 延迟，随后再回退至跨轮 `missing_waits`。
   - 截止时间拆分为扫描预算（默认 `5.8s`）与硬截止时间（默认 `7.0s`）；若超大日志扫描超时，输出 `<= 3KB` 的降级最小锚点（`diag=partial_timeout`，含 `[LATEST ACTIVE USER TURN]`、实时 Git 脏状态与活跃 `PLAN.md` 待办项），避免模型丢失方向。
4. **高信号回注结构、原生摘要去重与动态预算**：
   - 自动检测目标 `CHECKPOINT` 是否已携带含 `# User Requests` 的原生 `<CONTEXT_SUMMARY>`（`>= 2048B`）：命中时第 1 节自动切换为精简意图锚点模式（首轮原始目标 + 上一轮 + 完整 `[LATEST ACTIVE USER TURN]`），减少与原生摘要的重复内容。
   - 未显式指定 `AGY_REHYDRATE_MAX_BYTES` 时，默认 `auto` 预算模式根据原生摘要体积在 `10,500B`–`16,000B` 之间动态收敛（无大摘要时默认 `14,000B`）。
   - 保留压缩前近期正文对话（连续零正文纯工具调用折叠为单行 `[Tool streak | ...]`）。
   - **失败、阻塞与验证状态追踪**（默认开启，无内容时自动省略不占预算）：将未解决错误限定于当前活跃用户回合（上一回合以非空无工具 `DONE` 回复正常结案后，新用户回合自动清空过时错误与旧验证状态），过滤运行中异步后台任务（`RUNNING`/`PENDING`/`IN_PROGRESS`/`QUEUED` 及 `Tool is running as a background task...`）与 `Task Description:` 源码块，自动剥离 `A pre-tool hook changed...` 等宿主元数据前缀以提取真实报错首行，并在后续同名命令或同文件编辑成功后自动消解；同时记录当前活跃回合内最近一次通过的验证命令，并在后续代码改动后提示重新验证。
   - **高精度文件行号轨迹与实时 Git 工作区上下文**：支持 `read_file`、`view_file`、`read_slices`、`mcp_agy-fast_fast_read_slices`、`quick_outline`、`mcp_agy-fast_fast_quick_outline`，将相邻/重叠行号区间（间隔 `<= 15` 行）合并标注如 ``- [read] `rehydrate/rehydrate_after_compact.py` (L1-220, L440-690)``；在 Git 工作区内通过零子进程定位 `.git` 顶层 + 单次 `git --literal-pathspecs status --porcelain=v2 --branch -z` + 按当前会话活跃文件优先排序的 8 路径有界 `git diff --numstat`（总预算 `<= 0.50s`，跳过 `> 2 MiB` 超大产物并严格过滤敏感路径与符号链接）交叉比对真实脏状态，将紧凑单行 `Git:` 头直接折叠至第 4 节顶部（消除重复文件清单，干净仓库且无触碰文件时零字节输出），优先呈现 `[dirty-mod]`（附增删行统计）、`[untracked]` 与 `[deleted]`，将已提交修改标为 `[committed-mod]`。
   - **增强计划与子代理锚点**：默认扫描 `workspacePaths` 与 `artifactDirectoryPath` 下的 `PLAN.md` / `.agents/active-plan.md` / `implementation_plan.md` / `SKILL.md` / `*SPEC*.md`，经零跟随软链接校验与协议边界标签/反引号清洗后统计复选框进度（`done/total`）、定位活跃 `##` 小节并提取最多 8 条待办（无复选框时回退提取 `## Next Steps` / `## Blockers` / `## Risks` 下列表项）；同时追踪当前活跃回合内未完成的 `invoke_subagent` 子代理（角色上限 `64 B` 避免中文职称截断，收到 `sender=<cid>` 回报、`manage_subagents` 终止或切入新用户回合后自动剔除，且当原生 `<CONTEXT_SUMMARY>` 已含 `# Subagents` 时自动去重省略）。
5. **子代理与 Swarm / Boost 委派一等公民支持**：
   - 在 `/boost`（如 `DeepCoder` / `DeepInvestigator`）与 `/swarm`（共享消息板多 Worker 协同）等委派会话中，子代理日志通常不含 `USER_INPUT`，任务指令由父代理或 Coordinator 以 `SYSTEM_MESSAGE` 内嵌 `[Message] ... sender=<parent_cid> ... content=...` 协议下发。
   - 当会话不存在真实 `USER_INPUT` 时，`rehydrate_after_compact.py` 自动识别合法父代理/Coordinator 委派消息作为等价任务回合锚点（输出 `[LATEST ACTIVE DELEGATED TASK]`、支持超时降级保底、跨委派轮次自动清理旧失败与活锁读计数），并严格过滤 `sender=system`、`sender=<cid>/task-N` 后台命令回调、`[board]`/`[swarm]` 系统提示、周期性 reminder 以及自身派生二级子代理的汇报，避免下属回报篡位或污染主会话。
   - `empty_response_guard.py` 同步按父代理/Coordinator 新委派消息为子代理切分独立 `turn:msg:<step>` 回合锚点：多轮复用子代理在前一回合通过 `send_message`/`finish` 交差后，新一轮任务若遭遇空回复或瞬态中断可正常触发独立 1-shot 恢复（而当前回合自身完成 `send_message`/`finish` 交差后仍严格豁免）。
6. **压缩后重复读盘防死循环守护（Post-Compact Reread Guard）**：
   - 在检查点完成回注后的 40 步窗口内，于常规 `PreInvocation` 增量扫描 `transcript.jsonl` 新行，按 `(规范化路径, 50 行分段桶)` 统计未修改状态下的连续重复读取次数；对文件执行编辑、用户发起新回合或子代理收到新委派任务时自动清零计数。
   - 当同一区段连续未修改重读达到 3 次时，对每个 `(cp_token, key)` 仅触发 1 次精简提醒（`<= 380B`），引导模型转向编辑、验证或查看其他区段。
7. **空回复与瞬态中断 1-shot 恢复守护（`empty_response_guard.py`）**：
   - 随 `post-compact-rehydrate` 一并注册为 `Stop` Hook（仅在检测到可用 Python 3.10+ 时挂载）。
   - 对 `status == "DONE"` 的空可见回复（`""`、`"\n"`、纯空白、纯 thinking 块）保持 1-shot 恢复；默认开启瞬态错误恢复（`AGY_EMPTY_GUARD_RECOVER_ERROR=1`），当尾部 `status == "ERROR"` 且存在明确瞬态网络/流式中断信号（如 `502`/`503`/`504`/`timeout`/`ECONNRESET`/`stream EOF`）时触发 1-shot 恢复（支持流式断连中途截断恢复），对配额、限流、鉴权、计费、安全策略、用户取消、上下文超限及无明确瞬态信号的裸错误一律跳过，并与空回复共享单回合重试上限（默认 1 次，最高 2 次）。
   - **多重防死循环熔断**：回扫命中含 `[EMPTY-RESPONSE RECOVERY GUARD]` 或 `[EMPTY-RESPONSE RECOVERY GUARD | TRANSIENT ERROR]` 的合成 `user`/`system` 恢复记录时立即熔断；缺少整数 `step_index` 时采用 `blake2s`（16 字节摘要）规范化内容回合键免疫 256KB 尾窗漂移；在同目录 `empty_response_guard_state.json` 中按 `conversationId`/`cascadeId` 维护有界 LRU（最多 128 个会话）与连续触发硬熔断计数器——同一会话在未观察到新的真实非空助手可见正文回复前，最多仅触发 1 次恢复，连续第 2 次直接硬熔断。
   - **响应式唤醒与收尾豁免**：自动豁免 `USER_CANCELED`、正常非空回复、带工具调用的步骤、本回合空回复前的先前非空助手可见正文收尾（含 `update_steps`），以及 `send_message` / `finish` / `invoke_subagent` / `schedule` / `delegate_task` / `swarm` / 后台 `run_command`（`IsDaemon: true` 或返回后台任务挂起结果）的静默等待回合。

## 启用方式（默认不开启，需手动选择启用）

1. **GUI 设置卡片（推荐）**
   - 在状态栏打开设置面板，找到「改善 AGY 有损压缩」卡片点击启用。
   - 启用时会自动探测可用的 Python 3.10+ 路径并注册至 `hooks.json`；已启用并受插件托管的旧版官方脚本（含 `v1.0.3`–`v1.1.85`、PR #581 V1 与 `v1.1.86`–`v1.1.87` 版本）会在插件更新重启后自动平滑升级，不覆盖用户自定义修改。
   - 点击「卸载」按钮需二次确认，自定义脚本会自动备份为 `.bak`。
2. **CLI 命令**
   - 查看当前状态：`node cli.js rehydrate-status`
   - 启用 Hook：`node cli.js rehydrate:enable`
   - 停用 Hook（保留脚本）：`node cli.js rehydrate:disable`
   - 移除 Hook 条目并清理脚本：`node cli.js rehydrate:remove`
   - 也可通过 `node cli.js restore --all` 随其它外部增强配置一并还原。
3. **手动配置 `hooks.json`**
   - 在 `~/.gemini/config/hooks.json` 的 `post-compact-rehydrate` 条目下配置 `PreInvocation`（`rehydrate_after_compact.py`）与 `Stop`（`empty_response_guard.py`）。
   - 指定 Python 3.10+ 解释器执行本目录下对应脚本即可。

## 环境变量说明

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `AGY_REHYDRATE_MAX_BYTES` | 自动（基准 `14000`） | 显式设置时固定注入内容的 UTF-8 字节上限（钳制范围 `4096`–`48000`） |
| `AGY_REHYDRATE_BUDGET_MODE` | `auto` | 未显式设置 `MAX_BYTES` 时的预算策略：`auto` 按原生摘要体积在 `10500`–`16000` 间收敛；`fixed` 固定 `14000` |
| `AGY_REHYDRATE_RESTORE_FILES` | `pointers` | 文件恢复模式：`pointers`（默认，输出高信号路径、行号区间与计划/规范摘要）、`full` / `1`（内联脱敏后的文件正文）、`0` / `off`（关闭第 3、4 节） |
| `AGY_REHYDRATE_INCLUDE_FAILURES` | `1` | 设为 `0` 时关闭失败命令、报错工具与最新通过验证状态段落 |
| `AGY_REHYDRATE_GIT_CONTEXT` | `1` | 设为 `0` 时关闭只读实时 Git 分支、脏文件与 diff 统计采集 |
| `AGY_REHYDRATE_LIVELOCK_GUARD` | `1` | 设为 `0` 时关闭压缩后 40 步内的重复读盘 1-shot 守护 |
| `AGY_REHYDRATE_MICRO_BACKOFF_MS` | `80,150,250` | `transcript_full.jsonl` 尚未落盘目标检查点时的微退避毫秒序列，设 `0` 可关闭 |
| `AGY_REHYDRATE_FORK_MODE` | `explicit` | 可选 `/fork` 衔接模式：`explicit` 仅在用户手动维护 `<brain>/fork_lineage.json`（或首条记录含显式父 ID）时生效；`off` 关闭 |
| `AGY_REHYDRATE_MAX_PARENT_WAITS` | `2` | `/fork` 父会话日志尚未落盘 `K - 1` 步时的最大等待轮次 |
| `AGY_REHYDRATE_ALLOW_DIRS` | 空 | 额外允许恢复文件的工作区目录列表（以系统路径分隔符分隔） |
| `AGY_REHYDRATE_INCLUDE_CMD` | `0` | 设为 `1` 时在工具摘要中附带 `run_command` 的脱敏命令行 |
| `AGY_REHYDRATE_REDACT_FILES` | `1` | 设为 `0` 时关闭恢复文件内容中的内联凭据脱敏 |
| `AGY_EMPTY_GUARD_DISABLED` | `0` | 设为 `1` 时临时停用 `empty_response_guard.py` 守护 |
| `AGY_EMPTY_GUARD_RECOVER_ERROR` | `1` | 设为 `0` 时关闭对瞬态 `status == "ERROR"` 中断回合的 1-shot 恢复（仅保留 `DONE` 空回复恢复） |
| `AGY_EMPTY_GUARD_MAX_RETRIES_PER_TURN` | `1` | 同一用户回合内空回复/瞬态中断恢复守护的最大触发次数（钳制范围 `1`–`2`） |

## 安全与边界说明

- **路径与符号链接防护**
  - 拒绝相对路径、UNC 路径（`//` 或 `\\`）、NUL 字节、`..` 目录穿越及 Windows 保留设备名（`CON`、`PRN`、`AUX`、`NUL`、`COM1..9`、`LPT1..9`）。
  - 拒绝读取或写入符号链接与目录联结形式的日志与状态文件；更新状态 JSON 时先写入同目录临时文件再通过 `os.replace` 原子替换。
- **工作区白名单与敏感文件拦截**
  - 仅纳入经工具调用结果确认成功（`status == "DONE"` 且无错误）或实时 Git 中安全路径的常规 UTF-8 文本文件（`<= 2 MiB`）；在 `pointers` 模式下额外允许只读摘要 `artifactDirectoryPath` 内的计划/规范类 Markdown 指针（`PLAN.md`、`implementation_plan.md`、`SKILL.md`、`*SPEC*.md`），全程零跟随软链接并清洗潜在伪造协议标签与反引号。
  - 自动屏蔽 `.git`、`node_modules`、`__pycache__`、`.ssh`、`.aws`、`.gnupg`、`.kube`、`.docker`、`.config/gcloud`、`tmp`、`temp` 等目录，并在文件指针、失败日志与 Git 状态输出中统一拦截 `.env*`、`.pem`、`.key`、`.ppk`、`.p8`、`.gpg`、`token.json`、`credentials.json`、含 `secret`/`credential` 的文件名以及二进制/归档/数据库/模型文件。
- **内联凭据脱敏与编码安全**
  - 对用户提示、对话内容、错误输出、Git 摘要及恢复文件自动脱敏 `Bearer`、`sk-`、`gh*_`、`AKIA`、`AIza`、`xox*-`、JWT 与常见凭据赋值。
  - 清理孤立 UTF-16 代理项为 `\ufffd`，按 UTF-8 边界截断，并确保动态闭合所有 Markdown 代码围栏。
- **可选手动 `/fork` 映射与信任边界说明**
  - 当前宿主日志默认不会自动写入父会话 ID，跨 `/fork` 拼接默认不会自动触发；仅当用户手动在 `<brain>/fork_lineage.json` 写入 `{"<child-cid>": "<parent-cid>"}`（或首条记录携带显式父 ID）且子会话首步 `step_index > 0` 时，脚本最多向上拼接 8 层祖先。
  - `<brain>/fork_lineage.json` 位于当前本地用户的 `~/.gemini` 信任边界内，任何对 `<brain>` 具备写权限的本地进程均可声明同目录兄弟会话映射。
  - 若记录自身显式声明的父会话 ID 与 `fork_lineage.json` 冲突，脚本会跳过祖先拼接并在标题中附加 `fork_diag=parent_conflict`；若等待父会话落盘超时则标记 `fork_diag=parent_timeout`。
  - 若单次执行逼近扫描截止时间，脚本会降级输出 `<= 3KB` 的最小锚点（`diag=partial_timeout`）并标记检查点已处理；若上一轮在重活阶段被宿主强杀（`in_progress_cp_token` 未清理），脚本会直接标记该检查点已完成并安全降级返回 `{}`，避免后续轮次重复卡顿。

## 防长链静默进度轻推（`silent_turn_nudge.py`）

本目录同时提供按 **MIT 协议**独立实现的 `silent_turn_nudge.py`（`PreInvocation` Hook，默认关闭）：

1. 仅读取 `transcript.jsonl` 尾部 256KB，从后向前扫描到最近一次 `USER_INPUT`、`CHECKPOINT` 或含可见正文的助手回合。
2. 当连续纯工具调用的静默回合数达到 `5`（可用 `AG_NUDGE_TURN_THRESHOLD` 调整）或持续静默满 `60` 秒（可用 `AG_NUDGE_SECONDS_THRESHOLD` 调整）时，在本段连续静默内仅注入 1 次 `[进度轻推]` 系统提示，不会重复刷屏。
3. 开启时同步在 `~/.gemini/GEMINI.md` 写入带边界注释的汇报规范块（若检测到外部套件同名块会自动备份为 `GEMINI.md.external.bak` 并去重替换），关闭时完整剥离且保留用户原有内容。

## 致谢与许可

- 本功能的设计思路受社区方案 **AGY Harness Hook Tricks**（`https://agy-harness-hook-tricks.pages.dev/`）启发，特此致谢。
- 本仓库中的 `rehydrate_after_compact.py`、`empty_response_guard.py`、`silent_turn_nudge.py` 脚本与本文档均由本项目按 **MIT License** 从零独立编写实现。

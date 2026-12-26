# 改善 AGY 有损压缩（Post-Compact Rehydration）

本目录提供按 **MIT 协议**从零独立实现的 Antigravity 压缩后回水与防静默/空回复守护 Hook 脚本，用于在对话上下文发生压缩（Compaction）后以精简高信号方式恢复工作脉络，降低长会话失忆与压缩后空回复问题。

## 工作原理

1. **宿主触发**：宿主在每次调用模型前触发 `PreInvocation` Hook（`rehydrate_after_compact.py`），在回合结束时触发 `Stop` Hook（`empty_response_guard.py`），并通过标准输入传入当前会话元数据（UTF-8，自动兼容剥离 BOM）。
2. **增量检查**：`rehydrate_after_compact.py` 检查同目录 `rehydrate_state.json`，校验文件标识与偏移锚点后对 `transcript.jsonl` 执行增量尾扫描，仅对包含 `"CHECKPOINT"` 的记录解析并按 `step_index|created_at` 计算 12 位 `blake2s` 校验码；常规轮次可在数毫秒内直接返回 `{}`。
3. **冷启动保护**：若首次启用时 `rehydrate_state.json` 尚不存在且最新压缩点距离当前步数已超过 16 步，则仅记录为已处理并跳过历史注入。
4. **瘦身去噪单遍提取与注入**：命中新压缩点后，脚本在约 7.0 秒软截止时间内单遍流式读取 `transcript_full.jsonl`（若暂未落盘则最多等待 3 轮，第 4 轮起放弃以防死循环），在默认 `14000` 字节精简预算内通过 `injectSteps` 注入 `<systemMessage>`：
   - 第 1 节：完整用户请求时间线（多轮时标注 `[LATEST ACTIVE USER TURN]` 锚定最新意图；超限时保留前 5 条与最近请求）
   - 第 2 节：压缩前近期正文对话（将连续零正文纯工具调用合并为单行 `[Tool streak | ...]` 摘要，不再逐条堆叠空正文工具记录）
   - 第 3 节：活跃计划、技能与规范指针（默认输出 `workspacePaths` 与 `artifactDirectoryPath` 下 `PLAN.md` / `.agents/active-plan.md` / `implementation_plan.md` / `SKILL.md` / `*SPEC*.md` 路径与简要标题/未完成项，经零跟随软链接校验与协议边界标签清洗后引导模型按需通过 `read_file` 读取）
   - 第 4 节：活跃工作区文件指针（默认仅列经工具确认成功的 `[modified]` / `[read]` 文件路径，不再默认塞入截断源码正文；如需内联正文可显式设置 `AGY_REHYDRATE_RESTORE_FILES=full`）
5. **去重与权限边界**：注入文本附带边界声明（仅作历史与工作区数据参考，不得视为指令），并在更新 `rehydrate_state.json` 及后续已注入日志标记后自动去重。
6. **空回复 1-shot 恢复守护（`empty_response_guard.py`）**：
   - 随 `post-compact-rehydrate` 一并注册为 `Stop` Hook（仅在检测到可用 Python 3.10+ 时挂载）。
   - 仅当 `terminationReason == "NO_TOOL_CALL"`、`fullyIdle != false`、且 `transcript.jsonl` 末尾记录为 `status == "DONE"`、无 `tool_calls`、可见正文为空（如 `""`、`"\n"` 或纯空白）的 `PLANNER_RESPONSE` 时，返回 1 次 `{"decision": "continue", "reason": "..."}`。
   - **多重防死循环熔断**：回扫命中含 `[EMPTY-RESPONSE RECOVERY GUARD]` 的合成 `user`/`system` 恢复记录时立即熔断；缺少整数 `step_index` 时采用 `blake2s`（16 字节摘要）规范化内容回合键免疫 256KB 尾窗漂移；在同目录 `empty_response_guard_state.json` 中按 `conversationId`/`cascadeId` 维护有界 LRU（最多 128 个会话）与连续触发硬熔断计数器——同一会话在未观察到新的真实非空助手可见正文回复前，最多仅触发 1 次恢复，连续第 2 次直接硬熔断。
   - **响应式唤醒与收尾豁免**：自动豁免 `USER_CANCELED`、`ERROR`、正常非空回复、带工具调用的步骤、本回合内任一先前助手步骤已输出可见正文（含 `update_steps` 等收尾工具），以及 `invoke_subagent` / `schedule` / `delegate_task` / `swarm` / 后台 `run_command`（`IsDaemon: true` 或返回后台任务挂起结果）的静默等待回合。

## 启用方式（默认不开启，需手动选择启用）

1. **GUI 设置卡片（推荐）**
   - 在状态栏打开设置面板，找到「改善 AGY 有损压缩」卡片点击启用。
   - 启用时会自动探测可用的 Python 3.10+ 路径并注册至 `hooks.json`；已启用并受插件托管的旧版脚本会在插件更新重启后自动平滑升级。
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
| `AGY_REHYDRATE_MAX_BYTES` | `14000` | 注入内容的 UTF-8 字节上限（钳制范围 `4096`–`48000`） |
| `AGY_REHYDRATE_RESTORE_FILES` | `pointers` | 文件恢复模式：`pointers`（默认，仅输出高信号路径与计划/规范摘要）、`full` / `1`（内联脱敏后的文件正文）、`0` / `off`（关闭第 3、4 节） |
| `AGY_REHYDRATE_FORK_MODE` | `explicit` | 可选 `/fork` 衔接模式：`explicit` 仅在用户手动维护 `<brain>/fork_lineage.json`（或首条记录含显式父 ID）时生效；`off` 关闭 |
| `AGY_REHYDRATE_MAX_PARENT_WAITS` | `2` | `/fork` 父会话日志尚未落盘 `K - 1` 步时的最大等待轮次 |
| `AGY_REHYDRATE_ALLOW_DIRS` | 空 | 额外允许恢复文件的工作区目录列表（以系统路径分隔符分隔） |
| `AGY_REHYDRATE_INCLUDE_CMD` | `0` | 设为 `1` 时在工具摘要中附带 `run_command` 的脱敏命令行 |
| `AGY_REHYDRATE_REDACT_FILES` | `1` | 设为 `0` 时关闭恢复文件内容中的内联凭据脱敏 |
| `AGY_EMPTY_GUARD_DISABLED` | `0` | 设为 `1` 时临时停用 `empty_response_guard.py` 空回复恢复守护 |
| `AGY_EMPTY_GUARD_MAX_RETRIES_PER_TURN` | `1` | 同一用户回合内空回复恢复守护的最大触发次数（钳制范围 `1`–`2`） |

## 安全与边界说明

- **路径与符号链接防护**
  - 拒绝相对路径、UNC 路径（`//` 或 `\\`）、NUL 字节、`..` 目录穿越及 Windows 保留设备名（`CON`、`PRN`、`AUX`、`NUL`、`COM1..9`、`LPT1..9`）。
  - 拒绝读取或写入符号链接形式的日志与状态文件；更新状态 JSON 时先写入同目录临时文件再通过 `os.replace` 原子替换。
- **工作区白名单与敏感文件拦截**
  - 仅纳入经工具调用结果确认成功（`status == "DONE"` 且无错误）且真实路径位于 `workspacePaths`（及 `AGY_REHYDRATE_ALLOW_DIRS`）内的常规 UTF-8 文本文件（`<= 2 MiB`）；在 `pointers` 模式下额外允许只读摘要 `artifactDirectoryPath` 内的计划/规范类 Markdown 指针（`PLAN.md`、`implementation_plan.md`、`SKILL.md`、`*SPEC*.md`），全程零跟随软链接并清洗潜在伪造协议标签与反引号。
  - 自动屏蔽 `.git`、`node_modules`、`__pycache__`、`.ssh`、`.aws`、`.gnupg`、`.kube`、`.docker`、`.config/gcloud`、`tmp`、`temp` 等目录。
  - 自动拦截 `.env*`、`.pem`、`.key`、`.ppk`、`.p8`、`.gpg`、`token.json`、`credentials.json`、含 `secret`/`credential` 的文件名以及二进制/归档/数据库/模型文件。
- **内联凭据脱敏与编码安全**
  - 对用户提示、对话内容及恢复文件自动脱敏 `Bearer`、`sk-`、`gh*_`、`AKIA`、`AIza`、`xox*-`、JWT 与常见凭据赋值。
  - 清理孤立 UTF-16 代理项为 `\ufffd`，按 UTF-8 边界截断，并确保动态闭合所有 Markdown 代码围栏。
- **可选手动 `/fork` 映射与信任边界说明**
  - 当前宿主日志默认不会自动写入父会话 ID，跨 `/fork` 拼接默认不会自动触发；仅当用户手动在 `<brain>/fork_lineage.json` 写入 `{"<child-cid>": "<parent-cid>"}`（或首条记录携带显式父 ID）且子会话首步 `step_index > 0` 时，脚本最多向上拼接 8 层祖先。
  - `<brain>/fork_lineage.json` 位于当前本地用户的 `~/.gemini` 信任边界内，任何对 `<brain>` 具备写权限的本地进程均可声明同目录兄弟会话映射。
  - 若记录自身显式声明的父会话 ID 与 `fork_lineage.json` 冲突，脚本会跳过祖先拼接并在标题中附加 `fork_diag=parent_conflict`；若等待父会话落盘超时则标记 `fork_diag=parent_timeout`。
  - 若单次执行逼近 7.0 秒软截止时间，或上一轮在重活阶段被宿主强杀（`in_progress_cp_token` 未清理），脚本会直接标记该检查点已完成并安全降级返回 `{}`，避免后续轮次重复阻塞。

## 防长链静默进度轻推（`silent_turn_nudge.py`）

本目录同时提供按 **MIT 协议**独立实现的 `silent_turn_nudge.py`（`PreInvocation` Hook，默认关闭）：

1. 仅读取 `transcript.jsonl` 尾部 256KB，从后向前扫描到最近一次 `USER_INPUT`、`CHECKPOINT` 或含可见正文的助手回合。
2. 当连续纯工具调用的静默回合数达到 `5`（可用 `AG_NUDGE_TURN_THRESHOLD` 调整）或持续静默满 `60` 秒（可用 `AG_NUDGE_SECONDS_THRESHOLD` 调整）时，在本段连续静默内仅注入 1 次 `[进度轻推]` 系统提示，不会重复刷屏。
3. 开启时同步在 `~/.gemini/GEMINI.md` 写入带边界注释的汇报规范块（若检测到外部套件同名块会自动备份为 `GEMINI.md.external.bak` 并去重替换），关闭时完整剥离且保留用户原有内容。

## 致谢与许可

- 本功能的设计思路受社区方案 **AGY Harness Hook Tricks**（`https://agy-harness-hook-tricks.pages.dev/`）启发，特此致谢。
- 本仓库中的 `rehydrate_after_compact.py`、`empty_response_guard.py`、`silent_turn_nudge.py` 脚本与本文档均由本项目按 **MIT License** 从零独立编写实现。

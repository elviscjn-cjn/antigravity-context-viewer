# v1.0.21

**简体中文** · [English](#v1021-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.21_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.21_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.21_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.21.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或「从 VSIX 安装」使用, 并写入同一份 `checksums.txt`.

### 新功能与体验改进

- **自动切号与低额度预警 Webhook 远程通知 (#242)**. 在「账号与额度 -> 自动切号」中新增 Webhook 通知配置面板, 原生内置 `Generic JSON`、`Bark`、`Telegram`、`飞书 (Feishu)`、`企业微信 (WeCom)` 与 `Discord` 6 种消息模板, 支持自动切号成功、无可用备选账号告警与低额度预警推送, 并提供一键发送真实测试通知与 21 种语言本地化错误提示. 全链路内置 SSRF 与隐私脱敏防护, 仅允许 `https://` 或本机回环 `http://` 地址, 严格拦截未压缩 IPv6、IPv4 映射 IPv6、云厂商元数据地址及 DNS 重绑定, 推送载荷全量剥离 OAuth 令牌、完整邮箱与本机路径, 界面 URL 密钥段自动掩码防窥并具备同重置周期与 30 分钟冷却防刷屏保护.
- **零 Token 本地组装「复制新会话交接词」**. 在完整会话面板顶栏操作区新增一键「复制交接词」功能, 无需调用大模型且零额外 Token 消耗, 毫秒级从当前会话账本确定性提炼会话目标、当前上下文水位、核心读写文件 Top 8、已完成与待办任务清单及最近未解报错摘要, 输出高信噪比 Markdown 交接提示词 (`<= 1,800` 字符, 覆盖全部 21 种界面语言), 方便超长会话开启新窗口无损接力.
- **周限额线性配速提前耗尽预测与 Prompt Cache 5 分钟保温状态提示**. 周限额进度与账号额度卡片新增线性消耗配速计算, 当周消耗速率达到 `1.25x` 以上且预计比重置时间提前 `>= 3` 小时耗尽时静默展示琥珀色预警微标, 配速健康时保持零干扰. 精简面板新增零常驻定时器的 Prompt Cache 5 分钟保温余量提示, 对 `>= 30k` 上下文会话实时指示保温中、即将冷失效与已冷三态 (窗口隐藏或进入冷态后零空转开销), 并在 `>= 60k` 上下文冷态悬停提示中给出写缓存重热代价与执行 `/compact` 或复制交接词的省额建议.
- **同代理隔离 `cacheBreak` 判定与三类断缓存根因直指**. 按独立代理身份 (`agentRole:agentName`) 隔离追踪上下文与请求时序, 消除主代理高水位运行期间派生子代理首轮请求被跨代理误判为压缩或断缓存的问题. 严格按当前请求真实起点与同代理上轮结束点间隔判定 5 分钟空闲超时, 在完整面板 `cache_break` 标签悬停提示与请求详情抽屉中清晰区分模型/档位切换、空闲超时 (`>5m`) 与前缀/工具集变动三类断缓存根因及分类统计.

### 性能优化与问题修复

- **更新安装与解压超时阈值提升及写盘完成自愈校验 (#263)**. 将应用内更新安装子进程与压缩包解压默认超时分别提升至 `180s` 与 `120s`, 支持通过环境变量 `AG_UPDATE_INSTALL_TIMEOUT_MS` 与 `AG_UPDATE_EXTRACT_TIMEOUT_MS` 自定义覆盖 (`30s ~ 30min`), 并同步放宽前端与本地桥接通道的 `/apply-update` 请求超时阈值. 新增超时与非零退出临界点的磁盘写盘成功自愈校验, 当低压 CPU 或 Windows Defender 实时扫描导致耗时较长但目标版本 `app.asar` 与 `installation.json` 已完成健康落盘及 SHA-256 核验时自动判定更新成功, 消除写盘成功后的误报超时假失败.
- **工作区分栏展开与收起时输入框流光零滞留同步跟随 (#264)**. 扩展输入框流光组件对宿主深层工作区分栏祖先链与同级兄弟面板的共享 `ResizeObserver` 观测覆盖, 并新增事件触发式 `360ms` 按需短脉冲 `requestAnimationFrame` 几何贴合器, 在点击文件展开或关闭右侧编辑器栏及分栏过渡动画期间逐帧零像素滞留紧贴跟随, 过渡结束后自动归零以保持静置打字与空闲状态 `0%` 额外 CPU 开销.
- **单账号独立 CLI 交互引导同步、令牌预刷新与默认模型升级 (#242)**. 修复单账号独立 `--app_data_dir` CLI 首次启动交互式对话时因缺少引导状态或工作区信任记录而停留在起始步骤的问题, 启动前自动预刷新临期 OAuth 令牌、同步 `onboarding` 完成状态与 `trustedWorkspaces` 信任工作区, 默认 CLI 启动模型升级为 `gemini-4-carbon-high`, 同时补充识别并拦截服务受限 (`ToS` 禁用) 账号.
- **挪威语 Bokmål (`nb-NO`) 译文精修与多语言 CLI 文档参数校正 (PR #262)**. 精修 `nb-NO` 面板词典与 VS Code 扩展状态栏译文, 补全挪威语安装指南、CLI 命令与 VS Code 扩展文档 (`docs/readme/README.nb-NO.md`), 并统一修正全部 21 份多语言 README 中 `enhance` 命令示例的 `--title` 与 `--brand` 参数写法.
- **设置搜索嵌套折叠区自动展开与掩码状态即时同步**. 修复通过设置搜索框跳转至 `<details>` 折叠面板自身 (如搜索 `Webhook` / `Telegram` / `Bark`) 时未自动展开目标折叠区的问题, 保存 Webhook 配置后即时刷新掩码回显与启用状态胶囊.

### 致谢

- 感谢 @pinelliazz 精修挪威语 Bokmål (`nb-NO`) 面板与 VS Code 扩展译文、补全挪威语文档并指正 README `enhance` 命令示例参数 (`PR #262`).
- 感谢 @songerzj 定位并提供应用内更新安装子进程在低压 CPU 与杀软扫描下的 `45s` 硬超时分析与验证方案 (`#263`).
- 感谢 @RingoCrystal 反馈展开与关闭右侧编辑器栏时输入框流光位置滞留问题并提供截图复现 (`#264`).
- 感谢 @Dabuguo9jiaru 提出自动切号与低额度预警远程通知需求并提供多账号独立 CLI 实测反馈 (`#242`).
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1021-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.21_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.21_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder; for manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.21_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.21.vsix`. Installable in Visual Studio Code via `code --install-extension` or "Install from VSIX...", included in `checksums.txt`.

### New Features & UX Improvements

- **SSRF-hardened, redacted `autoSwitch` and low-quota Webhook notifications (#242)**. Added a Webhook notification panel under "Accounts & Quotas -> Auto-Switch" with 6 built-in payload templates (`Generic JSON`, `Bark`, `Telegram`, `Feishu`, `WeCom`, and `Discord`) covering auto-switch completions, fallback exhaustion alerts, and low-quota warnings, complete with one-click live test delivery and localized error messages across all 21 UI languages. Enforced end-to-end SSRF and privacy protections: allowing only `https://` or loopback `http://` targets, blocking uncompressed IPv6, IPv4-mapped IPv6, cloud metadata endpoints, and DNS rebinding, stripping all OAuth tokens, full emails, and local paths from outgoing payloads, masking secret URL segments in settings UI, and deduplicating low-quota alerts per reset cycle with a 30-minute cooldown.
- **Zero-token local "Copy Handoff Prompt" generator**. Added a one-click "Copy Handoff Prompt" action in the Full Session Panel header that deterministically distills the current session goal, context occupancy, Top 8 active read/write files, completed and pending task checklist items, and recent unresolved error summary into a concise Markdown handoff prompt (`<= 1,800` characters, localized across all 21 UI languages) with zero LLM calls and zero token cost.
- **Weekly quota burn-rate pacing forecast and 5-minute Prompt Cache warmth HUD**. Added linear burn-rate pacing calculation (`computeWeeklyQuotaPacing`) to weekly quota bars and account cards, quietly surfacing a compact amber early-exhaustion warning only when burn pace reaches `>= 1.25x` with an estimated shortfall of `>= 3` hours while staying invisible at healthy paces. Added a zero-idle-timer 5-minute Prompt Cache warmth indicator (`computePromptCacheWarmth`) to the compact panel for `>= 30k` context sessions (`warm` / `expiring` / `cold`, halting updates automatically when hidden or cold), including cache re-warm write-cost hints on `>= 60k` cold sessions recommending `/compact` or copying a handoff prompt before continuing.
- **Per-agent `cacheBreak` isolation and 3-way cache-break root-cause attribution**. Isolated context and request timing tracking per agent identity (`agentRole:agentName`) so spawned subagents starting fresh during high-context main-agent sessions are no longer misclassified as compactions or cache breaks. Measured 5-minute idle expiration strictly from the gap between the previous same-agent request end and current request start, exposing `model_switch`, `idle_ttl` (`>5m`), and `prefix_mutated` root causes and breakdown counts in Full Session Panel `cache_break` tooltips and request detail drawers.

### Performance & Fixes

- **Extended update installer/extractor timeouts and disk-verified self-healing (#263)**. Raised the default in-app update installer subprocess timeout to `180s` and archive extraction timeout to `120s`, added `AG_UPDATE_INSTALL_TIMEOUT_MS` and `AG_UPDATE_EXTRACT_TIMEOUT_MS` environment overrides (`30s ~ 30min`), and aligned frontend and local bridge `/apply-update` request timeouts. Added post-timeout disk self-healing verification so updates whose target `app.asar` and `installation.json` have already landed intact with matching SHA-256 checksums under heavy CPU or Windows Defender scans resolve cleanly as succeeded instead of reporting false timeout errors.
- **Zero-lag composer glow tracking across workspace split-pane toggles (#264)**. Extended shared `ResizeObserver` coverage across the deep workbench split-view ancestor chain and sibling panes, paired with an on-demand `360ms` `requestAnimationFrame` geometry follow pulse triggered by workspace layout resizes, pane transitions, and file tree interactions so the composer glow tracks horizontal shifts and width transitions frame-accurately when opening or closing the right editor pane while dropping back to `0` idle `rAF` and `0%` extra CPU afterward.
- **Isolated CLI interactive onboarding sync, token pre-refresh, and default model upgrade (#242)**. Fixed isolated `--app_data_dir` CLI interactive sessions stalling on first-run onboarding or workspace trust prompts by syncing completed `onboarding` state and `trustedWorkspaces`, pre-refreshing expiring OAuth tokens before launch, upgrading the default CLI model to `gemini-4-carbon-high`, and detecting ToS-disabled accounts.
- **Norwegian Bokmål (`nb-NO`) translation refinements and 21-README `enhance` CLI flag fixes (PR #262)**. Refined `nb-NO` renderer dictionary strings and VS Code status bar labels, completed the Norwegian installation, CLI, and VS Code guide (`docs/readme/README.nb-NO.md`), and corrected `enhance` CLI flag examples to `--title` and `--brand` across all 21 localized README files.
- **Nested `<details>` auto-expansion in settings search and immediate masked Webhook UI sync**. Fixed settings search navigation so jumping directly to a `<details>` element (such as `Webhook` / `Telegram` / `Bark`) automatically expands the target section, and ensured saving Webhook settings immediately refreshes the masked URL input and active status pill.

### Credits

- Thanks to @pinelliazz for refining Norwegian Bokmål (`nb-NO`) panel and VS Code translations, completing the Norwegian README, and spotting the `enhance` CLI flag example typo (`PR #262`).
- Thanks to @songerzj for diagnosing the `45s` update installer subprocess timeout under low-power CPU and real-time antivirus scanning and sharing a verified patch reference (`#263`).
- Thanks to @RingoCrystal for reporting and illustrating the composer glow position lag when toggling the right editor pane (`#264`).
- Thanks to @Dabuguo9jiaru for proposing remote auto-switch / low-quota notifications and providing real-device multi-account CLI feedback (`#242`).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

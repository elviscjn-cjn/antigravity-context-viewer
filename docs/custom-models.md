# 外部模型与 API 参考金额

自定义模型默认关闭。原生插件的配置和用量面板可以独立使用。原生模型菜单与生成链路目前在 macOS Antigravity 2.40.0 测试副本上验证。

## 配置

1. 展开「自定义模型」，选择 OpenAI、DeepSeek、Claude 或自定义提供商，填写基础地址和密钥。
2. 点击「自动检测」读取模型目录，勾选模型，或手动填写模型 ID。取消勾选和「移除模型」都会移除草稿中的对应模型，保存前可以撤销。已移除的模型编号和思考档位编号保留，防止旧会话指向其他模型。
3. 确认上下文、输出、图片、工具、编排器与执行器权限。检测仅使用模型目录和已知预设，无法确认节点实际可调用的能力。GPT 长窗口需手动选择。
4. 展开默认收起的「API 价格」可覆盖费率。勾选启用并保存。新增角色或修改模型名称后可能需要重新加载客户端窗口。

协议支持 OpenAI Responses、Chat Completions 和 Anthropic Messages。DeepSeek 预设按兼容协议切换地址。自定义地址通常应包含版本前缀。密钥以明文保存在用户目录下的 .gemini/config/context-viewer-models.json，macOS 和 Linux 文件权限为 0600。面板不回显已存密钥。局域网 HTTP 需显式开启，会暴露会话和密钥。使用外部提供商会向所选端点发送提示、历史、工具结果及启用的图片。

## 用量

在个人用量面板的账号下拉菜单选择「外部模型」。全部账号包含外部请求，单个登录账号和无法归属的历史均排除已识别的外部请求。按本地模型编号、内部 ID 和可识别的旧版 ID 分类，同名的内置模型不会仅凭名称归入外部。历史缺少有效身份或用量字段时可能无法归类或估价。

价格单位为美元每百万 Token，按未缓存输入、缓存读写和输出分别计算。费率来自 OpenAI、Anthropic、DeepSeek 价格页和 cc-switch 参考表，快照日期为 2026-12-15。当前配置会重估历史，未设置的缓存价沿用输入价。未定价的请求不计入金额。价格不含税费、套餐、单独收费的工具或节点折扣。

- 长上下文阈值含缓存，严格超过才触发。整笔模式对所有输入应用倍率，超额模式对超过部分按输入构成比例分摊。输出倍率作用于整笔输出。GPT 长窗口的 272K 阈值和倍率为可编辑参考值，需按实际节点核对。
- 时段使用 UTC，左闭右开，可跨午夜，多段用英文逗号分隔。时段倍率和上下文倍率相乘。DeepSeek 的工作日规则排除周末及 2026、2027 年中国节假日，此后需维护假期表。缺少时间戳时分时请求显示未定价。
- 识别缓存写入需要上游报告对应字段。当前仅配置一个写入单价，未自动区分缓存保留时长。

## macOS 两种运行方案与边界说明

### 1. macOS 原生插件模式（免改盘，仅主模型可用）

- **重要限制：macOS 下的官方原生插件模式无法在编排器 / 执行器模式下调用外部模型。**
- 原因：`language_server` 仅在启动时依据 `--cloud_code_endpoint` 拉取 `/v1internal:listExperiments` 并缓存 `orchestrator-model-roles` 白名单；原生插件 Sidecar 是在 `language_server` 启动后才通过 `SetCloudCodeURL` 动态切换地址的，不会刷新 `language_server` 内部的 `orchestrator-model-roles`，也无法改写 `--inference_api_server_url` / `--api_server_url`。因此原生插件模式下只有普通主模型对话可用，且不提供编排器 / 执行器外部模型支持。
- **其他原生插件模式在 macOS 上的局限**：
  1. 依赖 `--remote-debugging-port` CDP 注入与外层 `Antigravity (Context Viewer).app` 启动器；启动初期面板插件加载有延迟，窗口刷新时容易被重新加载导致面板短暂消失。
  2. 受 macOS `ElectronAsarIntegrity` 与官方签名保护限制，无法在面板内直接写入 `app.asar` 开启简体中文汉化或免 TUN 代理组件（会被完整性校验拦截）。

### 2. macOS 单 App 一体化副本（`Antigravity (Context Viewer).app`，完整支持）

在 macOS 上如需**同时**使用 Context Viewer 完整面板、**主模型 + 编排器 + 执行器**全部外部模型能力、汉化、免 TUN 代理与内核增强（提示词档位 / 中文标题 / 上下文解锁），可运行：

```bash
node scripts/build-mac-test-client.js --replace
```

脚本会校验原版 `/Applications/Antigravity.app`（2.40.x）签名后，在独立副本 `~/Applications/Antigravity (Context Viewer).app` 内一次性完成全部修改并自行 ad-hoc 签名（官方原版完全不受影响）：

- **签名前一次性内置**：
  - `app.asar` 标准安装（内置 `meter-main.js`、`meter-renderer.js`、`preload.js` 角色菜单与图标、`dist/languageServer.js` 启动前本地代理钩子、简体中文汉化、免 TUN 代理组件）；
  - 对副本自带的 `Contents/Resources/bin/language_server` 执行上下文解锁（默认 `--unlock-mode dynamic` 动态透传，可用 `--unlock-mode fixed --unlock-limit N` 指定固定上限）；
  - 对副本 `language_server` 执行内核增强（默认 `--enhance-tier 4` 4 档提示词精简 + 默认开启中文标题，可用 `--no-chinese-title` 关闭）；
  - 更新 `Info.plist` 中的 `ElectronAsarIntegrity` 哈希与展示名/标识（`CFBundleDisplayName` = `Antigravity (Context Viewer)`、`CFBundleIdentifier` = `local.contextviewer.app`；保持 `CFBundleName` = `Antigravity` 以匹配 `Antigravity Helper.app`），随后执行 `codesign --force --sign -` 并 `--verify --deep --strict`；
  - 回写 `gate3b.json` 与内核增强原始备份到用户备份目录，使面板内可随时无损还原或切换档位。
- **与原生插件（仅主模型）方案的区别**：
  - **外部模型能力**：副本在 `language_server` 启动前即注入 `--cloud_code_endpoint` / `--api_server_url` / `--inference_api_server_url`，`listExperiments` 与所有编排器/执行器推理请求均经过本地代理且不会中途回漂；原生插件模式仅能通过运行时 `SetCloudCodeURL` 支持主模型对话。
  - **面板加载方式**：副本通过内置 Electron IPC（`window.contextMeterAPI`）随窗口 0 延迟加载完整面板，无需 `--remote-debugging-port`、无需 CDP 注入、也无需外层启动器。
  - **可写盘能力**：副本内已提前内置汉化/代理/解锁/增强所需磁盘补丁，面板开关只改配置，不再触发 macOS 完整性拦截。
  - **升级与签名**：副本与原版共享本地数据，请避免同时运行；Context Viewer 或 Antigravity 更新后，重新运行 `node scripts/build-mac-test-client.js --replace` 即可。退出副本并启动原版可随时恢复官方签名环境。

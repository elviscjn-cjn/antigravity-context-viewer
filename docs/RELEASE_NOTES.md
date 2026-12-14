# v1.0.33

**简体中文** · [English](#v1033-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.33_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.33_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.33_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.33.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **打通 Windows 及跨平台标准版/插件版/Live 外部模型全链路**. 为 `dist/languageServer.js` 增加成对标记按需安全挂载与无损还原, 默认关闭外部模型时 100% 零拦截零修改启动参数. 同步补全 `install.js`, `restore.js`, `native-plugin-installer.js`, `package-release.js`, `build-vscode.js` 与 `LIVE_RUNTIME_FILES` 全清单, 并在 `meter-main.js` 与 `live-host.js` 完整贯通 `customModels` 读写与热更新桥接.
- **自动品牌图标引擎与多档思考强度原生化**. 升级 `lib/model-icons.js` 内置 11+1 矢量品牌图标, 通过「模型家族 + 接入服务商」双层匹配自动覆盖触发器按钮, `effortGroup` 行, 普通菜单行与角色菜单行. 在 `lib/provider-catalog.js` 与 `lib/custom-models.js` 中为 DeepSeek, OpenAI, Claude 等模型默认激活多档原生 Thinking effort 子菜单与 `iconDetails`, 支持单槽位内联思考强度切换胶囊与模型选择菜单底部原生「外部模型」快捷配置入口.
- **主设置页「模型设置」外部模型配置中心与 21 国语言对齐**. 全新设计 `src/renderer/external-models-ui.js`, 提供服务商分段胶囊, 紧凑双列配置表单, 自动检测筛选, 圆角模型卡片展开抽屉与默认折叠 API 计费面板, 全程零嵌套双滚动条. 彻底清零 84 处 i18n 违规并将全部新文案对齐 21 国语言, 同时修复 `meter-collector.js` 测试隔离路径与增量历史索引偏移问题.
- **彻底根治 Swarm 小蜜蜂冷启动状态同步 Bug**. 新建 `lib/swarm-native-bridge.js` 直接读取会话底层 `brain/.system_generated/swarm` 磁盘真源（兼容平面 UUID, `v1/<realm>/<actor>/<convId>` 与 worker 子会话反查）, 并在主进程主动调用 Language Server `GetSidecars` 幂等注册 `customScheme.extensionAuthorities`（绝不清空既有条目）唤醒 `plugin://` 路由. 无 Swarm 会话冷启动无需点击官方右侧插件即 0ms 呈现 1:1 官方空态（官方图标 + `No Swarm in this conversation` + `Watching for a swarm`）, 有 Swarm 会话冷启动直挂显示编队看板, 停留在 Swarm 页签跨会话切换实时同步且零旧画面残留.
- **新增无头 Chromium 端到端验收测试**. 新增 `tests/meter-v1033-external-models-and-swarm-coldstart-browser.test.js` 并接入 `npm test`, 覆盖按需 LS 挂载/卸载还原, 品牌图标深浅双色渲染, 零双滚动条配置中心, 外部模型独立计费隔离与 Swarm 冷启动跨会话直连.

### 致谢

- 外部模型本地路由与独立 API 用量计费基础实现合并自社区 PR #283. 感谢 AizawaHikaru233 的贡献.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1033-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.33_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.33_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.33_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.33.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Complete Windows and cross-platform external models pipeline across Standard, Plugin, and Live modes**. Adds paired-tag on-demand hook injection and byte-exact restoration for `dist/languageServer.js` with zero interception and zero argument mutation when disabled. Syncs all release, installer, restore, live, and VS Code packaging manifests and wires end-to-end `customModels` IPC and Live HTTP routes.
- **Automatic provider and family brand icons with native Thinking effort controls**. Upgrades `lib/model-icons.js` with 11+1 vector brand icons matched by model family and provider fallback across the model trigger, effort-group rows, regular items, and role rows. Activates multi-tier Thinking effort submenus and native `iconDetails` by default in `lib/provider-catalog.js` and `lib/custom-models.js`, adds inline effort switcher pills for single-slot models, and mounts a native External Models footer shortcut in the picker.
- **Zero-nested-scroll External Models Center and 21-language strict i18n parity**. Introduces `src/renderer/external-models-ui.js` in Settings -> Models with segmented provider tabs, compact two-column forms, model cards with expandable effort/pricing drawers, and zero nested scrollbars. Resolves all 84 strict i18n violations across 21 languages and fixes `meter-collector.js` isolated path handling and incremental history indexing.
- **Eliminate Swarm cold-start state sync failure without pre-clicking the official sidebar**. Adds `lib/swarm-native-bridge.js` to read `brain/.system_generated/swarm` directly (supporting flat UUID, `v1/<realm>/<actor>/<convId>`, and worker reverse lookup) and invoke Language Server `GetSidecars` to idempotently register `customScheme.extensionAuthorities` without clearing existing entries. Cold-starting a non-Swarm conversation renders the 1:1 native empty state (`No Swarm in this conversation` / `Watching for a swarm`) immediately; active Swarm conversations mount the board directly and stay synchronized across conversation switches with zero stale frame leakage.
- **Add headless Chromium end-to-end acceptance suite**. Adds `tests/meter-v1033-external-models-and-swarm-coldstart-browser.test.js` to `npm test`, verifying on-demand LS hook round-trip, dark/light picker brand icons, zero-nested-scroll settings UI, external billing isolation, and Swarm cold-start cross-session switching.

### Credits

- External model local routing and independent API usage billing foundation merged from community PR #283. Thanks to AizawaHikaru233.
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

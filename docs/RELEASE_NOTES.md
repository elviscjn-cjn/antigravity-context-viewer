# v1.0.45

**简体中文** · [English](#v1045-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.45_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.45_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.45_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.45.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **全面重构全量布尔开关微弹性触感与首帧乐观滑动并适配 Antigravity 2.42.0**. 移除开关行与开关本体的 `filter` 亮度滤镜合成层重建闪烁, 为设置中心与外部模型配置中心统一 `180ms` 微弹性滑块伸展动效与扩展热区, 将自动压缩与边干边说及免 TUN 代理和宿主自动恢复四项异步开关升级为 `0ms` 首帧乐观翻转加 `450ms` 延迟忙碌态与失败自动回滚, 并将自动中文标题开关统一为草稿切换模式避免误触发即时重启 `language_server`.
- **补齐整行开关点击联动与 Sidecar 面板安全路由及双向同帧主题同步**. 修复输入框流光内联行与外部模型顶部主卡片整栏点击不触发开关的问题并为禁用项补齐前置条件提示, 在 `sidecars/panel/main.mjs` 补齐 `24` 条本地安全桥接路由消除首次打开设置时的未读取永久灰锁, 同时实现设置页切换深浅外观模式时同帧同步主窗口左上角三态明暗切换开关.
- **根治主进程常驻守护自愈未捕获 `spawn ENOENT` 弹窗崩溃隐患**. 为 `host-guard` 与原生插件安装器补齐 `.asar` 虚拟路径甄别与真实物理目录降级和子进程 `error` 事件监听及友好多语种提示文案, 彻底杜绝缺失守护运行包时弹出主进程异常模态框冻结客户端事件循环, 并在隔离测试环境下跳过常驻守护自启拉起以保持零孤儿后台进程.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1045-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.45_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.45_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.45_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.45.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Unified Micro-Elastic Boolean Switches, 0ms Optimistic Toggles, and Antigravity 2.42.0 Compatibility**. Removes `filter` brightness compositor layer rebuild flicker across switch rows and controls, unifies `180ms` micro-elastic thumb stretch transitions and hit targets across settings and external models, upgrades Auto-Compact, Anti-Silence Nudge, TUN-Free Proxy, and Host Auto-Recovery toggles to `0ms` optimistic flips with `450ms` deferred busy indicators and automatic rollback, and aligns the Chinese session title switch to non-destructive draft toggling.
- **Full-Row Toggle Wiring, Sidecar Bridge Route Completion, and Same-Frame Theme Tri-Switch Sync**. Fixes full-row click delegation on the inline composer glow row and external models master header while surfacing prerequisite hints on disabled rows, registers `24` local bridge routes in `sidecars/panel/main.mjs` to eliminate permanent unread grey locks, and synchronizes the top-left menubar tri-state theme switch on the exact same frame when changing appearance modes inside settings.
- **Main-Process Guard `spawn ENOENT` Uncaught Exception Prevention**. Adds `.asar` virtual path guards, real physical working directory fallbacks, `ChildProcess` `error` listeners, and localized error messages across `host-guard` and `native-plugin-installer` to prevent main-process modal freezes when runtime bundles are absent while skipping persistent guard daemons inside isolated test directories.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

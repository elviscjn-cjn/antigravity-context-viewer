# v1.0.31

**简体中文** · [English](#v1031-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.31_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.31_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.31_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.31.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **彻底根治官方 Plugins 开关关闭后插件 UI 反复闪现抽搐死循环 Bug**. 当客户端已安装标准版 ASAR 补丁且 `~/.gemini/config/config.json` 中 `plugins["context-viewer"].enabled` 或旧键 `plugins["context-meter"].enabled` 为 `false` 时, 主进程 `getMeterSource`, 应用内热重载 `tryInAppHotReloadAfterUpdate` 与 CDP 热注 `tryHotInjectDetailed` 现在会在启动引导阶段同步注入官方开关快照 `window.__AGContextMeterOfficialPluginState`. 渲染器在同一同步宏任务内消费该快照并直接进入 `pluginToggleGate` 挂起态, 实现浏览器首帧绘制前 0ms 零闪现并清理启动快照防污染.
- **全链路探活识别挂起态并消除窗口聚焦强行重注**. 渲染器新增 `window.__AGContextMeter.isPluginSuspended()` 并加固 `ensureAlive()` 在挂起态下返回 `true` 且绝不重新挂载 `#ag-context-meter`, 同时为 `ensureAuxHostResizeWatchdog`, `ensureComposerStatusBarMounted` 与 `applyInheritedHotReloadState` 补齐挂起守卫. 主进程 `runEnsureMeterInjected`, `live-host` 的 `inspectPageInjectionState` 与 `cli.js` 的 `queryLiveWindow` / `runWatchDaemon` 探活均已识别 `isPluginSuspended` 挂起态为健康存活并跳过重注. 同步将 `app.on('activate')`, `app.on('second-instance')` 与 `modular-installer` 的 `focusHook` 从 `{ force: true }` 改为 `{ force: false }`, 在挂起期间完全杜绝聚焦与路由事件触发反复重注, 用户重新在 Customizations / Plugins 开启后依然可通过轮询哨兵无缝恢复全部 UI.
- **新增专项自动化回归测试**. 新增 `tests/meter-v1031-plugin-gate-suspend-no-reinject-flicker.test.js`, 使用隔离临时目录完整覆盖 `enabled: false` 同步零首帧挂起, 连续触发 `focus` / `show` / `restore` / `did-navigate-in-page` / `dom-ready` / `did-navigate` / `activate` / `second-instance` 与 `live-host` 探活零重复重注, 重新开启无缝恢复, 整页刷新按新配置注入及旧键 `context-meter` 兼容场景.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1031-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.31_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.31_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.31_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.31.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Eliminate repeated UI reinjection flicker loop when the official Plugins toggle is disabled**. When the Standard ASAR patch is installed while `plugins["context-viewer"].enabled` or legacy `plugins["context-meter"].enabled` is `false` in `~/.gemini/config/config.json`, main-process `getMeterSource`, in-app hot reload `tryInAppHotReloadAfterUpdate`, and CDP hot injection `tryHotInjectDetailed` now synchronously inject the official plugin state snapshot `window.__AGContextMeterOfficialPluginState`. The renderer consumes and clears that bootstrap snapshot in the same synchronous turn to suspend via `pluginToggleGate` before first paint with zero frame flash.
- **Make all liveness probes suspend-aware and stop forced reinjection on focus events**. Adds `window.__AGContextMeter.isPluginSuspended()`, hardens `ensureAlive()` to return `true` without re-docking `#ag-context-meter` while suspended, and guards `ensureAuxHostResizeWatchdog`, `ensureComposerStatusBarMounted`, and `applyInheritedHotReloadState` against suspended remounts. Updates `runEnsureMeterInjected`, `live-host` `inspectPageInjectionState`, and `cli.js` `queryLiveWindow` / `runWatchDaemon` to treat suspended instances as alive and skip reinjection. Changes `app.on('activate')`, `app.on('second-instance')`, and `modular-installer` `focusHook` from `{ force: true }` to `{ force: false }` while keeping polling active so re-enabling in Customizations / Plugins resumes all UI seamlessly.
- **Add dedicated regression test coverage**. Adds `tests/meter-v1031-plugin-gate-suspend-no-reinject-flicker.test.js` using isolated temp directories to verify zero-flash synchronous suspend on `enabled: false`, zero reinjections across repeated window, route, and `live-host` probes, seamless resume when re-enabled, `did-finish-load` full refresh alignment, and legacy `context-meter` key compatibility.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

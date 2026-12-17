# v1.0.41

**简体中文** · [English](#v1041-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.41_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.41_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.41_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.41.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **修复未聚焦状态下按 `Tab` 预测填入误触发原生焦点选择的问题**. 当空输入框正在显示下一句追问预测提示时, 即使当前焦点位于聊天浏览区、页面空白处或输入框底部工具栏按钮上, 按下无修饰键 `Tab` 也会直接聚焦输入框并单次原子填入预测文本且将光标折叠在句末, 不再误跳焦点框选界面按钮, 同时在弹窗、菜单或其他输入控件打开时保持原样放行.
- **修复 `Tab` 填入提示胶囊样式与填入瞬间底层占位符叠字重影**. 补齐内联对齐层 `.ag-np-tab-hint` 独立圆角胶囊边框与右侧间距样式, 消除提示标签与预测正文粘连现象, 并在填入非空草稿期间保持宿主原生占位符隐藏直至草稿清空.
- **修复官方上下文使用统计悬浮窗点击展开后无法折叠收回及位置乱飞溢出的问题**. 改为以当前分类行实际展开态作为唯一折叠判据并附带旋转箭头指示与新开浮窗干净折叠初始态, 点击任意已展开分类行均可立即收回. 同时支持顶栏右上角与输入框右下角双圆环锚点独立匹配、子行超长文本省略截断以及按可用视口空间平滑约束浮窗高度, 消除展开后右侧文字悬空溢出与底部浮窗飞向窗口顶部切头的现象.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1041-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.41_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.41_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.41_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.41.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Fix `Tab` Prediction Fill Falling Back to Native Focus Navigation**. When an empty chat composer displays a visible follow-up suggestion, pressing unmodified `Tab` while focus sits on `document.body`, the message stream, or composer toolbar buttons now reliably focuses the editor, inserts the text atomically with a collapsed trailing caret, and prevents unintended button focus rings while still passing `Tab` through inside modals, menus, and other inputs.
- **Restore `Tab` Hint Capsule Styling and Prevent Placeholder Ghosting**. Restores the rounded border and spacing of `.ag-np-tab-hint` in the aligned inline ghost stylesheet so the hint badge stays separated from prediction text, and keeps host placeholder nodes hidden after `Tab` acceptance while draft text remains non-empty.
- **Fix Native Context Usage Popover Collapse Deadlock, Text Overflow, and Viewport Fly-Out**. Replaces the dual-condition pin check with single-source row expansion toggling, chevron indicators, and clean collapsed defaults on fresh popover mounts. Adds multi-indicator anchor matching for both topbar and bottom composer rings, enforces `text-overflow: ellipsis` across detail subrows, and bounds popover card height within available viewport space so bottom popovers stay anchored above the composer ring without clipping or horizontal overflow.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

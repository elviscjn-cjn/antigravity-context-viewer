# v1.0.10

**简体中文** · [English](#v1010-en)

<details open>
<summary><b>简体中文</b></summary>

### 问题修复与体验优化

- **移除插件内全部输入框的强调色聚焦选定框**. 调整全局交互反馈层与 12 处局部组件样式，取消点击或聚焦文本、数字、搜索、日期输入框及多行文本域时外圈出现的紫色或强调色外框与外圈光环，同时保留按钮、开关、复选框与单选框的键盘焦点提示，不影响宿主原生页面控件.
- **修复回车与换行时彩色插入光标及隐字提示停留在上一行的问题**. 优化 Lexical 软换行 `<br>`、连续空行、硬回车多段落、`white-space: pre-wrap` 文本尾部 `\n` 与 `insertLineBreak` 拆行场景下的只读光标坐标测量，使彩色竖芯、光晕与隐字提示准确落在新行行首. 同步升级预测器多行草稿解析以还原 `<br>` 与段落换行，并在 `Shift+Enter` 换行时立即清理上一行过期隐字提示.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.
- 感谢社区反馈者 @mandyssanctuary-cloud.

</details>

<details id="v1010-en">
<summary><b>English</b></summary>

### Fixes & Improvements

- **Removed Accent Focus Outline Rings on Plugin Text Inputs**. Updated the shared interaction feedback layer and 12 local component stylesheets to remove the outer accent focus outline and ring shown when clicking or focusing text, number, search, date inputs, and textareas across the plugin, while preserving keyboard focus rings on buttons, switches, checkboxes, and radio controls without touching host native controls.
- **Fixed Colored Caret & Ghost Prediction Staying on the Previous Line After Line Breaks**. Refined read-only caret measurement across Lexical soft line breaks `<br>`, consecutive blank lines, hard paragraph breaks, trailing `\n` in `white-space: pre-wrap` text nodes, and split `insertLineBreak` nodes so the colored caret, glow, and ghost prediction align with the new line. Updated multi-line draft extraction to preserve `<br>` and paragraph breaks and clear stale inline ghost suggestions immediately on `Shift+Enter`.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.
- Thanks to community reporter @mandyssanctuary-cloud.

</details>

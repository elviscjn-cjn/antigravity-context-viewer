# v1.0.59

**简体中文** · [English](#v1059-en)

<details open>
<summary><b>简体中文</b></summary>

### 本次提供以下安装包

- **插件版** `antigravity-context-viewer_1.0.59_plugin.zip`. 跨平台通用, 解压后目录名为 `context-viewer`, 放入 `~/.gemini/config/plugins/` 后在 Antigravity 左侧 Customizations / Plugins 中启用即可.
- **旧版自动更新兼容包** `antigravity-context-viewer_1.0.59_native-plugin.zip`. 供留在 `context-meter` 文件夹的旧版插件应用内自动更新使用, 手动下载插件版请优先选择上方的 `_plugin.zip`.
- **标准版** `antigravity-context-viewer_1.0.59_<os>_<arch>.zip`. 保持原有安装与使用方式.
- **VS Code 扩展包** `antigravity-context-viewer_1.0.59.vsix`. 供 Visual Studio Code 通过 `code --install-extension` 或从 VSIX 安装使用, 并写入同一份 `checksums.txt`.

### 主要更新

- **支持企业与团队订阅档位识别及共享池额度核算**. 完整支持 Team Standard、Team Premium、Gemini Enterprise 与 Workspace / Cloud Pay-As-You-Go 订阅档位识别、模型权限匹配与套餐参考定价, 修复 `standard-tier` 被误判为免费版的问题. 针对官方企业席位共享池与按量计费池不使用消费者个人 5H / 7D 百分比重置桶的机制, 支持优先读取组织积分池比例或按本机 7D 真实 Token 账本自动核算各池已用额度与 API 等效价值, 同步适配配额看板、账号管理页、状态栏与 21 国语言词典.
- **修复按 Tab 采纳预测输入时偶发重复填入两遍的问题**. 在 Lexical 受控输入框中通过无 DOM 污染的单次粘贴事务与单次建议周期幂等锁确保单次精准写入.

### 致谢

- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v1059-en">
<summary><b>English</b></summary>

### Included Packages

- **Plugin Edition** `antigravity-context-viewer_1.0.59_plugin.zip`. Cross-platform bundle extracting to `context-viewer/` inside `~/.gemini/config/plugins/` and activating from Antigravity Customizations / Plugins.
- **Legacy Auto-Update Compatibility Bundle** `antigravity-context-viewer_1.0.59_native-plugin.zip`. Used for in-app auto-updates from older plugin installs remaining in the `context-meter` folder. For manual downloads, choose `_plugin.zip` above.
- **Standard Edition** `antigravity-context-viewer_1.0.59_<os>_<arch>.zip`. Preserves the standard installation flow.
- **VS Code Extension** `antigravity-context-viewer_1.0.59.vsix`. Installable in Visual Studio Code via `code --install-extension` or Install from VSIX, included in `checksums.txt`.

### Highlights

- **Enterprise, Team, and Pay-As-You-Go Plan Recognition & Shared Quota Accounting**. Adds full tier recognition, `allowedTiers` permission matching, and reference pricing for Team Standard, Team Premium, Gemini Enterprise, and Workspace / Cloud Pay-As-You-Go accounts, fixing `standard-tier` misclassification as Free. When organization shared seat pools or PAYG accounts omit consumer 5H / 7D percentage reset buckets, the quota engine now computes organization credit ratios or 7-day local ledger token consumption and API equivalent value across the quota board, account manager, composer status bar, and all 21 UI languages.
- **Single-Write Idempotent Tab Prediction Acceptance**. Ensures Tab prediction acceptance in Lexical composers writes exactly once without duplicate insertion.

### Credits

- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and antigravity-cn-community contributors.

</details>

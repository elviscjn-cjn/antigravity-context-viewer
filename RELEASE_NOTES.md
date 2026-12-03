# v0.9.8

**简体中文** · [English](#v098-en)

<details open>
<summary><b>简体中文</b></summary>

### 个人用量主页每月三视图与热力色阶升级

- 将个人用量主页 Token 活动的「每月」视图升级为「脉冲波形」「周际山脊」「月相刻盘」三种可切换视图, 接入桌面与 CLI 合并真实按日账本, 支持量级刻度与线性比例切换、叠加累计线、自然周对齐与连续 7 天组、悬停预览、点击锁定单日明细、未来日期截断、窄容器自适应及偏好持久化.
- 统一修正紫、黄、绿、蓝、红五套热力图内置预设的色阶方向为低用量浅色、高用量深色、峰值最深, 同步热力格、图例、预设色带、五档编辑器及自动插值端点, 保留用户既有自定义色.
- 新增「每月」图表主色控制, 默认自动跟随当前热力色阶代表色实时联动, 也支持在底部「月度配色」或调色抽屉中为每月单独自定义颜色并随时一键恢复跟随.

### Linux 完整支持与多账号切换加固

- 新增 Linux 桌面路径自动探测、系统密钥环凭据读写与多账号切换支持, 并在切号补存凭据时增加严格同源身份校验, 避免跨源混拼或写入错误账号的 `refreshToken` ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184)).
- 修复 Linux 切号重启语言服务时误伤独立 `agy` CLI 进程的问题, 保留 `APPDATA` 与 `XDG_CONFIG_HOME` 生产配置目录解析, 并在 OAuth 直连设置保存失败时阻断启动授权、回滚开关并提供可点击重试按钮 ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184)).

感谢贡献者 [@rikfish163-rgb](https://github.com/rikfish163-rgb) 提交 Linux 完整支持与账号切换相关修复.

Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v098-en">
<summary><b>English</b></summary>

### Monthly Tri-View, Heatmap Scale Direction & Monthly Color Controls

- Upgraded the Personal Usage "Monthly" Token Activity chart to three switchable views — Pulse Wave, Weekly Ridge, and Lunar Dial — backed by the merged desktop + CLI daily ledger with Magnitude/Linear scale switching, cumulative overlay, calendar-week vs 7-day grouping, hover preview, click-to-pin day breakdown, future-date truncation, narrow-container responsiveness, and persistent preferences.
- Unified all five built-in heatmap presets (purple, yellow, green, blue, red) to consistent light-to-dark intensity semantics across cells, legends, preset dots, 5-stop editor, and endpoint interpolation while preserving user custom colors.
- Added monthly chart accent controls: follows the active heatmap palette automatically by default, with optional independent monthly color picking and one-click reset back to heatmap sync.

### Full Linux Support & Account Switching Hardening

- Added automatic Linux installation discovery, system keyring credential persistence, and multi-account switching with strict same-source identity verification before backfilling `refreshToken` ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184)).
- Excluded standalone `agy` CLI processes during Linux language server restarts when `includeCli` is false, preserved `APPDATA` / `XDG_CONFIG_HOME` in production account path resolution, and added save-failure rollback plus an interactive retry button for OAuth direct-query setup ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184)).

Thanks to [@rikfish163-rgb](https://github.com/rikfish163-rgb) for contributing full Linux support and account-switching fixes.

Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>

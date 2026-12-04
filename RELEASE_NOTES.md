# v1.0.0

**简体中文** · [English](#v100-en)

<details open>
<summary><b>简体中文</b></summary>

### 订阅与费用设置统一至个人 Token 用量主页

- 移除「Context Viewer › 账号与额度」子页底部的「订阅与费用估算」卡片，该分类统一更名为「账号与额度」，目录、面包屑与各语言文案同步更新，并通过完整路径与宿主侧栏同名独立页清晰区分.
- 个人 Token 用量主页现在是修改订阅档位、账单地区与显示货币的唯一入口，复用原有保存逻辑、自动检测、定价计算与货币格式化. 旧版本升级后，此前保存的非默认档位、地区、货币及自动检测状态保持不变.
- 在客户端原生「搜索设置」中搜索订阅档位、账单地区或显示货币时，若个人 Token 用量主页已开启，点击结果会直接打开主页并定位到套餐价格编辑区. 若主页处于关闭状态，则会跳转到「个人 Token 用量主页」开关行并提示启用，不会自动修改开关状态.

### 面板语言移入设置并扩展至 20 种完整语言

- 移除「当前会话上下文」面板标题栏中的「简 / 繁 / EN」切换按钮，版本号、GitHub 链接与关闭按钮在浮层、右侧辅助栏与独立页中保持整齐对齐.
- 在「Context Viewer › 外观与语言」中提供 20 项面板语言选择器，以各语言自称展示，支持键盘操作与原生设置搜索直达. 切换语言单次生效，面板、插件设置及插件提供的设置搜索结果即时更新，重启后继续生效，且与 Antigravity 客户端自身语言保持独立控制.
- 完整支持 20 种面板语言：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Português (Brasil)、Italiano、Русский、Українська、العربية、हिन्दी、Bahasa Indonesia、Tiếng Việt、ไทย、Türkçe、Nederlands、Polski. 阿拉伯语自动为插件自有面板启用 RTL 排版，不影响宿主界面方向. 升级后自动保留旧版简中、繁中与英文偏好.

### 设置搜索、分类页、动效与社区修复

- 新增 Context Viewer 分类目录页与原生设置搜索集成，支持按功能名称与关键词定位插件子页、账号与额度独立页及输入框流光配置页.
- 补全 `meter-task-quota.js` 至发布清单与安装器，修复下载压缩包缺少模块的问题，并加固 Windows 更新后守护恢复、独立 Node 探测与 `--updated` 宿主重连流程.
- 原生设置页与输入框流光页同步系统默认界面字体与字重层级，页面仅在隐藏或市场页覆盖时暂停动画，补全刷新圆弧反馈、面板隐藏期悬浮球计时推进与 `invalid_grant` 一键重授权体验.
- 升级版本号解析与排序逻辑，支持 1.x 及以上整数语义化版本与预发布版排序. 从 `1.0.0` 起，正式版按第三段整数递增并在 99 后向第二段进位，即 `1.0.0 -> 1.0.1 -> ... -> 1.0.9 -> 1.0.10 -> ... -> 1.0.99 -> 1.1.0`.

### 从 v0.9.9 及更早版本升级说明

- `v0.9.9` 及更早版本内置的在线更新检查仅识别 `0.x` 版本号，因此本次升级到 `v1.0.0` 请直接下载下方对应平台的正式压缩包，解压后运行 `install.bat` 或 `install.sh` 覆盖安装一次. 升级到 `v1.0.0` 后，后续 `1.0.1` 及更新版本均可继续使用应用内在线更新.

### 贡献者致谢

- 感谢 [@Cshvee](https://github.com/Cshvee) (PR #185 / Issue #186)、[@keaihh0325](https://github.com/keaihh0325) (PR #187)、[@mbzmr](https://github.com/mbzmr) (PR #182 / PR #190) 与 [@rikfish163-rgb](https://github.com/rikfish163-rgb) (PR #191) 的贡献.
- Antigravity 界面汉化基于 Antigravity-Chinese-Localization. 感谢 aabbWei 与 antigravity-cn-community 贡献者.

</details>

<details id="v100-en">
<summary><b>English</b></summary>

### Subscription & Billing Unified in Personal Token Usage Home

- Removed the "Subscription & Cost Estimate" card from "Context Viewer › Accounts & Quota" and renamed the category to "Accounts & Quota" across directory cards, breadcrumbs, and search paths so it stays distinct from the standalone sidebar page.
- Personal Token Usage Home is now the single place to edit subscription tier, billing region, and display currency, reusing the existing persistence, auto-detection, pricing, and currency formatting logic while preserving user preferences across upgrades.
- Native Settings Search entries for subscription tier, billing region, and display currency jump directly to the Plan Price editor inside Usage Home when enabled, or navigate to the Usage Home toggle row with a clear hint when disabled without changing the toggle silently.

### Panel Language Moved to Settings with 20 Complete Languages

- Removed the header language switcher from the Current Session Context panel while keeping the version badge, GitHub link, and close button aligned across popover, side panel, and standalone page modes.
- Upgraded "Panel language" under "Context Viewer › Appearance & Language" into a 20-language selector displaying native autonyms with keyboard navigation and native Settings Search support. Language changes apply immediately to panels, plugin settings, and plugin search results without restarting, persist across restarts, and stay independent from Antigravity host UI language.
- Ships 20 translated panel languages: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, and Polski. Arabic enables scoped RTL layout inside plugin surfaces only without altering the host direction. Legacy zh-CN, zh-TW, and en preferences migrate intact.

### Settings Search, Category Pages, Motion Polish & Community Fixes

- Added category index navigation and native Settings Search integration covering Context Viewer subpages, Accounts & Quota, and Composer Glow.
- Bundled `meter-task-quota.js` in release manifests and installers (PR #185 / Issue #186), hardened Windows post-update guard recovery and `--updated` host relaunch (Issue #112), aligned native settings typography to system UI fonts (PR #187), added arc refresh feedback and hidden-panel floating orb timer updates (PR #182 / PR #190), and prevented 401 responses from masking `invalid_grant` with a direct re-auth action (PR #191).
- Upgraded SemVer parsing and ordering for 1.x+ releases and prereleases. Starting at `1.0.0`, release versions increment the third segment as an integer and carry to the second segment after 99 (`1.0.0 -> 1.0.1 -> ... -> 1.0.9 -> 1.0.10 -> ... -> 1.0.99 -> 1.1.0`).

### Upgrading from v0.9.9 or Earlier

- Built-in online update checks in `v0.9.9` and earlier only matched `0.x` tags. To upgrade to `v1.0.0`, download the platform release archive below and run `install.bat` or `install.sh` once. Once on `v1.0.0`, in-app online updates will detect `1.0.1` and all future releases normally.

### Contributors

- Thanks to [@Cshvee](https://github.com/Cshvee) (PR #185 / Issue #186), [@keaihh0325](https://github.com/keaihh0325) (PR #187), [@mbzmr](https://github.com/mbzmr) (PR #182 / PR #190), and [@rikfish163-rgb](https://github.com/rikfish163-rgb) (PR #191).
- Antigravity UI localization is based on Antigravity-Chinese-Localization. Thanks to aabbWei and the antigravity-cn-community contributors.

</details>

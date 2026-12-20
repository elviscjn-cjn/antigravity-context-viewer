# Antigravity Context Viewer 全插件 UI 组件规范手册（UI Component Spec）

> **基线版本**：`v1.0.71`（commit `84dc3fa`）· **盘点范围**：`src/renderer/` 全部 **60 个源码文件**（58 个 `.js` + `styles.css` + `template.html`）
> **补充说明**：本文档是对既有 [docs/DESIGN.md](./DESIGN.md)（停留在 `v1.0.17` 的 32 行纲要）的全面系统性扩展，面向 `v1.0.71+` 多页面、双 DOM 边界（Light DOM 宿主注入 + Shadow DOM 隔离区）及 `#350` 宿主主题同步体系建立单一组件真相源。
>
> **致维护者 / 上游作者（二次确认与流程建议）**：
> 1. **诚请复核组件清单**：本文档基于 `v1.0.71` 源码逐模块普查整理，难免存在对部分历史模块归类不够准确或忽略作者有意保留的视觉特例之处，恳请作者在审阅时批注确认是否有**遗漏组件、误分类模块或需豁免的刻意差异**。
> 2. **建议纳入未来 CI / PR 评审流程**：随着渲染层扩展到 60 个模块，同类控件视觉分叉、裸 `opacity` 拉低自定义主题对比度、隐藏横向滚动条却缺失溢出提示等问题已难以仅靠人工目视发现。本文档第 6 节给出了一套零外部依赖的**静态规则 + 真 Chromium 14 主题/横滚门禁建议**，推荐逐步接入后续 PR Checklist 与 CI 检查。

---

## 1. 全插件 60 模块全景清单与 DOM 边界（60 / 60 全覆盖）

`src/renderer/` 在 `v1.0.71` 中共包含 **60 个源码文件**（不含 `assets/`、`locales/` 及 `v1.0.71` 新增的 `fsp-proto/` 子目录 8 个 12 卡原型装配源：`proto-pack-a.css`, `proto-pack-a.js`, `proto-pack-b.css`, `proto-pack-b.js`, `proto-pack-c.css`, `proto-pack-c.js`, `proto-pack-d.css`, `proto-pack-d.js`），按职责可划分为：
- **非 UI 引擎 / 纯逻辑与数据核心模块（11 个）**：零直接 UI 控件样式渲染，负责传输、国际化词典、预算模型、数据归一化、主题算法或生命周期门禁；
- **UI 渲染 / 宿主注入 / 样式与模板模块（49 个）**：含 31 个列入 `scripts/build-renderer.js` `IDE_EXCLUDED_RENDERER_MODULES` 的桌面专属模块，以及 18 个跨端（桌面 + VS Code IDE 扩展）共享模块。

| # | 文件名 (`src/renderer/`) | 行数 | 分类 | IDE 排除 | DOM 边界 | 主题同步 | 主类前缀 / 职责与使用页面 |
|---:|---|---:|---|:---:|---|:---:|---|
| 1 | `agent-collab-hub.js` | 2235 | UI 视图 | 否 | Shadow/Light 适配 | 是 | `.om-collab-*` · 多代理协作中枢「编队」全视角与卡片 |
| 2 | `audit-widgets.js` | 603 | UI 组件 | 否 | Shadow DOM | 部分 | KPI 联动跳转条、Token 构成环、异动日志、文件雷达、终端审计 |
| 3 | `aux-quick-switch.js` | 1706 | UI 壳层 | 是 | 宿主 Light DOM + 隔离层 | 是 | `.ag-aux-*` / `.agy-aux-*` · 右侧辅助栏原生页签共存与快切 |
| 4 | `chart-palette.js` | 404 | 非 UI 引擎 | 否 | 无 DOM | 是 | 完整上下文面板 Soft Ink 浅墨语义色板算法 |
| 5 | `code-block-collapse.js` | 987 | UI 增强 | 是 | 宿主 Light DOM | 弱 | `.ag-cc-*` · 聊天区超长 `<pre>` 代码块自动折叠与底部操作栏 |
| 6 | `colors.js` | 2772 | 核心主题引擎 | 否 | Shadow + `documentElement` | 核心源 | 0 级主题跟随、面板背景色、热力图 5 档色阶与自定义取色器 |
| 7 | `compact-right-pane.js` | 11379 | UI 视图 | 是 | 宿主 Light DOM | 是 | `.ag-cp-*` / `.ag-dms-*` · 右栏精简模式（挂于 `[data-testid="overview-panel"]`） |
| 8 | `composer-glow.js` | 3584 | UI 动效 | 是 | 宿主 Light DOM | 弱 | `.ag-composer-*` / `.ag-csb-*` · 输入框四色 WebGL 环绕流光 |
| 9 | `context-budget-engine.js` | 2267 | 非 UI 引擎 | 否 | 无 DOM | 否 | 上下文窗口阈值、安全余量与压缩预警预算计算引擎 |
| 10 | `context-inspector.js` | 2791 | UI 视图 | 否 | Shadow/Light 适配 | 是 | `.om-ctx-*` / `.om-split-*` · 「上下文解剖台」分层负载与请求泳道 |
| 11 | `context-menu-hub.js` | 855 | UI 浮层 | 是 | Shadow DOM 顶层浮层 | **待补齐** | `.ag-cm-*` · 全局统一右键分发器与上下文菜单（硬编码深浅色） |
| 12 | `context-settings-ui.js` | 15847 | UI 设置中心 | 否 | Shadow DOM | 是 | `.ag-ns-*` / `.ag-ac-*` / `.ag-cg-*` · Context Meter 设置、压缩进度与账号额度页 |
| 13 | `cross-session-insights.js` | 485 | UI 视图 | 否 | Shadow DOM | 是 | 跨会话全局洞察大盘（热力图联动、近 7 天趋势、高频榜） |
| 14 | `ctx-breakdown.js` | 273 | 非 UI 引擎 | 否 | 无 DOM | 否 | 官方上下文分段归一化算法（`gen_metadata`） |
| 15 | `daily-usage-compare.js` | 616 | 非 UI 引擎 | 否 | 无 DOM | 否 | 输入框底部「今日 / 昨日同时刻」自然日用量对比算法 |
| 16 | `dashboard-grid.js` | 5053 | UI 布局引擎 | 否 | Shadow DOM | 是 | `.ag-preset-*` / `.ag-widget-*` · 12 列自由拖拽驾驶舱网格与预设管理 |
| 17 | `dropdown.js` | 2214 | UI 基础组件 | 否 | Shadow + 顶层浮层 | 部分 | `.ag-dropdown-*` · 统一自定义下拉控制器（包装原生 `<select>`） |
| 18 | `dynamic-bg.js` | 6556 | UI 动效 | 是 | 宿主 Light DOM | 弱 | `.ag-dynbg-*` / `.ag-dbg-*` · WebGL 动态光学背景与欢迎页彩色 Logo |
| 19 | `execution-trace.js` | 2798 | UI 视图 | 否 | Shadow/Light 适配 | 是 | `.om-trace-*` / `.om-kx-*` · 「执行轨迹」独立全视角与内核流水线 |
| 20 | `external-models-ui.js` | 2746 | UI 设置子页 | 否 | 嵌入设置 Shadow DOM | 是 | 外部模型接入与独立计费配置中心、原生模型选择器品牌增强 |
| 21 | `full-session-panel.js` | 30297 | UI 视图 | 否 | Shadow DOM | 是 | `.fsp-*` · 完整会话监控面板（12 卡五档响应式画布与右抽屉） |
| 22 | `heatmap.js` | 13445 | UI 视图/组件 | 否 | Shadow/Light 适配 | 是 | `.om-hm-*` / `.om-v-*` · 用量热力图（每天/每周/每月/累计 12 变体视图） |
| 23 | `host-settings-nav-align.js` | 306 | UI 适配层 | 是 | 宿主 Light DOM | 是 | `.ag-hs-*` · 宿主 Settings 左侧导航栏字体、图标与颜色 1:1 对齐 |
| 24 | `host-settings.js` | 7084 | UI 宿主挂载 | 是 | 宿主 Light DOM + Shadow 壳 | 是 | `.ag-models-*` / `.ag-hs-*` · 原生设置弹窗注入、设置搜索与单滚容器 |
| 25 | `host-transport.js` | 230 | 非 UI 引擎 | 否 | 无 DOM | 否 | Electron IPC / Live HTTP / IDE Bridge 传输与能力位抽象层 |
| 26 | `i18n.js` | 7244 | 非 UI 引擎 | 否 | 无 UI 样式 | 否 | 21 种语言国际化字典与运行时翻译引擎（`tr()` / `applyI18n()`） |
| 27 | `insights-and-views.js` | 11577 | UI 全页路由 | 是 | 宿主 Light DOM 整页接管 | 是 | `.ag-ci-*` / `.ag-ph-*` · 上下文汇总全页、个人用量主页与四视角切换 |
| 28 | `kernel-xray.js` | 1401 | UI 微状态 | 否 | 宿主 Light DOM | 弱 | 7 层底层内核透视状态机与主聊天区微状态挂载器 |
| 29 | `main.js` | 72303 | UI 主控与装配 | 否 | Shadow + Light 双域 | 是 | `.ag-ws-*` / `.ag-cm-*` / `.ag-tfh-*` · 悬浮球、主面板装配、数据轮询与全局调度 |
| 30 | `model-speed-compare.js` | 5531 | UI 视图/弹层 | 是 | 宿主 Light DOM + 顶层浮层 | **部分失真** | `.ag-spd-*` · 模型横向比较页、分档模型多选弹层与双柄日期滑条 |
| 31 | `morph-indicator-toolbar.js` | 2884 | UI 工具栏 | 是 | 宿主 Light DOM + Shadow | 是 | `.ag-v2-*` · 右上角 5 槽位折叠指标工具栏与输入框底栏规范化 |
| 32 | `next-prompt-alignment.js` | 426 | UI 布局助手 | 是 | 宿主 Light DOM | 否 | `.ag-np-*` · 下一句预测内联 Ghost Text 几何对齐助手 |
| 33 | `next-prompt-particles.js` | 641 | UI 动效 | 是 | 宿主 Light DOM | 否 | `.ag-np-*` · Tab 采纳预测建议时的点阵粒子组字动效 |
| 34 | `next-prompt.js` | 1757 | UI 交互浮层 | 是 | 宿主 Light DOM | 部分 | `.ag-np-*` · 下一句预测控制器与输入框内联预览条 |
| 35 | `orb-positioning.js` | 491 | 非 UI 布局算法 | 是 | 仅读坐标 | 否 | 悬浮圆球定位、模态避让与防首帧跳变拖动控制器 |
| 36 | `plan-page-redesign.js` | 3954 | UI 视图/组件 | 是 | Shadow/Light 适配 | 是 | `.ag-pw-*` / `.ag-plan-*` / `.ag-pt-*` · 套餐页、SVG 国旗、3D 景深滚轮与芯片条 |
| 37 | `plugin-gate.js` | 292 | 非 UI 引擎 | 是 | 无 DOM | 否 | 官方 Plugins 一键禁用/启用运行期统一注册、卸载与恢复门禁 |
| 38 | `preset-board-upgrades.js` | 705 | UI 交互增强 | 否 | Shadow DOM | 是 | `.ag-preset-*` · 驾驶舱预设删除、2D 交换、8 向缩放与四卡同行补齐 |
| 39 | `project-memory.js` | 610 | UI 视图 | 是 | 宿主 Light DOM | 弱 | `.ag-ws-*` · 项目记忆查看与交互卡片 |
| 40 | `quota-activity.js` | 1940 | UI 视图/组件 | 是 | 嵌入热力图容器 | **待补齐** | `.om-qa-*` · 周额度/配额活跃度视图（含裸 `<select class="om-qa-pool">`） |
| 41 | `quota-board.js` | 2743 | UI 视图 | 否 | Shadow DOM | 是 | 模型额度看板核心引擎（10 阶动态色表、70px 总小时圆盘与红警） |
| 42 | `quota-scroll-guard.js` | 236 | 非 UI 控制器 | 否 | 仅读滚位 | 否 | 额度看板多层滚动锚点与用户滚动意图保护控制器 |
| 43 | `req-sort-dropdown.js` | 680 | UI 基础组件 | 否 | Shadow/Light 适配 | 是 | `.ag-req-*` · 实时请求表紧凑排序自定义下拉组件 |
| 44 | `requests-table.js` | 2241 | UI 表格组件 | 否 | Shadow/Light 适配 | 是 | 可复用请求记录表格组件（筛选、7 项排序、状态胶囊、展开详情） |
| 45 | `right-pane-session.js` | 1579 | UI 视图 | 是 | 宿主 Light DOM | 是 | `.ag-rp-*` · 右栏会话详情指标归口、相邻轮次变化与消息跳转 |
| 46 | `session-export.js` | 1865 | UI 弹窗/按钮 | 是 | 宿主入口 + Shadow 弹窗 | 是 | `.ag-se-*` · 顶部栏/回复底部分享入口与 `.md/.html/.pdf` 导出弹窗 |
| 47 | `sidebar-account.js` | 4296 | UI 胶囊/菜单 | 是 | 宿主 Light DOM + 顶层上拉 | 是 | `.ag-plan-*` / `.agy-sheet-*` · 左下角账号胶囊、多账号快切与设置入口收敛 |
| 48 | `sidebar-quick-pin.js` | 601 | UI 快捷按钮 | 是 | 宿主 Light DOM | 弱 | `.agy-row-*` · 左侧会话列表右侧悬停置顶小图钉按钮 |
| 49 | `sidebar-status.js` | 1855 | UI 状态条 | 是 | 宿主 Light DOM | 部分 | `.ag-sb-*` · 左侧会话行动态状态图标与顶部单行状态筛选胶囊条 |
| 50 | `status-pill.js` | 1291 | UI 胶囊/菜单 | 是 | 宿主 Light DOM + 顶层选单 | 是 | `.ag-status-*` / `.ag-sp-*` · 每会话 9 态动态状态胶囊与切换菜单 |
| 51 | `styles.css` | 29647 | 全局样式表 | 否 | 主 Shadow DOM | 核心消费 | `.fsp-*` / `.ag-rp-*` / `.ag-dropdown-*` · 主面板、卡片、开关与 FSP 全局样式 |
| 52 | `template.html` | 3228 | 主 HTML 模板 | 否 | 主 Shadow DOM | 消费 CSS | 悬浮球、主面板骨架、设置/套餐/账本 `<select>` 与语义区域定义 |
| 53 | `theme-tri-switch.js` | 1163 | UI 开关组件 | 是 | Shadow/Light 适配 | 弱 | 深色 · 跟随系统 · 浅色 粒子形变三态主题开关（WAAPI） |
| 54 | `trend-pulse.js` | 254 | UI 图表增强 | 否 | Shadow DOM | 弱 | 全景脉冲趋势图（压缩带、耗时叠加、事件标旗与 Hover Scrub） |
| 55 | `turn-branch.js` | 831 | UI 操作按钮 | 是 | 宿主 Light DOM | 是 | `.ag-tb-*` · 会话轮次「分支到新聊天」按钮与 React Fiber 分叉 |
| 56 | `typing-prediction-fx.js` | 5912 | UI 动效/设置 | 是 | 宿主 Light DOM + 设置项 | 弱 | `.ag-tfx-*` · 输入框打字预测光效、12 套色板与自定义配置卡 |
| 57 | `typing-predictor.js` | 2616 | 非 UI 引擎 | 是 | 仅读写编辑器 | 否 | 真实打字预测字引擎、语音听写静音护栏与 Lexical 原子插入 |
| 58 | `ui-feedback.js` | 666 | UI 公共反馈 | 否 | 注入 Shadow/Light | 是 | 公共交互反馈 CSS（手型、`:active` 按压、`:focus-visible`、禁用态） |
| 59 | `usage-billing-center.js` | 1817 | UI 视图 | 是 | 设置 Shadow & 个人主页共用 | 部分 | `.ub-*` · 使用情况和计费中心（自定义下拉 `.ub .dd`、分段器 `.ub .seg`） |
| 60 | `work-steps-translator.js` | 1067 | 非 UI 引擎 | 是 | 无 UI 样式 | 否 | 实时工作步骤与思考过程前端本地化控制器 |

---

## 2. 按组件功能类别拆解（11 大组件族）

### 2.1 分段滑块（Segmented Control）
用于同一维度下 2–6 个互斥视图/周期切换（语义角色为 `role="tablist"` 或 `role="radiogroup"`）。

| 控件选择器 | 所在模块与行号 | 使用页面 | 现行形状与激活态 | 是否达标 |
|---|---|---|---|---|
| `.om-hm-ranges` / `.om-hm-range-btn` | `heatmap.js:L3589-3619` | 个人用量主页 / 面板热力图 | `999px` 全胶囊轨道，`2px` 内边距，激活态软强调底色无外描边 | 基准样式 |
| `.ag-ph-seg` / `.ag-ph-seg-btn` | `insights-and-views.js:L3268-3292` | 个人用量主页控制条 | `999px` 全胶囊轨道，`2px` 内边距，激活态高对比实底 + 微投影 | 基准样式 |
| `.om-v-subbar-pills` / `.om-v-subbar-btn` | `heatmap.js:L5151-5194` | 个人用量主页（紧邻 `.om-hm-ranges` 下方） | **`8px` 矩形槽 + `6px` 按钮 + 裸 `opacity: 0.78` + `1px solid var(--om-hm-accent)` 亮描边** | **严重分叉（PR 5 修复）** |
| `.om-ctx-seg-group` / `.om-ctx-seg-btn` | `context-inspector.js:L477-498` | 会话「上下文」视角 | `7px` 矩形槽 + `5px` 按钮 | **分叉（PR 5 收口）** |
| `.om-collab-seg` / `.om-collab-pill` | `agent-collab-hub.js:L615-636` | 会话「编队」视角 | 无外轨道的散装独立边框药丸 | **分叉（PR 5 收口）** |
| `.ag-spd-seg` / `.ag-spd-seg-btn` | `model-speed-compare.js:L2419-2475` | 模型横向比较 | `8px` 矩形槽 + 绝对定位滑块指示器 | **分叉且暗/中灰对比度弱（PR 5/6 收口）** |
| `.ag-ns-seg` / `.ctx-segmented` | `context-settings-ui.js` / `template.html:L913` / `typing-prediction-fx.js:L5041` | 设置页与光效设置 | `999px` / `8px` 混合 | 统一对齐至分段胶囊契约 |
| `.ub .seg` / `.ub-seg` | `usage-billing-center.js` | 使用情况和计费中心 | 胶囊轨道（需同步消费 `#350` 自适应令牌） | PR 6 同步主题色 |

**统一契约**：同一页面及全插件互斥分段切换统一采用 **`999px` 胶囊轨道（`padding: 2px; gap: 2px; border: 1px solid var(--ag-host-border)`）+ `999px` 子项**；未选中项直接消费 `--ag-host-fg-secondary`（禁用裸 `opacity`）；选中态消费 `--ag-host-accent-soft-bg`（或高亮实心胶囊面）+ `--ag-host-accent-on-soft` / `--ag-host-fg` 文字 + 克制微描边 `--ag-host-accent-border`，**严禁相邻两排出现“上排全圆角胶囊、下排亮边方框”的割裂**。

### 2.2 胶囊 / 筛选芯片 / 状态徽章（Pill / Chip / Badge）
- **交互筛选芯片**：`.ag-sb-filter-chip`（`sidebar-status.js`）、`.ag-spd-chip` / `.ag-spd-tier-pill`（`model-speed-compare.js`）、`.ag-pw-chip`（`plan-page-redesign.js`）、`.fsp-fspill`（`full-session-panel.js`）。
- **状态胶囊**：`.ag-status-pill`（`status-pill.js`，9 态语义色）与 `.om-qa-btn[aria-pressed]`（`quota-activity.js`）。
- **契约**：多选芯片与状态胶囊最小点击高度 `>= 22px`（工具栏推荐 `26–28px`）；选中态绝不能仅靠颜色区分，须辅以字重变化、勾选图标或明确的高对比边框（`>= 3.0:1`）。

### 2.3 下拉菜单 / 弹出层 / 上下文右键菜单（Dropdown / Popover / Context Menu）
- **标准主题下拉触发器与弹层**：`dropdown.js`（`#ag-themed-select-menu`）、`insights-and-views.js:L6290`（`createThemedSelect` / `.ag-ph-select-trigger`）、`req-sort-dropdown.js`（`.ag-req-*`）、`usage-billing-center.js`（`.ub .dd-trigger` / `.ub .dd-menu`）。
- **复杂筛选弹层**：`model-speed-compare.js:L2735-2995`（`.ag-spd-floating-menu` / `.ag-spd-picker-popover`）。
- **全局右键菜单**：`context-menu-hub.js:L249-295`（`.ag-cm-menu` / `.ag-cm-submenu`）。
- **漏网原生 `<select>`（需消除或封装）**：
  - `quota-activity.js:L1842` 的 `.om-qa-pool`（周额度模型池选择器）：**直接暴露 OS 原生 `<select>` 白色下拉弹窗**，在深色及自定义主题下严重违和（PR 5 替换为自定义主题下拉）；
  - `template.html` 中的 10 处 `<select>`（L996/1019/1683/1735/1773/1841/1944/1992/2050/2094）、`context-settings-ui.js` 中的 3 处（L4706/9846/9910）与 `typing-prediction-fx.js` 中的 2 处（L4957/4976）：已由 `dropdown.js` 包装者须确保动态重绘后不退化回原生样式，未包装者逐步接入 `dropdown.js`。
- **弹层背景防串色契约**：所有顶层浮层/下拉/右键菜单必须消费 **`--ag-panel-popover-bg`**（高不透明度 `>= 98%` 或纯实色，配合明确边框 `--ag-host-border` 与投影），**禁止使用 `<= 94%` 半透明背景透出底层复杂图表/文字**。

### 2.4 模态框 / 抽屉 / 原生侧栏页签（Dialog / Drawer / Native Aux Tab）
- **宿主设置融合弹窗**：`host-settings.js`（单滚动容器 + 左侧 `host-settings-nav-align.js`）。
- **功能弹窗**：`session-export.js`（`.ag-se-modal`）、`sidebar-account.js`（账号切换上拉表单）。
- **完整面板详情抽屉**：`full-session-panel.js`（宽屏 `>= 1080px` `dock` 并排、窄屏 `float` 滑出）。
- **右侧辅助栏原生页签**：`aux-quick-switch.js`（`[data-side-panel-strip="true"]` + `.agy-aux-tab` + `[data-ag-aux-native-occluded="true"]`）。
- **契约**：所有模态框须支持 `Esc` 关闭、焦点进入与关闭后焦点回退，且通过 `markPluginOwnedNode` 标记免受 `i18n-runtime.js` 误翻译。

### 2.5 折叠区与二级展开（Disclosure / `<details>` / Submenu）
- **现行实例**：`context-settings-ui.js`（L4609 `#ag-ns-probe-audit`、L9793 `#ag-ns-sec-accounts`、L9890 `#ag-ac-webhook-details`、L9952 `#ag-ac-sec-compare`）、`external-models-ui.js`（L1777 `slotsDetails`、L2501 `pricingDetails`）、`quota-activity.js:L1918`（`.om-qa-capacity`）、`template.html:L2890`（`.cp-advanced-formats`）、`code-block-collapse.js`（超长代码块折叠）。
- **契约**：禁止隐藏 `<summary>` 默认三角形却不提供替代的方向 chevron（展开旋转 `90deg` / `180deg`）；可点击 `<summary>` 必须具备 `cursor: pointer`、`:hover` 反馈与 `:focus-visible` 焦点环。

### 2.6 单行横向溢出滚动条（Horizontal Strip —— 全库 8 处实证清册）
全插件共存在 **8 处单行紧凑横向胶囊/芯片条**（均因容器窄、选项多而发生横向溢出）：

| # | 选择器 | 所在文件与行号 | `scrollbar-width` | `::-webkit-scrollbar` | 边缘渐隐 / `< >` 按钮 | 非 `Ctrl` 滚轮横滚 |
|---:|---|---|:---:|:---:|:---:|:---:|
| 1 | `.ag-sb-filter-strip` | `sidebar-status.js:L594-606` | 无 `!important` | 无 `!important` | ❌ 无 | ❌ 无 |
| 2 | `.ag-spd-seg.ag-spd-hstrip`（日期预设） | `model-speed-compare.js:L2636,L4428` | 无 `!important` | 无 `!important` | ❌ 无 | ❌ 无（仅拖拽，易误触） |
| 3 | `.ag-spd-chips.ag-spd-hstrip`（已选模型芯片） | `model-speed-compare.js:L2636,L4699` | 无 `!important` | 无 `!important` | ❌ 无 | ❌ 无 |
| 4 | `.ag-spd-hstrip`（底部拆分布局芯片条） | `model-speed-compare.js:L2636,L5128` | 无 `!important` | 无 `!important` | ❌ 无 | ❌ 无 |
| 5 | `.ag-pw-chips` | `plan-page-redesign.js:L2047-2048` | 无 `!important` | 无 `!important` | ❌ 无 | ❌ 无 |
| 6 | `.om-kx-pipeline` | `execution-trace.js:L778-785` | ❌ 缺失 | ❌ 缺失 | ❌ 无 | ❌ 无 |
| 7 | `#fsp-fsbar` / `.fsp-fsbar` | `styles.css:L21616` / `full-session-panel.js:L9160` | 有（无 `!important`） | ❌ **漏写** | ❌ 无 | ❌ 无 |
| 8 | `.fsp-pstrip` | `styles.css:L21725` / `full-session-panel.js:L2266` | 有（无 `!important`） | ❌ **漏写** | ❌ 无 | ❌ 无 |

> 另注：`main.js:L53708`（横向标签条）同样存在 `overflow-x: auto; scrollbar-width: none;` 缺 `!important` 与 WebKit 隐藏的问题，在 PR 0 中应一并加严防压盖。

**统一契约（PR 0 落地）**：所有单行紧凑横向胶囊条必须接入共享轻量增强器 `enhanceHorizontalStrip`：
1. 双重 `!important` 隐藏压盖滚动条（`scrollbar-width: none !important; -ms-overflow-style: none !important;` + `::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }`），保证胶囊底部 `2px` 处 `elementFromPoint` 命中率 `100%`；
2. 由 `ResizeObserver` + `scroll` 动态驱动 `data-overflow-left="true"` / `data-overflow-right="true"`，在溢出侧呈现**边缘渐隐遮罩**与与胶囊等高的紧凑 **`<` / `>` 滚动微调按钮**（绝不侵占下半区热区）；
3. 支持鼠标普通纵向滚轮（非 `Ctrl/Cmd` 缩放）平滑映射为 `scrollLeft += deltaY`（到达首尾边界自动交还页面纵向滚动），保留触控板原滑、防误触阈值拖拽及键盘聚焦 `scrollIntoView`；在控制器 `dispose()` 中干净解绑全部监听与观察器。

### 2.7 表单控件 / 弹性开关 / 输入框（Form / Switch / Input）
- **弹性胶囊布尔开关**：`.ctx-toggle-input`（`36px × 20px`，遵循 `DESIGN.md` 第 3 节弹簧曲线 `--ag-pill-spring`）。
- **搜索与数值输入框**：`context-settings-ui.js`（38 处）、`external-models-ui.js`（11 处）、`session-export.js`（11 处）、`model-speed-compare.js`（5 处）、`heatmap.js`（5 处）、`insights-and-views.js`（2 处）。
- **契约**：所有 `<input>` / `<textarea>` 必须显式设置 `::placeholder { color: var(--ag-host-placeholder); opacity: 1; }`（避免 Firefox 默认 `0.54` 或浅灰主题低对比度失明），且必须保留清晰的 `:focus-visible` 焦点环（禁止 `outline: none; box-shadow: none;`）。

### 2.8 数据表格 / 卡片 / KPI / 热力图与图表（Table / Card / KPI / Heatmap）
- **组件源**：`requests-table.js`、`full-session-panel.js`、`dashboard-grid.js`、`heatmap.js`、`quota-board.js`、`quota-activity.js`、`audit-widgets.js`、`cross-session-insights.js`、`trend-pulse.js`、`compact-right-pane.js`。
- **契约**：数字列强制 `font-variant-numeric: tabular-nums`；宽/窄屏容器优先使用 CSS Container Queries（`@container`）而非固定断点硬截断；图表标签与单元格内文字须通过相对亮度计算动态切换前景（参考 `omQuotaCellText`），保证在浅色与深色格子上均清晰可读。

### 2.9 停靠工具条与顶部操作区（Docked Toolbar / Titlebar Actions）
- **组件源**：`morph-indicator-toolbar.js`（右上角 5 槽位折叠条）、`session-export.js`（会话顶栏与回复底栏分享键）、`sidebar-quick-pin.js`（会话行置顶图钉）、`turn-branch.js`（分支到新聊天按钮）、`main.js`（悬浮球与底栏）。
- **契约**：所有嵌入宿主顶栏/侧栏的按钮须显式声明 `-webkit-app-region: no-drag; app-region: no-drag;`，禁止破坏宿主原有 Flex 宽度或引发水平抖动；纯图标按钮必须带 `aria-label` 与 `title`。

### 2.10 反馈横幅 / Toast / 空态与错误提示（Toast / Alert / Empty / Error）
- **组件源**：`ui-feedback.js`、`model-speed-compare.js`（`.ag-spd-toast`）、`quota-activity.js`（`.om-qa-banners` / `.om-qa-sampling-hint` / `.om-qa-error`）、`context-settings-ui.js`、`session-export.js`。
- **契约**：报错文案严禁只吐黑盒结论（如“失败 / 暂时无法完成”），必须给出**原因 + 下一步可执行操作**；异步状态变更使用 `aria-live="polite"`（阻断性错误用 `role="alert"`）。

### 2.11 媒体 / 图表可视化与动效层（Media / WebGL FX）
- **组件源**：`dynamic-bg.js`、`composer-glow.js`、`typing-prediction-fx.js`、`next-prompt-particles.js`、`theme-tri-switch.js`。
- **契约**：所有非必要动画必须响应 `@media (prefers-reduced-motion: reduce)`；空闲态禁止空转 `requestAnimationFrame`；WebGL/Canvas 层 `pointer-events: none` 不拦截用户交互。

---

## 3. 按业务语义与交互状态映射表

全插件所有交互控件的视觉与程序化状态必须遵循统一语义映射，避免不同页面对同一状态采用相互冲突的表达：

| 业务语义状态 | 程序化标识 (HTML / ARIA) | 统一视觉映射规则 | 禁止事项 |
|---|---|---|---|
| **Default（默认）** | 原生语义元素（`<button>` / `<a>` / `<input>`） | 主文字 `--ag-host-fg`，次级文字 `--ag-host-fg-secondary`，边框 `--ag-host-border` | 禁止无意义 `div` 替代 `<button>`；禁止靠裸 `opacity < 0.85` 制造次级文字 |
| **Hover（悬停）** | `:hover`（仅非 `:disabled`） | 背景叠加轻柔层级抬升或边框提亮，手型 `cursor: pointer` | 禁止悬停无任何视觉反馈或触发布局抖动（如改粗 `border-width`） |
| **Focus Visible（键盘焦点）** | `:focus-visible` | `outline: 2px solid var(--ag-host-accent-border, var(--ag-host-fg)); outline-offset: 2px;`（或等效 `box-shadow` 双环） | **严禁 `outline: none; box-shadow: none;`** |
| **Active / Selected（选中）** | `[aria-pressed="true"]` / `[aria-selected="true"]` / `.is-active` | 消费 `--ag-host-accent-soft-bg` + `--ag-host-accent-on-soft`（或实心胶囊高对比面）+ 字重 `>= 450` + 必要时勾选/微描边 | 禁止仅靠低对比底色差表达选中；禁止硬编码固定绿/蓝无视宿主强调色 |
| **Disabled（禁用）** | `disabled` / `[aria-disabled="true"]` | `cursor: not-allowed` + 降低饱和与明度差（且仍保留可辨识轮廓），阻止点击事件 | 禁止允许禁用按钮触发 `:active` 缩放动画 |
| **Danger（危险）** | `data-tone="danger"` / 删除类按钮 | 明确红色语义色 + 图标或文案警示；破坏性操作必须有二次确认 | 禁止仅靠红字无文案警示 |
| **Warning（告警）** | `data-tone="warning"` | 琥珀黄语义色 + 警告图标 + 说明影响范围 | 禁止纯荧光黄文字直接落在浅色底面上 |
| **Success（成功）** | `data-tone="success"` | 翠绿语义色 + 勾选图标 + 明确已完成什么动作 | 禁止只闪一下颜色无结果说明 |
| **Loading（加载中）** | `[aria-busy="true"]` | 展示轻量骨架/旋转指示与禁用重复提交（防重入锁） | 禁止无提示假死或允许连续点击重复触发写操作 |
| **Empty（空态）** | 空列表/无样本容器 | 简明说明为何为空 + 下一步引导操作 | 禁止大片空白无任何文案 |
| **Error（错误）** | `role="alert"` / `[aria-invalid="true"]` | 明确原因分类 + 可执行的修复建议 + 重试/打开设置入口 | 禁止吞掉底层错误码输出笼统“操作失败” |

---

## 4. 主题令牌契约（`#350` 体系）、可操作提示（Affordance）与反模式清单

### 4.1 主题语义令牌契约（`colors.js` 唯一真相源）

#### 现行令牌（`v1.0.71` 已输出）
- **背景与表面层级**：`--ag-host-bg`、`--ag-host-theme-bg`、`--ag-host-card` / `--ag-panel-card`、`--ag-host-surface` / `--ag-panel-surface`、`--ag-host-surface-inset` / `--ag-panel-inset`、`--ag-host-surface-elevated` / `--ag-panel-elevated`
- **前景与边框**：`--ag-host-fg`、`--ag-host-fg-secondary`、`--ag-host-fg-muted`、`--ag-host-border`
- **强调色**：`--ag-host-accent`、`--ag-host-accent-text`

#### 建议扩展的高可读语义令牌（PR 6 落地，解决中灰/浅色/外部美化主题对比度暴跌）
- `--ag-panel-popover-bg`：弹层/下拉/右键菜单专用高不透明度实色底，确保与底层卡片清晰分层且不透底串色；
- `--ag-panel-row-bg`：弹层内分组行/次级卡片底色，随底色亮度三区间自动计算明度阶梯，取代硬编码 `rgba(255,255,255,0.03)`；
- `--ag-host-placeholder`：输入框占位符专用色，经多表面联合二分求解确保在 `[bg, card, surface, elevated, popover]` 最差底面上仍 `>= 4.5:1`；
- `--ag-host-accent-soft-bg`、`--ag-host-accent-border`、`--ag-host-accent-on-soft`：选中胶囊/药丸/分段激活态专用三元组，数学保证选中态文字相对 `--ag-host-accent-soft-bg` 对比度 `>= 4.5:1`、描边相对宿主表面 `>= 3.0:1`（彻底解决白底配荧光黄 accent、或 Nord/中蓝灰底配浅灰文字隐身问题）。

### 4.2 可操作提示（Affordance）6 条准则
1. **溢出必可感知**：任何隐藏了原生滚动条的横向容器必须给出溢出线索（边缘渐隐遮罩 + `< / >` 按钮 + 普通鼠标滚轮横滑）。
2. **可折叠必有方向**：所有 `<details>` 或折叠面板必须显示清晰且随状态旋转的方向图标（chevron），不可仅靠纯文本暗示可点。
3. **点击态必有主次区分**：相邻工具条中的“视图切换（分段）”与“动作按钮”视觉区分明确，但同语义的相邻分段切换必须使用完全一致的圆角与激活态语言。
4. **焦点必可见**：键盘 Tab 遍历任何按钮、搜索框、药丸、下拉项都必须看到清晰焦环。
5. **交互区域零遮挡**：隐藏滚动条必须防宿主全局样式覆写，确保紧凑按钮最底部 `2px` 仍 100% 可点。
6. **主题必联动全页面与浮层**：所有挂在 `document.body` 顶层的菜单、弹层与全页容器必须监听 `ag-host-theme-palette-change` 并调用 `syncHostSettingsThemeAttrs`。

### 4.3 禁止出现的 7 类反模式（Anti-Patterns）
1. **在已求解主题前景色上叠裸 `opacity: 0.45~0.80`**（会直接击穿 WCAG 4.5:1 对比度；应直接消费 `--ag-host-fg-secondary` / `--ag-host-fg-muted`）；
2. **顶层弹层使用 `color-mix(... 94%, transparent)` 透底 + 内部硬编码 `rgba(255,255,255,0.03~0.06)`**（在中灰与自定义主题下极易灰蒙蒙糊成一片）；
3. **隐藏横向滚动条未加 `!important` 或漏写 `::-webkit-scrollbar`，且既无渐隐也无滚轮横滑**；
4. **裸原生 `<select>` 直接暴露在深色/自定义主题页面中**（导致操作系统白色默认菜单撕裂界面）；
5. **覆盖 `:focus-visible { outline: none; box-shadow: none; }` 且未提供替代焦点样式**（如 `model-speed-compare.js:L2887-2891`）；
6. **硬编码深浅色字面量（如 `#1d1e23` / `rgba(16,185,129,0.16)`）绕过 `#350` 宿主主题变量**（如 `context-menu-hub.js:L256`、`model-speed-compare.js:L2983`）；
7. **针对特定主题名称写 `if (theme === 'nord')` 特判**（应统一使用基于相对亮度的通用数学对比度求解器，天然兼容任意外部 VS Code / Antigravity 美化插件主题）。

---

## 5. v1.0.70 全库实证不一致与缺陷清册（附追踪编号）

以下问题全部经 `v1.0.71`（`84dc3fa`）源码逐行核实，已拆分为 3 个正交、低风险的后续 Bugfix PR 逐项根治：

| 编号 | 缺陷类别 | 实证源码位置 | 现状问题 | 计划修复归属 |
|---|---|---|---|---|
| **D1** | 横滚条压盖与零溢出提示（8 处） | `sidebar-status.js:L594-606`、`model-speed-compare.js:L2636,4428,4699,5128`、`plan-page-redesign.js:L2047`、`execution-trace.js:L778`、`styles.css:L21616,21725`、`main.js:L53708` | 滚动条隐藏未加 `!important` 或漏写 `::-webkit-scrollbar` 导致覆盖按钮下半区；隐藏后缺少左右边缘渐隐、`< / >` 按钮与纵向滚轮转横滚 | **Bugfix PR 0** |
| **D2** | 相邻分段滑块风格割裂 | `heatmap.js:L3589-3619`（`.om-hm-ranges` `999px` 无边胶囊）紧邻 `heatmap.js:L5151-5194`（`.om-v-subbar-pills` `8px` 矩形 + 亮描边 + `opacity: 0.78`） | 个人用量主页上下相邻两排周期/子视图滑块选中外观明显割裂 | **Bugfix PR 5** |
| **D3** | 全库分段控件样式分叉 | `context-inspector.js:L477-498`（`7px`）、`agent-collab-hub.js:L615-636`（散装药丸）、`model-speed-compare.js:L2419-2430`（`8px`） | 同语义互斥分段滑块在 6 个模块中存在 4 种不同圆角与激活样式 | **Bugfix PR 5** |
| **D4** | 周额度页暴露原生 `<select>` | `quota-activity.js:L1842-1851`（`.om-qa-pool`） | 与同页 `insights-and-views.js` 自定义下拉并排时弹出操作系统默认下拉框 | **Bugfix PR 5** |
| **D5** | 折叠区 `<details>` 指示与焦点缺失 | `context-settings-ui.js:L4609,9793,9890,9952`、`external-models-ui.js:L1777,2501`、`model-speed-compare.js:L2887-2891` | 部分折叠项缺少统一旋转 chevron 提示；模型搜索框移除 `:focus-visible` 焦环 | **Bugfix PR 5** |
| **D6** | `colors.js` 未对多表面联合校验对比度 | `colors.js:L749-793`（`resolveHostThemeSurfaceTokens`） | 仅保证 `fg` 相对 `bg/card >= 4.5:1`，未校验 `secondary / muted / placeholder / accent` 相对 `elevated / surface / popover` 的对比度；中灰主题（如 Nord Slate）`elevated` 向白混色后整体发灰发虚 | **Bugfix PR 6** |
| **D7** | 模型弹层与全局菜单裸 `opacity` / 硬编码色 | `model-speed-compare.js:L2749,2880,2910,2943,2982-2995`、`context-menu-hub.js:L256-269`、`insights-and-views.js:L3046,3130`、`heatmap.js:L3790,5173`、`usage-billing-center.js` | 弹层 `94%` 透底 + `rgba(255,255,255,0.03)` + `opacity: 0.72~0.78` + 缺 `::placeholder`；右键菜单写死 `#1d1e23` 未接 `#350` 主题同步 | **Bugfix PR 6** |

---

## 6. 建议纳入未来 CI / PR 评审的自动化检查流程

为了避免后续功能迭代再次引入同类视觉退化，建议在 `scripts/` 与 `.github/pull_request_template.md` 中引入以下轻量、零外部依赖的守卫项：

### 6.1 静态规范检查（秒级，可合入 `npm test` 或 `scripts/check-ui-spec.js`）
1. **横滚条双重隐藏守卫**：匹配 `overflow-x:\s*auto` 且带有 `scrollbar-width:\s*none` 的单行胶囊条，检查是否成对声明 `::-webkit-scrollbar` 与 `!important` 且接入统一横滚增强；
2. **焦点环禁删守卫**：扫描新增 CSS 中对 `:focus-visible` 设置 `outline:\s*none` 却未在同一规则块提供 `box-shadow` / `border-color` 替代焦环的写法；
3. **裸 `<select>` 新增告警**：检测在渲染模块中新增裸 `<select>` 未经过 `dropdown.js` 或 `createThemedSelect` 包装的情况；
4. **硬编码弹层背景与 `opacity` 预警**：对新建浮层/菜单（`position: fixed`）检测是否消费 `--ag-panel-popover-bg` / `--ag-host-fg` / `--ag-host-border`，避免绕过 `#350` 主题同步；
5. **IDE 8 MiB 包体预算守卫**：延续 `tests/ide-vscode.test.js` 对精简包 `< 8,388,608 B` 的强校验，并提醒桌面专属 UI 模块加入 `IDE_EXCLUDED_RENDERER_MODULES`。

### 6.2 真 Chromium 自动化视觉回归门禁（涉及主题/组件改造 PR 必跑）
1. **训练集 + 独立盲测验证集对比度压测（14 主题）**：
   - 训练集（6 套）：Antigravity Stock Dark / Stock Light / Nord Dark Slate / Solarized Light / Solarized Dark / 自定义 `panelBg`；
   - 盲测验证集（8 套模拟外部美化插件）：OLED 纯黑霓虹、雾霾中蓝灰、Dracula、Gruvbox、Catppuccin Latte、低饱和莫兰迪浅绿、纯白 + 荧光黄强调色陷阱、复古深红暗题；
   - 对多层 Alpha 合成后的真实渲染 RGB 校验 WCAG 2.1：核心文字 / 选中态 / placeholder `>= 4.5:1`，控件边框 `>= 3.0:1`。
2. **横滚条真机边界测试**：窄视口下验证 `clientHeight === offsetHeight`（无压盖滚动轨）、胶囊底部 `2px` 处 `elementFromPoint` 命中率 `100%`、普通 `wheel(deltaY)` 推进 `scrollLeft`、`data-overflow-left/right` 与 `< / >` 导航按钮状态正确。

### 6.3 PR Reviewer 6 问速查表（建议附于 UI 类 PR 评审）
- [ ] 新增或修改的交互控件是否符合本文档第 2 节组件族规范，未与相邻同类控件产生圆角/激活态分叉？
- [ ] 是否完整消费 `#350` 主题变量并在深色、浅色及中灰自定义主题下可读（无裸 `opacity` 拉垮对比度）？
- [ ] 是否具备清晰的可操作提示（横滚溢出线索、折叠方向 chevron、悬停与 `:focus-visible` 焦环）？
- [ ] 是否正确标注 `markPluginOwnedNode` / `data-ag-plugin-i18n="true"`，并在 `plugin-gate.js` 停用时彻底清理 DOM 与事件监听？
- [ ] 同类入口/同构组件是否已做跨模块一致性对齐并在 PR 正文中列出「变更范围与原因表」？
- [ ] 桌面专属模块是否已加入 `IDE_EXCLUDED_RENDERER_MODULES` 且 `tests/ide-vscode.test.js` 包体严格 `< 8 MiB`？

### 6.4 设计系统治理分层与极限数据压测矩阵（Design System Governance & Worst-Case Matrix）
- **四层演进治理**：`Foundation Tokens`（`colors.js` 唯一真相源）→ `Primitives`（按钮 / 分段胶囊 / 主题下拉 / 共享横滚增强）→ `Components`（模型选择弹层、热力图、请求表、右键菜单）→ `Compositions / Views`（个人用量主页、上下文汇总、完整会话面板）。新增任何变体必须说明其**业务角色、适用/不适用边界（Use when / Do not use when）与跨页面复用价值**，禁止为单一页面创造孤立样式分支。
- **极限数据压测清单（UI PR 合并前自测）**：
  1. **超长文本与 21 语膨胀**：长模型名（如 `gemini-2.5-pro-preview-experimental-06-05`）、德语/俄语超长按钮标签下不撑破容器（`min-width: 0; overflow-wrap: anywhere` 或胶囊内单行省略 + 完整 `title`）；
  2. **极窄视口与 RTL 镜像**：`220px` 侧栏宽、`360px` 窄窗与 `dir="rtl"`（阿拉伯语）下，横滚 `< / >` 按钮方向、边缘渐隐、下拉弹层视口边界翻转均不遮挡聚焦控件；
  3. **空态 / 单项 / 极端计数**：`0` 条记录、`1` 条记录、`500+` 项滚动列表与大数字对齐（`tabular-nums`）；
  4. **无障碍与减动效**：`prefers-reduced-motion: reduce` 禁用位移动效保留淡隐与焦点可见；`forced-colors: active` 下所有选中态与焦点框仍具系统高对比边框。

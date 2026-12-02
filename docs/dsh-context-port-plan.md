# 上下文视角与详细面板重构移植计划

日期. 2026-11-29. 目标. 本仓库 `src/renderer` 四视角（对话 / 轨迹 / 上下文 / 编队）与详细上下文界面.

## 1. 结论

1. 数据源头优先接入本机 Antigravity 的 `conversations/<uuid>.db` 内 `gen_metadata` 原生真实上下文分段与真实用量 (`real usage`)，精度高于纯 transcript 估算.
2. 移植策略. 借鉴主流上下文分析界面的信息层级与交互契约（`hoverKey` 单向联动 / 列表虚拟化 / 时间线缩放 / 压缩里程碑 / 树图钻取），采用本仓库原生 Vanilla DOM + Shadow DOM 架构重写，不引入第三方 UI 框架，真实 DB 字段缺失时平滑回退到估算链路.

## 2. 实测数据源（已验证）

路径. 本机 Antigravity 会话目录 `conversations/<uuid>.db`，采用只读打开与 WAL 感知缓存 `loadConversationDbMeta`.

`gen_metadata.data` protobuf 核心字段结构：

| 路径 | 字段号 | 含义 |
|---|---|---|
| `chat_model(1)` | 2 / 19 / 21 | stepIndices / rawModel / 展示标签 |
| `chat_model(1).usage(4)` | 2 / 3 / 5 / 9 / 10 | input / output / cacheRead / thinking / response（无 cacheWrite） |
| `chat_model(1).start(9).context_window_metadata(10)` | 1 / 2 / 3 | usedTokens / maxTokens / breakdown |
| `breakdown(3)` 的 group | 1 / 4 / 5 | label / tokens / children[] |
| group 的 child | 1 / 3 | label / tokens |

性能表现. `93MB` 会话库全量解码约 `21ms`（4,181 steps），缓存按 `size:mtime:walSize:walMtime` 签名复用.

## 3. 已完成（P0 数据真值 + P1a 当前上下文卡）

| 文件 | 改动 |
|---|---|
| `meter-collector.js` | 新增 `readContextBreakdownGroups`；`extractStepMetaFromGenMetadataBlob` 增加 usage 与 context（used/max/breakdown）解码；`loadConversationDbMeta` 输出 `latestContext`；会话扫描结果新增 `contextFromDb` |
| `src/renderer/ctx-breakdown.js` | 新增模块 3D（纯函数，可单测）：官方分组归一化、语言标签、子项排序、旧 7 分类映射与 squarified treemap 布局 |
| `src/renderer/main.js` | 引入 `ctx-breakdown` 注入点；`buildBreakdownFromDbContext` 改为调用模块；四视角 payload 优先真实分段，新增 `dbContext`、`breakdownSource: 'host_db'` |
| `src/renderer/context-inspector.js` | 当前上下文卡改用官方 8 分组：堆叠条 + 图例（hover 弱化其它段、命中提亮）+ 点击展开子项；无真实数据时回退 7 分类 chips |
| `meter-v089-usage.test.js` / `meter-ctx-breakdown.test.js` | 解码用例；归一化与 7 分类映射用例；上下文卡 DOM 用例 |
| `scripts/build-renderer.js` | 新增 `ctx-breakdown.js` 注入 |

兜底语义. 真实数据缺失时保持原有链路不变（host breakdown → transcript 估算），不出现空图或假数据.

## 4. 四界面模块映射

| 目标界面 | 目标文件 | 重点能力 |
|---|---|---|
| 上下文 Tab | `src/renderer/context-inspector.js` | 构成条改真实组 + 子项钻取；`hoverKey` 单向联动；时间线三指标切换 + 滚轮锚点缩放；上下文浏览器 treemap + 分页与请求详情 |
| 编队 Tab | `src/renderer/agent-collab-hub.js` | 拓扑图（父子 + 子代理类型）；选中联动检查器；协作事件流；任务脉冲时间线 |
| 轨迹 Tab | `src/renderer/execution-trace.js` | 泳道与虚拟滚动、缩放、压缩里程碑带、悬停卡 |
| 详细界面 | `src/renderer/main.js` + `src/renderer/dashboard-grid.js` + `src/renderer/template.html` | 11 张 Widget 卡片、响应式窄栏单列 / 宽栏两列编排、请求级明细 |
| 洞察总览 | `src/renderer/cross-session-insights.js` + `src/renderer/heatmap.js` | 跨会话统计 / 项目 / 技能 / 活跃度，复用 7×52 热力图 |

## 5. 交互契约

1. `hoverKey` 单向联动. 圆环弧 / 堆叠段 / 图例 chip 悬停时其它元素透明度降为 `0.35`，命中项提亮 `1.18`，并联动时间线与浏览器分类行.
2. 列表虚拟化与分页. 支持超大子项列表平滑浏览与键盘导航.
3. 时间线缩放. 滚轮 `zoom *= exp(-deltaY * 0.0015)`，以光标为锚还原 `scrollLeft`，支持平移、复位与步进缩放.
4. 容器查询断点. 按面板容器宽度（非视口宽）收敛与重排，窄栏自动换行不截断.
5. 首屏渐进. 骨架 → 首屏 → 后台增量补齐.

## 6. 阶段验收与工程约束

1. P0–P4 全部交付并覆盖单测：protobuf 实测解码、`ctx-breakdown` 面积守恒、时间线三指标缩放与压缩里程碑、treemap、编队拓扑与检查器、请求级分段明细、洞察自定义日期范围.
2. 严禁手改打包产物 `meter-renderer.js`，一切改动落在 `src/renderer/` 后执行 `node scripts/build-renderer.js`.
3. 不新增第三方框架或构建依赖，严格控制内存上限（breakdown 子项最多 20 组 / 每组 120 项）.

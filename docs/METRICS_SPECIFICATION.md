# 全插件指标数据来源与计算公式口径表

本文档为 Antigravity Context Viewer 全部核心指标的权威数据口径规范，统一对应计算源 [meter-metrics-spec.js](file:///D:/AntigravityContextViewer/.tmp-work/rsi-round1/wt-pro1/lib/meter-metrics-spec.js) .

所有前端面板、精简概览右栏、底部状态栏与单轮尾标均须遵循本表公式、舍入精度与异常兜底规则，杜绝同屏数据打架 .

---

## 1. 核心指标口径总表（13 项）

| 指标名称 | 统一计算入口 (`__AGMetricsSpec`) | 数据源字段（按优先级） | 精确数学公式 | 精度与舍入规则 | 空值 / 异常兜底展示 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 上下文已用 Token | `resolveUnifiedSessionContext` / `toFiniteNonNeg` | 压缩后暂态取 `latest.postCompactEstimate`；常规依次取 `latest.actual`、`rpDetail.usedTokens`、`dbContext.usedTokens`、`hostContextWindowUsage.used`、`latest.estimate`、`tokenUsage.used` | `used = actual`（有实报优先实报，实报不可用且存在压缩后估算或本地估算时标「估算」） | 整数 Token；展示按中文「万」或英文 `K/M` 缩写（如 `30.1万`、`136K`） | 字段缺失显 `未知` / `Unknown`；真实零值显 `0`，不混同缺失 |
| 窗口上限 Token | `resolveUnifiedSessionContext` / `toPositive` | 依次取 `latest.budget`、`latest.serviceLimit`、`rpDetail.limitTokens`、`dbContext.maxTokens`、`hostContextWindowUsage.limit`、`tokenUsage.limit`、`windowTokens` | `limit = positive(candidate)`，必须严格 `> 0` | 整数 Token；展示为 `128K`、`256K`、`512K`、`1M` 等 | 无有效正上限时显 `未知` / `Unknown`，不触发除零 |
| 上下文占用百分比 | `computeContextUsedPercent` / `formatContextUsedPercent` | `usedTokens`（分子）、`limitTokens`（分母） | `pct = clamp((usedTokens / limitTokens) * 100, 0, 100)` | `< 100%` 且非整数时统一保留 1 位小数（如 `13.6%`，严禁四舍五入成 `14%`）；整数去冗余 `.0`（`0%`、`25%`、`100%`）；极小正值 `< 0.05%` 显 `<0.1%` | `usedTokens` 缺失或 `limitTokens <= 0` 时显 `—` 或 `未知` / `Unknown`，绝不出现 `NaN%` |
| 距自动压缩距离 | `computeDistanceToCompaction` / `computeCompactionForecast` | `usedTokens`、`limitTokens`、压缩线 `compactionLine.tokens`（宿主阈值优先于同模型同窗口最近 5 次确认压缩中位数） | `distTokens = max(0, compactionLineTokens - usedTokens)`；`distPct = (distTokens / limitTokens) * 100`；`availTokens = max(0, limitTokens - usedTokens)`（明确区分压缩距离与窗口可用空间） | Token 取整数；百分比遵循统一 1 位小数精度规则；预警阈值 `distTokens <= compactionLineTokens * 0.15` | 尚未学到压缩线或无宿主阈值时，距压缩行显 `—` 且不画压缩虚线，仅保留可用空间 |
| 本轮缓存命中率 | `computeTurnCacheHitRate` / `computeDualCacheMetrics` | 最近已完成或当前活跃单次调用 `lastDoneCall` 的 `cacheReadTokens`（`cacheTokens`/`cache_read_tokens`）、`inputTokens`（`uncachedInput`）、`cacheWriteTokens`（`cacheCreationInputTokens`） | `turnHitPct = cacheRead / (uncachedInput + cacheRead) * 100`，其中 `uncachedInput = freshInput + cacheWrite`（无写缓存时等价于 `inputTokens + cacheReadTokens`）；分母不含 `outputTokens` | 保留 1 位小数并去整数尾零（如 `0%`、`41.2%`、`88%`）；文案明确标注 `本轮缓存 x%` / `Turn cache x%` | 全部输入/缓存字段缺失或总输入分母 `<= 0` 时返回 `null` 并显 `—`，不伪造 `0%` |
| 会话累计缓存命中率 | `computeSessionCacheHitRate` / `computeDualCacheMetrics` | 当前会话全部可评估调用列表 `calls[]`（或 `sessionTimeline.cacheSummary`）的逐条输入与缓存读取字段 | `sessionHitPct = sum(cacheRead_i) / sum(uncachedInput_i + cacheRead_i) * 100`（严格先分子分母分别求和再相除，严禁对单轮百分比直接算术平均） | 保留 1 位小数并去整数尾零（如 `41%`、`41.2%`）；与本轮口径冲突时同屏明确并列 `本轮缓存 x% · 累计缓存 y%` | 无可评估调用或累计总输入 `<= 0` 时返回 `null` 并显 `—` |
| 今日总 Token 与涨跌比 | `computeDailyDeltaPercent` / `daily-usage-compare.js` | 用量账本按本地时区自然日（`00:00` 至次日 `00:00`）汇总的 `today.{input, cache, output}` 与昨日同时刻插值基线 `yesterdaySameTime` / 昨日全天 `yesterdayFull` | `todayTotal = input + cacheRead + output`（三者互斥不重复计）；`deltaPct = ((todayTotal - yesterdayBaseline) / yesterdayBaseline) * 100` | 总量按 `K/M/万` 缩写；涨跌比保留 1 位小数并带正负号（如 `+18.4%`、`-6.2%`） | 昨日无早于当前时刻的检查点或昨日基线 `<= 0` 时不可比较，涨跌比返回 `null` 显 `—` / `未知` |
| 5H 剩余额度与消耗速率 | `extractValidQuotaPercent` / `resolveQuotaSnapshotWithFallback` / `computeCompactQuotaDepletionForecast` | 适用额度池 5H 桶 `remainingFraction`（或 `remainingPct`）、`resetAtMs`（兼容 10 位秒级与 ISO）、`windowDurationMs`（默认 `5 * 3600_000` ms） | `remPct = clamp(remainingFraction * 100, 0, 100)`；`usedPct = 100 - remPct`；`elapsedRatio = (windowMs - (resetAtMs - nowMs)) / windowMs`；`projectedEndUsedPct = usedPct / elapsedRatio`；`burnRatePerMs = usedPct / elapsedMs`；`msToDeplete = remPct / burnRatePerMs` | 剩余百分比取整（`0%`–`100%`）；预测仅在满足冷启动门槛（`elapsedRatio >= 5%` 且 `usedPct >= 1%`，或 `elapsed >= 1m` 且 `usedPct >= 15%`）且 `projectedEndUsedPct > 105%` 时展示提前耗尽提示 | 同步中或暂态缺值时，若同账号存在未损坏的最近有效快照优先展示最近有效百分比而非假「待同步」；未登录显 `未登录`，无权限显 `无权限`，切号错配回落 `未知` |
| 7D 周剩余额度 | `extractValidQuotaPercent` / `evalWeeklyQuotaPacing` | 适用额度池 `weekly`/`7d` 桶 `remainingFraction`、`resetAtMs`、`cycleHours`（默认 `168` h） | `remPct = clamp(remainingFraction * 100, 0, 100)`；`idealUsedPct = (elapsedHours / 168) * 100`；`paceMultiplier = usedPct / idealUsedPct`；`shortfallHours = remHours - (remPct / (usedPct / elapsedHours))` | 剩余百分比取整；配速倍率保留 1 位小数（如 `1.5x`）；提前耗尽小时数四舍五入为正整数（`pace >= 1.25` 且 `shortfall >= 3h` 触发预警） | 同账号暂态同步缺值优先沿用最近有效快照；`elapsedHours < 6` 或 `usedPct < 15%` 时静默隐藏周配速预警；企业共享池显 `共享池` / `PAYG` |
| 生成速度 (tok/s) | `computeGenerationSpeed` / `computeUnifiedDisplaySpeed` | `outputTokens`（含思考与正文输出）、`streamingSec`（流式输出耗时）、`ttftSec`（首包等待耗时）、`durationSec = ttftSec + streamingSec` | 流式稳态速度 `streamingTps = outputTokens / streamingSec`（`streamingSec >= 0.35s`）；端到端速度 `e2eTps = outputTokens / durationSec` | `< 100` 保留 1 位小数去尾零（如 `68.4 tok/s`、`72 tok/s`）；`>= 100` 取整（如 `124 tok/s`） | 排队显 `排队`，等待首字显已等秒数（如 `3s`），远程会话显 `远程`，分母 `<= 0` 或预热期无有效值显 `--` |
| 估算费用 ($) | `computeEstimatedCostUsd` / `lib/model-pricing.js` (`quote`) | 调用 Token 四元组 `freshInput`、`cacheRead`、`cacheWrite`、`output` 及匹配模型费率 `pricing.{input, cache, write, output}`（美元 / 百万 Token，含长上下文倍率与峰谷时段系数） | `costUSD = factor * ((freshInput * pIn + cacheRead * pCache + cacheWrite * pWrite) * longInMult + output * pOut * longOutMult) / 1e6` | 常规保留 2 位小数（`$0.12`）；小额 `< $0.01` 保留 4 位小数（`$0.0023`）；底层精度保留 6 位 | 未匹配到模型费率或缺少输入/输出单价时返回 `null` 并显 `—`，不伪造 `$0.00` |
| 工具调用数 | `extractCurrentTurnAtomicSteps` / `atomicSteps.length` | 当轮 `relevantCalls[].toolCalls[]`；若缺失则回退 `executionTrace.nodes` 中 `category` 为 `tool` 或 `command` 的节点，按 `id` 去重 | `toolCallCount = uniqueCount(turnToolCalls)` | 非负整数（如 `0`、`6`） | 无工具调用显 `0`（真零） |
| 轮次与步骤数 | `rpDetail.recentTurns` / `sessionTimeline.{turns, calls}` | 会话轨迹 `turns[]`、`calls[].turnIndex`、`calls[].stepIndex` | `turns = count(distinct turnIndex)`（或 `turns.length`）；`steps = max(stepIndex)`（若无 `stepIndex` 取有效步骤节点数） | 非负整数（如 `4 轮 · 12 步`） | 新建空会话或无轨迹时显 `0` |

---

## 2. 同屏口径对齐规则（防打架规范）

| 界面位置 | 上下文占比口径 | 缓存命中率口径 | 5H / 7D 配额口径 | 防冲突约束 |
| :--- | :--- | :--- | :--- | :--- |
| 精简概览顶部脉冲条 (`ag-compact-kernel-xray`) | 跟随统一 1 位小数 `formatContextUsedPercent` | 调用 `computeDualCacheMetrics`：若单轮与累计存在差异（如单轮 `0%`、累计 `41%`），并列显示 `本轮缓存 0% · 累计缓存 41%`；否则显 `本轮缓存 x%` 或 `累计缓存 y%` | 不重复展示配额 | 严禁裸写无定语的 `缓存 0%`；Tooltip 必须列出单轮与累计的分子/分母与公式 |
| 精简概览上下文区 (`ag-compact-used-pct`) | `formatContextUsedPercent(used, limit)`（如 `已使用 13.6%`） | 右上角保温胶囊仅展示 5 分钟 TTL 倒计时（`缓存保温 m:ss` / `缓存已冷`），不与命中率混淆 | 下方额度区展示单账号适用池 5H / 7D 有效百分比 | 折叠摘要与顶栏直达按钮均复用同一 `formatContextUsedPercent` 函数 |
| 底部状态栏 (`morph-indicator-toolbar`) | 与 `formatContextUsedPercent` 同源，`< 100%` 非整数保留 1 位小数 | 展示会话累计加权缓存命中率（`sum(cacheRead) / sum(totalInput)`） | 展示适用池当前 5H / 7D 剩余百分比 | 刷新暂态不得清空已获取的有效配额快照 |
| 单轮消息尾标（「本次请求」） | 显示本轮输入/输出 Token | 显示该单轮请求缓存命中率（`computeTurnCacheHitRate`） | 展示本轮任务级 5H / 7D 消耗观测（`observed` / `estimated`） | 当已有最近有效配额快照时，优先展示有效值或估算值，避免长时间悬停在假 `待同步` |

---

## 3. 边界条件与防回归铁律

1. **零除与非法输入保护** . 所有比率计算入口在 `limitTokens <= 0`、`totalInputTokens <= 0`、`yesterdayBaseline <= 0`、`durationSec <= 0` 或入参为 `null` / `undefined` / `''` / `boolean` / `NaN` / `Infinity` 时一律返回 `null`，绝不产出 `NaN%`、`Infinity%` 或误把 `false` / `''` 转成 `0%` .
2. **缺值不伪造零** . 缺少输入与缓存字段的旧记录标记为 `missing`，既不计入累计命中率分母，也不显示虚假 `0%`；仅当分母 `> 0` 且 `cacheRead === 0` 时才为真实 `0%` .
3. **跨账号强隔离** . 配额快照回退严格校验大小写不敏感的 `accountScopeKey` 与 `accountEmail`；一旦发生切号错配、未登录或无权限，立即阻断旧快照复用并回落对应安全状态 .
4. **单轮与累计永不混算** . 会话累计缓存命中率始终采用总读取量除以总输入量的加权比，绝不对单轮命中率做简单算术平均 .

# Swarm 迁移蓝图（依据本机 Antigravity 2.36.0 实测源码）

> 证据口径：所有 file:line 均指本机文件。缩写：
> NS/PA/NA/MO = ~/.gemini/antigravity/builtin/skills/{native_swarm,swarm_pane,swarm_narrator,swarm_monitor}/SKILL.md
> RD = builtin/plugins/swarm/sidecars/swarm_board/README.md
> MM/BC/CH = 同目录 main.mjs / board_cache.mjs / channels.mjs
> IX/APP/HIVE = 同目录 index.html / app.js / hive.js
> 样本 swarm：S1=brain/b13defb9-…（narrator 未跑）、S2=brain/729b2228-…、S3=brain/82ee6a48-…；本机 5 个 swarm 均无 view.json/view.html
> 注：swarm_board/index.html 已被本机汉化补丁注入一行 localize-zh.js（文件末尾），不影响正文行号；原件在 index.html.omzh-backup。

## 0. 一页结论

1. Swarm 的架构是「宿主二进制写文件 + 无状态 sidecar 只读渲染」：状态真值全部在磁盘（board.jsonl / members.json），sidecar 每次轮询重算，不写文件、不给 agent 发消息（RD:381-382、MM:12）。
2. 前端是纯轮询 + etag 条件请求，没有 SSE/WebSocket：MM 全文件无 event-stream/WebSocket/upgrade；APP:15-17 三个间隔 1500/3000/60000ms。
3. 真正的迁移硬边界是三件宿主二进制能力：swarm 工具（add/kill/title/status）、board 包的落盘与 seq 分配、@mention 唤醒投递。UI 层基本可整包平移。
4. 规范与真实数据是超集关系：board.jsonl 规范四字段（RD:24），实测每行必带 request_id、brief 帖带 kind:"brief"；members.json 实测另有 desired_state/desired_model/applied_model/workspace_mode/phase；plan.json（PA:22-29）未进 README；view.json 本机零样本。

```text
┌──────────────── ① 提示词与编排规范层（可平移）────────────────┐
│ native_swarm/SKILL.md   协调者四工具、分工、命名、建人时机        │
│ swarm_pane/SKILL.md     plan.json 契约（与 NS 的 narrator 条款冲突）│
│ swarm_narrator/SKILL.md view.json/view.html/prefs.md 契约        │
│ swarm_monitor/SKILL.md  3 分钟 cron、单条点名帖、自抑制与自毁      │
└───────────────────────────────┬────────────────────────────┘
                                │ board 帖 / 成员
┌───────────────────────────────▼────────────────────────────┐
│ ② 执行引擎层（language_server.exe，黑盒，需重建）              │
│ swarm 工具：add/kill/title/status/models + worker 生命周期     │
│ board 包：写 board.jsonl(seq++) / members.json(roster,游标)      │
│ mentions 包：@name/@all/@#channel 解析 → 唤醒投递               │
└───────────────────────────────┬────────────────────────────┘
                                │ 只落盘，不推消息
┌───────────────────────────────▼────────────────────────────┐
│ ⑤ 运行时数据（真值层，迁移首要兼容对象）                       │
│ <appData>/brain/<coordinatorConv>/.system_generated/swarm/    │
│   board.jsonl  members.json  plan.json  swarm.json             │
│ <appData>/brain/<memberConv>/.system_generated/logs/          │
│   transcript.jsonl                                            │
└───────────────────────────────┬────────────────────────────┘
                                │ 只读 + 轮询(1500/3000/60000ms, etag)
┌───────────────────────────────▼────────────────────────────┐
│ ④ swarm_board Sidecar（Node，可平移+薄适配）                   │
│ 路由：/ + 6 个静态资源 + /api/swarm + /api/swarm/raw +        │
│       /api/swarm/messages + /api/frame                        │
│ 派生：board_cache.mjs（尾读/派生板/分页/pinned）                │
│       channels.mjs（通道、mention、visibleUnread）              │
└───────────────────────────────┬────────────────────────────┘
                                │ iframe src=/ ，宿主注入 window.sidecar
┌───────────────────────────────▼────────────────────────────┐
│ ③ 宿主承载层（app.asar + 本地 UI 服务，黑盒，需重建适配）        │
│ sidecar.json → node main.mjs；SIDECAR_UI_ENTRYPOINT_AUX_PANE=1 │
│ div[data-testid=sidecar-iframe-slot][data-sidecar-url]…        │
│ plugin://<authority><path> 映射本地端口                         │
└───────────────────────────────┬────────────────────────────┘
                                │ postMessage / window.sidecar.fetch
┌───────────────────────────────▼────────────────────────────┐
│ 前端 UI（index.html + app.js + hive.js + 两套 CSS，可平移）     │
└────────────────────────────────────────────────────────────┘
```

宿主承载层证据（本机实测，非文档）：宿主 UI bundle https://127.0.0.1:<port>/main.js（13,177,377 字节）中
SIDECAR_UI_ENTRYPOINT_AUX_PANE=1 / FULL_PANE=2 / SIDEBAR=3（字符偏移 ≈1214166）；
{"data-testid":"sidecar-iframe-slot","data-sidecar-url":x,"data-sidecar-id":z,"data-visible":String(y)}（≈10242877）；
plugin://${authority}${pathname} 映射（≈12981084）。

---

## 1. 端到端运行框架与调用链路

### 1.1 触发与建人（协调者侧）

| # | 动作 | 证据 |
|---|---|---|
| 1 | 用户 /swarm；技能声明 disable-model-invocation: true（只能由用户触发，执行点在宿主，未证实） | NS:2, NS:8 |
| 2 | 按可独立推进的件数切任务，1 worker = 1 件、不撞文件；每 2–4 worker 配 1 verifier | NS:48-56 |
| 3 | 先设标题 swarm{action:"title",title} | NS:57-58 |
| 4 | 逐件 swarm{action:"add",name,brief}；不传 model 则沿用协调者模型 | NS:59-70 |
| 5 | add 会把 brief 以 @<name> <brief> 贴进 board，并作为 worker 首条消息；brief 即 worker 的全部上下文 | NS:72-82；S1 board.jsonl 中 10/42 行 kind="brief" |
| 6 | 技能表里有 narrator/monitor 时必须同一轮 add：narrator、monitor（替换用 narrator-2 / monitor-2） | NS:84-114 |
| 7 | 当轮回复必须原样带出 open_board 值，禁止自造链接 | NS:116-120 |
| 8 | 命名短小写唯一，all / coordinator 保留；批量 tasks/n → <name>-1..k，@<name> 覆盖整组 | NS:122-129 |

### 1.2 三个角色的职责边界

| 角色 | 做什么 | 不做什么 | 节奏 | 证据 |
|---|---|---|---|---|
| coordinator | 只读、判断、派活；唯一对用户说话的成员 | 不亲自做技术活 | 用户驱动 | NS:14-19, NS:30-44 |
| monitor | 全员睡死且任务未完时，按 cron 醒来找出卡点、点名唯一能推动的人 | 不做活、不写文件、不答用户、绝不 @all、绝不回帖 | cron */3 * * * *（IsDaemon）；每 tick: read_board → read_board{status} → 最多一帖 → swarm_wait{mentions_only} | MO:10-50 |
| narrator | 维护 Overview 的事实数据，输出就是文件 | 绝不 post_message、不碰代码、不答 worker | 启动全量追平 → 循环 swarm_wait{mentions_only:false} → read_board{since} → 按需重写 | NA:10-65 |

### 1.3 端到端时序（写 → 读 → 渲染）

```text
用户 /swarm ──► coordinator(LS)
                  │ swarm{title} / swarm{add,name,brief}
                  ▼
        language_server board 包
                  │ 追加 board.jsonl(seq++)；更新 members.json(roster / last_read_seq / wake_mode)
                  ▼
        <appData>/brain/<coordinatorConv>/.system_generated/swarm/
                  │（只落盘，不通知 sidecar）
                  ▼
        swarm_board sidecar（Node，只读）
                  │ GET /api/swarm?etag&omitRaw=1&tail=N[&since&known&rosterKey]
                  │ 增量尾读 board.jsonl / members.json / transcript.jsonl
                  ▼
        前端 iframe（index.html + app.js + hive.js）
                  │ selectTab → renderFeed / renderOverview / renderMembers / renderGraph
                  ▼
        Data 每 1500ms（空闲 3000ms，隐藏 60000ms）复沓
```

### 1.4 成员状态机（以宿主实现为准）

| 输出状态 | 判定 | 证据 |
|---|---|---|
| killed | members.json 的 m.killed === true；只看这一条（desired_state/phase=KILLED 只在远程 CLI 归一化里折算） | MM:508-513, MM:1024 |
| waiting | 有 transcript 且 turnEnded 为真；或没有 transcript 时 wake_mode ∈ {mentions, anything} | MM:439-460, MM:508-513 |
| working | 其余（mid-turn） | 同上 |

- turnEnded：最新 PLANNER_RESPONSE 无 tool_calls 且其后无结果；或该批含 swarm_wait 且其结果 status="DONE"（同批后台任务记 RUNNING 不算）；撕裂尾行/系统消息都算 mid-turn（MM:439-460）。
- wake_mode 不是状态（被后台任务唤醒时仍为 mentions），只用于标签与无 transcript 兜底（RD:42-44、MM:502-506）。
- 规范四态 waiting/working/stopped/killed 中，stopped 是宿主/UI 语义：sidecar 不产出（MM:508-513），UI 把 narrator killed 显示为 stopped（RD:99、APP:2903）。
- 时间阈值仅两个：STUCK_MS=10min → systemAttention kind="stuck"；STEP_ERROR_SETTLE_MS=60s → 失败工具步停留 1 分钟才判停（MM:58-62、MM:584-596）。
- narratorState 另有一套 absent|killed|paused|waiting|working，paused = 最新步失败（MM:555-607）。

### 1.5 unread 与 @mention

| 规则 | 实现 | 证据 |
|---|---|---|
| unread | 无通道板 head − last_read_seq；有通道板走 visibleUnread（只数该成员当时看得见且非 control 的消息）；远程板优先用宿主算的 m.unread | MM:804, 836-851；CH:182-240 |
| New 分隔线 | firstUnreadSeq + unseen 列表，纯展示 | BC:503-530, MM:1485-1490 |
| mention 解析 | 不落盘，运行时从 text 解：@ 在词首、大小写不敏感、后接 name 字符才算；<prefix>-<digits> 可 @<prefix> 点整组；@all 独立布尔；@#channel 唤整条通道 | CH:22-54, 114-146；RD:46-47 |
| mention 图 | edges[{from,to,count,direct,viaAll}]，跳过 narrator/monitor 这类 role worker | BC:392-405, MM:896 |
| 唤醒投递 | sidecar 不做；谁读 board、谁 nudge、swarm_wait 与 wait-hook 在宿主 | MM:12, MM:428-437 |

---

## 2. 全部 UI 显示位置映射表

| UI 区域 | 所属 Tab / 挂载点 | DOM id / data-testid | 数据来源（接口字段 ← 文件字段） | 触发更新机制 |
|---|---|---|---|---|
| 加载骨架 | 首屏 | #loading / swarm-loading（IX:20-34，文案 IX:33） | 无（直到 showView("board")） | APP:390-404 三态切换 |
| 标题 | Header | #swarm-title / swarm-title（IX:39） | snapshot.title ← members.json.title | APP:938-939 |
| Live 指示 | Header | #live / swarm-live（IX:40-42） | 连接状态 | APP:415-422 setLive |
| 状态行 | Header | #swarm-meta（IX:44）——死元素，只被清空 | — | APP:940 |
| Tab 栏 | 全局 | .tabs / swarm-tabs（IX:45-51） | flag 控制 Overview/Graph/Raw 可见 | APP:3436-3470 |
| Tab 徽标/计数 | Tab 栏 | tab-badge-overview / tab-count-feed / tab-count-members（IX:46-48） | systemAttention+attention / messages.length / members.length | APP:2958-2974 |
| Overview 状态行 | Overview | #ov-status / swarm-overview-status（IX:59） | narrator、narratorState、view.jsonMtime、head | APP:2914-2933 |
| Overview 系统告警 | Overview | #ov-system / swarm-overview-system（IX:60） | systemAttention[{id,kind,member,text,detail,since}] | APP:2936-2947 |
| Overview 通知 | Overview | #ov-notice / swarm-overview-notice（IX:61） | narrator absent/killed/未发布/解析失败 | APP:2873-2888, 2949-2954 |
| Overview 视图切换 | Overview | #ov-label / swarm-overview-label、#ov-mode / swarm-overview-mode（IX:62-66） | localStorage swarm_board.narrator_plain | APP:3426-3432, 2689 |
| Overview 沙箱帧 | Overview | #ov-frame / swarm-overview-frame、swarm-overview-iframe（IX:67） | view.html + 校验后 view.json（srcdoc） | APP:2706, 3359-3400（READY/RENDERED/ERROR） |
| Overview 纯文本回退 | Overview | #ov-plain / swarm-overview-plain（IX:68） | view.json 经 sanitizeView 渲染 | APP:2992-3025；HIVE:601-670 |
| GOAL 卡 | Overview | .o2-goal（HIVE:371-375） | view.json goal / headline（HIVE:1097） | HIVE:899-1102 |
| Running 卡 | Overview | runningCard → .o2-run（HIVE:200-237）；行 testid swarm-running-activity | view.workstreams / members | 同上 |
| tasks done 卡 | Overview | progressCard（HIVE:250-285，文案 :280） | view.progress.done/total | 同上 |
| Threads | Overview | .o2-threads / .o2-th（HIVE:310-406, 394-404） | view.threads[]、plan.json.threads | 同上 |
| The team | Overview | .o2-team、[data-o2who]（HIVE:633-637，MAXT=5） | view.members | 同上 |
| 停滞横幅 | Overview | [data-testid=swarm-stall-banner]（HIVE:418-427） | view 的 stalled 分支 | 同上 |
| Overview 页脚/反馈 | Overview | #ov-footer / swarm-overview-footer、#ov-open-coord、#ov-ack（IX:69-76） | view.feedback_ack | APP:2956-2962 |
| Board 搜索 | Board | #f-search / swarm-search（IX:85） | 前端过滤 agent+text | APP:3471-3474, 1069-1086 |
| Board 筛选按钮 | Board | #f-toggle / swarm-filter-toggle（IX:87） | 红点 = 有活动筛选 | APP:1058-1067 |
| Board 频道 chips | Board | #channel-tabs → button.channel-tab[data-channel]（IX:93） | snapshot.channels[] ← board 的 channel/control | APP:1016-1028, 3477-3489 |
| Board 筛选面板 | Board | #filters / swarm-filters（IX:94）：#f-agent、#f-mention、#f-channel、#f-autoscroll | members / channels；Follow 为本地状态 | APP:975-976, 3568-3570 |
| Board 成员 chips | Board | #agents / swarm-agents + swarm-member-chip（IX:104） | members[] | APP:945-960, 3490-3499 |
| 帖子流 | Board | #feed / swarm-feed（IX:107） | messages[{seq,agent,text,time,mentions,all,channel,...}] | APP:1181-1372；窗口 200（:18,:1223） |
| 单帖 | Board | article.msg[data-seq] / swarm-message（APP:1140-1145） | 同上 | 增量合并 APP:811-828 |
| 收件人 / 时间 | Board | .msg-to（APP:216-222）；时钟 tooltip | mentions/all；time 解析 | 渲染时 |
| @mention 高亮 | Board | span.mention（APP:241-257）——不可点 | 前端正则 | 渲染时 |
| #seq 引用 | Board | button.seq-ref[data-seq-ref]（APP:262-273） | 正文中的 #N | 点击 APP:3540-3545 |
| 未读分隔 | Board | div.divider / swarm-unread-divider（APP:1285） | firstUnreadSeq / last_read_seq | 渲染时 |
| 展开更多 | Board | swarm-message-more（APP:1144） | 文本长度阈值 | APP:3546-3565 |
| 加载更早 | Board | swarm-load-earlier（RD:286） | /api/swarm/messages 分页 | APP:736-750 |
| 回到底部 | Board | #jump-latest / swarm-jump-latest（IX:108） | 滚动位置 | APP:1374-1377, 3567 |
| Board 空态（4 种） | Board | APP:1339-1355 | 过滤条件/无帖/加载失败 | 渲染时 |
| Members 列表 | Members | #members / swarm-members（IX:115） | members[{name,status,unread,posts,steps,activity}] | HIVE:459-568 |
| 成员行 | Members | article.o2-mrow[data-open-member][data-mhay]（HIVE:530-533） | 同上 | HIVE:800-818 |
| 成员活动 | Members | swarm-member-activity（HIVE:528） | activity / activityKind | 轮询 |
| 成员元信息 | Members | swarm-member-owner / seen / workspace / channels（HIVE:442-455）；model 无 testid，是行内 meta 文本（HIVE:487-491） | model、远程 last_seen、workspace_mode、channels | 轮询 |
| 已杀成员分组 | Members | 无独立开关：retiredWorkers 分组折叠（HIVE:466, 551-559）；README 记载的 swarm-members-show-killed / swarm-members-toolbar 在源码中不存在 | member.killed | 渲染时分组 |
| Graph 回放控件 | Graph | #replay-start/back/play/fwd、#replay-slider、#replay-live、#replay-label、#replay-timing、#replay-speed（IX:123-154） | messages[] + 本地回放状态 | APP:3584-3587, 1595-1676 |
| Graph 视图切换 | Graph | #gview-hive / #gview-mentions（IX:141-142） | 本地 graphView（默认 hive，APP:1573） | APP:3584-3587 |
| Hide inactive / Expand @all | Graph | #g-hide-inactive、#g-all（IX:145,148） | 前端过滤与连线规则 | RD:312-318 |
| Hive 画布 | Graph | #hive（IX:166）→ .hv-view > .hv-stage > svg.hv-svg + .hv-bees（HIVE:1364） | edges + members + 状态（HIVE:1119-1151） | 每轮询重绘 |
| Hive 状态色/连线 | Graph | hive.css:415-448；:462（视图切换隐藏） | working/wait/needs/issue/done/idle/retired/unborn | 同上 |
| Mentions 图 | Graph | svg#graph / swarm-graph（IX:167） | edges[{from,to,count,direct,viaAll}] | APP:1595-1676；线宽 1+3n/max（:1625） |
| 图例 | Graph | .graph-legend（IX:168-173） | 固定文案 | — |
| 导出 GIF / 弹窗 | Graph | #graph-export-gif + label、#gif-modal / swarm-gif-modal（IX:161-162, 214-236） | 回放状态 + 主题 | gif.js（GIF:426,511） |
| Raw 三视图 | Raw | [data-raw=members|board|view]、#raw / swarm-raw、#raw-copy、#raw-meta（IX:181-191） | /api/swarm/raw.raw{members,board,view} | APP:2582-2638, 3599-3611 |
| Toast | 全局 | #toast / swarm-toast（IX:236） | 操作结果 | APP 多处 |
| 空态（无 swarm） | 全局 | #empty / swarm-empty-state、#empty-title、#empty-body（IX:196-212） | swarm:null | APP:406-413 |
| 首次启动引导 | Overview | onboardView()（HIVE:572-597，30s 门槛 :599,647-649） | view 缺失 | 轮询 |
| 宿主挂载点（官方） | 宿主辅助栏 | div[data-testid=sidecar-iframe-slot][data-sidecar-url][data-sidecar-id][data-visible]（宿主 /main.js 偏移≈10242877） | sidecar.json ui_config.views[0]（sidecar.json:16-25） | 宿主管 |

---

## 3. 数据契约与接口清单

### 3.1 落盘文件（必填 vs 实测超集）

| 文件 | 必填 | 可选 / 实测超集 | 证据 |
|---|---|---|---|
| board.jsonl | seq, agent, text, time（append-only，一行一条） | 实测每行必带 request_id(uuid)；brief 帖带 kind="brief"；通道帖可带 channel 与 control{op,channel,topic,members,prev}（本机 5 个 swarm 均为 0 条） | RD:24；S3 board 首行含 request_id；S1 10/42 行 kind；CH:8-10, 67-70 |
| members.json | title；members{name:{conversation_id, model, role, wake_mode, wait_since, last_read_seq, last_nudged_seq, last_park_blocked_seq, killed}} | 实测另有 desired_state, desired_model, applied_model, workspace_mode, phase；channels/workspace 被代码读取 | RD:25；S3 members.json:6-17；MM:171-179, 852-880 |
| plan.json | goal{title,line}、tasks{member:短语}、threads[{id,title,goal,tasks}] | README 未记载；5/5 真实 swarm 都有 | PA:22-29；S3 plan.json |
| swarm.json | 本地形态 {version, backend:"local", swarm_id, created_at} | 远程锚点形态 {backend, swarm_id, db} | S3 swarm.json；RD:54；MM:943, 963 |
| view.json | {version, as_of_seq, updated_at, headline, phase{label,index,total}, attention[], workstreams[], milestones[], risks[], feedback_ack{through_seq,text}}（闭合枚举） | 扩展键 goal, running_summary, threads, reel{frames}, now, short, progress | RD:116-130；NA:67-188；APP:2772-2828 |
| view.html | 自包含 HTML 模板（可空） | 64KB 上限；超限/空 → plain view | RD:103-111；MM:55 |
| transcript.jsonl | step_index, source(SYSTEM|MODEL), type(SYSTEM_MESSAGE|GENERIC|PLANNER_RESPONSE|ERROR_MESSAGE), status(RUNNING|DONE), created_at | content, model, input_tokens, output_tokens, cache_read_tokens, tool_calls[{name,args}], thinking, truncated_fields | RD:28；S1 成员日志实测 335 行；MM:560 |

关键语义补充：
- unread = head − last_read_seq（RD:45；MM:836）。
- mention 不落盘，运行时由 text 计算（CH:48-54）。
- toolSummary 是 UI 派生值，不在 transcript 里（RD:303-305）。
- board.jsonl 可被重写（rosterKey 绑定 board rewrite epoch，RD:229），但重写条件未证实。

### 3.2 Sidecar HTTP 接口（全部 GET）

| 路由 | 参数 | 响应要点 | 证据 |
|---|---|---|---|
| GET / | — | index.html 原文，每次读盘 | MM:1344 |
| GET /styles.css /app.js /gif.js /hive.js /hive.css /narrator_bootstrap.js | — | 静态表；bootstrap 以 text/plain 供内联 | MM:24-32, 1346-1348 |
| GET /api/swarm | conversationId, etag, omitRaw, tail, viewKey, since, known, rosterKey | 全量快照 / {unchanged:true,etag} / {delta:true,messages} | MM:1438-1479；RD:198-230 |
| GET /api/swarm/messages | before, beforeSeq, rosterKey, conversationId, limit, fromSeq | {offset,before,totalMessages,messages} 或 {stale:true}/{notFound:true} | MM:1423-1429；BC:681-702 |
| GET /api/swarm/raw | conversationId | {raw:{members,board,view}} 纯文本 | MM:1412-1418 |
| GET /api/frame | conversationId, path, seq, token | 图片二进制；仅 view.json reel.frames 或 Screenshot 帖列出、realpath 在 brain 下、≤8MB | MM:1357-1408 |

- 无 SSE/WebSocket；轮询 1500ms / 空闲 3000ms / 隐藏 60000ms（APP:15-17；RD:195-196）。
- etag 组成：sourceKey|title|每个成员 transcript key|view etag|plan stat|allowedFiles|stuck 标志（MM:832）。
- rosterKey：绑定 board 重写 epoch + roster 形状，用于判断 append-only 前缀是否仍成立（MM:1458-1471；BC:759）。

### 3.3 三个特性开关

| flag → env | 默认 | 控制 | 证据 |
|---|---|---|---|
| enable-swarm-overview → SWARM_OVERVIEW | 关 | 读 plan.json、Screenshot 帧抽取、builtinOverview:true | sidecar.json:5-7；MM:73, 815-822, 909-910 |
| enable-swarm-graph-tab → SWARM_GRAPH_TAB | 开 | 只加 graphTab:true（edges 始终计算） | MM:78, 911 |
| enable-swarm-raw-tab → SWARM_RAW_TAB | 关 | 只加 rawTab:true；raw 内容由 omitRaw 与 /api/swarm/raw 管 | MM:79, 912 |

---

## 4. 分层迁移方案

### 4.1 三类模块划分

| 类别 | 内容 | 依据 |
|---|---|---|
| 可直接复用/平移 | index.html 骨架、styles.css/hive.css、app.js 渲染与轮询、hive.js 概览与 Hive 绘制、gif.js、narrator_bootstrap.js、board_cache.mjs 尾读与派生板、channels.mjs 的 mention/unread、view.json 校验器 sanitizeView | 纯前端/纯函数，只依赖 GET（APP:100-105, 440-506；BC:60-117, 709-757；CH:22-54；APP:2772-2828） |
| 需写适配层 | 路径发现（appData 上溯 / 扫 ~/.gemini/<product>/brain，MM:113-128）；会话绑定 window.sidecar.*（APP:97,101,323-334,3045）；面板挂载（sidecar.json + sidecar-iframe-slot）；主题 token 注入（RD:336-339）；日志路径 | 换宿主就换的薄层 |
| 必须重建 | swarm 工具（add/kill/title/status/models）、worker 生命周期与 swarm_wait 挂起/唤醒、board 包 seq 分配与 append/rewrite、members.json 写入（roster、last_read_seq、last_nudged_seq、wait_since）、@mention 唤醒投递、sidecar_sdk（端口/鉴权/iframe 装载）、flag 展开、app.config.conversationId 注入 | MM:12 声明 sidecar 不写不发；sidecar_sdk 模块磁盘不存在（main.mjs:19 引入，全盘 0 命中）；board.* 与 board.StateOf 只出现在注释与 README |

### 4.2 目标平台需实现的最小接口契约（反推）

```text
// 编排与成员（= native_swarm 的四个工具）
swarmAdd(name, brief, model?) -> { openBoard }
swarmStatus() -> { members: [{ name, role, status, wakeMode, waitSince, lastReadSeq, killed }] }
swarmKill(name) / swarmTitle(title)
postMessage(text) -> { seq }
readBoard({ since?, limit?, status? }) -> { messages[], head }
swarmWait({ mentionsOnly?, since? }) -> { status: 'DONE' | 'RUNNING', messages[] }

// 落盘（必须与 sidecar 读取端字节兼容）
appendBoardLine({ seq, agent, text, time, request_id?, kind?: 'brief', channel?, control? })
writeRoster({ title, members })            // 原子替换
writeSwarmAnchor({ version, backend: 'local', swarm_id, created_at })
writeTranscriptStep(conv, step)

// 宿主契约
hostServesIframe(url)                       // 面板装载
hostInjectsConversationId(id)
hostExposesBridge({ conversationId, fetch, ui: { toggleConversation, toggleAuxPane } })
```

### 4.3 迁移步骤（依赖顺序）

| 阶段 | 事项 | 验收 |
|---|---|---|
| M0 只读跑通 | 只搬 sidecar（Node）+ 前端静态资源；实现按 conversationId 定位 swarm 目录；用现有真实 swarm 目录回放 | GET /api/swarm 返回真实 members/messages/edges；五个 Tab 可切换 |
| M1 落盘写入 | 实现 appendBoardLine / writeRoster / seq 分配（append-only；一旦重写必须递增 board_epoch 并让 rosterKey 变化） | 手工写 3 条记录，UI 增量刷新且 unread / firstUnreadSeq 正确 |
| M2 编排原语 | 实现 swarm add/kill/title/status、post_message、read_board、swarm_wait；brief 帖 = @name + kind="brief" 双投递 | add 后 board 出现 brief 帖、members.json 出现成员、worker 收到首条消息 |
| M3 唤醒与 unread | mention 解析（@prefix / @all / @#channel）、last_read_seq 推进、nudge 投递 | 点名后 worker 从 waiting 转 working；unread 归零 |
| M4 角色技能 | 移植三份 SKILL，接 narrator（view.json 原子写）与 monitor（cron + 自抑制） | Overview 由 narrator 驱动；monitor 3 tick 后自行销毁 |
| M5 宿主挂载 | 选承载：iframe（推荐，直接复刻 sidecar-iframe-slot 语义）或 webview；注入 window.sidecar；同步主题 token | 面板全宽显示，?conversationId= 独立模式可用 |

---

## 5. 未覆盖 / 需补齐清单

| # | 缺口 | 影响 | 需要什么 |
|---|---|---|---|
| 1 | sidecar_sdk（SidecarApp/Response/app.api/app.page/app.run/app.config）：端口、绑定地址、鉴权、CORS、keep-alive、错误页 | sidecar 无法独立起服务 | 宿主 SDK 源码或文档 |
| 2 | board 包写实现：seq 分配、board_epoch 重写条件、last_read_seq / last_nudged_seq / wait_since 更新时机 | unread 与唤醒会错 | language_server 中 board 包源码 |
| 3 | swarm_wait 与 wait-hook 实现（MM:428-437 只说 hook 存在） | 无法实现零成本睡眠 + 点名唤醒 | 同上 |
| 4 | mention 投递链路：谁读新帖、何时 nudge、[swarm] new board message #N 的注入格式 | 唤醒语义无法复刻 | 同上 + transcript 样例（本机已有） |
| 5 | view.json / view.html 真实样本：本机 5 个 swarm 全无 | Overview 只能按契约实现，无回归基准 | 一个跑过 narrator 的 swarm 目录 |
| 6 | plan.json 未进 README；与 view.json.threads 的优先级未定义 | Overview 数据源没有权威答案 | 官方说明或样本 |
| 7 | 通道（@#channel / control）在 5 个真实 swarm 中 0 条 | 通道板路径无法实测 | 含通道的 board 样本 |
| 8 | 规范内部冲突：NS:84-87「有 narrator 技能必须加」vs PA:16-17「不要加 narrator」 | 角色编排规则不确定 | 官方澄清；当前以实现为准（flag 驱动 Overview） |
| 9 | monitor 实际模型与 NS:113 不符（实测 flash-low） | 迁移默认值 | 官方说明 |
| 10 | 前端 snap.source（live/stale/connecting/error）本机样例无 | 远程板 UI 无法验证 | 远程板样本或 remote_board.json |

---


---

## 附录 A：证据自检（脚本生成，2026-11-29）

复核方式：从本文抽出全部 file:line 引用与 DOM 标识，回到源文件逐条校验。

| 检查项 | 结果 |
|---|---|
| file:line 引用 | 170 条，0 条越界/文件缺失（IX=244 行、APP=3681、HIVE=1462、MM=1493、BC=760、CH=241、RD=393、NS=376、PA=53、NA=230、MO=118、sidecar.json=27、hive.css=464、styles.css=965、gif.js=544、package.json=7、narrator_bootstrap.js=198） |
| DOM 标识 | 96 个，91 个在 index.html/app.js/hive.js/两套 CSS 中实存 |
| README 与实现漂移 | 3 个：swarm-member-model、swarm-members-show-killed、swarm-members-toolbar 只出现在 RD:347-369 的清单，源码中不存在（已按实际实现修正正文） |
| 宿主侧标识 | 1 个：sidecar-iframe-slot 属宿主 UI bundle，不在 sidecar 源码内（证据为宿主 /main.js 字符偏移≈10242877） |
| 误报过滤 | 1 个：swarm-blueprint 是校验脚本自身的日志前缀，已从标识比对中排除 |
| 未采信项 | view.json/view.html 无真实样本，契约仅来自 RD:116-130 与 NA:67-188，已在 §5 缺口标注 |

复现：`node scripts/verify-swarm-blueprint.cjs`（校验 file:line 是否越界 + DOM 标识是否存在），当前结果 **PASS**（170 条引用 0 越界、0 意外缺失）。

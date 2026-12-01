# M7 原生 Client 能力矩阵（精确 DSH 0.2.2-rc.5）

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-FND-MATRIX |
| 状态 | E0 静态能力矩阵 + FND-R 运行证据（精确 rc.5 实装）；M7 Foundation = **PASS WITH LIMITATIONS**；M7 Implementation（M7-B～G）已按本轮实现与证据更新；G7 判定见 [M7 验证报告](./m7-verification-report.md) |
| 日期 | 2026-11-30（M7-B～G）；2026-12-01（M7 Final Closeout 注记） |
| 参考基线 | `33c0abacc82fcf8c5e000936439813e87339f45b`（M7 UI/UX 设计冻结） |
| 产品设计 | [M7 Client UI/UX 设计规范](../requirements/m7-client-ui-design.md)（UI-01～31，唯一详细产品规范） |
| 决策 | [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md)、[ADR-0006](../decisions/ADR-0006-client-extension-surface.md)、[ADR-0033](../decisions/ADR-0033-dsh-rc5-minimum-compatibility-baseline.md) |
| 技术架构 | [M7 Client 技术架构](../architecture/m7-client-technical-design.md) |
| 验证 | [M7 Foundation 验证报告](./m7-foundation-verification-report.md)、[证据索引](./m7-foundation-evidence-index.md) |
| 基线约束 | 仅精确 `0.2.2-rc.5`；禁止上游修改、DOM patch、CSS 选择器劫持、新增 out-of-tree Remote endpoint / forwarded event / HTTP 路由 |

本文只登记"能否用、怎么用、证据到哪一级"。它不重复产品行为，也不把任何尚未运行验证的接缝写成可用 API；矩阵中 `生产可用性` 指"该接缝本身在 rc.5 生产 profile 中存在且被原生功能使用"，不等于 Fusion 场景已验证。

> **FND-RF（2026-11-30）**：本矩阵的 C-04/C-05/C-06/C-10/C-13/C-16/C-19/C-20/C-27 已按 PF-14～18/V-01/V-02 的实装复核；Projection wire 为 v2（`projectionRevision`），审批决议携带 `observationToken`，Handoff 使用 `conversation.chat.node` 独立卡片，Sidekick Resource 归属在 provider 内校验。完整证据见 [M7 Foundation 验证报告 §12](./m7-foundation-verification-report.md)。
>
> **M7 Implementation（2026-11-30）**：C-12 的布局偏好仍由 Fusion 按 Lead 持久化（本机存储），C-22 的跨会话统计仍由 Fusion 折叠；新增使用 C-02 的 `connection` 服务作为连接状态第一来源，并增加 Fusion 自有的只读 liveness 探针（仅原生只读 RPC）以在 socket 假连接时关闭决议入口。C-20 的全局默认 + Session 覆盖 + 重置落在 Schema v10 与既有 `route_overrides`；C-16 的 Handoff 卡片覆盖合同七类；C-18 的 Plan 折叠条展示只读任务列表。证据等级见 [M7 验证报告](./m7-verification-report.md)。
>
> **M7-IRF（2026-12-01）**：维护者审查把部署默认的唯一入口改回原生插件设置，因此新增 C-28（`plugins.bundle.config` + `ctx.configForms` + 原生 settings 文档）、C-29（`connection.generation` + `ISessions.refreshProjections` 的同步围栏）、C-30（Host 侧历史统计的 `sessionQuery` / `sessionProjectionCache` 读取）、C-31（原生 archive admission 与 web profile HMR 运行中卸载语义）四条能力；C-20 的部署默认不再由 Fusion 自建存储，模型菜单只承载当前 Session 配置；C-22 的跨导航上限统计改由 Host 有界折叠；C-27 的运行中卸载在 web profile 上由 HMR 真实发生（非 restart-required），并新增原生归档准入合同。证据见 [M7 验证报告](./m7-verification-report.md) 的 IRF 章节。
>
> **M7 Final Closeout（2026-12-01）**：本轮只按精确 rc.5 细化既有能力的合同边界，不新增原生能力。C-29 的同步围栏细化为可撤销凭证：`connection.generation` 只随物理传输建立/丢失推进，Session Binding 是客户端本地引用计数对象（替换会得到新 Session / 新 Binding 对象而 generation 不变），per-Session projection store 跨 binding 存活，因此凭证还必须绑定 binding 对象身份与 per-Session synchronization epoch，并在 binding 替换/消失/重现、projection read 离开 `ready`、liveness 失效、generation 变化与迟到结果时撤销。C-31 的归档合同细化：rc.5 归档先写、`workspace/session-stop` 后请求且 provider 失败不回滚（只 warn），因此 durable Pause 未持久化时必须运行时保守撤回、不伪造 settled；插件 unload 的 fiber disposer 按逆注册顺序执行，最后注册的 held-approval 收敛 effect 最先 settle 全部 held approvals。C-22/C-30 的 Host 统计折叠新增 wire 覆盖标记 `statsAggregate.statsComplete`（旧记录归一化为 incomplete），Client 逐指标/逐 Session 计算真实覆盖，Lead 统计缺失时整体不得 complete。证据见 [M7 验证报告](./m7-verification-report.md) 的 Final Closeout 章节。

## 1. 读法与证据等级

| 证据等级 | 含义 |
| :--- | :--- |
| E0 | 精确 rc.5 安装产物源码级核实（本文默认等级） |
| E1 | 单元 / 真实 SQLite 测试通过 |
| E2 | 原生 Testkit 或真实 Host 进程内集成通过 |
| E3 | 真实浏览器 / 真实 Web Host 端到端通过 |
| E2P | 独立 OS 进程、崩溃或锁的进程级证据 |

| 公开性 | 含义 |
| :--- | :--- |
| 公开契约 | 包入口导出且被原生跨包消费，受前稳定 API 约束但可按包名使用 |
| 公开实现 | 组件/类/服务可由插件实例化或渲染，但不承诺语义稳定 |
| 包内私有 | 该功能内部使用，无跨包入口，插件只能复刻其外观与行为 |
| 不可用 | rc.5 不存在或 out-of-tree 无法扩展 |

`源码位置` 一律为精确 rc.5 安装产物内的包相对路径，实际根为 `node_modules/.pnpm/@deepseek-ai+<pkg>@0.2.2-rc.5*/node_modules/@deepseek-ai/<pkg>/src/`；不要据此做深度导入（发布包不保证保留 `src/`）。

复用方式四类：**Native Reuse**（原样使用）、**Native Extension**（在公开扩展点注册）、**Fusion 自有**（复用原生 primitives 但由插件实现）、**Blocked**（无合法路径，须记录缺口）。

## 2. 能力矩阵

| 编号 | 能力 | 用途（UI 编号） | 接口/包（精确 rc.5） | 源码位置 | 公开性 | 复用方式 | 证据等级 | 生产可用性 | 限制 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| C-01 | Client module 载入契约 | 全部（UI-10、UI-16、UI-21） | 包清单 `dsh.client {platform:'web',inject}` + `exports["./client"]`；裸包名 loader 行 | `dsh-client-modules/src/index.ts`（`resolveMeta`、`locatePkgJson`、激活扫描）；`src/client/manifest.ts` | 公开契约 | Native Extension | E0（M1-D 曾有 E3） | 已用（Fusion 现有 client.js 即此路径） | 只有挂载在**裸包名**上的 loader 行才是 client 行；子路径行、手工 mount、child plugin 一律不是；缺失 `./client` 会 fail loud |
| C-02 | 浏览器插件服务面 | 全部 | `sessions`、`remote`、`remote.commands`、`slots`、`uiRenderer`、`locale`、`connection` 及 UI registries | 各 client 包 `inject` 声明，如 `dsh-client-ui-commands/src/client/service.ts`、`dsh-client-ui-approval/src/client/index.ts` | 公开契约 | Native Extension | E0 | 已用 | 服务按 plugin fiber 注入；无按插件的能力边界，信任仍由 Host 事务决定 |
| C-03 | Host Session Projection 注册 | UI-08、UI-13、UI-27、UI-28 | `ctx.sessionProjections.register({key,stateSchema,init,apply,stateVersion,wire:{viewSchema,view,summary}})`；`declare module '@deepseek-ai/dsh-session-projection/types'` 合并 `SessionProjectionMap` | `dsh-session-projection/src/index.ts`（定义、register、stateVersion 冲突拒绝）；`src/types.ts`（`SessionProjectionMap`、summary 排除标记） | 公开契约 | Native Extension | E2（Foundation 交付，`tests/native/m7-projection.spec.ts`）；本文 E0 复核 | 已交付（Host 侧） | wire `viewSchema` 必须是 zod v4 `ZodType`（rc.5 钉 `zod@4.6.6`）；同 key 不同 stateVersion 被拒绝；`summary:false` 的键不进 Session summary |
| C-04 | Client 读取 Projection face | 全部 | `ctx.sessions.binding(sessionId).session.projections.faceOf(key)` → `ObservableSnapshot<unknown>` | `dsh-api-session-controller/src/client/contract/session.ts`（`ProjectionsFace`）；`src/client/sessions/session.ts`（push model、higher-seq-wins） | 公开契约 | Native Reuse | E2/E3（FND-RF：真实断线重连） | 已用（原生 `workingDirectory`、`modelSelection`、`sessionStats` 等） | `faceOf` 返回 `unknown`，插件必须自带类型收窄；值来自 tail page 与 control frames，重连由原生重建，插件不得自造订阅协议；Fusion 用共享 wire validator + `projectionRevision` 围栏 |
| C-05 | 持久化插件记录 | UI-08、UI-13、UI-27 | `appendPluginRecord(session,'plugin:<name>',data)`；`PluginRecordMap` 合并 | `dsh-session/src/index.ts`（`appendPluginRecord`、`pluginRecordOf`、plugin record 语法） | 公开契约 | Native Extension | E2（Foundation/FND-RF）；E0 复核 | 已交付（`plugin:fusion/projection`、`plugin:fusion/handoff`） | 记录是 log-only、ignorable，永不进入模型上下文；data 必须可无损 JSON 序列化；记录 payload 不是发布版 Schema 承诺，跨版本读取必须重新校验；Projection 记录只用于读视图，Handoff 记录只用于独立卡片 |
| C-06 | 可信命令注册与执行 | UI-04、UI-05、UI-14、UI-19、UI-28、UI-31 | Host `ctx.commands.register({name:'fusion',...})`；Client `ctx.remote.commands.execute(sessionId,line,attachments)` | `dsh-commands/src/index.ts`（register/execute）；`dsh-client-ui-commands/src/client/service.ts`（execute 调用） | 公开契约 | Native Reuse | E3（FND-RF packed allow/deny/stop/lead-approval） | 已用（M6/M7） | 命令 log-only、不产生模型请求；`sessionId` 只作定位，信任来自 Host 解析的 Agent 与域绑定；`approve/deny` 现要求 `<approvalId> <observationToken>`，无 token 或错误 token 拒绝；无按插件能力边界 |
| C-07 | Slot 系统与真实槽位清单 | UI-01、UI-04、UI-05、UI-07、UI-08、UI-13、UI-14、UI-19、UI-20、UI-27 | `ctx.slots.register/inject/registerFactory`；kind `single/list/keyed/chain/hoc`；scope `root/session-maybe/session` | `dsh-client-ui-slots/src/index.ts`（槽位种类、locale、keyed/single 冲突规则）；`dsh-client-ui-conversation/src/client/contract/slots.ts`（conversation 槽位声明） | 公开契约 | Native Extension | E0 | 已用 | 槽位清单随 rc.5 固定；`single` 同优先级重复注册抛错，不同优先级可遮蔽（最低渲染）；`keyed` 必须给 `key`；表见 §3 |
| C-08 | 可复用 Conversation 内容工厂 | UI-01、UI-11、UI-12 | `conversation.content` factory，`props: ConversationContentInputProps { variant:'main' \| 'embedded' }`，`renderFactorySlot` | `dsh-client-ui-conversation/src/client/contract/slots.ts`；`dsh-client-ui-subagent/src/client/sidebar-chat/index.tsx`（embedded + `FixedChatConversationView`） | 公开契约 | Native Extension | E0 | 已用（原生子会话右栏聊天） | `embedded` 仍渲染 composer；只读工作台必须另行接管 `conversation.composer`；无"会话面板"槽位 |
| C-09 | Composer 链与只读接管 | UI-12、UI-19、UI-24 | `conversation.composer` chain；`select({pendingInteraction})`；owner props `ComposerChainProps` | `dsh-client-ui-conversation/src/client/contract/slots.ts`；`dsh-client-ui-approval/src/client/index.ts`（原生审批占用 priority 1） | 公开契约 | Native Extension | E0 | 已用（审批、提问、计划评审） | chain 按优先级从低到高择一；Fusion 只读条需 priority 高于 1（如 2）以免吞掉审批卡；接管期间须自己保证合法操作可达 |
| C-10 | Sidekick 独立面板机制 | UI-01、UI-02、UI-06、UI-09、UI-11、UI-12 | `ctx.resources.register`（`ResourceProtocolMap`）+ `ctx.sidebarRightTabs.register({id,kind,patterns,priority,canOpen,title})` + `ctx.slots.register({name:'sidebar.right.pane.tab',key})` + `SessionProvider` + `renderFactorySlot('conversation.content',{variant:'embedded'})` | `dsh-client-ui-subagent/src/client/sidebar-chat/index.tsx`；`src/client/index.ts`（`openChildAside` → `ctx.sidebarRight.openResource`） | 公开实现 | Native Reuse（机制）+ Fusion 自有（内容） | E3（FND-RF packed allow/dual） | Fusion A2 已落地（右栏 pane + resource）；provider 校验 native parent 或 Host projection | 位于右栏，可被拆分为 pane 并与文件/预览共存；不是独立第三列；宽度/窄窗规则归右栏所有者；Session 绑定来自 resource 引用 |
| C-11 | 右栏导航与分栏 | UI-01、UI-09 | `ctx.sidebarRight.openResource/openTab/close/hide`、`openTabs`、`mounted` | `dsh-client-ui-sidebar-right/src/client/service.ts`（`ISidebarRight`、`SidebarRightController`） | 公开契约 | Native Reuse | E0 | 已用 | 分栏能力由面板自身测量（`measure(sessionId, canSplitPane)`）决定；资源地址必须先注册协议 owner |
| C-12 | 布局存储与持久化 | UI-09、UI-23 | `ctx.layout` 的 frame/panel 偏好 store | `dsh-client-ui-layout/src/client/stores.ts`（"Transient layout preferences"） | 公开实现 | Fusion 自有（偏好持久化） | E0 | 瞬态使用中 | rc.5 无原生布局持久化服务；右栏宽度仅进程内保存，刷新/重启回到默认；插件须自建按 Lead Session 作用域的偏好存储，且不得再建第二套领域状态机 |
| C-13 | 原生审批 UI 复用 | UI-14、UI-19、UI-31 | 导出 `PendingApproval`；渲染 `conversation.approval.card` factory（caller-owned `ApprovalCardInput`：`requestKey/title/canAnswer/onAllow/onReject/onAlways/callId`） | `dsh-client-ui-approval/src/client/contract/slots.ts`（`PendingApproval`、`ApprovalCardInput`）；`src/client/index.ts`（`registerFactory`） | 公开契约（类）+ 包内私有（factory 安装者） | Native Extension（渲染） | E3（FND-RF：Lead 原生审批 24/24） | held 审批用 Fusion 卡片，不注册原生 factory；Lead/非 Fusion 审批保持原生 | 不得重复注册该 factory（单实例语义由原生持有）；`PendingApproval` 绑定 Host waterfall，`answer()` 二次结算抛错；跨会话展示无原生路径（见 C-14、GAP-02） |
| C-14 | 待交互注册表与侧栏黄点 | UI-27 | `ctx.uiSession.registerPendingInteraction(precedence)`；`SessionStatus.pendingInteraction`；侧栏行状态映射 | `dsh-client-ui-session/src/client/index.ts`（每 Session 只投影最高优先级）；`dsh-client-ui-workspace/src/client/tree.ts`（`visiblePendingKind` 闭合三值）、`rows/Rows.tsx` | 公开契约（注册表）+ 包内私有（侧栏映射） | Native Extension（注册）/ Blocked（子会话黄点） | E3（显示适配） | Lead 黄点已用显示用待交互实现 | 每 Session 只保留一个最高优先级交互，不能当完整队列；黄点只认 `approval\|plan-review\|question` 三值；`session.origin==='subagent'` 的会话不进顶层行，子会话天然无黄点；不得改 `PendingApproval.sessionId` 伪造归属 |
| C-15 | Ask User Question 提问壳 | UI-20（外观参考） | `user-questions/request` waterfall + `userQuestions` projection + composer 链 + draft store + 倒计时 | `dsh-client-ui-user-questions/src/client/index.ts`（waterfall、reconcile、`userQuestionPanels` 仅 `reveal/review`）；同包 `QuestionComposer.tsx`、`draft-store.ts` | 公开实现 | Fusion 自有（复刻外观）+ Native Reuse（完成卡 `review()`） | E0 | 已用（模型工具） | 组件与模型工具生命周期焊接，无可导出视觉壳；超时/草稿/投影校准不可借用；Recovery 必须无自动超时、身份来自 Host |
| C-16 | 独立聊天节点卡片 | UI-08、UI-18 | `ChatNodeDataMap` 合并 + `ctx.uiConversation.events.register({kind,target:'chat',match,start,update,buildViewNode})` + `conversation.chat.node`（keyed）；回退 `conversation.chat.turnTail`（list） | `dsh-client-ui-chat/src/client/contract/chat-nodes.ts`；`dsh-client-ui-conversation/src/client/conversation/event-registry.ts`、`src/client/contract/conversation.ts` | 公开契约 | Native Extension | E2（FND-RF：`plugin:fusion/handoff` + keyed card） | 已用（命令卡、重试、Compaction；Fusion Handoff 接缝） | 卡片须由真实 Session 事件驱动并可从日志重建；不得注入 plain system message、不得触发额外模型摘要；keyed 槽位需稳定 key |
| C-17 | 原生"文件变更汇总"卡框 | UI-08、UI-18（视觉参考） | `dsh-client-ui-action-cards`（`conversation.chat.turnTail` 卡框 + action body registry） | `dsh-client-ui-action-cards/src/client/mount.ts`、`Card.tsx` | 包内私有 | Fusion 自有（复刻主框/图标/标题） | E0 | 已用（原生文件卡） | 其数据源是原生 action-card 记录，属该 feature 内部；不能把 Handoff 塞进该记录，也不承诺卡框导出 |
| C-18 | 只读任务折叠条 | UI-13、UI-30 | `TodoPanel`、`TodoDock`、`todoDockEntry`；`conversation.input.dock`（list）；原生 `todos` projection | `dsh-client-ui-conversation/src/client/skeleton/TodoPanel.tsx` | 公开实现 | Native Extension（壳）+ Fusion 自有（数据） | E0 | 已用（原生 todo 工具） | 组件可复用但输入是原生 `todos`；Fusion Global Plan 必须由自有投影驱动，原生 Todo 永远不是权威；不显示进度条/百分比 |
| C-19 | Hero 模式选择与 preset roster | UI-03、UI-15、UI-21、UI-25 | Host `ctx.agentPresets.register({id,name,description,order,plugins})`；Client `conversation.hero.agentPreset`（single）+ `remote.agentPresets.list()` | `dsh-agent-preset-registry/src/definition.ts`（`PresetDefinition`，无 hidden 字段）；`dsh-client-ui-agent-preset/src/client/index.ts`、`settings-store.ts`（只过滤 `broken`） | 公开契约 | Native Extension（Fusion 已注册 preset）/ Blocked（隐藏内部 preset、第二 chip） | E3（FND-RF：Hero + Host 双层） | Hero 已过滤内部 preset；Host 拒绝无绑定内部 Sidekick 的工具执行/审批；直接输入退役 Session | chip 为 single 且被 ui-agent-preset 占用；不同优先级只能"遮蔽"不能"并列"；`fusion-sidekick` 无隐藏标记，会出现在 Hero roster（GAP-01）；首次发送后 Mode 锁定为原生行为（Foundation 报告转述，本文未复核源码） |
| C-20 | 每会话模型目录与路由 | UI-03、UI-15、UI-17、UI-29 | `ctx.modelDirectories.directoryFor(sessionId)`（current/routable/groups/efforts，来自 `remote.session.modelCatalog()`）；`remote.session.selectModel({sessionId,provider,model,reasoningEffort})` | `dsh-client-ui-model-selection/src/client/service.ts`、`directory.ts`、`slots.ts`；`dsh-api-session-controller/src/index.ts`、`src/commands.ts`（`agents... `agent.model.select`) | 公开契约 | Native Reuse（目录）+ Fusion 自有（Lead/Sidekick 两层菜单） | E2/E3（FND-RF packed allow/dual） | Schema v8 路由覆盖已落地；Sidekick 继承/覆盖在下一合法请求生效 | 公开槽 `conversation.input.model.options` 只注入**根面板**行，无法生成 Fusion 两层 Lead/Sidekick 菜单；原生菜单是"模型→Effort"钻取，不是角色分组；同 Native Session 变更路由对 Fusion 预绑定 Sidekick 的语义**未验证**（GAP-06） |
| C-21 | Composer 发送/停止/紧凑控件 | UI-04、UI-05、UI-24 | `conversation.input.left/right/activity/dock`（list/single）；`conversation.composer.dock`（list）；`InputBar` 的 `primaryStops`/`interruptible` 逻辑 | `dsh-client-ui-conversation/src/client/contract/slots.ts`；`src/client/skeleton/InputBar.tsx` | 公开契约（槽位）+ 包内私有（按钮逻辑） | Native Reuse（槽位）+ Fusion 自有（紧凑 Pause/Resume） | E0 | 已用 | 主按钮在 `running && subagent===null && !sending && (empty\|blocked)` 时变 Stop；独立 Stop 图标只在 `interruptible` 时出现；Fusion 的紧凑控件放 `conversation.input.right`（紧邻主操作之前）；Stop 必须是 Host 整体控制事务，不能用客户端分别 cancel 两个 Session 代替 |
| C-22 | 运行统计 projection | UI-07 | `useProjection('sessionStats' \| 'tokenUsage' \| 'contextPressure')`；字段 `turns/steps/llmMs/toolMs/ttftMs/ttftSteps/decodeMs/decodeTokens`、`uncachedInputTokens/outputTokens/cacheReadTokens/cacheWriteTokens`（+ `totals/last` 状态） | `dsh-session-stats/src/types.ts`；`dsh-token-meter/src/usage-projection.ts`；客户端用法 `dsh-client-ui-chat/src/client/chat/StatsPills.tsx` | 公开契约（projection 键）+ 公开实现（pills） | Native Reuse（读）+ Fusion 自有（聚合） | E2（聚合）；E0（读接口） | Fusion 折叠聚合已交付 | `sessionStats`、`contextPressure` 被标记为 summary-excluded（Session 列表快照不含），跨会话聚合通常需逐子会话绑定后读 face；`tokenUsage` 在 summary 中可见；无原生跨会话/Agent Team 聚合；缓存率按原始分子/分母计算、速率不得简单相加 |
| C-23 | 统计条挂载点 | UI-07 | `conversation.composer.dock`（list）的 `activity`、`usage` 条目 | `dsh-client-ui-chat/src/client/chat/StatsPills.tsx` | 公开契约 | Native Extension | E0 | 已用 | 插件可按 id 替换/追加 pill；Fusion 整体统计可新增独立 pill，但不得覆盖原生 usage 语义 |
| C-24 | 主题与 UI primitives | UI-10、UI-16 | `--dsw-*` 设计令牌、`[data-ds-dark-theme]`；`@deepseek-ai/dsh-client-ui-primitives`（Button/Menu/MenuSurface/MenuItemButton/Modal/Tooltip/Switch/Input/SegmentedControl/Tag/Pill/StateDot/MarkdownText/CodeBlock/DiffBlock 等，约 100 个图标） | `dsh-client-ui-primitives/src/index.ts`；`dsh-client-ui-theme/src/boot-theme.ts` | 公开契约 | Native Reuse | E0 | 已用 | 无 `Popover`/`Panel`/`SplitPane` 导出；两层菜单须用 Menu/MenuSurface 自组；样式只能走 token，禁止硬编码颜色 |
| C-25 | 国际化 | UI-10、全部文案 | `ctx.locale.register(ns, locale, dict)` 或 `(ns, {locale:dict})`；typed `t` 需合并 `LocaleNamespaceMap` 并在槽位声明 `locale:` | `dsh-client-locale/src/client/index.ts`；`dsh-client-ui-slots/src/index.ts`（`LocaleNamespaceMap`、`PropsLocale`） | 公开契约 | Native Extension | E0 | 已用 | 未声明 `locale:` 的槽位拿不到注入 `t`；重复注册同 ns+locale 抛错；语言切换与回退链是原生行为 |
| C-26 | Remote / forwarded event 边界 | UI-28、UI-31 | 固定命名空间装配 + 固定 allowlist（`API_REMOTE_FORWARDED_EVENTS`）；typert 无 out-of-tree 生成器 | `dsh-api-remotes/src/client/index.ts`（静态 import 装配）；`src/remote-events.ts`（allowlist）；ADR-0006/0034 | 不可用 | Blocked | E0 | 不可扩展 | 无法新增 Remote namespace、forwarded event、`/api` 路由或 RPC 前缀；waterfall 事件仅 `approval/request`、`user-questions/request` 且单 owner；Fusion 的读通道只能是 C-03/C-04 |
| C-27 | 禁用/卸载与生命周期 | UI-28、UI-31 | 所有贡献经 `ctx.effect`/注册 disposer；资源引用 `retain/release` | `dsh-client-ui-subagent/src/client/sidebar-chat/index.tsx`（resource dispose 模式）；`packages/client/src/index.ts` | 公开契约 | Native Reuse | E0 | 已用 | 原生只保证注册项随 fiber 卸载；活动中的 Sidekick/待决审批/后台订阅的收尾是插件责任；不能安全处理时必须显式阻塞而非静默遗留 |
| C-28 | 原生插件设置槽位与配置表单 | UI-26、UI-15 | Slot `plugins.bundle.config`（keyed root，key = bundle 包名，owner `PluginConfigViewProps`）；Client `ctx.configForms.get(entryId)`（`ConfigForm`：`getSnapshot/subscribe/mutate`）；Host `ctx.settings.describe()` 暴露的 loader entry id namespace；原生写路径 `remote.settings.mutate(ns, ops, revision)`；loader 行 `Config` 的 `.volatile()` 字段热更新不重挂插件 | `dsh-client-ui-plugin-manager/src/client/slot-contract.ts`（`plugins.bundle.config`）、`PluginManagerPage.tsx`（`renderSlot(...,{entryKey: pkg.name})`）；`dsh-client-ui-settings/src/client/config-form.ts`（`ConfigForms`）、`dsh-settings/src/index.ts`（`SettingsForms.describe/update/mutate`）；`dsh-client-ui-primitives/src/settings-form/*`（`SettingsFormModel`/`SettingsForm`）；`vendor/loader/src/config/entry.ts`（volatile-only 更新） | 公开契约（slot + service） | Native Extension | E3（M7-IRF packed settings） | 已用：Fusion 的部署默认、UI 偏好与 About 全部落在原生插件设置页 | 只有 volatile 字段进入表单，因此 `approvalBridge` 与内部配置不可能从设置页修改；保存是 revision-fenced 写 Profile 文档；设置页只在 Host 服务该 namespace 时出现；模型菜单不得承载同类全局配置 |
| C-29 | 连接代际与投影同步围栏 | UI-28、UI-31 | Client `ctx.connection.state` / `ctx.connection.generation`（`{id,host}`，重连期间 undefined）；事件 `connection/reset`（每代一次，在代际发布与原生 noop invalidation 之后）；`ctx.sessions.refreshProjections(sessionId): Promise<void>`（manager 认为 ready 时是 no-op，失败也 resolve）；`projectionsBySession[id].state`；`sessions.binding(id)` | `dsh-client-connection/src/client/index.ts`（`ConnectionHandle`、`connection/reset`、publish 顺序）；`dsh-api-session-controller/src/client/sessions/manager.ts`（`handleConnected` 清空 store、`refreshProjections`）；`src/client/index.ts`（generation 订阅 → handleConnected） | 公开契约 | Native Extension | E3（M7-IRF 真实 TCP 中断/恢复） | 已用：Fusion 的 READY = 当前代际 + 该 Session 的 refreshProjections 完成 + `state === 'ready'` + 合法 fusion face；探针失败只会降级 | 没有原子会话已同步信号；连接状态可能领先 generation 一个同步窗口，必须 gate 在 generation 上；重连后同版本投影不要求 revision 增加；不可排队或重放命令 |
| C-30 | Host 侧历史统计的持久读取 | UI-07、UI-29 | `ctx.sessionQuery.filterSessions([{kind:'id',values}])`（批量 header，不读日志）；`ctx.sessionProjectionCache.cachedSnapshot(header,['sessionStats','tokenUsage','modelSelection'])`（零 I/O 持久投影）；live Session 走 `ctx.sessionProjections.snapshot(live, keys)`；`sessionStats` 是 summary-excluded，`tokenUsage` 进 summary | `dsh-session-query/src/index.ts`（`filterSessions`）；`dsh-session-projection-cache/src/index.ts`（`cachedSnapshot`、checkpoint 写入点）；`dsh-session-stats/src/types.ts`（summary false）；`dsh-token-meter/src/usage-projection.ts`（wire = totals）；`dsh-api-session-controller/src/list.ts`（原生侧栏同路径） | 公开契约 | Native Extension | E2（native 折叠）+ E3（真实浏览器统计） | 已用：Host 对所有无 live Agent 的 Sidekick 做有界折叠并带 coverage，客户端只加当前 live Sidekick | 无跨会话聚合端点；冷 Session 的 `snapshot()` 不可用；缓存行缺失或版本不符必须当 unknown 而非 0；`sessionStats` 只在 web profile 注册，缺失时只能给 token 并标 partial |
| C-31 | 原生归档准入与运行中卸载 | UI-28、UI-31 | Host 事件 `workspace/session-activity`（waterfall，可拒绝 plain archive）、`workspace/session-stop`（parallel，stop-and-archive 后停自有工作）、`workspace/session-archived`、`workspace/session-unarchiving`；`ctx.workspaceRegistry.archivedSessionIds`；rc.5 无 Session delete 操作；web profile 由 `dsh-hmr` 监听 profile 清单，`dsh plugin remove` 后 live recompose（headless/sdk/acp 不热重载） | `dsh-workspace/src/index.ts`（`archiveSession`、事件）、`src/types.ts`（`SessionActivityKindMap` 可合并）；`dsh-hmr/src/index.ts`（manifest watcher → `reconcileProfile`）；`dsh-plugin-manager/src/operations.ts`（reconcile 写 `dsh.profile.bundles`）；`dsh-agent/src/index.ts`（Agent 归属调用方 fiber） | 公开契约（事件 + 宿主行为） | Native Extension | E2（native 准入）+ E3（真实归档/运行中移除） | 已用：Fusion 报告 fusion 活动族、stop-and-archive 走 durable Pause 收敛、归档中拒绝融合控制 | rc.5 没有 Session 删除，因此 G7-11 的删除只能记为 NOT APPLICABLE（有上游依据）；运行中卸载是 web profile 的 HMR 行为，不是 CLI 自己卸载；CLI 移除不会清理遗留 disabled override |

## 3. 原生槽位清单（精确 rc.5，节选与 Fusion 相关项）

| 槽位 | 基数 / 作用域 | 说明 |
| :--- | :--- | :--- |
| `conversation.session` | single / session | 严格按 Session 的对话主体；`owner.view` 选视图 |
| `conversation.content` | factory / session-maybe | 可复用对话内容（main/embedded 两种 occurrence） |
| `conversation.composer` | chain / session | 选择器路由的 composer 接管；原生审批 priority 1 |
| `conversation.composer.dock` | list / session | composer 卡片下方常驻条目（统计 pill 等） |
| `conversation.composer.bar` | single / session-maybe | composer 主体（hero/composer 两种 variant） |
| `conversation.input.left` | list / session | composer 工具行左侧紧凑控件 |
| `conversation.input.right` | list / session | 提交按钮前的紧凑控件（Fusion Pause/Resume 合法位置） |
| `conversation.input.activity` | single / session | 模型选择器之后的单一动作位 |
| `conversation.input.dock` | list / session | composer 之上整行条目（原生 todo、goal、队列） |
| `conversation.input.model` | single / session | 原生模型选择器座位 |
| `conversation.input.model.options` | list / session | 模型菜单**根面板**追加行（不能建子面板） |
| `conversation.chat.node` | keyed / session | 按 `ChatNodeDataMap` 种类的独立卡片 |
| `conversation.chat.turnTail` | list / session | Turn 尾部卡片（原生文件卡用此位） |
| `conversation.approval.card` | factory / session | 共享审批卡（caller 拥有授权与持久化） |
| `conversation.approval.detail` | single / session | 审批关联工具详情 |
| `conversation.hero.agentPreset` | single / session-maybe | Hero 模式 chip（已被占用） |
| `sidebar.right.pane.tab` | keyed / session | 右栏面板正文 |
| `sidebar.right.pane.tab.title` | keyed / session | 右栏面板标题 |
| `sidebar.right.tab.guide` / `.menu.item` | list / root | 右栏引导条目与菜单项 |
| `tool.call.toolview` | keyed / session | 按工具名的工具卡渲染 |
| `settings.section` / `settings.*` | single/list / root | 设置分区与行 |
| `plugins.item` | list / root | Plugins 页 Official 组条目（官方设置页占用；bundle 自己的配置应放下一行） |
| `plugins.bundle.config` | keyed / root | bundle 详情页中的配置区，key = bundle 包名（Fusion 的部署默认/UI 偏好/About 入口） |
| `plugins.row.config` | keyed / root | 单行配置页，key = `<包名>#<row id>` |

`conversation.session.panel.section` 在 rc.5 **不存在**，任何"会话面板"设计都不能假设该槽位。

## 4. 已验证可用

| 能力 | 证据 | 生产可用性 |
| :--- | :--- | :--- |
| C-01 Client module 载入 | E3（所有 M7 场景真实加载，`01-client-loaded.png`） | 已用（bare-name anchor） |
| C-03/C-04/C-05 结构化投影三件套 | E1 `m7-client-projection.spec.ts`；E2 `m7-projection.spec.ts`；E3 allow 34/34 与刷新重建 | 已交付（Host 注册 + 浏览器读取） |
| C-06 可信命令 | M6 E3（`/fusion` allow/deny/stop/pause/restart） | 已用 |
| C-07 槽位系统 | E0；M7 E3 的 Hero/composer/sidebar/内容槽位 | 已用 |
| C-08/C-10/C-11 Sidekick 面板机制 | E3 allow 34/34：Sidekick 与 Files 同屏、独立关闭/恢复、原生会话渲染、刷新 | Fusion A2 已落地 |
| C-13/C-14 审批展示与黄点 | E3 allow 34/34：真实 occurrence、Lead 黄点出现/消失、折叠后仍可决议、刷新 | Fusion-owned 适配；原生卡不参与 |
| C-16 聊天节点卡片 | E0；原生命令/重试/Compaction 卡在用 | 可用（M7-D 使用） |
| C-18 Todo 折叠条 | E0；原生 todo 在用 | 壳可复用（Plan 数据自有） |
| C-19 Hero 模式选择 | E3 allow 34/34：Fusion 可选、`fusion-sidekick` 不在 Hero roster | Hero 适配 + Host 拒绝 |
| C-20 每会话模型路由 | E2 `m7-routing.spec.ts`；E3 allow 的两层菜单探针 | Schema v8 + 原生 `agent.model.select` |
| C-21 composer 槽位 | E3 allow 的只读条；M6 E3 stop/pause/steer | 已用 |
| C-22/C-23 统计 | E2 `m7-stats.spec.ts`；E3 allow 的统计显示 | Fusion 折叠聚合 |
| C-24/C-25 primitives 与 locale | E3 中文 UI、原生控件外观 | 已用 |

## 5. 需二次开发（FND-R 已交付）

| 能力 | 实现 | 证据 |
| :--- | :--- | :--- |
| C-08 + C-09 Sidekick 只读工作台 | `conversation.content(variant:'embedded')` 承载原生消息流；priority 0 的 Fusion 条替换 composer，原生审批 priority 1 仍优先 | E3 allow 34/34（无 textarea/contenteditable；原生 Stop/Pause 可达） |
| C-10 A2 并列面板 | 右栏 pane：resource + `sidebarRightTabs` + `sidebar.right.pane.tab`；与 Files 同屏、独立关闭、宽窄归右栏 | E3 allow 34/34（只读 composer、原生审批优先） |
| C-13 审批呈现 | Fusion-owned 卡片；队列来自投影；决议经 `/fusion approve|deny <approvalId> <observationToken>`；Lead 黄点来自显示用待交互 | E3 allow 34/34；M6 allow/deny |
| C-18 Plan 展示 | 复用折叠条外观，数据来自 `FusionProjectionView.plan`；原生 `todos` 不是权威 | E3 allow 的 Plan 计数；M7-D 补视觉 |
| C-20 模型菜单 | Menu/MenuSurface 两层菜单；Host `/fusion route` 写 v8 覆盖并调用原生选择 | E2 routing；E3 allow 的两层菜单探针 |
| C-21 紧凑 Pause/Resume | `conversation.input.right` 的合法动作集控件 | M6 pause/stop-active E3 |
| C-22 统计聚合 | Lead 折叠 Lead + 历史 Sidekick 的 `sessionStats`/`tokenUsage`；缓存率用原始分子/分母 | E2 stats 正反例 |
| C-24 主题适配 | 只用 `--dsw-*` token 与原生 primitives | E3 视觉证据 |

## 6. Fusion 自有

| 组件 | 责任 | 不得做的事 |
| :--- | :--- | :--- |
| Client Scoped Store | 按 Lead Session 持有 `FusionProjectionView` 快照、连接代际、未知结果标记 | 不得在客户端折叠业务事件或自造协议 |
| 只读 Sidekick 工作台容器 | 绑定子 Session、只读、历史切换 | 不得提供输入框、Resume/Stop、模型配置或绕过 Lead 的入口 |
| Recovery Presenter | 持久、无超时、选项来自 Host 的 Recovery Case | 不得伪装模型 question、不得自动确认或重放 |
| Pending Interaction Adapter | 在 Lead Session 上发布 Fusion 自有待交互用于显示（若维护者批准） | 不得修改原生 `PendingApproval.sessionId`、不得把显示当授权 |
| Model Configuration Adapter | 全局默认 + Lead Session 覆盖、合法模型/档位枚举、下一次合法请求生效说明 | 不得暗中新建 Session、不得伪造生效 |
| Handoff Renderer | 七类 Handoff 独立卡片、真实记录与交付状态 | 不得为 prepared/failed/uncertain 伪造成功、不得注入 system message |
| Plan Presenter | 只读已完成/全部数量 | 不得提供编辑/勾选/重排入口 |
| Statistics Aggregator | 整体统计 + 分角色展开 | 不得虚构费用/速率/模型 |
| Layout Preference | 按 Lead Session 持久化展开/折叠/历史选择 | 不得建第二套领域状态机、不得把布局当业务事实 |
| 生命周期 disposer | 卸载/禁用/归档时释放订阅与资源引用 | 不能安全收尾时必须显式阻塞并保留持久化历史 |

## 7. 不可用

| 能力 | 结论 | 依据 |
| :--- | :--- | :--- |
| `conversation.session.panel.section` | rc.5 不存在 | 全 client 包 grep 无此字面量 |
| 独立第三列 / 原生"会话面板" | 无公开槽位；只有右栏 pane | C-10、C-11 |
| 原生布局持久化服务 | 布局 store 为瞬态，无持久化 API | C-12 |
| 子会话原生黄点 | 侧栏映射闭合三值且子会话不进顶层行 | C-14、`tree.ts` `sessionVisible` |
| 跨会话审批展示（原生） | 待决交互按 Session 投影，composer 只收本 Session 交互 | C-13、C-14 |
| Ask User Question 可复用视觉壳 | 组件与模型工具生命周期焊接，无导出 | C-15 |
| 跨会话/Agent Team 统计聚合 | 无原生实现 | C-22 |
| out-of-tree Remote namespace / forwarded event / HTTP 路由 | 固定装配与 allowlist | C-26、ADR-0006 |
| Preset hidden/internal 标记 | `PresetDefinition` 无此字段，客户端只过滤 `broken` | C-19 |
| 按插件的能力边界 | rc.5 无按插件的 capability 划分；信任由 Host 事务与 peer 解析 | C-02、C-06 |

## 8. 上游缺口（最小接口需求）

| 编号 | 缺口 | 影响 | 最小接口需求 | FND-R 结论 |
| :--- | :--- | :--- | :--- | :--- |
| GAP-01 | 内部 preset 不可隐藏 | `fusion-sidekick` 出现在 Hero roster（UI-03/15 违规） | `PresetDefinition` 增加 `internal?: boolean`（或不进 roster 的等价字段），客户端 roster 过滤 | **RESOLVED WITH ADAPTER**：Hero slot 遮蔽 + Host 拒绝无合法 Delegate 的 Sidekick；原生 Settings roster 仍可见（残余） |
| GAP-02 | 子会话无原生黄点、跨会话审批无原生展示 | UI-27 无法直接实现 | 侧栏行状态可表达"本行拥有的子会话有待决审批"，或允许以原生词汇在父行发布待交互 | **RESOLVED WITH ADAPTER**：Lead 显示用待交互（approval -1 / recovery question -2）；真实 occurrence；显示不是授权 |
| GAP-03 | 无 `conversation.session.panel.section` | A2"独立并列面板"只能落右栏 pane | 原生会话面板/侧栏 pane 一等公民 | **RESOLVED WITH ADAPTER**：右栏 pane 与 Files 并存；不是第三列 |
| GAP-04 | Ask User Question 无独立视觉壳 | UI-20 只能 Fusion 复刻 | 导出无模型生命周期绑定的只读提问/选项组件 | **RESOLVED WITH ADAPTER**：Fusion-owned Recovery 面板 |
| GAP-05 | 无原生布局持久化 | UI-09/23 需自建 | 布局偏好持久化服务（或按插件命名空间的持久 store） | **RESOLVED WITH ADAPTER**：每 Lead localStorage + 原生 tab layout |
| GAP-06 | 同 Native Session 模型/Effort 变更对预绑定 Sidekick 的语义未验证 | UI-17 无法证明"下一次合法请求生效" | 原生"会话内路由变更 + 生效边界"的公开合同或运行探针 | **RESOLVED**：Schema v8 `route_overrides` + 原生 `agent.model.select`；E2 真实 Session 探针 |
| GAP-07 | 无跨会话统计聚合 | UI-07 整体统计需自建 | 聚合读接口或保证子会话 projection 可绑定读取 | **RESOLVED WITH ADAPTER**：Fusion 折叠聚合；无费用估算 |
| GAP-08 | 无 out-of-tree Remote 扩展 | 所有读通道必须走 Session Projection | 保持现状；不申请新通道 | **RESOLVED**：Session Projection 读 + 原生命令写；无新增 endpoint/event |

## 9. 对 M7-B～G 的影响

| 阶段 | 受影响能力 | 结论 |
| :--- | :--- | :--- |
| M7-B 双角色视图 | C-08、C-10、C-11、C-12、C-14 | 已证明可行；在 Foundation 面板上补视觉/历史/生命周期，不重建数据通道 |
| M7-C 控制、审批与 Recovery | C-06、C-13、C-14、C-15 | 命令、展示适配、黄点、Recovery 均已证明；正式视觉留 M7-C |
| M7-D Handoff 与 Plan | C-16、C-17、C-18 | 独立卡片走 chat node（或 turnTail 回退）；Plan 折叠条复用壳、数据自有；不得用 system message |
| M7-E 模型、统计与设置 | C-19、C-20、C-22、C-23 | 两层菜单/路由覆盖/统计聚合已证明；补完整设置页与默认继承 |
| M7-F 生产装配与生命周期 | C-01、C-02、C-26、C-27 | Foundation 已用 packed profile + 真实浏览器；补禁用/卸载收尾 |
| M7-G 正式验收 | 全部 | G7 未运行；Foundation 的 E3 与非嵌套 Sandbox 证据已具备，G7 仍需正式评审 |

# ADR-0035：M7 Foundation 客户端投影、命令与原生接缝架构

| 属性 | 内容 |
| --- | --- |
| Status | Accepted；FND-RF Revision（2026-11-30）修正审批、收敛、Projection、Recovery 与 packed 装配合同；正式 UI 未开始 |
| Date | 2026-11-30 |
| Deciders | 项目维护者（M7 Foundation Closeout 授权） |
| Scope | M7 Client 的结构化读通道、可信写通道、Sidekick 面板、审批/Recovery 展示、内部 preset 与同 Session 路由 |
| 关联决策 | DEC-FND-R-01～06；ADR-0034、ADR-0026、ADR-0027、ADR-0033 |

## Context

ADR-0034 冻结了产品设计（UI-01～31），但把结构化读通道、Sidekick 面板、审批显示、内部 preset 过滤和同 Session 路由留到 M7-A 验证。上一轮 Foundation 已实现 `plugin:fusion/projection` 的 Host 侧并取得 E2，但真实浏览器纵向原型与原生 Sandbox 复验未执行，Foundation 被判定 BLOCKED。本轮 FND-R 在精确 DSH `0.2.2-rc.5` 上执行了真实 Web Host + Chromium 的纵向原型、非嵌套 Sandbox 专项与同 Session 路由探针。需要把已证明的接缝固定为正式技术架构，并明确哪些仍是适配层、哪些仍受上游限制。

## Decision

**DEC-FND-R-07 — 读通道固定为原生 Session Projection。** Host 注册 `plugin:fusion/projection`，把有界 `FusionProjectionView` 写入 Lead Session 日志；客户端只通过 `faceOf('fusion')` 读取。投影必须带 `schemaVersion`、单调 `stateVersion`、`leadSessionId`、`present`；发布从已提交状态重建、相同 JSON 去重、不在 Session 追加的派发栈内重入；日志记录是 log-only，永不进入模型上下文。SQLite 与原生运行时仍是业务权威，旧日志不授予执行资格。

**DEC-FND-R-08 — 写通道固定为原生命令，Host 解析信任。** 浏览器只通过 `ctx.remote.commands.execute` 调用 Host 已注册的 `/fusion`；不新增 Remote endpoint、forwarded event、HTTP 路由或 RPC 前缀。审批 `approve/deny` 继续走 `beginApprovalDecision` 唯一事务；Recovery 必须由用户提交观察到的聚合 `stateVersion`；路由通过 `/fusion route` 写 v8 `route_overrides` 并调用原生 `agent.model.select`。

**DEC-FND-R-09 — Sidekick 工作台落在原生右栏 pane。** 使用 `ctx.resources.register` + `ctx.sidebarRightTabs.register({kind})` + `sidebar.right.pane.tab` + `conversation.content(variant:'embedded')`。Sidekick 与原生 Files/Preview 可以同时存在、独立关闭；不提供第三列，不修改原生布局；窄窗由右栏自身适配。Sidekick 的 `conversation.composer` 用 priority 0 的 Fusion 只读条接管，原生审批 priority 1 仍优先。

**DEC-FND-R-10 — 审批显示与授权分离。** held 请求不进入原生审批 composer；Lead 控制条展示真实审批队列并调用 `/fusion approve|deny`。原生 Session 行的 warning 黄点由 Fusion 在 Lead 上发布的“显示用待交互”驱动（approval precedence -1、recovery question -2）；它不是 `PendingApproval` 实例，不能被原生组件结算，原生审批 precedence 0 始终优先。不得修改 `PendingApproval.sessionId`、伪造模型 Question 或修改列表 DOM。

**DEC-FND-R-11 — 内部 preset 双层门禁。** Hero 通过 `conversation.hero.agentPreset` 的 slot 遮蔽（priority -1）过滤 `fusion-sidekick`，只显示 `fusion`；Host 对无合法 Delegate/Activation 的 `fusion-sidekick` Session 拒绝工具执行、拒绝来源为用户的直接输入，历史导航不重写已终止 Activation。上游 `PresetDefinition` 无 `internal` 字段，Settings roster 仍可见内部 preset；这是显式残余限制。

**DEC-FND-R-12 — 同 Native Session 路由使用原生模型选择。** 新增 schema v8 `route_overrides`（provider/model/effort，按角色和 Lead 作用域，可吊销），Host 通过原生 LLM registry 校验并调用 `agent.model.select`；路由变更不打断在途请求，下一次合法请求生效；新 Batch 使用当前路由，活动 Batch 保持持久化快照。真实 Native Session 探针证明 Lead/Sidekick 可在同一 Session 切换并在下一请求生效。

## Alternatives Considered

- 客户端直接读 SQLite / 自建 HTTP 或 WebSocket：违反 out-of-tree Remote 限制，且绕过 Host 授权，拒绝。
- 用原生 Approval Card 工厂渲染 held 请求：held 请求不进入客户端审批队列，工厂是单实例且与 Host waterfall 绑定，无法合法注册第二个渲染器；改为 Fusion-owned 卡片 + 原生 commands。
- 把 Sidekick 与 Files 做成互斥标签：不满足 UI-01/09 的同时观察，拒绝；采用右栏 pane。
- 把 `fusion-sidekick` 只从 Hero 隐藏：不构成安全保护；Host 双层拒绝保留。
- 在客户端改模型目录后发送：会制造伪造生效；改为 Host 原生 `agent.model.select` 并持久化。
- 新增 Remote namespace/forwarded event 传递投影：固定 allowlist，拒绝。

## Consequences

- 读/写通道、Sidekick pane、审批展示、内部 preset 过滤和同 Session 路由进入正式模块，不再作为测试 overlay；M7-B～G 在此基础上补正式视觉与生命周期，不重建协议。
- E3 证据在 FND-RF 后刷新为 allow 43/43、lead-approval 24/24、deny 41/41、stop 43/43、simple 22/22、dual 45/45（含真实断线重连）、recovery 20/20；M6 控制/审批回归与 M6-S Sandbox 44/44 保留为历史证据。FND-R 当时的 34/32/34/19/36/18 记录保留在验证报告历史章节。
- 残余限制：Settings roster 仍列出内部 preset；原生 Approval Card 不参与 held 审批；A2 是右栏 pane 而非第三列；无原生布局持久化/跨会话统计聚合（Fusion 自有）；真实 Provider E4、M8 外平台、M9 阈值校准未执行。
- 本 ADR 不授权 M7-B～G、不判定 G7、不发版。

## Related Documents

- [M7 Client 技术架构](../architecture/m7-client-technical-design.md)
- [M7 Foundation 验证报告](../reference/m7-foundation-verification-report.md)
- [M7 证据索引](../reference/m7-foundation-evidence-index.md)
- [原生 Client 能力矩阵](../reference/m7-native-client-capability-matrix.md)
- [ADR-0034](./ADR-0034-m7-native-first-client-ui.md)、[ADR-0026](./ADR-0026-user-control-seam-and-approval-holding.md)、[ADR-0027](./ADR-0027-control-convergence-and-steering.md)、[ADR-0033](./ADR-0033-dsh-rc5-minimum-compatibility-baseline.md)
- [Roadmap](../roadmap/README.md)

---

## Revision 2026-11-30 — FND-RF

维护者对 `d8594341ef70105fd1a7af443806907da634fcfc` 的增量审查发现 PF-14～18、V-01、V-02。以下决定修正原 ADR 的实现合同；原 DEC-FND-R-07～12 的技术方向不变，历史文本保留。

**DEC-FND-RF-01 — 审批按真实角色与当前代际隔离。** 只有真实 Sidekick binding（live、started activation、当前 epoch、开放 batch、active user task、非 Stop/Pause/steering）进入 Fusion hold。Lead 与非 Fusion Session 保持原生 answerer；内部 Sidekick preset 但无合法绑定的请求直接 `unavailable`；已撤回/暂停/停止/过期的 Sidekick 不得退回原生授权。`holdApproval`、持久化与 `beginApprovalDecision` 都复核同一资格。

**DEC-FND-RF-02 — 审批 occurrence、操作事实与用户观察状态。** 唯一 occurrence 身份仍是原生 `ApprovalRequestId`。`recordApprovalRequest` 返回 created/duplicate/terminal/conflict，只有 created 建立可决议 callback。操作指纹绑定真实 tool-call 参数；`operationSummary` 只保存有界脱敏的实际操作，模型 reason 单独展示；无法取得操作事实时 fail closed。Schema v9 增加 `operation_summary`。`ApprovalView` 暴露 `observationToken`/`decidable`；`/fusion approve|deny` 与编程入口必须提交用户观察到的 token，Host 从 durable 行重算并校验。审批行仍不是授权令牌，唯一 settlement 仍是 durable CAS → 原生 settle → 原生 `approval/decided` 写终态。

**DEC-FND-RF-03 — 收敛按角色独立跟踪。** Lead dispose 只结束 Lead turn；Sidekick activation 继续跟踪到自己的原生结束；旧 Agent handle 的 disposed 不影响同一 Native Session 的新 generation。sent/uncertain effect 存在时 convergence 写 `uncertain`，不伪造 settled；Resume 继续拒绝。Stop latch 永久性、steering correction turn 例外不变。

**DEC-FND-RF-04 — Projection wire v2 与发布顺序。** `FusionProjectionView` 升级为 `schemaVersion=2`，增加独立 `projectionRevision`；业务 CAS 继续用 `stateVersion`。语义去重排除 `updatedAt`/revision；append 成功后才更新缓存；失败由下一次合法触发重试；revision 从 durable record 恢复。Host fold 与 Client store 复用 contracts 的同一 validator，拒绝异域、旧 revision、同 revision 冲突与畸形嵌套数据。`plugin:fusion/handoff` 作为独立 Conversation 卡片记录，不进入模型上下文。

**DEC-FND-RF-05 — Recovery Case 是发生实例。** 未解决 facts 的重复观察复用同一 open Case（`occurrenceKey`）；已确认 Case 不再成为当前 Case；新故障使用新 UUID case id，即使 facts 相同。旧确认、陈旧/未来版本与 Stop 后确认继续拒绝；确认不把未知 effect 写成已收敛。

**DEC-FND-RF-06 — 正式 packed 装配是 E3 的唯一对象。** E3 使用 `pnpm pack` 正式 Tarball 装入仓库外临时 `DSH_HOME`；不安装仓库 Bundle 目录，不覆盖 service row。生产 `approvalBridge: hold` 必须来自安装包 patch，并由真实 Sidekick 审批进入 Fusion 证明。非嵌套 macOS Sandbox 必须在受影响实现上重跑正反例。

**DEC-FND-RF-07 — 直接输入与 Resource 归属的最小安全修复。** rc.5 无公开 pre-append veto；直接用户消息在 Sidekick Session 被观察后同步取消并退役该 Session（binding ended、activation uncertain、batch interrupted），禁止同 Session resume 重放拒绝文本；用户任务只能通过新 Batch 继续。`fusionchat` resource provider 必须校验 native parent 或 Host projection，不能只信任地址声称的父子关系。

**DEC-FND-RF-08 — 原始 FND-01～10 语义恢复。** FND-01～10 按维护者原始授权语义执行（见验证报告 §12.3）；PF-14～18 是补充修复，不新建 Milestone 验收体系。G7 仍未执行。

### FND-RF Consequences

- 审批角色隔离、观察 token、操作事实、Lead dispose 收敛、Projection v2/真实重连、Recovery occurrence、正式 packed E3 与 Sandbox 均有新鲜证据；`verify:all` exit 0。
- 最终 packed E3：allow 43/43、simple 22/22、lead-approval 24/24、deny 41/41、stop 43/43、dual 45/45、recovery 20/20；非嵌套 Sandbox 46/46。
- 显式限制：原生 Settings roster 仍列出 `fusion-sidekick`；held 审批使用 Fusion 卡片；A2 是右栏 pane；本轮只做一种 Handoff 卡片接缝；原生 ApprovalRequest 不公开权限范围；直接输入退役 Session 会终止该 Batch 的 same-Session resume；E4/M8/M9 未执行；G7 未判定。
- 本修订不授权 M7-B～G、不判定 G7、不发版。

---

## 事实更正 2026-12-04（B1-PRE；不改写本 ADR 决策）

**被更正的事实**：DEC-FND-R-09 与 M7 相关文档中「Sidekick 的 `conversation.composer` 用 priority 0 的 Fusion 只读条接管，原生审批 priority 1 仍优先」的表述**不成立**。

**实际语义（rc.5 源码 + M8-B1-PRE 真实运行证据）**：`conversation.composer` chain 按 **priority 升序**依次尝试，第一个非 null 的 `select` 当选（`dsh-client-ui-slots/src/index.ts:305-316,1351-1358`；`dsh-client-ui-renderer/src/client/scoped-slots.tsx:1450-1480`）。原生 ApprovalPanel 的 priority = 1，因此 **priority 0 的 Fusion Sidekick 只读条会先于原生审批当选**；M8-B1-PRE 用真实 PendingApproval 复现：priority 0 探针在审批待决时当选、原生审批卡消失（`evidence/m8-b1-preflight/pre04/2026-12-04T04-13-48-731Z/standard/approval-p0-swallow-dom.json`）。生产环境中该冲突当前不可达，因为 `approvalBridge: hold` 只让 live Sidekick 的审批进入 Host hold，不产生客户端 `PendingApproval`；但该保护不是优先级合同本身。

**含义**：本 ADR 的其它决策不变；后续 B1-A 派生 Composer 必须显式实现「存在原生 `pendingInteraction` 时 `select` 返回 null 让位」或注册 priority > 1，并以真实 Approval/Ask User Question/Plan Review 验证。详见 [M8-B1-PRE 报告 §7.3](../reference/m8-b1-preflight-report.md#73-pending-interaction-优先级与可达性b1pe-12--verified-with-limitations)。

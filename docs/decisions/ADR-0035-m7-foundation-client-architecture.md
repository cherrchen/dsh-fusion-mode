# ADR-0035：M7 Foundation 客户端投影、命令与原生接缝架构

| 属性 | 内容 |
| --- | --- |
| Status | Accepted（FND-R 技术架构冻结；正式 UI 未开始；随本次文档落库生效） |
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
- E3 证据覆盖 allow 34/34（面板/审批/黄点/只读 composer/刷新）、deny 32/32、stop 34/34、simple 19/19、dual 36/36、recovery 18/18，以及 M6 控制/审批回归（allow 36/36、deny 38/38、pause 38/38、steer 36/36、stop-active 38/38、restart 39/39、abandon 36/36、crash 11/11）。非嵌套 Sandbox 44/44。
- 残余限制：Settings roster 仍列出内部 preset；原生 Approval Card 不参与 held 审批；A2 是右栏 pane 而非第三列；无原生布局持久化/跨会话统计聚合（Fusion 自有）；真实 Provider E4、M8 外平台、M9 阈值校准未执行。
- 本 ADR 不授权 M7-B～G、不判定 G7、不发版。

## Related Documents

- [M7 Client 技术架构](../architecture/m7-client-technical-design.md)
- [M7 Foundation 验证报告](../reference/m7-foundation-verification-report.md)
- [M7 证据索引](../reference/m7-foundation-evidence-index.md)
- [原生 Client 能力矩阵](../reference/m7-native-client-capability-matrix.md)
- [ADR-0034](./ADR-0034-m7-native-first-client-ui.md)、[ADR-0026](./ADR-0026-user-control-seam-and-approval-holding.md)、[ADR-0027](./ADR-0027-control-convergence-and-steering.md)、[ADR-0033](./ADR-0033-dsh-rc5-minimum-compatibility-baseline.md)
- [Roadmap](../roadmap/README.md)

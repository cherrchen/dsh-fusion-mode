# M7 第二轮（M7-B～G）候选实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-30-M7-B-G-CANDIDATE |
| 状态 | **已由维护者授权并执行（2026-11-30）；本候选计划归档，实际执行结果见 [M7 Implementation 计划](./2026-11-30-m7-implementation.md) 与 [M7 验证报告](../../reference/m7-verification-report.md)** |
| 依据 | [M7 Foundation 验证报告](../../reference/m7-foundation-verification-report.md)、[原生 Client 能力矩阵](../../reference/m7-native-client-capability-matrix.md)、[正式 Client 技术架构](../../architecture/m7-client-technical-design.md)、[UI/UX 设计规范](../../requirements/m7-client-ui-design.md) |
| 前置 | M7 Foundation 评审通过，且 §1 的阻塞项由维护者决定 / 在非嵌套环境补齐证据 |

## 1. 进入第二轮前必须先关闭的门槛

> **FND-RF 结论（2026-11-30）**：维护者审查发现已关闭，GATE-A/B/C/D 均取得新鲜证据。M7-B～G 仍需维护者明确授权；本候选计划不构成授权。

| 编号 | 门槛 | 现状 |
| :--- | :--- | :--- |
| GATE-A | E3 结构化 Projection 读取与可信命令往返（真实 Host + 浏览器，刷新/真实重连零额外请求） | **已取得（FND-RF 刷新）**：allow 43/43、dual 45/45（真实断线重连）、刷新/重连零请求；Projection wire v2 |
| GATE-B | E3 最小纵向原型 VS-01～05（真实 Tarball + packed profile） | **已取得（FND-RF 刷新）**：allow 43、simple 22、lead-approval 24、deny 41、stop 43、dual 45、recovery 20；正式 Tarball SHA `fc117954…` |
| GATE-C | 非嵌套 macOS 原生 Sandbox 强制回归（合法写入 / 越界拒绝 / allow-once 精确执行 / deny 无副作用 / Stop 后迟到审批不可执行） | **已取得（FND-RF 刷新）**：SEC 46/46；生产默认审批来自安装包 patch |
| GATE-D | 维护者对 A2 面板形态、Lead 黄点语义、`fusion-sidekick` Hero 泄漏、同 Session 模型路由探针、zod 依赖作出决定 | **已记录**：DEC-FND-R-01～06 + FND-RF DEC-FND-RF-01～08；A2 右栏 pane、显示用黄点、Hero+Host 双层、v8 路由、zod 4.6.6 已证明；PF-14～18/V-01/V-02 已关闭 |

## 2. 工作包

| 工作包 | 范围 | 复用 Foundation 产物 | 依赖公开接口 | 对应 G7 条目 | 主要风险 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| M7-B 双角色视图与生命周期 | 右栏/并列 Sidekick 工作台、`conversation.content(variant:'embedded')` + 只读 composer 链、面板显隐偏好（自持久化）、历史选择器与"返回当前" | `FusionProjectionView`、`sidebar.right.pane.tab`、`sidebarRightTabs`、resource 协议、客户端 store | Session Projection face、slots、sidebarRight、uiSession | G7-01、02、09、10 | 无原生会话面板插槽；布局持久化自实现；子会话无原生黄点 |
| M7-C 控制、审批与 Recovery | 整体 Stop/Pause/Resume 紧凑控件（`conversation.input.right`）、Fusion-owned 审批卡片 + 待决队列、Recovery 持久面板（Fusion 自有 + 原生 primitives）；原生 Approval Card 工厂不参与 held 请求 | PF-09/10 的 occurrence 身份与唯一入口、`controlView`（含队列与 recovery）、`approvalChannel`、显示用待交互 | commands/execute、uiSession pending interaction（显示词汇） | G7-03、04、05、11 | 跨会话审批无原生机制；黄点已用显示适配（Foundation 证明）；正式视觉留 M7-C |
| M7-D Handoff 与 Global Plan | 独立事件卡片（`conversation.chat.node` + ChatNodeDataMap，或 turnTail 回退）、七类映射、只读 Plan dock（Fusion 数据驱动，复用原生折叠条外观）、计数语义 | 投影中的 handoffs/plan 字段、Handoff 记录与 Plan 计数 | uiConversation events、conversation.chat.node、conversation.input.dock | G7-06、07、08 | 自定义卡片需要稳定的节点/刷新语义；不得用 system message 或额外模型回复 |
| M7-E 模型配置、统计与设置 | 两层 Lead/Sidekick 模型/Effort 菜单（Fusion 自有 Menu/MenuSurface + `conversation.input.model.options`）、全局默认 + Lead Session 覆盖、整体/分角色统计（按子会话 projection 折叠）、设置项 | `modelDirectories` E0 结论、Schema v8 路由覆盖、统计聚合 E2 | modelDirectories、sessionStats/tokenUsage/contextPressure、locale | G7-12 | 同 Session 路由已由 Foundation 证明；无原生跨会话统计聚合；缓存率/速率口径 |
| M7-F 生产装配、重连与生命周期 | 禁用/卸载安全、断线重连权威同步、命令未知结果不自动重放、资源 disposer 审计 | 生产 `approvalBridge: hold`、compat 门禁、pack/smoke 链、Foundation 的真实 packed 浏览器验证 | client modules、connection generation、sessions | G7-09、10 | 活跃协作期间禁用/卸载不得遗留不可控 Sidekick；无源码路径依赖 |
| M7-G 正式 G7 集成验收 | 真实浏览器逐条核对 G7-01～12、刷新/重连零模型请求、E3/E2P 证据汇总、发布就绪前置 | 全部 Foundation 与 B～F 产物 | — | G7-01～12 全部 | 需非嵌套环境与维护者验收 |

## 3. 建议顺序与依赖

1. **先补 GATE-A/B/C**（可与 M7-B 的 E0 设计并行）。
2. M7-B → M7-C → M7-D 串行（共享投影/客户端 store；C 依赖 B 的只读工作台）。
3. M7-E 可与 M7-D 并行（不同文件面），但同 Session 路由探针必须先有结论。
4. M7-F 在 B～E 完成后一次性收口；M7-G 最后。

## 4. 退出准则（草案）

- 每个工作包交付可独立重跑的 E2/E3 入口；
- 刷新、重连、面板开合、历史浏览零模型请求、零新 Session/Activation；
- 审批/控制/恢复动作全部经 Host 可信事务，无双重结算、无陈旧决议通过；
- 禁用/卸载不遗留活跃 Sidekick 或可结算孤儿审批；
- G7-01～12 逐条有证据，才可由维护者判定 G7。

## 5. 明确不在第二轮范围

真实模型阈值校准（M9）、跨平台 Sandbox 全覆盖（M8）、已建立 Session 跨 Mode 转换、用户编辑 Plan、自建 Remote endpoint/forwarded event/HTTP 路由、上游源码修改。


## 7. 归档说明

维护者于 2026-11-30 正式授权 M7 第二轮（Implementation Preflight + M7-B～G），本候选计划不再作为待授权计划保留。实际工作包拆分、执行顺序与结果记录在 [2026-11-30-m7-implementation.md](./2026-11-30-m7-implementation.md)；逐项 G7 判定与证据见 [M7 验证报告](../../reference/m7-verification-report.md)。

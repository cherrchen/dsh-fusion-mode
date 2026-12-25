# ADR-0034：M7 原生优先的双角色客户端与用户控制边界

| 属性 | 内容 |
| --- | --- |
| Status | Accepted（产品设计决策；技术接缝仍待 M7-A 验证；随本次文档落库生效） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（UI/UX 对齐） |
| Scope | M7 客户端产品布局、配置生命周期与可信交互边界 |
| 关联决策 | DEC-005、037、040、042、047、049、052；新增 DEC-053 |

## Context

M6 已验证命令式控制、Sidekick 独立审批、恢复、原生 macOS Sandbox 和构建合同。正式 Client 仍未实施。早期 DEC-040 有意推迟布局与计划展示决策；维护者已参考 DSH 原生 Agent Team、文件修改汇总、审批/提问和 Devin 嵌套菜单完成产品设计对齐。第三方插件能否使用全部原生组件、投影与布局接缝仍需在精确 rc.5 上验证。

## Decision

**DEC-053 — Native-first Fusion Client。** 采用 [M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md)（UI-01～31）作为正式产品设计基线：Lead 保留主会话与唯一用户输入，独立只读 Sidekick 工作台与原生文件面板并存；模型/控制/审批/统计/主题优先复用原生能力，历史与 Plan 低干扰展示。具体产品行为以该规范为唯一详细来源。

Host 继续是协作业务状态和控制资格权威，SQLite 持久化事实与原生权限/执行链分工不变。Client 只消费有作用域、版本和可信来源的结构化投影；不得以原生组件对象、UI 状态、旧快照或文本推断替代授权。审批显示在 Lead 区域不改变 Sidekick 的真实原生请求身份；待交互黄点只是展示。Recovery 持久化且无自动超时，普通模型提问生命周期不适用。Global Plan 永远不提供用户写入口；Mode 首次发送后锁定。

M7 先处理 PF-09～13，再在 M7-A 验证真实扩展接口和最小纵向原型；技术方案评审后才实施正式 UI。沿用 M6 的可信原生命令接缝（`ctx.commands.register` / `remote.commands.execute`），不得自行新增 out-of-tree Remote endpoint/forwarded event，不得解析普通状态文本作为正式投影协议。具体结构化读通道与命令参数承载方案由 M7-A 证明。上游缺口必须记录最小复现和候选方案，未经维护者授权不修改上游。

## Alternatives Considered

- A1（与文件共用右侧面板）：会让 Sidekick 与原生资源争抢空间，不作为默认目标。
- 双列完全对等、双输入框：破坏 Lead 主导及 Steering/Batch 合同，拒绝。
- 纯标签切换、临时简易 UI：降低同时观察能力，增加后续重构，不作为桌面正式目标。
- 独立 Web App、自造完整 Renderer、DOM patch：增加维护成本并绕开原生扩展边界，拒绝。
- 全局实时覆盖所有已有 Session 的路由：影响历史会话及任务稳定性，拒绝；采用创建时继承和 Session 覆盖。
- plain System Message Handoff、模型提问工具驱动恢复、原生 Todo 作为 Fusion Plan 权威：混淆领域事实或生命周期，拒绝。

## Consequences

OQ-011、OQ-027 的产品决策关闭；OQ-028、OQ-029 的产品层面确定，但原生聚合、渲染、投影等实现验证仍开放至 M7-A/G7。DEC-040 的布局延期已履行产品评审，保留接口验证前置约束。本 ADR 不声称 M7 已实现，不关闭 PF-09～13，不更改历史 G6，不发版、不授权开展开发或 E4。

M1 ADR-0006 的历史验证与 out-of-tree Remote 限制仍成立；其中早期设想的客户端组合 cancel/interrupt 不再作为正式整体 Stop 权威，当前以 M6 ADR-0026/0027 的 Host 控制事务为准。ADR-0006 对“Lead 承载 Sidekick 审批”的拒绝仍适用于伪造审批归属；本次允许在 Lead 中呈现真实 Sidekick 审批而不改变授权身份。旧决策记录保留，仅通过本 ADR 标明演进。ADR-0033 精确 rc.5 支持继续有效。

## Related Documents

- [UI/UX 设计规范](../requirements/m7-client-ui-design.md)
- [RDR](../requirements/dsh-fusion-preset.md)、[ADD](../architecture/dsh-fusion-preset.md)、[验收标准](../requirements/dsh-fusion-preset-acceptance.md)
- [ADR-0001](./ADR-0001-dsh-fusion-preset-decision-baseline.md)、[ADR-0006](./ADR-0006-client-extension-surface.md)、[ADR-0026](./ADR-0026-user-control-seam-and-approval-holding.md)、[ADR-0027](./ADR-0027-control-convergence-and-steering.md)、[ADR-0033](./ADR-0033-dsh-rc5-minimum-compatibility-baseline.md)
- [Roadmap](../roadmap/README.md)、[追踪矩阵](../reference/dsh-fusion-preset-traceability.md)

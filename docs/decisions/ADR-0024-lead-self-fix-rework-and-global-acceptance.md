# ADR-0024：Lead 自修复、同批返工与全局整体验收

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M5） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M5 正式开发授权）+ M5 源码与门禁实测 |
| Scope | 验收失败后的两条修复路径（Lead 自修与同批 rework）、修复补充的记录方式、Continuation 版本更替、collab_global_accept 的独立性、collab_task_complete 收敛，以及最终交付陈述的归属 |
| 关联 | ADR-0011、ADR-0017、ADR-0018、ADR-0023、ADR-0025；DEC-021、DEC-031、DEC-033、DEC-036；AC-02、AC-09、AC-17 |
| 需求基线 | [REQ-002、REQ-010、REQ-011、REQ-012、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §5、§7.1、§10](../architecture/dsh-fusion-preset.md) |
| 计划 | [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| 路线图 | [M5](../roadmap/README.md) |

## Context

批次验收失败后，Lead 有两种合理动作：自己修复小缺口（DEC-021、REQ-012），或把失败事实交回原 Sidekick 返工（DEC-031、BR-027）。两者都必须保留失败事实、避免无意义重跑，也不能把「修好了」当成自动通过。与此同时，全局整体验收与批次通过是不同判断（BR-021、AC-09）：批次通过只证明一个切片，用户任务还需要集成结果与全局退出标准；最终交付说明必须由 Lead 输出（DEC-033、BR-029），不允许 Runtime 生成总结或再引入第三角色。

另一个问题是 collab_task_complete：它原本是无 Plan 任务的结束入口，但 M5 出现 Plan 后，如果它仍能在全局验收前关闭任务，就会形成绕过正式验收的旁路。

## Decision

1. Lead 自修路径：先持久化诚实的 fail，再用普通工具修复，只重验受影响的 Criterion，然后记录一次带 Lead repair supplement 的 passing acceptance；修复补充与该验收在同一事务写入。
2. 替代路径：collab_handoff kind rework 在同一 Batch 恢复原 Sidekick Session，产生新 Activation 与 execution epoch，并把失败与 Criterion 事实放进 decision message；新的完成产生新 Continuation version，旧版本变为 superseded。
3. 两条路径都不自动验收：修复或返工完成后仍须由 Lead 重新给出验收结论。
4. collab_global_accept 是 Lead-only 的独立整体验收：要求当前 planRevision、没有 open Batch、全部 Plan Task 处于终态、每个全局 Criterion 用真实集成证据回答；绝不把批次 pass 当作全局通过的证明。
5. 失败的全局结论同样持久化，UserTask 保持 open；Lead 可以修复或返工后再次验收，也可以如实说明限制。
6. collab_task_complete 收敛：有 Plan 的 UserTask 只能在其本身被接受之后（即全局验收通过后）关闭；无 Plan 的轻量任务保留最小关闭能力，但仍要求没有 live Batch。
7. 最终交付陈述是 Lead 自己的自然语言输出，包含真实结果与遗留限制；不存在 Runtime 生成的第三份 summary，也不存在额外的 reviewer Agent。

## Alternatives Considered

- rework 完成后自动通过：返工只证明重新实现，不等于验收通过；否决。
- Lead 自修前删除 fail 记录：丢失历史与证据链，无法审计；否决。
- 把批次 pass 累加视为全局 pass：遗漏跨批集成与全局退出标准；否决。
- 增加第三个 reviewer 或 summary Agent：增加角色、成本与权限面，违背 REQ-002 的简短交付要求；否决。
- 允许 task_complete 在全局验收前关闭 planned 任务：形成绕过正式验收的旁路；否决。

## Consequences

- 失败到通过有两条可审计路径，各自绑定验收、修复记录与 Continuation 版本。
- rework 恢复原 Session 保留实现上下文；旧 Continuation 失效，避免知识回退（ADR-0017）。
- 全局验收要求真实集成证据，Lead 必须在批次之外再做一次判断；这是 G5 闭环的必要成本。
- 最终交付文本不进入业务状态机，Runtime 不生成总结。
- 测试必须覆盖：fail 后自修并记录修复补充、fail 后 rework 产生新 Continuation 版本、全局验收负例、batch pass 不蕴含 global pass、task_complete 收敛与轻量关闭。

## Related Documents

- [ADR-0011：正式 Handoff 类型与原生 resume](./ADR-0011-formal-handoff-kinds-and-native-resume.md)
- [ADR-0017：Continuation 联合提交、版本生命周期与 Fresh/Continue 解析](./ADR-0017-continuation-joint-submission-and-resolution.md)
- [ADR-0018：Lead 修复补充与激活上下文快照](./ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md)
- [ADR-0023：Criteria 证据资格与正式批次验收](./ADR-0023-criteria-evidence-and-formal-acceptance.md)
- [ADR-0025：单写者锁接管保守化与修复补充业务绑定](./ADR-0025-single-writer-takeover-and-repair-binding.md)
- [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md)

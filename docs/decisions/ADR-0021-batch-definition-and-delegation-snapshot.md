# ADR-0021：Batch 定义、不可变委派快照与轻量路径

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M5） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M5 正式开发授权）+ M5 源码与门禁实测 |
| Scope | Batch 作为 Plan 修订切片与默认控制权交接单位、Lead-only collab_batch_define、不可变 batch_revisions 与 batch_tasks 快照、定义与委派分离、定义前校验、仅在 planned 状态可修订、无 Plan 的有界轻量路径，以及快照的确定性文本渲染 |
| 关联 | ADR-0008、ADR-0011、ADR-0020；DEC-008、DEC-009、DEC-021；AC-03、AC-09 |
| 需求基线 | [REQ-003、REQ-004、REQ-005、REQ-010、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §5、§7.1、§10](../architecture/dsh-fusion-preset.md) |
| 计划 | [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| 路线图 | [M5](../roadmap/README.md) |

## Context

REQ-004 与 DEC-008 把 Batch 定为默认控制权交接单位：Lead 决定交什么、交给谁、退出条件是什么。M3/M4 的委派会在启动 Sidekick 时自动生成占位 Batch（planRevision 0、criteria []、taskIds []），既没有 Plan 前置，也没有可在启动前审阅的合同；一旦 Plan 内容变化，已启动的 Sidekick 与「它当时同意的条件」之间没有任何冻结记录。

M5 需要把「定义 Batch」与「委派 Batch」拆开：定义只冻结业务合同，委派才产生 Sidekick 与 Activation。这样 Lead 可以在启动前校验、修订与重读合同，而 Sidekick 启动后看到的条件不会再随 Plan 演化。同时必须保留一条有界轻量路径，使没有 Global Plan 的简单任务不必强建复杂计划（REQ-005）。

## Decision

1. Batch 是一个 Plan revision 的切片，也是默认控制权交接单位；一个 Batch 只绑定一个 Sidekick Session。
2. 只有 Lead 可以调用 collab_batch_define 定义或修订 Batch；定义在同一事务冻结不可变 batch_revisions 快照与 batch_tasks 关系（每个 Task 的 title、description、assignee、dependencies、criteria），并记录真实原生操作 key 与 payload 哈希以保证重放幂等与 CONFLICT。
3. 定义本身不启动任何东西：不创建 Sidekick、不产生 Activation、不唤醒角色；只有 collab_handoff 的 delegate 才是控制交接。
4. 定义校验固定为：Plan revision 是当前值；Task 属于该 Plan；Task 非终态且不在其他 open Batch；没有 Lead 分工的 Task；依赖存在且非终态；至少一个退出 Criterion（显式提供，或为所分配 Task Criteria 的并集）。
5. 委派（collab_handoff kind delegate）必须命名已定义 Batch，并校验：Batch 属于活动 UserTask、尚无 Sidekick Session、状态为 planned、快照内 Task 仍有效。通过后才预绑定 Session 并写入 Handoff。
6. Batch 仅在 planned 状态可修订；后续 Plan revision 永不改写已委派的快照，委派后的合同只属于该 Batch。
7. 有界轻量路径仅在当前 UserTask 没有 Global Plan 时存在：Runtime 记录 definitionKind = "minimal"，合成一个 evidenceRequired = false 的 exit Criterion，objective 取委派 message；存在 Plan 时委派必须引用已定义 Batch，不允许再自动生成正式 Batch。
8. 不可变 Batch 合同以确定性文本渲染进真实原生激活的启动消息（objective、constraints、tasks、criteria）；演进中的 Plan 永不重复注入，后续沟通与证据走通信池与 Handoff。

## Alternatives Considered

- 保留 M3/M4 的「委派时隐式生成 Batch」：无法在启动前校验和修订合同，Plan 变化后也没有可审计的冻结记录；否决。
- Batch 每次读取当前 Plan 内容：已启动 Sidekick 的合同会随 Plan 修订漂移；否决。
- 每次 Plan 修订都向 Sidekick 重新注入整个 Plan：上下文膨胀且破坏「首次激活注入一次」的确定性；否决。
- 允许一个 Batch 多个 Sidekick 或跨 Batch 复用 Session：破坏「一批一 Sidekick」与终态不可恢复合同；否决。
- 轻量 Batch 不登记、不验收：失去审计与全局验收依据；否决。

## Consequences

- 正常委派变成两步（先定义、后委派），Lead 多一次工具调用；换来的是可在启动前审阅、可冻结、可重放验证的合同。
- 已定义但未委派的 Batch 可以修订；一旦委派，任何 Plan 修订都不会改写该 Batch 快照。
- M3/M4 历史 Batch 在 Schema v5 中回填 definition_kind = minimal，不会被伪装成带 Criteria 的正式批次。
- 轻量路径只覆盖「当前 UserTask 无 Plan」；模型不能借轻量路径绕过已存在的 Global Plan。
- 测试必须覆盖：定义不启动、校验各负例、委派引用与快照有效性、Plan 后续修订不改写已委派快照、轻量路径限制、Brief 渲染确定性。

## Related Documents

- [ADR-0020：Global Plan、Criteria 与修订快照](./ADR-0020-global-plan-criteria-and-revision.md)
- [ADR-0022：Task 进度状态机与局部规划权限](./ADR-0022-task-progress-and-local-planning-authority.md)
- [ADR-0023：Criteria 证据资格与正式批次验收](./ADR-0023-criteria-evidence-and-formal-acceptance.md)
- [M5 实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md)
- [M5 状态参考（Schema v5）](../reference/m5-state-schema.md)

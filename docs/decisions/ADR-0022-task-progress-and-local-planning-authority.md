# ADR-0022：Task 进度状态机与局部规划权限

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M5） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M5 正式开发授权）+ M5 源码与门禁实测 |
| Scope | collab_task_progress 的双角色权限、Task 状态机与终态约束、expectedBatchRevision 校验、真实原生操作幂等与 payload 冲突、进度写入的事务记录与内容 revision，以及局部规划自主权的边界 |
| 关联 | ADR-0010、ADR-0020、ADR-0021；DEC-003、DEC-009；AC-03、AC-09 |
| 需求基线 | [REQ-004、REQ-005、REQ-010、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §5、§7.1、§10](../architecture/dsh-fusion-preset.md) |
| 计划 | [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| 路线图 | [M5](../roadmap/README.md) |

## Context

REQ-005 与 BR-007 要求 Lead 在 Sidekick 正常执行期间保持休眠：Task 进度变化不得触发 Handoff、唤醒或控制权转移。REQ-004 与 DEC-009 又要求 Sidekick 在 Batch 内自主安排局部工作，不能被强制检查点打断。M4 只有 Handoff 与通信池，没有可查询的 Task 执行状态，验收与返工只能从自然语言报告推断。

M5 需要把「执行进度」记录为正式的被动业务状态，并明确执行完成不等于验收通过：Sidekick 可以报告 implemented，只有 Lead 的正式验收事务能产生 accepted。进度事实还必须可审计，且同一真实原生调用重复提交时不能产生第二条记录。

## Decision

1. collab_task_progress 同时向两个角色开放，在 pending、running、implemented、blocked 之间移动 Task；accepted 只能由 Lead 验收事务产生，cancelled 与 superseded 只能由 Plan 修订产生。
2. Sidekick 只能报告自己所属 open Batch 内的 Task；Lead 可以报告活动 UserTask 的 Plan 内任意 Task。
3. 提供 expectedBatchRevision 时必须校验；不一致返回 STALE_REVISION，绝不把迟到进度写到已变化的 Batch 合同上。
4. 状态转换遵循 PLAN_TASK_TRANSITIONS；终态 Task 不能重新激活；implemented → running 是合法的返工路径。
5. 幂等来自真实原生操作发生身份加完整 payload 哈希：同一 key 同一 payload 重放原结果；同一 key 不同 payload 返回 CONFLICT。
6. 每次进度写入记录 task_progress（from/to、actor、batch、note、evidenceRefs、payloadHash），仅当状态真正变化时才推进 Task 内容 revision。
7. 进度是被动的：它不唤醒另一角色、不转移控制权、不改写委派快照，也不提升 planRevision。
8. 局部规划自主权：Task 内排序、辅助工作与原生 todo 不需要写回 Global Plan；改变全局目标、Task 集合或退出标准必须由 Lead 修订 Plan。

## Alternatives Considered

- 进度变化唤醒 Lead 或自动产生 Handoff：违反 REQ-005 的默认休眠，制造无意义请求；否决。
- 允许 Sidekick 直接写 accepted：混淆执行完成与验收通过，绕开正式验收事务；否决。
- 用 planRevision 记录 Task 进度：每次进度更新都会使所有基于 Plan revision 的验收与快照失效；否决。
- 以模型自报 id 或时间戳作为幂等键：不可信且可伪造；否决。
- 只在内存或原生 todo 中保存进度：不可审计、不可跨 Turn 恢复；否决。

## Consequences

- 进度成为可查询的持久业务状态，Lead 可以在不唤醒 Sidekick 的情况下了解执行情况。
- Sidekick 保留局部决策自由，Lead 只掌握全局目标与退出标准。
- 进度与验收分离后，implemented 的 Task 仍需 Lead 验收；batch 验收会拒绝尚未 implemented 的 Task（见 ADR-0023）。
- Task 内容 revision 与 planRevision 分离，避免无关进度写入使 Plan 快照失效。
- 测试必须覆盖：角色权限边界、状态机各分支、终态拒绝、expectedBatchRevision 负例、幂等重放与 CONFLICT，并断言进度更新不触发任何模型请求。

## Related Documents

- [ADR-0020：Global Plan、Criteria 与修订快照](./ADR-0020-global-plan-criteria-and-revision.md)
- [ADR-0021：Batch 定义与不可变委派快照](./ADR-0021-batch-definition-and-delegation-snapshot.md)
- [ADR-0023：Criteria 证据资格与正式批次验收](./ADR-0023-criteria-evidence-and-formal-acceptance.md)
- [M5 实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md)
- [M5 状态参考（Schema v5）](../reference/m5-state-schema.md)

# ADR-0020：插件自有 Global Plan、版本化 Criteria 与修订快照

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M5） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M5 正式开发授权）+ M5 源码与门禁实测 |
| Scope | 每个（Lead Session、UserTask）唯一 Global Plan、planId 与单调 planRevision、Lead-only 修订入口、不可变 plan_revisions 快照与真实原生操作幂等、Plan 作用域 Task 身份与依赖校验、版本化 Criteria，以及 Plan 与 Task 内容版本的分离 |
| 关联 | ADR-0007、ADR-0009、ADR-0016；DEC-005、DEC-006、DEC-045；AC-02、AC-03 |
| 需求基线 | [REQ-003、REQ-005、REQ-015、REQ-018](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §5、§7.1、§10](../architecture/dsh-fusion-preset.md) |
| 计划 | [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| 路线图 | [M5](../roadmap/README.md) |

## Context

REQ-003 与 DEC-006 要求由插件自有数据承载 Global Plan：目标、已确认约束、Task 拆分（含依赖与 Criteria）与退出条件。它是业务状态，不是工作流脚本；M2 只建立了 plans 与 plan_tasks 占位表，Criteria 仍是 unknown[]，M4 的委派不读取 Plan，因此 Plan 与真正的委派、验收之间没有可审计的绑定。M5 将其固化为正式权威。

固化前有三个风险：修订可能覆盖并发写入或被重放；把 Plan 版本塞进单一 stateVersion 会让无关写入与内容修订互相干扰；Task 与 Criterion 若没有稳定作用域身份，旧修订与旧验收结论会被静默解释为新条件。Criteria 还必须抵抗「写成可执行脚本」的诱惑，因为验收判断属于 Lead，而不是 Runtime。

## Decision

1. 每个（Lead Session、UserTask）恰好一个插件自有 Global Plan，拥有稳定 planId 与单调递增的 planRevision；planRevision 与 stateVersion、batchRevision、epoch、seq 互不混用，各自只表达一种事实。
2. 只有 Lead 可以调用 collab_plan_set 创建或修订 Plan；创建从 revision 1 开始；每次修订必须提供 expectedRevision 与非空 reason；不一致返回 STALE_REVISION，绝不覆盖并静默合并。
3. 每次修订在同一事务写入不可变 plan_revisions 快照（objective、constraints、criteria、tasks），并携带真实原生操作 key 与 payload 哈希：同一 key 同一 payload 重放返回已记录修订；同一 key 不同 payload 返回 CONFLICT。
4. Task 使用 Plan 作用域内的稳定 id；Schema v5 重建 plan_tasks 并把 plan_id 纳入主键；依赖必须存在、不得自依赖、不得成环；每个 Task 有独立内容 revision，只有内容变化才递增。
5. 已接受 Task 的内容冻结；已取消 Task 不能复活，只能新建；修订中省略的非终态 Task 变为 superseded；终态不可回退。
6. Criteria 是版本化业务条件 {criterionId, description, required, evidenceRequired, verificationHint?}，同一集合内 criterionId 唯一且稳定；不引入可执行脚本或 DSL；evidenceRequired 为 false 的 Criterion 通过时必须提供解释性核验说明，verificationHint 只是提示，Runtime 不执行。
7. Task 进度写入只推进 Task 内容 revision，绝不提升 planRevision；只有 Plan 内容修订才改变 planRevision。
8. 不提供用户编辑 Plan 的入口；Plan 永不自动执行——不启动 Sidekick、不委派 Batch、不唤醒任一角色。

## Alternatives Considered

- 复用 DSH 原生 Todo/Plan 作为全局权威：缺少角色分工、依赖、版本与验收绑定，违背 REQ-003 与 DEC-006；否决。
- 原地更新 Plan、只保留当前行：无法证明旧验收结论绑定的是哪一版条件，也无法安全判定重放；否决。
- 用 stateVersion 兼任 planRevision：正常聚合写入会让 Plan 修订因无关版本变化而失败；否决。
- 允许 DSL 或脚本型 Criterion：把业务判断变成宿主执行与安全问题；否决。
- Task 使用全局自增 id：跨 Plan、跨域身份泄漏且无法用作用域校验；否决。

## Consequences

- Lead 每次修订都要读取当前 revision 并解释原因，多一次读取；换来的是完整修订历史与可重放判定。
- v2 遗留行没有修订快照，迁移只保留当前内容且不伪造历史；旧行不参与新修订合同。
- 依赖校验只是结构校验：Runtime 不按依赖拓扑自动执行 Task，执行顺序仍由角色自主决定。
- 实质验收判断仍归 Lead；Runtime 只校验身份、覆盖与证据资格（见 ADR-0023）。
- 测试必须覆盖：CAS 冲突、payload 哈希重放与 CONFLICT、未知依赖/自依赖/环拒绝、已接受 Task 冻结、已取消 Task 不可复活、省略 Task 变 superseded、进度不改变 planRevision、无用户编辑路径。

## Related Documents

- [ADR-0021：Batch 定义与不可变委派快照](./ADR-0021-batch-definition-and-delegation-snapshot.md)
- [ADR-0022：Task 进度状态机与局部规划权限](./ADR-0022-task-progress-and-local-planning-authority.md)
- [ADR-0023：Criteria 证据资格与正式批次验收](./ADR-0023-criteria-evidence-and-formal-acceptance.md)
- [M5 实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md)
- [M5 状态参考（Schema v5）](../reference/m5-state-schema.md)

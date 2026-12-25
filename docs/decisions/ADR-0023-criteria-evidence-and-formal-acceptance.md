# ADR-0023：Criteria 证据资格与正式批次验收

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M5） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M5 正式开发授权）+ M5 源码与门禁实测 |
| Scope | collab_batch_accept 的正式验收合同、Criterion 结果全集校验、原始工具证据资格、失败结论的持久化语义、通过时的单事务提交内容，以及验收与 Plan/Batch revision 的绑定 |
| 关联 | ADR-0009、ADR-0015、ADR-0017、ADR-0018、ADR-0021；DEC-021、DEC-031；AC-09、AC-17 |
| 需求基线 | [REQ-007、REQ-012、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §5、§7.1、§10](../architecture/dsh-fusion-preset.md) |
| 计划 | [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| 路线图 | [M5](../roadmap/README.md) |

## Context

M4 的 acceptBatchTx 恒写 verdict = pass 与 criteria: []，随后立即终止 Sidekick：它既不核对 Batch 的退出条件，也不校验证据来源。这使一次验收既不能诚实地失败，也不能被复验；REQ-012 与 DEC-021 要求的轻量验收、BR-020 要求的「执行完成与验收通过分别记录」、REQ-007 与 BR-011 要求的证据可溯源，都没有落地。M5 因此把验收从单一布尔值升级为绑定快照的逐 Criterion 结论。

第二个问题是「工具调用成功」不等于「测试通过」。Runtime 能机械证明某次真实原生工具调用发生、成功返回且内容完整，但不能证明用户要求的业务条件成立；后者只能由 Lead 阅读证据后判断。验收合同必须把可机械校验的部分与只能由 Lead 判断的部分严格分开，否则 Runtime 会制造虚假通过。

## Decision

1. collab_batch_accept 是正式批次验收：Lead-only，要求 expectedBatchRevision、verdict，以及 Batch 快照中每个 Criterion 恰好一个结果（pass、fail、unverified、not-applicable）。
2. Runtime 机械校验固定为：每个 Criterion 恰好回答一次；不得出现未知或重复的 criterionId；required Criterion 不得标 not-applicable；evidenceRequired 的 pass 必须附原始证据；非证据型 Criterion 的 pass 必须附解释；仍有未满足 required Criterion 的 pass 一律拒绝。
3. 证据必须是同域工作类工具证据：pass 要求 resultStatus = success 且 completeness 为 full、truncated 或 preview（unavailable 与 pruned 拒绝）；pending、cancelled、unknown 永不支撑 pass。工具调用成功与测试通过是不同事实，内容是否满足条件由 Lead 判断，Runtime 不做内容判断。
3a. 证据必须归因于本次判定：属于本 Batch/本 UserTask，或由本 Lead 在该 UserTask 开始后产生；另一 UserTask 或更早任务的成功工具记录不是验收证据。若该 Batch（全局验收则为该 UserTask）已有失败结论，新的 pass 必须引用最近失败之后产生的原始证据；失败前的成功证据不能证明复验，直接以 `EVIDENCE_UNAVAILABLE` 拒绝。
4. fail 是正常的持久业务结果：acceptance 行照样存储，Batch 保持 awaiting-review，Sidekick 保持 retained，不唤醒任何 Agent；失败不是异常，也不自动触发返工。
5. pass 在一个短事务内提交：AcceptanceRecord、Task 状态 accepted、依赖核验、Batch accepted、Sidekick Binding ended、可选修复补充、Plan 业务状态汇总、审计事件与幂等结果；事务失败则全部不生效。
6. 验收绑定它判定的 Plan 与 Batch revision；M5 之前的旧验收行迁移标记为 legacy，永不被重新解释为正式 Criteria 证据，也不作为全局验收依据。

## Alternatives Considered

- 保留 M4 的恒 pass 自动结束：没有核对退出条件，也无法暴露失败；否决。
- 只存 verdict、不存逐 Criterion 结果：无法复验、无法指出失败项，也无法在返工后只重验受影响条件；否决。
- 失败时抛错并回滚：丢失业务结论与证据引用，Lead 只能从聊天记录重建；否决。
- 把工具调用成功直接当作测试通过：Runtime 无法证明业务条件，会制造虚假验收；否决。
- 通过后保留 Sidekick 可恢复身份：终态与执行资格矛盾，可能被返工路径再次复用；否决。

## Consequences

- 失败成为可持久化、可审计的结论，为 Lead 自修与同批返工提供输入（ADR-0024）。
- Lead 必须为每个 Criterion 提供结构化结果，成本高于一个布尔值；换来的是可解释的通过与拒绝。
- 证据资格依赖 M4 的 tool_evidence 事件配对与完整性维度；没有真实证据的声明无法通过。
- 旧 M2–M4 验收行只保留历史语义，不参与新的批次验收或全局验收。
- 测试必须覆盖每条拒绝路径：缺项、未知/重复 id、required 的 not-applicable、无证据 pass、不完整证据、pending 证据、未满足 required 的 pass，以及重复操作幂等与 payload CONFLICT。

## Related Documents

- [ADR-0015：原生工具证据的发生身份与完整性](./ADR-0015-native-tool-evidence-identity-and-completeness.md)
- [ADR-0017：Continuation 联合提交、版本生命周期与 Fresh/Continue 解析](./ADR-0017-continuation-joint-submission-and-resolution.md)
- [ADR-0018：Lead 修复补充与激活上下文快照](./ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md)
- [ADR-0021：Batch 定义与不可变委派快照](./ADR-0021-batch-definition-and-delegation-snapshot.md)
- [ADR-0024：Lead 自修复、同批返工与全局整体验收](./ADR-0024-lead-self-fix-rework-and-global-acceptance.md)
- [M5 Global Plan、批次工作流与整体验收实施计划](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md)

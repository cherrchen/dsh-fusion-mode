# ADR-0018：Lead 修复补充与激活上下文快照

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M4） |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M4 正式开发授权）+ M4 源码与门禁实测 |
| Scope | Lead-only 修复补充的验收扩展、真实操作幂等、基准 Continuation 版本绑定、确定性 System Prompt 装配与激活上下文快照 |
| 关联 | ADR-0017、ADR-0016；DEC-021、DEC-031、DEC-039；AC-09、AC-12、AC-17 |
| 需求基线 | [REQ-009、REQ-011、REQ-012、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §4、§8.2、§10.1](../architecture/dsh-fusion-preset.md) |
| 计划 | [M4 通信池、工具证据与续接组装实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) |
| 路线图 | [M4](../roadmap/README.md) |

## Context

DEC-039 与 REQ-011 允许 Lead 在验收时亲自修复小缺口，并把修复事实作为增量（delta）追加到下一任 Sidekick 的 System Prompt：不唤醒前任重写、不改写原材料、不提升权限。M3 已有轻量验收入口 `collab_batch_accept`，但没有记录修复事实的持久位置；`continue` 也只注入 Continuation 正文，没有「哪些修复、针对哪个版本」的审计信息。

同时，续接材料必须在 Sidekick 首次请求之前进入原生 System Prompt。若在每次请求时动态读取当前材料，System Prompt 前缀会漂移，既破坏缓存，也让「实际注入了什么」无法追溯；若只在启动时读取而不做持久快照，又会出现快照与真正注入之间的 TOCTOU 窗口。因此需要一个确定性的装配函数与一份持久快照。

## Decision

1. **修复补充复用验收扩展，不新增工具。** `collab_batch_accept` 增加可选 `repairSupplement: { facts, evidenceRefs?, baseContinuationRef? }`；只有受信 Lead Actor 能提交（与验收相同的 `validateLeadActor`），并与验收写入同一事务。它记录的是 Lead 已完成的修复事实，不是消息、不触发任何 Agent 唤醒。
2. **幂等按真实原生操作身份。** 修复补充的 operation key 由 Lead 域、Lead 来源 Session、作为 rootCallId 的 batchId 与 facts 的哈希（作为 callId）派生，数据库以 `(lead_session_id, operation_key)` 部分唯一索引约束。修复记录的写入按 operation key 幂等：key 已存在时直接返回、不新增第二条记录；不同 facts 或不同 Batch 产生不同 key，因而是不同操作。幂等不依赖模型自报 id，也不使用全局 root id。
3. **修复补充绑定基准 Continuation 版本。** 可选的 `baseContinuationRef` 先按 ADR-0016 授权并在本域读取；不存在的 Continuation 返回 `EVIDENCE_UNAVAILABLE`，仍是 `candidate` 或已 `revoked` 的返回 `NOT_AUTHORIZED`，只有已发布材料可以作为基准。记录同时保存 `baseContinuationId` 与 `baseContinuationVersion`，用于审计「这条修复针对哪一版材料」。未提供基准的修复仍被记录，但不参与 `continue` 装配——没有材料版本就无法证明它适用于被注入的正文；`facts` 非空且不超过 32 KiB UTF-8 字节，`evidenceRefs` 按本域引用校验。
4. **版本在 Batch 内单调递增。** 修复补充的 `revision` 取该 Batch 当前最大值加一（`nextRepairRevision`），与 Continuation 版本相互独立；同一批次/基准的多条修复按 revision 升序排列，Revision 只在新增时分配，不原地修改。
5. **装配顺序固定：Continuation 在前，修复补充在后且最新者最后。** `continue` 激活的材料段先渲染 Continuation（标明为不可信参考数据，含证据引用），再按 revision 升序渲染该基准下的修复补充，使最新 Lead 事实读在最后并优先于更早的实现说明；两段都放入同一个 `fusion:activation-context` System Prompt 段，`order` 为 9010，位于 `order` 9000 的角色协议之后。静态角色协议与用户约束始终高于这些参考文本；`fresh` 不注入任何材料；同批 `resume` 不重建初始化材料（它属于第一次激活），因此也不会重复注入。
6. **装配是纯函数，同一快照必然渲染同一文本。** `assembleActivationContext` 只依赖持久记录、预算、快照标识与可信时钟：段标识固定（Continuation 段与按 revision 区分的修复段），正文顺序固定，内容哈希覆盖每个段的「标识 + 文本」。装配不读取模型参数、不读取当前时间以外的易变状态。
7. **激活上下文快照持久化请求/生效策略与材料版本。** 快照记录 `requestedStrategy`、`effectiveStrategy`、`fallbackReason`、`continuationId` 与 `continuationVersion`、`repairIds`（升序）、`contentHash`、预算明细（Continuation 字节、修复字节、合计）与创建时间；它随委派事务一起写入，并由 Handoff（`context_snapshot_id`、`selected_repair_ids_json`）与 Activation（`context_snapshot_id`）引用，每个 Activation 至多一份。
8. **启动前重放并校验快照。** 激活启动路径从持久记录重建材料，重新计算内容哈希并与快照比较；不一致时拒绝启动（`CONTINUATION_PENDING`），绝不注入与快照不同的内容。恢复路径执行同一校验，失败则不给出启动计划。这样 TOCTOU 窗口被收缩到「快照写入 → 启动前重放」，而不是「启动时现读现用」。
9. **装配预算显式失败。** 材料总量受交接材料预算（128 KiB UTF-8）约束；超限返回 `EVIDENCE_BUDGET_EXCEEDED` 并提示改用 `collab_query_continuation` 按需读取，不截断、不静默丢弃修复事实。
10. **修复补充不扩大权限。** 它只是参考数据，不改变工具可见性、路由、所有权或审批策略；不唤醒前任 Sidekick，不改写 Continuation，也不进入 `fresh` 激活。

## Alternatives Considered

- **新增 `collab_repair_supplement` 工具**：扩大模型工具面，而修复事实本就是验收决策的一部分；否决。
- **把修复事实追加进 Continuation 正文**：改写生产者材料、丢失来源与版本绑定；否决。
- **修复补充渲染在 Continuation 之前**：最新 Lead 事实应最后阅读并优先，顺序相反会削弱其权威提示；否决。
- **只保存渲染后的整段文本**：无法审计材料版本、无法做 TOCTOU 校验；否决。
- **每次请求时重新装配**：System Prompt 前缀不稳定、缓存失效，且仍有 TOCTOU；否决。
- **允许未绑定基准的修复参与装配**：无法证明它适用于被注入的正文版本，可能把过时事实带入新材料；否决。
- **超预算时截断材料继续启动**：会让激活携带不完整事实却表现为正常；否决。

## Consequences

- 每次 initial 激活（fresh/continue）都会产生一份快照；同一 Activation 不可重复快照。快照与修复记录按 OQ-010 的留存策略将来清理，M4 只保证可追溯。
- 修复补充是 Lead 的持久事实，不进入聊天消息；Lead 之后仍可通过查询接口复核。
- 若快照之后材料被改写（例如未预期的数据库变更），激活会拒绝启动而不是注入新内容；需要重新发起委派。
- System Prompt 前缀在单个原生 Session 生命周期内稳定：激活段只在该 Session 首次请求前注册一次，resume 不重复注入。
- 迁移 v4 需要为 `repair_supplements` 增加基准版本、operation key、作用域与字节列，并新增 `activation_contexts` 表；旧修复记录没有 operation key，不参与幂等判定。
- 测试必须覆盖：Lead-only、重复提交幂等、不同 facts 生成新 revision、候选/撤销基准拒绝、`continue` 可见且最新修复在最后、`fresh` 不加载、内容哈希不一致拒绝启动、预算超限失败。

## Related Documents

- [ADR-0017：Continuation 联合提交、版本生命周期与 Fresh/Continue 解析](./ADR-0017-continuation-joint-submission-and-resolution.md)
- [ADR-0016：引用授权、预算与大对象 Artifact 存储](./ADR-0016-reference-authorization-budget-and-artifacts.md)
- [ADR-0011：正式 Handoff 类型与原生 resume](./ADR-0011-formal-handoff-kinds-and-native-resume.md)
- [M4 实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md)
- [验收标准 AC-17](../requirements/dsh-fusion-preset-acceptance.md)

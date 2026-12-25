# ADR-0019：M3 遗留修复：Effect 不确定性、Resume Stop 窗口、迟到句柄与接管锁

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M4）；Decision 9–11（锁合同）由 [ADR-0025](./ADR-0025-single-writer-takeover-and-repair-binding.md) 取代，其余保持 Accepted |
| Date | 2026-11-29 |
| Deciders | 项目维护者（M4 正式开发授权，M3 遗留工程修复授权） + M4 源码与门禁实测 |
| Scope | PF-01 真正的 Uncertain 持久化、PF-02 Resume 内 Stop 窗口、PF-03 迟到 Activation 句柄、PF-04 接管锁协议 |
| 关联 | ADR-0009、ADR-0012、ADR-0013；DEC-042、DEC-045；AC-05、AC-13 |
| 需求基线 | [REQ-009、REQ-010、REQ-013、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §6、§7、§8](../architecture/dsh-fusion-preset.md) |
| 计划 | [M4 通信池、工具证据与续接组装实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) |
| 路线图 | [M4](../roadmap/README.md) |

## Context

G3 以「PASS WITH LIMITATIONS」结束，并明确授权四项 M3 遗留工程修复。M4 的 E0 调查确认了四个真实缺陷：

1. `service.ts` 的 `startActivation`/`resumeActivation`/`deliverReport` 在原生结果无法确认时，把它写成普通失败并恢复 Lead owner。普通失败会被重试或被当作「没有发生」，而未知副作用可能已经发生；恢复 owner 还会让同一域出现第二条执行资格。
2. `resumeActivation` 在 `resume()` 返回之后、投递 `followup` 之前没有任何二次授权核验。Stop 可以插在 `restoreApprovalPolicy` 等异步步骤之间，导致「Agent 已恢复、但用户已经 Stop」仍投递指令。
3. `ActivationHandleRegistry.bind()` 只在登记表里写入 disposer；如果登记项已被 release，迟到的 disposer 永远不会执行，Native 资源泄漏。失败也没有可诊断的出口。
4. `database.ts` 的 `claimTakeover` 在 EEXIST 分支、pid 不可达时无条件 `unlink` takeover 文件；这可能删除竞争进程刚刚发布的新 takeover，使两个进程同时清理陈旧锁。

这些缺陷都位于 Effect/取消/存储可靠性路径上，M4 的通信池与续接组装必须建立在可靠的 Effect 合同之上，因此先修复再进入新功能。

## Decision

1. **Uncertain 成为正式持久状态（PF-01）。** 新增 `activationUncertain` 与 `reportDeliveryUncertain` 两个领域入口及事务，分别记录「激活启动/恢复结果未知」与「报告投递结果未知」：Effect 从 `sent` 转 `uncertain`；Activation 从 `starting`/`started` 转 `uncertain`；激活路径把 `prepared`/`committed` Handoff 转 `uncertain`，投递路径把 `committed`/`delivered` Handoff 转 `uncertain`；Binding 置为 `retained` 且清空当前 activation；域进入 `phase = 'uncertain'`、`owner = null`、`epoch + 1`、`pendingHandoffId = null`、`reasonCode = 'native-effect-uncertain'`。**绝不恢复旧 Owner、绝不重放、绝不投递。** 两类不确定性分开记录，使审计能区分未知的是「谁被启动」还是「报告是否送达」。
2. **Stop 优先于迟到的未知结算。** 若域已经写入 Stop latch（`stopped`/`stopping`），迟到的 uncertainty 只补审计事件并标记 `suppressed: 'stop-latch'`，不改变域状态。
3. **原生调用用发布标记区分已知失败与不确定（PF-01）。** `dispatchNativeEffect` 增加 `EffectPublication.markPublished()`：原生 seam 必须在「可能已经产生副作用」的精确点调用它。发生在发布之前的异常是可证明的已知失败（`failed`）；`KnownEffectFailure` 表示 seam 已清理且业务权威未移动，也结算为 `failed`；发布之后的异常、或回执无法落库，一律 `uncertain`，永不重放。
4. **数据库无法记录不确定性时进程内 fail closed（PF-01）。** 若 `uncertain` 写入抛出，域加入进程内冻结集合，并记录诊断；该域的所有 Fusion 业务工具在重启前一律拒绝，绝不把「无法记录」报告为成功冻结。Host 重启后由恢复逻辑按持久状态重建，不依赖这份进程内标记。
5. **Resume 的 Stop 窗口以分阶段子操作关闭（PF-02）。** `resumeActivation` 拆为：`resume`（可等待）→ `restoreApprovalPolicy`（可等待）→ **最终同步核验** → `followup`。最终核验在同一个同步块内读取 AbortSignal，并在同步事务中重读持久 Stop、域 phase、Activation 状态与 `epoch`、Owner 与 Handoff 是否仍 committed；全部通过才在该同步块投递，任何 await 都只能出现在核验之前。
6. **失败时安全释放已恢复的 Agent（PF-02）。** 最终核验失败或投递被取消时，flush Session 日志并 dispose 已恢复的 Agent，不投递 `followup`，也不把这个 Sidekick 记为执行 Owner；以 `KnownEffectFailure` 结算，Activation 置 `failed`，Effect 记 `failed`，Batch 按 Handoff 类型回到 `awaiting-decision`/`awaiting-review` 或被取消，Sidekick Binding 在可恢复的交接类型上保持 `retained`，Effect Journal 保留客观失败原因供审计。
7. **迟到句柄立即释放且只释放一次（PF-03）。** `register()` 返回的 `bind()` 在登记项已释放时立即执行 disposer，且只执行一次；正常路径仍由 `release`/`cancel` 执行。`releaseIfCurrent` 只释放期望的 Activation，`currentBySession` 只指向该 Session 的最新 Activation，旧 Activation 的迟到结算不会影响新 Activation。
8. **清理失败可诊断（PF-03）。** `dispose` 的异步失败写入 registry 的 `diagnostics`（或等价诊断出口），不静默宣称已释放；`abortDomain`/`clear` 同样保留失败记录。
9. **接管锁采用「隔离 → 复核 → 丢弃或还原」（PF-04）。** 陈旧锁与陈旧 takeover 一律先用 `rename` 移到唯一 quarantine 路径（只有一个 mover 能成功）；再读取被移动记录：pid 与 nonce 与观察到的陈旧记录完全一致才删除；若移动的是更新的记录，则用排他硬链接把它还原到原路径；路径已被重新发布时保留 quarantine 副本供检查，绝不销毁未验证记录。**任何情况下都不 `unlink` 未验证归属的文件。**
10. **不可确认即拒绝接管（PF-04）。** 空文件、半写、非法 JSON、无效 pid 一律报告 `locked`，并给出「确认无 Host 进程后手工清理锁与 takeover 文件」的明确说明；只有「记录可解析且 pid 不可达」才允许接管。takeover 标记本身通过临时文件 + fsync + 排他硬链接发布，清理者必须先证明其陈旧，释放时核对 pid 与 nonce。
11. **接管竞争有界且可解释（PF-04）。** 主锁获取最多重试固定次数；接管期间若锁的所有者发生变化，返回 `locked` 让调用方重试打开，而不是继续清理；接管失败不递归增加锁层。

## Alternatives Considered

- **把未知结果写成普通失败并恢复 Owner**：隐藏已发生的副作用，允许重复启动或重复投递；否决。
- **只用一个通用 Uncertain 入口**：无法区分未知的是激活还是投递，审计价值不足；否决。
- **在 resume 与 followup 之间 sleep/轮询等待**：Stop 是同步写入，等待不能证明安全；否决。
- **只在内存中冻结 Uncertain**：重启后丢失，必须持久化；进程内冻结只作为「数据库不可写」的最后兜底；否决作为常规路径。
- **迟到 disposer 静默丢弃或 fire-and-forget 不记诊断**：资源泄漏不可见；否决。
- **按 pid 直接删除陈旧锁/接管文件**：会删除竞争进程的新记录，是 M2 已证伪的竞态；否决。
- **无 takeover 标记的并发清理或递归锁层**：无法保证单清理者，复杂度也更高；否决。

## Consequences

- 域可能停留在 `uncertain` 直到用户/运维核验；M4 不提供自动恢复交互（正式恢复属 M6），但所有业务工具 fail closed 且状态可审计。
- 进程内冻结只在「数据库无法记录」时出现；Host 重启后以持久状态为准，不会静默解冻。
- 崩溃后可能残留 `.quarantined-*` 或 `.takeover` 文件，需要人工确认后清理；这是保守策略的代价，恢复步骤记录在验证报告与状态参考中。
- 新增的领域入口、事务与诊断输出使 Effect/Activation 状态更多，但所有路径共享同一条「不确定即冻结」的论证。
- 测试必须同时断言原生调用次数/请求数与数据库字段：仅有字段断言不足以证明 Stop 竞态，必须验证「投递未发生」「dispose 只执行一次」「接管未删除新记录」。
- M3 验证报告保持历史结论不变；四项修复以 M4 G4-01 的针对性回归作为新证据。

## Related Documents

- [ADR-0009：Handoff 两阶段持久化与 Effect Journal](./ADR-0009-handoff-effect-journal-and-recovery.md)
- [ADR-0012：统一原生 Effect Dispatch 与安全边界](./ADR-0012-unified-native-effect-dispatch.md)
- [ADR-0013：Schema v3 迁移与单写者锁修正](./ADR-0013-schema-v3-and-single-writer-lock.md)
- [M3 验证报告](../reference/m3-verification-report.md)
- [M4 实施计划](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md)

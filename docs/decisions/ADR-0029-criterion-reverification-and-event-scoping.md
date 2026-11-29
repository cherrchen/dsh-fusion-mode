# ADR-0029：Criterion 级复验边界与原生事件作用域（PF-07 / PF-08）

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M6 前置工程修复） |
| Date | 2026-11-29 |
| Scope | 正式验收证据资格、Fusion 证据/检测流的事件作用域 |
| 关联需求 | REQ-012、REQ-013、REQ-015 |
| 关联决策 | DEC-021、DEC-034、DEC-038、DEC-045 |
| 基础 | [ADR-0023](./ADR-0023-criteria-evidence-and-formal-acceptance.md)、[ADR-0015](./ADR-0015-native-tool-evidence-identity-and-completeness.md)、[ADR-0025](./ADR-0025-single-writer-takeover-and-repair-binding.md) |

## Context

M5 的 `assertAcceptanceEvidence` / `assertGlobalEvidence` 用“最近一次失败时间”与证据行的 `updatedAt` 做整体比较：任何一条晚于失败的证据就满足整批复验。这会放过三类错误结论：

1. Criterion A 失败、B 通过；下一次通过只给 B 新证据，A 仍引用失败前证据。
2. 调用发生在失败之前、结果在失败之后才落库（迟到结果）被误当成“新的执行”。
3. 结果先到的证据行没有可观察的调用事件，却按行更新时间被当成新证据。

同时 `service.recordToolEvidenceEvent` 在作用域核验**之前**把 PTC 事件写入 M1 派生缓存：普通（非 Fusion）Session 的工具事件会进入 Fusion 派生状态，污染等价失败/Ping-Pong 计数。

## Decision

1. **复验边界按 Criterion 派生**：从 `acceptances`（唯一权威）取同一 Batch（`kind='batch'`）或同一 UserTask（`kind='global'`）中**最新一次**把该 Criterion 判为 `fail`/`unverified` 的结论时间与 Revision；只要求这些受影响的 Criterion 引用“本条件自身”的合法新证据，未受影响条件可复用旧证据。
2. **新鲜度只认调用发生**：证据必须 `callEventSeq != null`（调用事件被观察过）且行首次写入时间晚于边界；`updatedAt` 不再参与判定。迟到结果、补录与行更新都不能把旧调用变成新执行。
3. **归因**：Batch 复验只接受属于本 Batch 的证据或 Lead 本人在本 UserTask 内的修复工作；同一 UserTask 其他 Batch 的证据是事实参考，不能仅凭共享 UserTask 完成本条件复验。Global 验收沿用 UserTask 归因 + 新鲜度。
4. **非工具型 Criterion** 允许 Lead 的诚实重新核验说明（`evidenceRequired=false`），不强迫伪造工具证据。
5. **事件作用域前置**：`recordToolEvidenceEvent` 先解析可信 Fusion 作用域，非 Fusion Session 的事件直接丢弃；M1 派生缓存只从可信作用域摄入，且仍然是缓存而非权威。
6. **锁合同核对**：ADR-0025 的“已存在 takeover 标记永不自动清理”保持不变；新增跨进程用例证明“主锁不存在 + 遗留 takeover 标记”时正常获取不被阻塞、标记逐字节保留，并且不改变主锁清理路径的 fail-closed 语义。

## Alternatives Considered

- **按批次整体要求新证据**（旧行为）：会掩盖未复验的具体条件。
- **以 `updatedAt` 判断新鲜**：无法区分迟到结果与真实重跑。
- **新增 Criterion 复验表**：与 `acceptances` 重复；派生规则可重建、可审计（`acceptances` 已保存每条件结果与结论时间）。
- **把派生缓存移到独立进程/权威表**：会形成第二套证据权威，违反 M4 不变量。

## Consequences

- 通过结论必须逐条件自证复验；反例（多条件、迟到结果、结果先到、外 Batch 证据、Revision 变更）成为正式 E1 用例。
- Fusion 的检测/证据派生流只含本域 Session；普通 Session 的工具事件不会影响 Fusion 计数。
- `updatedAt` 从验收判定中移除后，未来的排序/展示仍可使用它，但不得再用于“是否重新执行”。

## Related Documents

- [ADR-0023](./ADR-0023-criteria-evidence-and-formal-acceptance.md)
- [ADR-0025](./ADR-0025-single-writer-takeover-and-repair-binding.md)
- [M6 验证报告](../reference/m6-verification-report.md)

# ADR-0028：Sidekick 审批的正式关联记录与可信决议

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M6 实施期决策） |
| Date | 2026-11-29 |
| Scope | 审批关联身份、决议代际校验、原生结算与幂等 |
| 关联需求 | REQ-015、REQ-016 |
| 关联决策 | DEC-047、DEC-045、DEC-042 |
| 基础 | [ADR-0004](./ADR-0004-sidekick-independent-approval.md)、[ADR-0026](./ADR-0026-user-control-seam-and-approval-holding.md) |

## Context

M1 用 `setApprovalPolicy(session, 'ask')` 恢复了 Sidekick 的原生 `ask`，并验证 allow/deny/等待期 Lead 零请求/Stop 取消。但审批只有进程内记录，没有跨代际身份：同一 Native Session 可以有多个 Activation，Call ID 也可能复用，仅凭 `sessionId + callId` 无法判断“用户看到并批准的那个请求”是否仍是当前合法的请求。M6 需要用户决议在真实浏览器中完成，并且在迟到、重复、冲突、错域、旧代际、Stop/Steering/重启竞态下都不产生重复或越权副作用。

## Decision

1. **原生权限链是唯一执行权威**：插件数据库中的 `approvals` 行只承载关联、代际、幂等与审计；`allowed` 记录本身不授权任何工具执行，也不允许绕过 `ApprovalService` 直接放行。
2. **正式关联身份**：`approvalId`（Host 生成）+ `nativeApprovalId`（真实 call 发生身份）+ Source Session + Role + Activation + Batch + UserTask + `epoch` + `operationFingerprint` + 工具名 + 状态时间 + 决议 Command ID。记录在 `approval/request` 被持有时写入（`hold` 桥），并在结算后更新为 `allowed`/`denied`；Stop/Pause/Steering 的撤回事务把 `pending` 置 `cancelled`、`resolving` 置 `uncertain`。
3. **两阶段决议**：`beginApprovalDecision`（短事务）完成命令 Journal、身份/域/角色校验、`pending` 状态、用户看到的 State/Epoch 与当前记录一致、当前域未冻结等检查，把记录置 `resolving`；随后**事务外**调用真正的原生 settle；`finishApprovalDecision` 依据原生结果写 `allowed`/`denied`。绝不把“用户点击”当作工具成功。
4. **拒绝语义**：错域/不存在的 Approval 返回不可结算；已 decided 的重放只返回既有结论；旧 Epoch、非 `pending`、冻结域、非 Sidekick 角色一律拒绝；同 Command ID 不同 Payload 为 `CONFLICT`。
5. **重启**：Host 重启后 `pending`/`resolving` 不再可结算（原生回调已消失）；这些记录由恢复路径标记 `uncertain`/`cancelled`，旧 `allowed` 不重放，用户如需继续由新的原生请求产生新的审批。
6. **策略保护**：Native `ask` 的恢复只用于 Fusion 委派默认产生的 `never`；一旦确认存在用户/管理员的显式限制或恢复失败，必须让合法执行路径看到“审批不可用”，不得仅打印 warning 后假设审批可用（M6 保留既有实现并在报告中标明该细化仍待 M8 安全复核）。

## Alternatives Considered

- **只在内存里保存 held 请求**：无法跨重启审计，也无法区分“哪个代际看到的审批”。
- **以 `sessionId + callId` 作为全局唯一审批身份**：同一 Session 多 Activation 与 Call ID 复用会碰撞。
- **由客户端直接回调原生 waterfall**：无法在结算前完成 Domain 级 CAS 与审计（见 ADR-0026）。
- **审批通过后由 Host 直接执行原操作**：违反原生权限与非代执行原则，否决。

## Consequences

- 审批决议具备可审计的代际身份与幂等键；Stop/Steering 与审批的竞态按冻结语义处理。
- M6 的审批呈现是命令式（`/fusion status|approve|deny`）；原生卡片式聚合与更细的策略来源判定留给 M7/M8。
- `approvalBridge: 'native'` 仍可用，此时不写 `hold` 记录链，行为回归 M1。

## Related Documents

- [ADR-0026](./ADR-0026-user-control-seam-and-approval-holding.md)
- [M6 状态参考](../reference/m6-state-schema.md)

# ADR-0004：Sidekick 独立审批通过恢复原生 `ask` 策略实现

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M1 基线；完整审批产品化留待 M6） |
| Date | 2026-11-28 |
| Deciders | 项目维护者 + M1-A 原生链路实测 |
| Scope | Sidekick 审批归属、策略恢复、客户端决策面、Stop 与迟到审批 |
| 需求基线 | [REQ-016](../requirements/dsh-fusion-preset.md)、[AC-19](../requirements/dsh-fusion-preset-acceptance.md) |
| 架构设计 | [ADD §9](../architecture/dsh-fusion-preset.md) |

## Context

DSH 的委派子会话被上游固定为“审批自动拒绝”：`dsh-subagent` 在创建 in-process 子 Agent 时把 `approvalPolicy: 'never'` 以 `approval/policy {source:'delegation'}` 写进子会话日志。这是有意的安全边界，任何前置策略都无法绕过。

M1 确认的公开扩展点：

- `setApprovalPolicy(session, 'ask')`（`@deepseek-ai/dsh-user-approval` 导出函数）是 durable 直写；“后写入者胜”，因此在 `agent/created`（串行、首个 prompt 组装之前）恢复 `ask` 合法有效，无需上游改动。
- 审批请求的归属载体是 `ApprovalRequest.agent`，原生 Gateway 会把它转发给该 agent 的 owner client 并由原生 `ui-approval` 渲染。
- Client 侧无法新增 Remote endpoint（客户端 Remote 由生成产物提供），因此“host 拦截 + 自绘面板”在 out-of-tree 插件中不可行（见 ADR-0006）。

## Decision

1. Sidekick 使用**原生审批链路 + 原生 UI**：
   - host 在 `agent/created` 中按预留 Session id 识别 Fusion Sidekick，调用 `setApprovalPolicy(session,'ask')`；
   - 审批请求保持原归属（Sidekick Agent/Session），由原生 answerer/Gateway 交给真实客户端允许或拒绝；
   - host 不自动批准、不转交 Lead、不关闭 Sandbox、不绕过策略。
2. M1 的验证以两个层次给出：
   - E2（真实 AgentLoop + 真实 ApprovalService + 真实沙箱子系统）：以“原生 answerer”替身断言归属、allow-once 成功、deny 无副作用、等待期间 Lead 零请求、Stop 取消 pending、`approval/asked|decided` 审计对；
   - E3（真实 Web Host）：确认 Fusion 会话、Sidekick 会话、审批策略恢复路径在真实组合中装配，不出现激活错误。
3. 一个**可选**的 `approvalBridge: 'hold'` 通道已实现（`pendingApprovals` / `decideApproval`），但默认关闭：它的客户端决策面需要 M6 设计，不得伪装成已完成的独立审批 UI。
4. 用户 Stop 通过 abort 原生请求的 signal 取消 pending 审批；迟到决议不得恢复旧操作（E2 已断言）。

## Alternatives Considered

- **自动批准**：违反安全硬门槛，被否决。
- **把审批转到 Lead Session**：违反“归属当前 Sidekick”，被否决。
- **host 拦截并用自绘面板取代原生 UI**：受 out-of-tree 客户端 Remote 限制阻塞；且 M1 不冻结 UI，暂不采用。
- **修改上游去掉 `never` 固定**：不需要（存在合法公开 API），且未获授权，被否决。

## Consequences

- M1 的“用户允许/拒绝”证据来自真实原生审批服务链（E2）与真实 Web Host 装配（E3）；浏览器内点击审批卡片依赖子会话在 M7 的跨会话聚合 UI。
- 遗留风险：原生审批面板当前挂在“发起会话”的视图上，后台 Sidekick 的跨会话聚合是 M6/M7 的前置条件（已写入 M2 前置清单）。

## Related Documents

- [ADR-0006](./ADR-0006-client-extension-surface.md)
- [M1 验证报告](../reference/m1-verification-report.md)
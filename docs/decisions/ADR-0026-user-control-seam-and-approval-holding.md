# ADR-0026：用户控制的真实 Web 接缝（原生 commands 与原生审批持有）

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M6 实施期决策） |
| Date | 2026-11-29 |
| Scope | 客户端 → Host 的可信用户控制通道、Sidekick 审批的呈现与结算路径 |
| 关联需求 | REQ-009、REQ-015、REQ-016 |
| 关联决策 | DEC-041、DEC-042、DEC-045、DEC-047 |
| 基础 | [ADR-0004](./ADR-0004-sidekick-independent-approval.md)、[ADR-0006](./ADR-0006-client-extension-surface.md) |

## Context

M6 必须让真实浏览器中的用户能够停止整个协作域、暂停、纠正，并对 Sidekick 发起的原生审批作出真实决议。M1 已确认 out-of-tree 客户端不能新增 Remote endpoint 或 forwarded 事件（ADR-0006），因此需要一个**已经存在、已经过认证、且入口本身是用户动作**的 Host 通道。

在 DSH `0.2.2-rc.5` 源码（标签 `dsh-v0.2.2-rc.5`）上核实的公开接缝：

1. **原生命令注册表**：`ctx.commands.register({ name, description, input, handler })`；客户端通过既有 `ctx.remote.commands.execute(sessionId, line, attachments)` 调用（`packages/client/ui-commands/src/client/service.ts:423`），Host 侧 `CommandRuntime.execute` 用真实 `Agent` 调用 handler，追加 `command/run`（`source: { kind: 'user' }`）与 `command/done`，**不产生任何模型请求**（`packages/interaction/commands/src/index.ts:332-431`）。
2. **原生审批 waterfall**：`approval/request` 通过唯一 allowlist 转发到浏览器（`packages/api/remotes/src/remote-events.ts:29`）；客户端原生 `ui-approval` 只在“当前打开的会话”渲染卡片，子会话审批因此没有环境提示。
3. **没有审批 Remote 方法**：审批只能由 native waterfall 的应答者结算。

## Decision

1. **控制通道复用原生命令**：插件在 Host 注册 `/fusion` 命令（`status|stop|pause|resume|approve <id>|deny <id>|recover <caseId>`），客户端（或用户直接键入）以 `remote.commands.execute` 提交。命令串是原始字符串，结构化参数以子命令 + 标识编码；不使用未经文档化的 Connection 通用 RPC 前缀路由，不新增 HTTP/RPC 服务。
2. **信任来自 Host 解析的 Agent，而不是客户端给出的字符串**：handler 只接受“`preset=fusion`、无 parent、且已是本域 Lead 绑定”的 Session；`sessionId` 仅用于定位。命令不进入模型上下文，模型无法伪造用户控制事件。
3. **Sidekick 审批采用 Host 持有（`approvalBridge: 'hold'`）**：插件用 `prepend` 拦截 `approval/request`，把原生请求挂起并写入正式关联记录；用户通过 `/fusion status` 发现待审批、`/fusion approve|deny` 决定；Host 校验后在安全边界以 `allowed-once`/`rejected` 结算同一个原生请求。原生权限管线仍是唯一执行权威。
4. **不再注册第二个客户端 `approval/request` 监听器**：waterfall 在首个非 `next()` 监听器处结束，重复注册会竞争而不是观察；M7 若需要原生卡片式体验，应在同时打开子会话或读取 `ctx.uiSession` 待决交互快照的基础上实现（本 ADR 记录该路径，不在 M6 实施）。
5. **降级**：没有 `commands` 服务的组合不注册控制命令，其余行为不变；控制是“插件未提供该能力”，不是半挂载。

## Alternatives Considered

- **新增 Typert Remote namespace**：需要 DSH 仓库形状的生成器与 loader 注册，out-of-tree 不受支持，否决。
- **Connection 通用 RPC 前缀路由**：engine-public 但没有任何 in-tree 特性插件使用，也不是文档化的插件扩展点，否决。
- **客户端直接调用 `PendingApproval.answer()`**：可结算原生 waterfall，但无法在结算前完成 Domain 级 CAS/幂等/审计（决议身份、Epoch、Native Request Identity），且依赖未文档化的跨包类类型；保留为 M7 的可选 UX，不作为 M6 授权路径。
- **模型工具伪装用户批准**：明确禁止。

## Consequences

- 控制与审批在真实浏览器中可用、可审计，且完全落在既有认证与原生权限链路上；不需要上游改动。
- 控制面最小：命令是文本入口，正式按钮/面板属于 M7；M6 的验收以“用户可发现并可操作”为准。
- 审批等待期间客户端原生卡片不再出现（请求被 Host 持有），这是 M6 的显式取舍，由 `/fusion status` 与投影补偿；M7 需在同一可信决议合同上提供更好的呈现。
- `approvalBridge: 'native'` 保留为显式配置，行为与 M1 相同。

## Related Documents

- [M6 实施计划](../plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md)
- [ADD §9 独立审批](../architecture/dsh-fusion-preset.md)
- [ADR-0027](./ADR-0027-control-convergence-and-steering.md)

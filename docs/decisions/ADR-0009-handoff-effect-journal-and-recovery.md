# ADR-0009：Handoff / Effect Journal、幂等发生标识与保守恢复

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M2 基线） |
| Date | 2026-11-28 |
| Deciders | 项目维护者（M2 正式开发授权）+ E2/跨进程实测 |
| Scope | 两阶段 Handoff、Effect 写前日志、幂等键、Stop、重启恢复与 Uncertain |
| 需求基线 | [REQ-007、REQ-009、REQ-015](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §6、§7.2、§7.3](../architecture/dsh-fusion-preset.md) |
| 路线图 | [M2](../roadmap/README.md) |

## Context

M1 冻结了 PTC 两阶段终止的原生机制：工具成功 + `concludeTurn()` + 外层 root `tools/result` 才启动目标 + 单调工具 Guard（ADR-0003）。但 M1 把 Handoff 状态、Owner、Epoch、激活预绑定全部放在内存，并在工具回调内直接标记 committed；外层程序失败时还会启动目标。DEC-044 要求 Completion 与其 Continuation 联合提交；DEC-045 要求崩溃或不确定时暂停并交用户核验，不盲目重放。

## Decision

1. **Handoff 生命周期为 prepared → committed → delivered，另有 rejected / cancelled / uncertain。** 工具回调只在短事务内写 prepared：校验 actor/epoch/owner，写 Handoff、ActivationIntent（含预绑定 Session id）、Batch/UserTask 归属、必要的 Continuation 候选，并把域置为 `handoff-pending`、owner 置空（源执行资格被持久冻结）。目标绝不在此阶段启动。
2. **安全边界提交。** 只有外层 root `tools/result` 到达时才提交：在同一事务写 Handoff committed、Owner 转移、Epoch+1、Batch 状态、Effect Intent 与 Audit。外层失败则在同一事务拒绝 Intent、取消 Activation、恢复 Lead owner、Epoch+1；不调用原生启动、不解除已建立的源 Guard、不产生额外源请求。
3. **Effect 写前日志。** Effect 先以 `intended` 提交，再在独立短事务写成 `sent`，之后才调用原生接口；回执作为新命令写成 `confirmed`，失败写 `failed`。因此恢复时 `intended` 可证明从未发送，可安全失败；`sent` 结果未知，冻结为 `uncertain`，绝不重放。
4. **幂等发生标识。** Operation Key 由「操作类型 + Lead Session + 源 Native Session + rootCallId + 内层 callId（PTC 的 subCallId）」哈希得出；同一原生调用重复投递返回既有结果（同 Key 同 payload），同 Key 不同 payload 以 `CONFLICT` 拒绝。不同域相同 rootCallId 因 Lead/Session 参与哈希而不会串线。Communication 不做语义去重，只消除同一真实调用的重复提交。
5. **Stop。** 受信用户 Stop 先写持久 Stop Latch：`stop_requested=1`、phase=`stopped`、owner=NULL、epoch+1，拒绝 prepared Handoff、取消未启动 Activation、撤销 Continuation、把 open Batch 置 cancelled、把 intended Effect 置 failed、sent Effect 置 uncertain；事务外再取消 Lead Turn、Sidekick 激活与 pending 审批。数据库不可写时仍执行原生取消，但返回 `persisted=false`，不宣称 Stop 已可靠保存。Stop 永久，模型工具无法清除。
6. **保守恢复。** 启动时逐域恢复：干净 `idle/lead-active/paused` 且无未决 Effect → 保留持久视图、不唤醒模型；Stop Latch → `stopped`；`sidekick-active/waiting-approval/interrupting` 或存在 `sent` Effect → `uncertain` 并清空 owner、Epoch+1；prepared Handoff → rejected；committed 但载荷未确认的 delegation → uncertain；未投递的 completion → cancelled 并记录原因（不自动唤醒 Lead）；旧 Sidekick binding 结束、需要存活 Sidekick 的 Batch 取消。`uncertain` 只能由未来用户恢复流程（M6）清除，模型不可自行解除。
7. **区分三个概念。** 原生 Agent 是否存在（`ctx.agents.get` 仅反映本进程）、是否正在运行（原生 status）、是否拥有插件业务执行资格（持久 owner/phase/epoch/binding）。恢复不依据数据库状态字符串伪造运行中的 Agent。

## Alternatives Considered

- **先启动目标再提交状态**：与 M1 实测的竞态相同，违反事务原子性；否决。
- **在工具回调内等待自身 Turn 结束**：会死锁；否决。
- **Effect 失败即自动重试**：无法证明同一次交付，可能重复创建 Agent/消息；否决。
- **按 rootCallId 作为全局幂等键**：跨域冲突且缺少 Session 归属；否决。
- **恢复时自动重启旧 Sidekick**：违反保守恢复与“不自动产生模型请求”；否决。

## Consequences

- M2 的 Completion 交付保留 M1 的主机驱动路径（Sidekick 未发起 completion 时，激活收敛后由主机投递结果），但必须通过持久 owner/epoch 校验与 Effect Journal；M3 将把完整 Handoff 业务规则接入同一事务协议。
- 跨进程实验证明：正常退出后重启恢复干净且不重复创建；在 `sent` 与回执之间 SIGKILL 会冻结 `uncertain`、不重放；Stop 后崩溃重启保持 stopped。
- 无法核验的原生副作用保持 uncertain；M2 不承诺 exactly-once。
- 恢复不验证原生 Session 是否仍存在于 Session 日志；该判断留待 M3/M6（可能需要 `dsh-session-query`），记录为限制。

## Related Documents

- [ADR-0007](./ADR-0007-durable-session-scoped-state.md)
- [ADR-0008](./ADR-0008-storage-migration-and-lifecycle.md)
- [M2 状态参考](../reference/m2-state-schema.md)
- [M2 验证报告](../reference/m2-verification-report.md)

# ADR-0027：Stop、Pause、Steering 的代际撤回与收敛合同

| 属性 | 内容 |
| :--- | :--- |
| Status | **Accepted（M6 实施期决策）；部分语义已被 [ADR-0038](./ADR-0038-native-presentation-and-stop-generation-semantics.md) 取代** |
| Date | 2026-11-29 |
| Scope | 用户控制动作对执行代际的作用、原生取消与实际收敛的诚实区分 |
| 关联需求 | REQ-005、REQ-009、REQ-013、REQ-015 |
| 关联决策 | DEC-016、DEC-017、DEC-041、DEC-042、DEC-045 |

> **2026-12-06 当前权威说明**：本 ADR 的原文与 M6 历史证据保留。ADR-0038 仅取代 Decision 1 中 Stop 终止 UserTask/Batch/Sidekick 逻辑身份的语句，以及 Decision 2 中使整个协作域永久关闭的 Stop Latch 语义。当前 Stop 永久撤回执行代际，保留业务身份与历史；只有用户显式新输入经 Host 验证并由 Lead 选择 Continue A / New B 后才建立新代际。代际撤回、停止优先、真实收敛、未知结果、幂等、恢复不重放与迟到回执隔离要求继续有效。

## Context

M2 的 Stop 只写不可恢复的 Latch 并冻结 owner/epoch；M3 的取消是进程内 best effort。M6 需要：
- 整体 Stop（作用于整个协作域，不只是 Lead 或当前 Sidekick）；
- 可恢复的 Pause（不放弃任务、Batch 与 Sidekick 逻辑身份）；
- 用户中途纠正（Steering）不等旧 Batch 完成；
- 不把“已发起原生取消”谎报成“所有操作都已结束”。

同时 rc.5 没有 turn 级 pause/resume（只有 goal 的 pause/resume），所以 Pause 必须是插件域状态。

## Decision

1. **一个代际撤回函数服务三种动作**（`withdrawGenerationTx`）：拒绝未提交 Handoff、取消 prepared/starting Activation、把 started Activation 标记 `uncertain`、把 `intended` Effect 记为 failed、把 `sent` Effect 记为 uncertain；Stop 额外终止 UserTask/Batch/Sidekick 逻辑身份并撤销 Continuation，Pause/Steering 只把开放 Batch 置为 `interrupted`、把 Sidekick 绑定置为 `retained`，保留可恢复身份。
2. **Stop 与 Pause 共用结构性撤回，语义分开**：`stopRequested` 是不可自动解除的永久 Latch；`pauseRequested` 是可逆 Latch，恢复只能来自可信用户控制（`/fusion resume`）。Stop 之后 Pause/Resume/Recovery 一律拒绝。
3. **Steering 属于同一 UserTask**：用户消息在 `sidekick-active`/`waiting-approval`/`handoff-pending` 相位被识别为纠正，写 Steering 记录（单调 ordinal），递增 epoch，相位进入 `interrupting`、owner 交给 Lead，并撤回旧代际。它不打开新 UserTask、不新建 Sidekick、不改变 Batch ID。
4. **收敛是独立维度**：`CollaborationRecord.convergence` ∈ `idle | cancel-requested | settled | uncertain`。控制动作只把相位写为 `stopped`/`paused`/`interrupting` 并置 `cancel-requested`；Native 取消发出后，Host 以真实 Activation 结束事件计数，全部结束才 `settled`；无法确认时 `uncertain` 并冻结，绝不宣称已结束。不使用固定 sleep 证明安全。
5. **收敛期间的执行资格**：`interrupting` 相位下 Lead 可以执行业务工具（它是唯一 owner），但 **不** 接受新的 Handoff（`INVALID_STATE`），避免在旧代际未收敛时产生冲突业务执行权。
6. **幂等**：Stop/Pause/Resume/approval decision/recovery confirmation 都以 Host 生成的 `Control Command` 身份写入 `control_commands`；同身份同 Payload 幂等，同身份不同 Payload 为 `CONFLICT`；Stop 不需要 StateVersion 精确匹配（必须永远优先），审批与恢复确认需要精确 CAS。

## Alternatives Considered

- **把 Stop 写成 `stopping` 相位再等原生结束**：与既有测试和“Stop 立即冻结”语义冲突；选择保留 `stopped` 相位 + 独立 convergence 维度（提示明确允许）。
- **Pause 复用 Stop 的终态**：会让任务与 Batch 不可恢复，违反“Pause 是可恢复冻结”。
- **Steering 直接用 `session.prompt(mode:'steer')` 交给原生**：原生 steering 只是同一 Turn 的消息插入，不会撤回旧代际、不会取消 Sidekick，也不满足“旧操作不再产生新副作用”。
- **等待 `whenIdle()` 证明收敛**：在工具回调内等待自身 idle 会死锁；只用真实结束事件计数。

## Consequences

- 用户控制立即生效且可审计；停止与暂停在数据上可区分；未收敛事实如实暴露（`uncertain`）。
- `convergence` 的 `settled` 依赖 Activation 结束事件：一个从未真正启动的 Activation 可能长期停留在 `cancel-requested`，这是有意的诚实状态，由投影与 `/fusion status` 暴露。
- M7 的正式 UI 可直接消费该维度展示“已停止/仍在收敛/结果未知”，不需要新的业务状态机。

## Related Documents

- [ADR-0038 — Native Presentation and Stop Execution-generation Semantics](./ADR-0038-native-presentation-and-stop-generation-semantics.md)（部分取代本 ADR 的两处旧 Stop 语义）
- [ADR-0026](./ADR-0026-user-control-seam-and-approval-holding.md)
- [M6 状态参考](../reference/m6-state-schema.md)
- [ADD §7.3](../architecture/dsh-fusion-preset.md)

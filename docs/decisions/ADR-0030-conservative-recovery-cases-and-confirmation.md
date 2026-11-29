# ADR-0030：保守恢复的 Case 化与用户确认接线

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M6 实施期决策） |
| Date | 2026-11-29 |
| Scope | 启动恢复后的不确定域、用户核验入口与确认语义 |
| 关联需求 | REQ-013、REQ-015 |
| 关联决策 | DEC-045、DEC-042 |
| 基础 | [ADR-0009](./ADR-0009-handoff-effect-journal-and-recovery.md)、[ADR-0027](./ADR-0027-control-convergence-and-steering.md) |

## Context

M2 的恢复只把不确定域冻结（`uncertain`）并要求人工清理；M6 需要把“冻结”变成用户可核验、可确认的正式闭环：恢复后必须能看到当前域状态、Stop Latch、未决 Effect、不可确认的副作用与可用恢复动作，并由**可信用户控制**确认。rc.5 没有可在 out-of-tree 使用的“重放原生会话”能力：`ctx.sessionQuery` 在 base profile 可用（可做存在性/历史查询），但把旧原生工具调用重新执行是禁止的。

## Decision

1. **恢复只核验持久化事实与原生状态，不重放**：`recovery.ts` 保持既有策略（sent-without-receipt → uncertain、未提交 Handoff 拒绝、open Batch 取消等），并补上 `convergence` 维度：uncertain 域显式 `uncertain`，已请求取消且成功收敛的域置 `settled`，绝不把重启当作副作用消失。
2. **Case 化**：Service 在恢复后为每个 `nextPhase='uncertain'` 的域写一个 `recovery_cases` 行（客观摘要含 previous/next phase、actions、以及“原生历史未自动回放，请先核验工作区与 Session 历史”的说明），状态 `awaiting-user`；投影与 `/fusion status` 显示 `recoveryPending`。
3. **用户确认是可信控制**：`/fusion recover <caseId> [note]` 经命令通道进入；要求精确 `expectedStateVersion`、域内 Case、域未 Stop；确认把 Case 置 `confirmed` 并建立新的合法 Lead 代际（epoch+1、phase 回 `lead-active`/idle）。
4. **确认的边界**：不把未知 Effect 改写为 confirmed、不删除旧记录、不重放旧 Activation/Approval/Effect、不自动新建 Sidekick、不解除 Stop Latch；确认后由 Lead 自行检查工作区并决定继续、同批修订或废弃替代。
5. **原生 Session 存在性**：M6 记录 `ctx.sessionQuery` 在 rc.5 base profile 可注入的结论，但未接线到恢复路径（需要 async 初始化与每次恢复的查询预算）；在此之前，Case 摘要明确标注“未自动回放原生历史”，由用户核验。

## Alternatives Considered

- **恢复时自动查询并自动恢复**：会把“无法确认”误当成“已确认”，违反 DEC-045。
- **用模型工具做恢复确认**：模型不能代表用户核验未知副作用。
- **删除不确定 Effect**：破坏审计与“已发送但结果未知”的事实。

## Consequences

- 恢复从“人工清库”变成“用户在真实 UI 中确认 Case”；未知副作用保持未知。
- 仍存在原生产物无法证明的边界（外部进程副作用、剪枝后的历史）：如实保留 `uncertain` 与 Case 说明，属平台限制。
- M7 的恢复面板可直接消费 `RecoveryCaseRecord` 与 `controlView.recoveryPending`。

## Related Documents

- [ADR-0009](./ADR-0009-handoff-effect-journal-and-recovery.md)
- [M6 状态参考](../reference/m6-state-schema.md)
- [M6 验证报告](../reference/m6-verification-report.md)

# ADR-0011：正式 Handoff 类型与原生同批恢复

| 属性 | 内容 |
| :--- | :--- |
| 编号 | ADR-0011 |
| 状态 | Accepted（M3） |
| 日期 | 2026-11-28 |
| 关联 | ADR-0003、ADR-0009、ADR-0010、AC-05、AC-08、AC-13 |

## Context（背景）

M1/M2 只实现 `delegate` 与 `complete` 两条最小交接路径，并把 Activation 结算等同于 Sidekick 生命周期结束。M3 需要五类模型自主交接：Lead 的 `delegate`、`return_to_batch`、`rework`，以及 Sidekick 的 `escalate`、`complete`；升级与返工必须恢复原 Sidekick。

原生 DSH 提供两种恢复手段：`ctx.subagents.startActivation`（新建子 Session）与 `ctx.agents.resume({ resumeSessionId })`（加载既有 Session）。rc.5 工作区未装配 `ctx.sessionQuery` 的具体实现，因此 `subagents.sendMessage` 的冷恢复路径不可用；公开的 Agent resume 接缝可以在同一 Native Session 上恢复 Agent。

## Decision（决策）

1. **五类模型自主 Handoff 共用同一状态机**：prepared → committed → delivered，Effect 仍为 intended → sent → confirmed/failed/uncertain。不为新类型复制状态机。
2. **角色矩阵是硬约束**：Lead 仅 `delegate`/`return_to_batch`/`rework`；Sidekick 仅 `escalate`/`complete`。`interrupt`/`forced` 保留为受信控制路径，模型工具不暴露。
3. **新 Batch 恒新建 Sidekick**：`delegate` 只创建新预留 Native Session；`continue` 只影响新 Session 的初始化材料（合法 Continuation Ref），不属于同批恢复。
4. **同批恢复使用同一 Native Session**：`return_to_batch`/`rework` 在既有 Batch 上创建新 ActivationIntent（strategy=resume），经安全边界提交后通过 `ctx.agents.resume({ resumeSessionId })` 恢复原 Session，再以 `followup` 投递 Lead 决策消息（message source 为 `fusion-decision`）。
5. **角色提示词单一权威**：Lead/Sidekick 协议只存在于 `roles.ts` 与预设组合，不散落多处。
6. **Completion 后保留、终态后终止**：`complete` 把 Batch 置为 awaiting-review、Binding 置为 retained；accepted/abandoned/cancelled 把 Binding 置为 ended 且永不可恢复。
7. **无合法 Handoff 的结束不伪造成功**：记录 `activation.ended-without-handoff`、Batch 转 awaiting-decision、Owner 交还 Lead，但不投递报告、不唤醒源模型；自动兜底留给 M6。
8. **跨进程单写者限制如实记录**：同一 Session 不能被两个 Host 同时驱动；页面刷新只重建客户端投影，不恢复或唤醒 Agent。

## Alternatives（备选方案）

- **每次恢复新建子 Session 并复制摘要**：违反身份与原生上下文保留要求，被否决。
- **使用 `subagents.sendMessage` 冷恢复**：需要 `ctx.sessionQuery` 具体实现，rc.5 工作区不提供；记录为后续可替换路径。
- **把 escalate 当作 complete 的变体**：会错误推进 Batch 状态并丢失“等待 Lead 决策”语义，被否决。

## Consequences（影响）

- 恢复要求 Session persistence 可写且 Session 未被其他进程占用；失败以明确错误结束 Activation，不静默降级。
- 同一 Batch 内路由与推理强度沿用 Binding 的路由快照，不在运行中切换。
- M4 可在 continue 上扩展完整 Continuation 版本解析与回退；M6 可在同批恢复上叠加运行时兜底。

# ADR-0031：事件驱动的 Runtime 兜底（分类、等价失败与防震荡）

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M6 实施期决策） |
| Date | 2026-11-29 |
| Scope | Runtime 的故障分类、等价失败提醒、Forced Handoff 与 Ping-Pong 防护 |
| 关联需求 | REQ-013 |
| 关联决策 | DEC-010、DEC-023、DEC-034、DEC-038、DEC-045、DEC-046 |
| 基础 | [ADR-0009](./ADR-0009-handoff-effect-journal-and-recovery.md)、[ADR-0027](./ADR-0027-control-convergence-and-steering.md) |

## Context

M3/M5 的 `recordAbnormalEnd` 只记录“Sidekick 无合法 Handoff 结束”，既不通知 Lead，也没有客观的故障分流；M6 需要在不引入第三个 Agent、不产生额外模型请求的前提下，基于真实事件识别可解释的异常、保守提醒、必要时客观 Forced Handoff，并防止同一阻塞无限 Ping-Pong。阈值校准（OQ-025）明确属于 M9。

## Decision

1. **事件驱动、非模型自报**：检测只消费可信 Fusion 作用域的客观事件（原生工具结果、Activation 结束、Handoff 历史）；不读取或依赖模型“我卡住了”的文本。
2. **分类优先于兜底**：`classifyFault` 先判定用户控制（Stop/Pause/Steering）与审批等待，再区分限流、网络、预算、Compaction 与无解释的 `abnormal-end`。只有 `abnormal-end` 会触发 Forced Handoff；资源故障只记录 observation（原生重试/等待），报告为“资源故障”而不是“认知停滞”。
3. **等价失败判定保守**：指纹 = 工具名 + 规范化参数 + 稳定错误签名（首行、数字/长 hex/绝对路径归一）+ Batch + Activation；只在同 scope 的**连续**相同失败达到阈值时提醒，每个 scope 每个指纹只提醒一次；窗口与 scope 数量有界。相同工具不同参数、不同假设的探索不会合并。
4. **提醒不创建请求**：提醒作为 scoped `systemPrompt` section 的 provider 注入，仅在**下一次正常请求**求值时返回一次并清空；不改固定前缀、不重复注入、不额外调用模型。
5. **Forced Handoff 只给客观事实**：在异常结束事务内写 `kind='forced'` Handoff、交付 Effect 与 `runtime_interventions` 记录；交付文本只含触发类型、原生结束原因、错误签名、Batch/Activation 身份与证据检索入口。不附全量历史、不唤醒源 Sidekick、不自动产生 Continuation、不标记 Completion/验收成功。
6. **防震荡**：escalate→return 针对同一阻塞指纹计为一次 cycle；达到阈值提醒 Lead，继续恶化则以显式 Pause 暂停域并记录 `suspend`。为重新触发检测而新建 Agent 一律禁止。
7. **用户控制优先**：Runtime 的任何提醒/交接/暂停都经既有 Epoch/Owner/Stop/Effect 合同；Stop 到达后取消待执行干预、禁止 Forced Handoff 与自动唤醒，迟到事件只记录客观历史。
8. **状态隔离与幂等**：检测状态按域 + Batch + Activation 隔离并有界；重复/迟到事件不重复计数；重启不重放旧干预；关键决策写 `runtime_interventions` 审计。

## Alternatives Considered

- **周期性模型探测 / 第三个 Reviewer Agent**：违反“不引入第三个 Agent、不周期性调用模型”。
- **由模型自报停滞并直接升级**：不可信、可被生成文本伪造。
- **固定阈值直接生产**：未经真实轨迹校准（OQ-025/M9），因此阈值是配置项且默认保守。
- **Forced Handoff 附摘要**：违反 DEC-034/BR-030；摘要会引入额外模型请求与失真。

## Consequences

- 异常结束从“静默冻结”变为“客观通知 + 明确决策入口”，且不产生额外模型请求。
- 真实模型的误报/漏报率与阈值仍需 M9 校准；M6 的 scripted 证据只证明机制与分类边界。
- 若 `systemPrompt` provider 不可用（组合未挂载），提醒降级为只记录 observation，不创建替代请求。

## Related Documents

- [ADR-0027](./ADR-0027-control-convergence-and-steering.md)
- [M6 验证报告](../reference/m6-verification-report.md)
- [M6 证据索引](../reference/m6-evidence-index.md)

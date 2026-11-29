# M6 状态与控制参考（Schema v6）

> 本文记录 M6 引入的用户控制、审批决议、Steering、恢复与 Runtime 干预的持久化合同。它是这些表的唯一技术参考；决策理由见 [ADR-0026](../decisions/ADR-0026-user-control-seam-and-approval-holding.md)～[ADR-0029](../decisions/ADR-0029-criterion-reverification-and-event-scoping.md)。
>
> **实现状态（2026-11-29）**：Schema v6、控制命令与审批决议、Stop/Pause/Steering 代际撤回、Recovery Case/确认与 Runtime 干预记录已实现；同 Batch 修订/废弃替代、等价失败 Detector、Forced Handoff 与启动恢复已接线并经 E1/E2/E3 验证；真实模型阈值校准仍属 M9/OQ-025。

## 1. Schema 版本

`FUSION_SCHEMA_VERSION = 6`。v1～v5 迁移历史不变；v6 单调追加：

| 变更 | 内容 |
| :--- | :--- |
| `collaborations` +4 列 | `pause_requested`、`pause_reason`、`convergence`（默认 `idle`）、`convergence_reason` |
| `approvals` +7 列 | `activation_id`、`tool_name`、`call_id`、`native_turn`、`state_updated_at`、`decision_command_id`、`decided_at`；并加 `(lead_session_id, state, created_at)` 索引 |
| 新表 `control_commands` | 用户控制命令 Journal（幂等键 `(lead_session_id, command_id)`） |
| 新表 `steering_records` | 用户纠正记录，`(lead_session_id, user_task_id, ordinal)` 唯一 |
| 新表 `recovery_cases` | 保守恢复 Case 与用户确认事实 |
| 新表 `runtime_interventions` | Runtime 客观观察/干预记录 |

所有表以 `lead_session_id` 为作用域首列；未知更高版本、迁移失败与损坏一律 fail closed（沿用 M2）。

## 2. 控制命令（`control_commands`）

| 列 | 含义 |
| :--- | :--- |
| `command_id` | Host 生成的命令身份（原生 `CommandId` + 动作后缀），域内幂等键 |
| `kind` | `stop` / `pause` / `resume` / `recover` / `approval-decision` |
| `payload_hash` | 完整请求 Payload 的哈希；同 ID 不同哈希 = `CONFLICT` |
| `state` | `accepted` / `rejected` / `conflict` / `not-authorized` / `stale` |
| `reason_code` / `message` | 结构化拒绝原因与人类可读说明 |

写入时机：**校验通过之后、业务写入之前**。被拒绝的命令不写 Journal（重放仍会重新校验），从而不会把拒绝伪装成已接受。

## 3. 收敛维度

`CollaborationRecord.convergence`：

| 值 | 含义 |
| :--- | :--- |
| `idle` | 没有进行中的控制动作 |
| `cancel-requested` | Latch 已持久化、原生取消已发起，但并非所有激活已确认结束 |
| `settled` | 所有受影响的激活已报告结束（或本来就没有活动激活） |
| `uncertain` | 无法确认原生结果；域冻结，等待用户核验 |

相位与控制动作的关系：Stop → `phase='stopped'`；Pause → `phase='paused'`；Steering → `phase='interrupting'` 并在收敛后回到 `lead-active`。`stopRequested` 永不复位；`pauseRequested` 只能由 `resume` 复位。

## 4. 审批（`approvals`）

关联身份 = `approval_id`（Host）+ `native_approval_id`（真实 call 发生身份）+ `source_session_id` + `role` + `activation_id` + `batch_id` + `user_task_id` + `epoch` + `operation_fingerprint` + `tool_name` + `call_id`。

状态机：`pending → resolving → allowed | denied`，以及 `pending|resolving → cancelled | expired | uncertain`。

- `hold` 桥接命中 `approval/request` 时写 `pending`；
- 用户决议通过 `/fusion approve|deny` 进入 `resolving`（经过身份/Epoch/状态/CAS 校验并记录 `decision_command_id`）；
- 原生 settle 完成后写 `allowed`/`denied` 并记录 `decided_at`；
- Stop/Pause/Steering 的撤回事务把 `pending` 置 `cancelled`、`resolving` 置 `uncertain`；
- 数据库状态**不是授权令牌**：执行仍由原生 ApprovalService/Sandbox 决定。

## 5. Steering（`steering_records`）

同一 UserTask 内的用户纠正，`ordinal` 单调；记录 `text_hash`、有界原文、`epoch`（被撤回的代际）与状态（`recorded`/`converging`/`converged`/`superseded`）。Steering 不创建 UserTask、不新建 Sidekick、不改变 Batch ID。

## 6. 恢复（`recovery_cases`）

字段：`case_id`、`state_version`（打开时的聚合版本）、`phase`/`convergence`、`reason_code`、`summary_json`（有界客观事实）、状态（`open|awaiting-user|confirmed|withdrawn|superseded`）、确认 Command ID 与说明。

用户确认要求精确 `expectedStateVersion`；过期版本、已 Stop 域、非本域 Case 均拒绝。确认不会把未知 Effect 改写成 confirmed，也不重放旧操作。

## 7. Runtime 干预（`runtime_interventions`）

`fault` ∈ `normal|user-control|awaiting-approval|network|rate-limit|budget|compaction|abnormal-end|equivalent-failure|handoff-oscillation|unknown-effect`；`scope_key` 绑定 Batch/Activation 代际；`trigger_json` 只保存客观事实；`action` ∈ `observe|nudge|forced-handoff|suspend`。

Detector、一次性 Nudge、Forced Handoff 与 Ping-Pong 防护已按事件驱动接线；阈值是保守配置，真实模型误报率与校准仍属 M9/OQ-025。

## 8. 验收复验边界（PF-07）

不新增表：复验边界从 `acceptances` 派生——同一 Batch（或同一 UserTask 的 Global）中，把某 Criterion 判为 `fail`/`unverified` 的最新结论时间。要求通过时该 Criterion 引用 `callEventSeq` 存在且首次观察时间晚于边界、并归属于本 Batch 或 Lead 自身修复工作的证据。`updated_at` 不参与新鲜度判定。

## 9. 历史兼容与迁移

- v1～v5 历史行原样保留；v6 只追加列/表与索引，不重写业务语义。
- 旧 `approval` 行 `tool_name` 为 `''`、`state_updated_at` 回退为 `created_at`，不会被误判为已结算。
- 迁移在单事务内完成，失败回滚并保持旧版本；未知更高版本拒绝写入。

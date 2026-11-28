# ADR-0010：Native Session 与多 Activation 生命周期解耦

| 属性 | 内容 |
| :--- | :--- |
| 编号 | ADR-0010 |
| 状态 | Accepted（M3） |
| 日期 | 2026-11-28 |
| 关联 | ADR-0007、ADR-0009、DEC-031、DEC-034、DEC-041 |

## Context（背景）

M1/M2 的激活路径是“一次委派 = 一个 Activation = 一个 Sidekick Native Session”。`activation_intents.native_session_id` 的全局唯一索引把这一假设固化进 Schema。

M3 要求同一 Batch 内的升级（escalate/return）、返工（rework）与修订都恢复**原 Sidekick Native Session**，也就是同一 Session 必须能拥有多个先后有效的 Activation。原有唯一约束会直接拒绝第二次激活；而删除唯一索引后若不补充新的领域约束，又可能同时存在两个有效执行资格。

## Decision（决策）

1. **一个 Native Session 永久归属一个协作域**：`role_bindings.native_session_id` 保持全局唯一。
2. **一个 Batch 恒绑定一个 Sidekick Native Session**：`batches.sidekick_session_id` 唯一；Batch 与 Sidekick 逻辑身份一对一。
3. **同一 Native Session 可拥有多个 ActivationIntent**：每次激活有独立 `activation_id`、Handoff、Epoch、路由快照与原生 Effect。
4. **同时最多一个有效 Activation**：Schema v3 以部分唯一索引 `activation_intents(native_session_id) WHERE state IN ('prepared','starting','started')` 表达；历史 `delivered/failed/cancelled/uncertain` 不受限。
5. **当前 Activation 查询确定性**：先按有效状态优先级（starting > prepared > started），再按创建时间与 id 倒序取一条；绝不返回任意历史行。
6. **RoleBinding.activationId 表示“当前有效 Activation”**，历史通过 Activation 表按 Session 查询；二者职责分离。
7. **逻辑生命周期 ≠ 原生历史**：Activation 结束、Batch 待验收、Sidekick 暂时不活动都不删除原生 Session 历史；只有 accepted/abandoned/cancelled 才把 RoleBinding 置为 ended。

## Alternatives（备选方案）

- **保留全局唯一 + 每次恢复新建 Session**：违反“同批恢复原 Sidekick”的硬性产品合同，被否决。
- **完全删除唯一约束**：会允许两个有效激活并存，破坏“同域单 Owner”，被否决。
- **用应用层检查替代数据库约束**：并发与崩溃窗口内不可证，被否决。

## Consequences（影响）

- 需要单调 Schema 迁移 v2→v3；不得修改已应用的 v1/v2 历史。
- 所有“按 Session 找 Activation”的读取都必须显式选择当前或历史语义。
- 恢复策略保持保守：重启后不自动继续旧工作；历史 Activation 的迟到回执只补审计，不恢复执行资格。
- M4/M6 的 Continuation 版本与运行时兜底可在此模型上继续扩展，无需再次改动激活唯一性。

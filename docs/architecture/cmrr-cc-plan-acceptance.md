# CMRR CC-02/04：任务内容、验收与证据资格

状态：设计检查点；执行证据见[实施计划](../plans/completed/2026-12-02-cmrr-contract-closure.md)。问题判定以 [Finding Ledger](../reference/cmrr-finding-ledger.md) 为准。

## 现有合同与反例

[ADR-0020](../decisions/ADR-0020-global-plan-criteria-and-revision.md) 冻结已验收内容、要求 DAG，但不规定执行调度。[ADR-0021](../decisions/ADR-0021-batch-definition-and-delegation-snapshot.md) 区分定义和委派；[ADR-0022](../decisions/ADR-0022-task-progress-and-local-planning-authority.md) 将进度限定为被动声明；[ADR-0023](../decisions/ADR-0023-criteria-evidence-and-formal-acceptance.md) 与 [ADR-0024](../decisions/ADR-0024-lead-self-fix-rework-and-global-acceptance.md) 要求真实、有资格的证据及独立全局验收。这些约束不变。

Astra 在固定 v10/v11 样本上观察到：同 ID 的多个 pending Call 被 FIFO 错配，旧批次对内容 A 的通过赋予当前 B 新的全局通过资格，混合依赖等待形成事务循环，Lead 自身验收仅引用 Sidekick 工作也能通过，v10 重放把当前 revision 当成原结果。R02-C 另覆盖实质修订的 Lead 工作：旧 `implemented` 不能证明新内容已实施。

## 状态与事务

- Task ID 指定身份；行 `revision` 记录状态变化；`content_revision` 指定产生当前语义的 Plan revision。标题、描述、分工、依赖和标准共同决定语义。实质修改产生新世代（包括 A→B→A）；其他任务、排序或计划元数据变化不推进此世代。
- 已实施声明需要**现行世代**且来自正确原生 Session。Lead 无批次；Sidekick 归其冻结合约的真实 Batch/Session。历史进度不改写。
- 委派、同批续接/返工、进度和批次通过共用冻结合约。当前内容必须精确匹配快照，已知内容世代必须不晚于冻结时的 Plan revision。历史世代为空时，必须由不可变的 Batch Revision 及从冻结到当前的每个不可变 Plan Revision 证明任务内容连续。Sidekick 第一次在合格的旧批次提交 Progress 时，将可连续证明该内容的最早修订写入当前任务与新 Progress。无关任务、排序或计划元数据变化不会使合法工作失去资格。冻结以后发生 A→B→A、历史缺口或快照无法证明时，旧批次失去资格。尚未委派的批次可以按当前 Plan 重新冻结，失去资格的 retained 批次可以走既有放弃流程。
- `collab_task_accept` 由 Lead 在持有执行权时独立提交。通过才改变已实施任务的当前状态；失败保留审计与后续复验出口。全局工具的组合入口复用同一事务逻辑，不承担混合计划的依赖解锁职责。批次与全局通过仍是分开的事务。
- 资格由当前任务内容、可信 Lead 判定、原始判定的 Criteria、证据资格和当前依赖共同决定。批次通过还须证明精确冻结合约。跨任务依赖递归使用相同资格；同批可原子验收，但依赖自身也必须有有效内容及实施证明。Projection、全局验收和交付不直接把历史行的 `accepted` 当作事实。
- 不改变已验收任务冻结的设计：确有合格通过的任务需要用新任务替代；没有可证资格的旧 `accepted` 可以显式重开验证。真实审计仍以历史行与不可变快照为准。
- Native Call→Result 的唯一证明来自同一原生 Turn 内真实事件和完整的调用身份。证明写入 SQLite；旧行无此证明，不因 `originKnown` 而获准用于新的验收。证据还记录 Call 时可观测的 Plan revision；Lead 自身的标准不能接受早于该内容世代的 Call。所有权与时间信息以原 Call 为准，不以后到的 Result 改写。显式引用将原生 Lead 工作关联到这次任务/标准；Runtime 不宣称能从命令文字推导业务正确性。
- 没有证据资格的新验收可被拒绝，但不删除旧记录。旧批次历史可由不可变 Batch/Plan 快照、可验证标准、证据和当前依赖组成正向证明；证据不能重建的旧行仅供审计。没有记载或无法可靠重建的 Progress 原结果返回 `revision: null` 与 `historical-unprovable`，不执行副作用。
- 验收重放从原结论导出回执。较晚的全局通过不会把之前失败的回执从 `active` 改为 `accepted`。
- Global Acceptance 和 `collab_task_complete` 分别写入全局通过和正式交付。历史全局通过若失去现行任务资格，交付被拒，原通过和原 Plan 保持冻结。下一条明确要求重新核验的真实用户输入通过既有入口创建独立 UserTask。旧任务保留原接受状态和验收审计，没有新的 `user-task.completed`。永久 Stop 仍拒绝新任务。

## 组合矩阵

| 场景 | 入口 | 结果 |
| --- | --- | --- |
| Lead 工作，Sidekick 批次仍未关闭，Lead 自身依赖已满足 | 独立 Task 验收 | 不等待 Batch 关闭，不改变 owner 或唤醒其他 Session |
| Lead→Lead、Lead→Sidekick、Sidekick→Lead、Sidekick→Sidekick | Task / Batch 验收 | 前置任务先合格通过；同批次可在同一事务一起通过 |
| 菱形、独立并列、多个 Batch | Plan / Acceptance | 存在合法拓扑次序；真实循环在 Plan 写入时拒绝 |
| 实质改写、分工/依赖/标准变化、内容回退 | Progress / Acceptance | 新世代需要新实施；旧 Call 不证明新内容 |
| 不相关修订 | Acceptance | 不影响以前真实与当前内容一致的证明 |
| 历史 `accepted`，内容或证据不符 | 依赖 / Projection / Global / Delivery | 保留历史，拒绝将其作为新验收或交付资格。仍打开的 Plan 可按既有路径重验。已有全局通过并冻结的 Plan 保留历史，用户可在同一 Lead Session 明确发起新的核验任务 |
| 历史 `accepted`，全部必要事实可复核 | 同上 | 保留资格，不重复实施 |
| ambiguous / result-first / result replay | Evidence / Acceptance | 保留真实结果；不猜测配对，不给新验收资格，不重复结算 |
| 同 key 不同 payload；历史 key 无原 revision | Progress | 分别冲突、返回历史结果缺失；不读当前头作替代 |

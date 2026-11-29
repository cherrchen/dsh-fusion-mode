# M5 Global Plan、批次工作流与整体验收实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-29-M5 |
| 状态 | 已完成（2026-11-29，G5 = PASS WITH LIMITATIONS） |
| 里程碑 | [M5](../../roadmap/README.md) |
| 关联需求 | REQ-002、REQ-003、REQ-004、REQ-005、REQ-007、REQ-010、REQ-011、REQ-012、REQ-015、REQ-018 |
| 关联决策 | DEC-003、DEC-005、DEC-006、DEC-007、DEC-008、DEC-009、DEC-021、DEC-022、DEC-031、DEC-033、DEC-036、DEC-039、DEC-042、DEC-045 |
| 参考 HEAD | `6702d85347c0487302a2777d0e815d57071026fd`（M4 完成提交；工作树干净） |
| M4 工程提交 | `3caba52f88d72d2a02ab06a5225174c77f9e8504` |
| DSH 基线 | 最低 `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5`；项目版本 `v0.0.0` |
| 前序 | G1～G4 均 PASS WITH LIMITATIONS |
| 验证报告 | [m5-verification-report.md](../../reference/m5-verification-report.md) |

## 1. 目标与范围

在 M3 的原生双 Agent 主链与 M4 的通信池/原始证据/续接组装之上，建立插件自有的正式 **Global Plan → Batch → Task → Acceptance** 工作流：

- Lead 创建与修订 Global Plan（目标、约束、结构化 Task、依赖、版本化 Criteria）。
- Batch 明确定义并固化不可变委派快照；委派引用已定义 Batch，不再由 Handoff 自动生成业务 Batch。
- Sidekick 通过 `collab_task_progress` 维护 Task 进度并自主局部规划，进度更新不唤醒 Lead。
- Lead 基于真实原始工具证据做正式批次验收；失败结论可持久化；Lead 自修复或同 Batch 返工后复验。
- 全局整体验收独立于局部批次通过，最终交付由 Lead 输出。
- 简单任务仍可直接由 Lead 完成，不需要复杂 Plan；永久不提供用户编辑 Plan 入口。

同时完成维护者授权的两项前置工程修复：

- **PF-05**：关闭陈旧 takeover 自动清理的剩余竞争窗口（保守单写者接管合同）。
- **PF-06**：Repair Supplement 的正式业务基准关联与基于真实原生调用发生身份 + 完整 Payload 的幂等。

## 2. 进入条件与基线

- **进入条件**：G3、G4 通过；M4 Schema v4、Evidence Index、Continuation 与 Activation Context Snapshot 可复用。
- **基线**：M4 报告记录 `pnpm test` 28 文件 206 passed / 1 skipped；`e2e:m2` 19/19；`e2e:m3` 52/52；`e2e:m3:headless` 33/33；`e2e:m3:lock` 12/12；`e2e:m4` 52/52；`e2e:m4:headless` 118/118。本次开始前在本工作树重跑基线并记录到 `evidence/m5/baseline/`。
- **权威顺序**：维护者本次授权 > 仓库 AGENTS.md > 已接受 ADR/验收合同 > ADD > 本计划。

## 3. 当前状态调查（E0）

| 编号 | 位置 | 现状 | M5 处置 |
| :--- | :--- | :--- | :--- |
| E0-1 | `contracts/domain.ts` | `GlobalPlanRecord.criteria`、`PlanTaskRecord.criteria`、`BatchRecord.criteria`、`AcceptanceRecord.criteria` 均为 `readonly unknown[]` 占位 | 正式 `CriterionRecord` / `CriterionResultRecord` 类型 + 纯规则校验 |
| E0-2 | `coordinator.ts` `prepareDelegateTx` | 委派时自动生成 `planRevision: 0 / criteria: [] / taskIds: []` 的 Batch，无 Plan/Batch 前置校验 | 正式 `collab_batch_define` + 委派引用已定义 Batch；无 Plan 的轻量路径受限并登记为 `minimal` |
| E0-3 | `coordinator.ts` `acceptBatchTx` | 恒写 `verdict: 'pass', criteria: []`，立即终止 Sidekick，无任何 Criterion 校验 | 正式验收事务：Criterion 结果全集校验、证据资格校验、失败可持久化、通过时原子提交 |
| E0-4 | `coordinator.ts` `recordRepairSupplementTx` | 幂等键用 `hashPayload(facts)`（事实文本去重，会静默丢弃不同证据/不同基准的同文修复）；基准仅检查存在性；Audit 使用伪造的 `audit-repair` id | PF-06：真实原生调用发生身份 + 完整 Payload Hash；基准 Batch/UserTask/Sidekick/版本相容校验；Audit 引用真实 `supplementId` |
| E0-5 | `database.ts` `claimTakeover` | 已存在的 takeover 标记在 pid 不可达时被自动 reap 并重新发布 | PF-05：任何已存在 takeover 一律保守拒绝；清理主锁前复核 pid 存活；不做进程外接管 |
| E0-6 | `plans` / `plan_tasks` / `batches` / `acceptances` | 仅 v2 占位表结构，无修订历史、无 Batch–Task 关系、无委派快照、无幂等列 | Schema v5 单调迁移（新增历史快照与关系表，保留 v1～v4 历史） |
| E0-7 | `roles.ts` | Lead/Sidekick 协议未描述 Plan/Batch/Criteria/验收分离 | 单一权威来源更新角色协议 |
| E0-8 | `service.ts` `view()` | 仅角色活动与 phase | 增加 Plan/Batch/Acceptance 只读摘要投影（派生视图，非第二权威） |

## 4. 设计

### 4.1 身份与版本

`stateVersion`（聚合 CAS）、`planRevision`（Plan 内容）、`batchRevision`（Batch 内容）、`epoch`（执行资格）、`seq`（域事件序）继续互不混用。新增约定：

- Task 进度变化只提升 `plan_tasks.revision` 与状态，**不**提升 `planRevision`。
- `collab_plan_set` 修改 Plan 内容必须提供正确 `expectedRevision`；新 Plan 从 1 开始。
- 每次 Plan 修订写入不可变 `plan_revisions` 快照；每次 Batch 定义/修订写入不可变 `batch_revisions` 快照与 `batch_tasks` 任务快照。
- 委派只读取 Batch 快照，永不读取可变 Plan 当前内容重建旧合同。

### 4.2 Criteria

`CriterionRecord = { criterionId, description, required, evidenceRequired, verificationHint? }`。

- 同一 Criteria 集合内 `criterionId` 唯一且非空；`description` 非空。
- 交付验收结论绑定产生它时的 Plan Revision / Batch Revision；旧结论不会被解释为新 Criteria 的通过。
- `evidenceRequired` 默认为 `true`；为 `false` 时该 Criterion 的 `pass` 必须附非空 `explanation`（真实业务核验说明），但不得伪造工具证据。
- 不引入可执行脚本或 DSL；Criterion 是业务条件。

### 4.3 验收资格（Runtime 确定性校验）

Batch 通过前 Runtime 校验：受信 Lead、Batch 属于当前 UserTask、状态允许验收、`expectedBatchRevision` 匹配、每个 required Criterion 恰好一个结果、无重复/未知 Criterion、证据引用同域且为工作类 `success` 且未 `pruned/unavailable`、通过项不得为 `unverified`、required Criterion 不得标 `not-applicable`、无冲突 pending Handoff（除本次 Completion）。Lead 只做实质判断。

失败结论（`verdict: 'fail'`）持久化 `acceptances` 行，Batch 保持 `awaiting-review` 且保留 Sidekick 身份；不自动激活任何 Agent。

通过时同一短事务：校验 → 保存 AcceptanceRecord → 批量更新 Batch 内 Task 为 `accepted` → Batch `accepted` → Sidekick Binding `ended` → 必要 Repair Supplement → Plan 业务状态 → Audit → 幂等结果。

### 4.4 Global Acceptance

`collab_global_accept` 仅 Lead：校验 Plan Revision、全部必要 Task 已 `accepted`（或被合法 `superseded`/`cancelled` 且有记录）、全部必要 Batch 已合法终态且无活动 Batch、无 pending Handoff、全局 Criteria 结果齐全、局部通过不自动通过；通过则 Plan/UserTask 进入终态，失败保存失败结论并保持非终态。

`collab_task_complete` 收敛：存在 Plan 时只有 UserTask 已 `accepted`（即 Global Acceptance 已通过）才可结束；无 Plan 的简单任务保留轻量结束能力，但仍要求无活动 Batch。

### 4.5 轻量路径（无 Plan）

仅当当前 UserTask 没有 Plan 时，`collab_handoff({kind: "delegate"})` 未携带 `batchId` 才允许自动创建 `definition_kind = 'minimal'` 的 Batch；它携带 1 条固定 `exit` Criterion（`evidenceRequired: false`，须给出核验说明），并冻结目标与退出条件。任何已存在 Plan 的 UserTask 必须先用 `collab_batch_define` 定义 Batch。记录 ADR。

### 4.6 快照与装配

Batch 定义时固化：`batch_id`、`plan_id`、`plan_revision`、`batch revision`、task 快照（标题/描述/分工/依赖/Criteria）、目标、约束、Criteria。首次委派把该快照渲染为确定性 Batch Brief 写入原生启动消息（复用 Context Assembler 的确定性原则），后续不再注入变化中的整个 Plan。

### 4.7 Schema v5（单调迁移）

新增：`plan_revisions`、`batch_revisions`、`batch_tasks`、`task_progress`；`plans` 增加 `created_at`/`reason`；`plan_tasks` 增加 `revision`/`updated_at`/`superseded_by`；`batches` 增加 `plan_id`/`definition_kind`/`reason`；`acceptances` 增加 `kind`/`plan_id`/`plan_revision`/`batch_revision`/`operation_key`/`payload_hash`/`note`/`summary`；`repair_supplements` 增加 `payload_hash`/`base_batch_id`/`base_user_task_id`/`base_source_session_id`。历史行保持原义并标记 `minimal`/`legacy`，不伪造旧 Criteria。

## 5. 工作包与实施顺序

| 工作包 | 内容 | 退出证据 |
| :--- | :--- | :--- |
| PF-05 | 单写者锁接管保守化 + 跨进程负例 | E1 + E2P；`pnpm e2e:m3:lock`、`pnpm e2e:m2` |
| PF-06 | Repair Supplement 基准关联与完整 Payload 幂等 | E1 单元 + E2 装配 |
| M5-A | Criteria / Global Plan 契约、纯规则、`collab_plan_get`/`collab_plan_set` | E1 |
| M5-B | Batch 定义、修订、不可变快照、`collab_batch_define`、委派引用 | E1 |
| M5-C | Task 进度、状态机、局部规划权限、`collab_task_progress` | E1 |
| M5-D | 正式 Batch Acceptance、失败持久化、Lead 自修复、同批返工、Repair 事务 | E1 + E2 |
| M5-E | Global Acceptance、`collab_task_complete` 收敛、最终交付 | E1 + E2 |
| M5-F | 真实 Git 工作区两批闭环、无 UI Host、真实 Web Host、G5 矩阵 | E2/E2P/E3 |

## 6. 验证计划

- **E1**：`tests/unit/m5-*.spec.ts`（Plan/Criteria/Revision、Batch 快照、Task 进度、Acceptance 证据资格、PF-06、迁移 v4→v5、事务回滚、数据库异常）。
- **E2**：`tests/native/m5-chain.spec.ts`（真实 testkit：两批多 Task、故意缺陷、失败验收、Lead 自修复、rework 原 Sidekick、全局验收、请求计数）。
- **E2P**：`pnpm e2e:m5:lock`（跨进程锁负例，复用/扩展 `scripts/m3/lock-process.mjs`）与 `pnpm e2e:m2`。
- **E3**：`pnpm e2e:m5:headless` 与 `pnpm e2e:m5`（真实 Web-profile Host + 浏览器 + Scripted Provider；刷新零请求/零 Session）。
- **门禁**：`compat:check`、`lint`、`typecheck`、`build`、`test`、`smoke`、`pack:check`、`smoke:packed`、`docs:check`，M1～M4 全部 E2E 回归。

## 7. 非目标

- M6 完整 Steering/Stop/Pause 产品化、Runtime 停滞检测、Ping-Pong 防护与 Forced Handoff。
- M7 正式双角色客户端 UI 与模型组合设置界面。
- M8 平台兼容性与完整发布安全验收；M9 真实模型实验（E4 未授权）。
- 通用 DAG 执行器、自动拓扑执行、额外 Reviewer/Validator/Planner/Security Agent、用户编辑 Plan 入口。

## 8. 风险与对策

| 风险 | 对策 |
| :--- | :--- |
| 大文件编辑造成源码丢失 | 分段读取、精确局部编辑、修改后核对 diff 与旧断言 |
| 验收证据资格过严导致合法业务无法通过 | 区分 `evidenceRequired` 与说明性核验；失败记录可持久化后修复重验 |
| Schema v5 破坏 M1～M4 历史 | 只增不改、回填派生值、历史行标记 minimal/legacy |
| 两批闭环测试脚本复杂 | 复用 M4 harness/驱动；先 headless 后 Web |
| 锁修复误伤 M2/M3 恢复合同 | 保留无 takeover 时的 SIGKILL 自动恢复；负例覆盖活动/陈旧 takeover |

## 9. 完成标准

G5 矩阵（G5-01～G5-14）全部有真实证据；真实 Git 工作区两批多 Task 闭环成立；M1～M4 回归与全部工程门禁通过；文档、ADR、Schema 参考、验证报告与证据索引同步；未提交、未发布、版本保持 `v0.0.0`。

## 10. 完成结果

M5 于 2026-11-29 完成，G5 判定 **PASS WITH LIMITATIONS**；全部工作包（PF-05、PF-06、M5-A～M5-F）交付并通过验证。实际证据：

- **E1**：`pnpm test` 30 个文件、225 passed / 1 skipped；其中 `tests/unit/m5-workflow.spec.ts` 17 项（Plan/Revision、Batch 快照、Task 进度、Acceptance 证据资格、复验证据归因、Global Acceptance 与全局失败负例、Repair 绑定与幂等、轻量路径）。
- **E2**：`tests/native/m5-chain.spec.ts` 通过——真实 testkit、真实 Git 工作区、独立 oracle（`false → true → false → true → true`）、两批、两处故意缺陷、Lead 自修复与同 Batch Rework、Global Acceptance 与最终交付；请求计数 6 Lead / 3 Sidekick。
- **E3**：`pnpm e2e:m5:headless` 54/54；`pnpm e2e:m5` 65/65（真实 Web Host + 浏览器，刷新后 0 新请求 / 0 新 Session）。
- **E2P**：`pnpm e2e:m5:lock` 28/28；`pnpm e2e:m2` 19/19。
- **回归**：`e2e:m1`、`e2e:m3`、`e2e:m3:headless` 33/33、`e2e:m4`、`e2e:m4:headless` 118/118 全部通过。
- **门禁**：`compat:check`、`lint`（0 error）、`typecheck`、`build`、`test`、`smoke`、`pack:check`、`smoke:packed`、`docs:check` 全部通过。
- **文档**：ADD §17、ADR-0020～0025、M5 状态/证据/验证参考、RDR、验收标准、追踪矩阵、兼容矩阵、Roadmap、README（中英）、AGENTS.md 与双语 Agent Note 已同步；M4/M5 计划归档至 `docs/plans/completed/`。

未完成项与限制（不得隐藏）：E4 真实模型未授权；M6～M9 功能未开始；既有平台限制（`dsh headless` 不支持 preset、嵌套沙箱、审批 UI、Compaction 生产装配、跨平台）继续记录在 [M5 验证报告](../../reference/m5-verification-report.md) 第 10 节。

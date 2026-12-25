# M5 计划、批次与验收状态参考（Schema v5）

> 本文档描述 M5 交付的插件私有 SQLite Schema（v1→v5）中 Global Plan、Batch、Task Progress、Acceptance 与 Repair Supplement 的唯一权威，以及版本关系、不可变快照、幂等与事务边界。M2 的 v2 说明保留在 [m2-state-schema.md](./m2-state-schema.md)，M3 的 v3 说明保留在 [m3-state-schema.md](./m3-state-schema.md)，M4 的 v4 说明保留在 [m4-state-schema.md](./m4-state-schema.md) 作为历史记录。

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | REF-M5-STATE |
| 更新日期 | 2026-11-29 |
| 数据库 | `<DSH_HOME>/fusion-mode/<profile-scope>/state.sqlite`（或 `dsh-fusion-preset-service` 的 `databasePath`） |
| 迁移实现 | `packages/host/src/infrastructure/persistence/sqlite/migrations.ts` |
| 访问入口 | `FusionStore` / `FusionTransaction`（全部按 Lead Session 作用域，启动恢复除外） |
| 当前版本 | `FUSION_SCHEMA_VERSION = 5` |

## 1. 版本与迁移

| 版本 | 内容 | 里程碑 |
| :--- | :--- | :--- |
| v1 | PTC 原始工具证据 `ptc_tool_calls` | M1 |
| v2 | 持久协作域与 `plans` / `plan_tasks` / `batches` / `acceptances` / `repair_supplements` 预留表 | M2 |
| v3 | 多 Activation 解耦、`handoffs.strategy`、`effects.payload_text` | M3 |
| v4 | 正式证据索引 `tool_evidence`、通信/续接字节与完整性、作用域标签、Handoff 选定证据、`activation_contexts`、`artifacts` | M4 |
| v5 | Global Plan 修订历史、Batch 委派快照与 Batch–Task 关系、正式 Acceptance、Task Progress、Repair Supplement 基准与 Payload 幂等 | M5 |

v5 只增不改，并在同一步内重建 `plan_tasks` 以把 `plan_id` 纳入主键（任务身份按 Plan 作用域），行数据原样复制。迁移失败整步回滚；未知更高版本在写入前拒绝（`schema-too-new`）；迁移在单写者锁内执行。

历史行迁移规则：

- 既有 `batches` 一律回填 `definition_kind = 'minimal'`：M3/M4 的自动 Batch 没有正式 Criteria，新合同不把它们伪装成正式批次。
- 既有 `acceptances` 一律保留并标记 `kind = 'legacy'`：它们不是 M5 正式验收结论，任何 Criteria 校验都不会把它们当作通过依据。
- 不伪造旧 Criteria、不重写历史测试结果、不重新激活已 accepted 的 Batch。

## 2. 实体与版本

五个版本字段互不混用：

| 字段 | 权威 | 何时变化 |
| :--- | :--- | :--- |
| `stateVersion` | 协作聚合 CAS | 任一聚合写 |
| `planRevision` | Global Plan 内容 | 仅 `collab_plan_set` 合法修订 |
| `batchRevision` | Batch 目标/任务/约束/Criteria | 仅 `collab_batch_define` 合法修订 |
| `epoch` | 原生执行资格与取消代际 | Handoff 提交、Stop、恢复 |
| `seq` | 域内 Audit 事件顺序 | 每个业务事件 |

`plan_tasks.revision` 是任务内容版本：Task Progress 只在状态真正变化时 +1，计划修订改动任务内容时 +1；它不改变 `planRevision`。

## 3. 表结构

### 3.1 `plans`（当前 Plan 内容）

```sql
plans(
  lead_session_id, plan_id, user_task_id,
  revision, objective, constraints_json, criteria_json,
  status, reason, created_at, updated_at,
  PRIMARY KEY (lead_session_id, plan_id),
  UNIQUE (lead_session_id, user_task_id)
)
```

- 一个 UserTask 最多一份 Plan；不同 UserTask、不同 Lead Session 永久隔离。
- `criteria_json` 是 `CriterionRecord[]`：`{ criterionId, description, required, evidenceRequired, verificationHint? }`。
- 状态：`draft | active | awaiting-global-review | accepted | paused | cancelled`。M5 实际写入 `active → awaiting-global-review → accepted`（失败时保持前一状态）。

### 3.2 `plan_revisions`（不可变修订快照）

```sql
plan_revisions(
  lead_session_id, plan_id, user_task_id, revision,
  objective, constraints_json, criteria_json, tasks_json,
  status, reason, operation_key, payload_hash, created_at,
  PRIMARY KEY (lead_session_id, plan_id, revision),
  UNIQUE (lead_session_id, operation_key) WHERE operation_key IS NOT NULL
)
```

- 每次成功创建/修订写入一行；`tasks_json` 是该修订下每个任务的完整定义快照（含依赖与 Criteria），不含任务运行状态。
- `operation_key` / `payload_hash` 来自真实原生调用发生身份与完整 Payload：重复投递返回同一修订，同 Key 不同 Payload 拒绝（`CONFLICT`）。

### 3.3 `plan_tasks`（任务内容与状态）

```sql
plan_tasks(
  lead_session_id, plan_id, plan_task_id, user_task_id,
  title, description, assignee, depends_on_json, criteria_json,
  status, revision, position, superseded_by, updated_at,
  PRIMARY KEY (lead_session_id, plan_id, plan_task_id)
)
```

- 任务 ID 在 Plan 内稳定；`depends_on_json` 引用同一 Plan 的任务 ID。
- 状态：`pending | running | implemented | accepted | blocked | cancelled | superseded`；`accepted` 只由正式验收事务写入，`cancelled` / `superseded` 只由计划修订写入。
- 已 accepted 任务的内容冻结；计划修订遗漏的未终止任务转为 `superseded`；已终止任务不会被普通命令复活。
- `position` 是计划展示顺序（每次修订重排）。

### 3.4 `batches`（当前批次合同）

```sql
batches(
  lead_session_id, batch_id, user_task_id, plan_id, plan_revision,
  revision, objective, constraints_json, criteria_json, task_ids_json,
  sidekick_session_id, status, definition_kind, reason, created_at, updated_at
)
```

- `definition_kind`：`formal`（来自 Global Plan）或 `minimal`（无 Plan 的有界轻量路径，含合成的 `exit` Criterion）。
- 状态：`planned | delegating | active | awaiting-decision | interrupted | awaiting-review | rework | accepted | abandoned | cancelled`。
- `definition`（定义）与 `delegation`（首次委派）是两个动作：定义不动原生 Agent，委派只接受 `planned` 且无 Sidekick 的批次。
- `revision` 只允许在 `planned` 状态合法修订。

### 3.5 `batch_revisions`（不可变委派快照）

```sql
batch_revisions(
  lead_session_id, batch_id, user_task_id, plan_id, plan_revision, revision,
  objective, constraints_json, criteria_json, tasks_json,
  reason, operation_key, payload_hash, created_at,
  PRIMARY KEY (lead_session_id, batch_id, revision),
  UNIQUE (lead_session_id, operation_key) WHERE operation_key IS NOT NULL
)
```

- 每次定义/修订写入一行，`tasks_json` 冻结被分配任务的标题、描述、分工、依赖与 Criteria。
- 已委派批次的快照不随后续 Plan 修订变化；旧批次恢复只读该快照，不读最新 Plan 全量内容。
- 定义时同时写入 `batch_tasks` 正式关系：

```sql
batch_tasks(lead_session_id, batch_id, plan_task_id, position, snapshot_json,
            PRIMARY KEY (lead_session_id, batch_id, plan_task_id))
```

### 3.6 `task_progress`（进度事件与幂等）

```sql
task_progress(
  lead_session_id, operation_key, plan_id, plan_task_id, batch_id,
  from_status, to_status, actor_session_id, actor_role,
  note, evidence_refs_json, batch_revision, payload_hash, created_at,
  PRIMARY KEY (lead_session_id, operation_key)
)
```

- 每次合法进度命令一行；重复真实调用按 `operation_key` 返回原结果，不重复写入。
- 同 Key 不同 Payload 拒绝（`CONFLICT`）；过期 Epoch、错误 Actor、非本批次任务、过期 `expectedBatchRevision` 一律拒绝且不写入。
- 进度更新是业务状态，不唤醒另一角色、不改变 owner/epoch、不重写委派快照。

### 3.7 `acceptances`（正式验收结论）

```sql
acceptances(
  lead_session_id, acceptance_id, kind, user_task_id, batch_id,
  plan_id, plan_revision, batch_revision, revision,
  verdict, criteria_json, note, summary, operation_key, payload_hash,
  source_session_id, created_at,
  UNIQUE (lead_session_id, operation_key) WHERE operation_key IS NOT NULL
)
```

- `kind`：`batch | global | legacy`；M5 只写 `batch` / `global`，历史行保持 `legacy`。
- `criteria_json` 是 `CriterionResultRecord[]`：`{ criterionId, result, evidenceRefs, explanation }`。
- 结论绑定产生它时的 `plan_revision` 与 `batch_revision`：标准修改后旧结论不会被解释为新标准的通过。
- 失败结论正常持久化：Batch 保持 `awaiting-review`、Sidekick 保留可恢复身份、不激活任何 Agent。

### 3.8 `repair_supplements`（Lead 修复补充）

v5 在 M4 结构上增加：

```sql
payload_hash TEXT, base_batch_id TEXT, base_user_task_id TEXT, base_source_session_id TEXT
```

- `base_continuation_id` + `base_continuation_version` 必须指向本批次、本 UserTask、本 Sidekick 产生且当前仍为 `valid` 的 Continuation 版本；否则拒绝。
- 无 Continuation 的批次允许记录不参与续接装配的修复事实（基准列全为 NULL）。
- 幂等来自真实原生调用发生身份（与本次 acceptance 同一 Operation Key）+ 覆盖完整修复 Payload 的哈希；同 Key 不同 Payload 拒绝。
- 验收证据的归因与复验不是自由文本：证据必须属于本 Batch/UserTask（或本 Lead 在该 UserTask 开始后产生）；该 Batch 已有失败结论时，新的通过必须引用最近失败之后产生的原始证据，旧成功证据不能证明复验。
- Audit 事件引用真实保存的 `supplementId`。

### 3.9 复用的 v2–v4 表

`collaborations`、`user_tasks`、`role_bindings`、`activation_intents`、`handoffs`、`effects`、`communications`、`continuations`、`tool_evidence`、`activation_contexts`、`artifacts`、`approvals`、`audit_events` 继续是各自事实的唯一权威，M5 未新增并行状态表。

## 4. 状态转换

| 实体 | 合法转换（M5 实际执行路径） |
| :--- | :--- |
| Plan | `active → awaiting-global-review`（全部任务终止且无开放 Batch）→ `accepted`（Global Acceptance pass）；失败结论使计划保持 `awaiting-global-review` |
| PlanTask | `pending → running → implemented`；`implemented → running`（返工）；`pending/running/implemented/blocked → blocked`；`→ accepted`（正式验收事务）；`→ cancelled/superseded`（计划修订）；`accepted/cancelled/superseded` 为终态 |
| Batch | `planned → delegating → active → awaiting-decision | awaiting-review`；`awaiting-review → rework → active`（同 Batch 返工）；`awaiting-review → accepted`（正式验收通过）；`→ abandoned`（Lead 合法废弃）；终态不再激活 |
| UserTask | `active → accepted`（Global Acceptance 通过后由显式结束动作确认）；`→ cancelled` |

## 5. 事务边界

下列命令都是「一个短同步事务 + 事务外原生 Effect」：

- Plan 创建/修订（`plans` + `plan_tasks` + `plan_revisions` + Audit）。
- Batch 定义/修订（`batches` + `batch_revisions` + `batch_tasks` + Audit）。
- Task Progress（`task_progress` + `plan_tasks` + Audit）。
- Batch Acceptance 失败（`acceptances` + Audit）。
- Batch Acceptance 通过（`acceptances` + `plan_tasks` + `batches` + `role_bindings` + `repair_supplements` + `plans` + Audit + 幂等结果）。
- Global Acceptance（`acceptances` + `plans` + `user_tasks` + Audit）。
- Repair Supplement 与产生它的 Acceptance 同一事务：修复记录校验失败时整个验收回滚，不会先结束 Sidekick。

事务内不执行模型请求、原生 Agent 启动、审批等待或长时间 I/O。

## 6. 只读投影

`FusionModeView.plan` 是权威状态的派生视图，包含当前 UserTask、Plan 标识/Revision/状态/Criteria 摘要、Task 摘要、当前或最近 Batch 摘要与最近验收摘要（含未通过/未验证条件）。它不提供任何写入入口：没有用户编辑 Plan、用户标记 Task accepted、客户端直写数据库或绕过 Coordinator 的通道；页面刷新只重读投影，不触发 Agent 或工具调用。

## 7. 历史与兼容

- v1～v4 数据全部保留：PTC 证据、持久化状态、多 Activation、通信池、Continuation、Context Snapshot、Artifact 与旧 Acceptance/Batch 历史。
- 旧 Batch（`plan_revision = 0`、无 Criteria）不能被正式验收通过：正式入口要求快照至少有一条 Criterion；此类批次只能被合法废弃或由新的正式 Batch 替代。
- 同一 Schema 版本内不提供回退路径；更高版本在写入前拒绝。M1～M4 的恢复、隔离与 Effect 合同在 v5 上继续成立。

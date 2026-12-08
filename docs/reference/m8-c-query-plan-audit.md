# M8-C SQL Query Plan Inventory（C0 / M8CE-04 / M8CE-19）

> 权威 artifact：[`evidence/m8-c/query-plans/query-plan-inventory.json`](../../evidence/m8-c/query-plans/query-plan-inventory.json)
> Harness：[`tests/bench/m8-c-query-plan.bench.ts`](../../tests/bench/m8-c-query-plan.bench.ts)

## 1. 方法

1. 用生产 `FusionDatabase` 打开并迁移一个真实 SQLite 文件（schema v12）。
2. 通过生产 transaction 写入 collaboration，再向所有 projection 相关表写入代表行：
   - cold：`audit_events` 5,000、`communications` 2,000、`tool_evidence` 2,000；
   - 其余 projection 表各 200 行（`route_overrides` 2 行，role 唯一）。
3. 在本进程内包装 `FusionDatabase.prepare`，捕获 **真实生产调用** 的 SQL 与 bindings（`snapshot()`、`taskDecisionOf()`、`projectionFacts()`），不修改生产代码。
4. 对每条捕获 SQL 使用同一 bindings 执行 `EXPLAIN QUERY PLAN`。
5. 同时导出每张表的 `PRAGMA index_list`。

> 该授权来自 M8-C Prompt：维护者明确授权在 M8-C 内完成只读查询计划取证，取代 Technical Design H.2 第 4 项。

## 2. 捕获范围

| Source | 说明 |
| --- | --- |
| `snapshot` | 完整诊断/恢复快照（Entry 与 Final 均保留） |
| `taskDecision` | 任务决策 fold 的审计读取 |
| `projectionFacts` | M8-C 新增的高频窄读取（仅 Final） |

Final inventory 共 **32** 条 distinct SQL（Entry 25 条）。

## 3. 关键计划

### 3.1 Entry 全快照（Final 保留同一路径）

| 查询 | 计划 | 判定 |
| --- | --- | --- |
| collaborations by lead | `SEARCH ... sqlite_autoindex_collaborations_1` | 主键 |
| role_bindings by lead, order bound_at | `SEARCH ... role_bindings PK` + `TEMP B-TREE` | 读取正确；排序在内存中按 binding 数 |
| user_tasks / batches / activations / continuations / handoffs / effects / acceptances / task_progress / recovery_cases / steering / control_commands / interventions | 均 `SEARCH` 主键或已有 `(lead_session_id, state)` 索引 + `TEMP B-TREE FOR ORDER BY` | 无全表 SCAN；成本主要来自**物化全部行** |
| communications by lead, order seq | `SEARCH communications_seq_unique` | 索引顺序即 seq，无 temp sort |
| tool_evidence by lead, order occurrence_seq/evidence_id | `SEARCH ... PK` + `TEMP B-TREE` | 2,000 行时仍会物化全部 |
| plans / plan_tasks | `SEARCH plans_user_task_unique` / `SEARCH plan_tasks PK` | 全历史读取（Entry） |
| plan_revisions / batch_revisions / batch_tasks | 均 `SEARCH` 复合主键 | 每 plan/batch 一次 |
| audit_events by lead, order seq | `SEARCH audit_events PK` | **5,000 行全部物化（Entry 投影主成本）** |

### 3.2 Final 窄读取（仅 `projectionFacts()` 路径）

| 查询 | 计划 | 判定 |
| --- | --- | --- |
| `collaborations WHERE lead_session_id = ?` | `SEARCH` PK | 1 行 |
| `role_bindings ... ORDER BY bound_at` | `SEARCH` PK + `TEMP B-TREE` | 按域 binding 数，不随 audit 增长 |
| `user_tasks ... ORDER BY created_at DESC, rowid DESC LIMIT 1` | `SEARCH` PK + `TEMP B-TREE` | 只取 1 行；排序成本随 user task 数（业务事实） |
| `plans ... ORDER BY created_at DESC, rowid DESC LIMIT 1` | `SEARCH plans_user_task_unique` + `TEMP B-TREE` | 只取 1 行 |
| `recovery_cases ... state IN ('open','awaiting-user') ORDER BY created_at, case_id LIMIT 1` | `SEARCH recovery_cases_state` + `TEMP B-TREE` | 已用 state 索引；open case 数量很小 |
| `handoffs ... ORDER BY created_at DESC, handoff_id DESC LIMIT ?` | `SEARCH handoffs_phase` + `TEMP B-TREE` | 只取 20 行；生产发布路径实际读取一次全量 handoffs 供 card repair，见 §4 |
| `audit_events ... event_type IN (...) ORDER BY seq`（首次 decision fold） | `SEARCH audit_events PK` + filter | 仅在 audit high-water mark 变化时执行；之后只做 `MAX(seq)` |
| `SELECT COALESCE(MAX(seq),0) FROM audit_events WHERE lead_session_id = ?` | `SEARCH audit_events PK`（MIN/MAX 优化） | O(log n)，每次 publication 一条 |

## 4. 生产 publication 的实际 SQL

真实 native testkit Host 的 `publishProjection()`（Final）：

```text
SQL per publication      = 9
distinct (sql, params)   = 9
duplicate (same params)  = 0
cold audit rows          = 0 → 5,000：SQL 形状不变，P50 0.222 ms → 0.224 ms
```

一次 publication 的 9 条查询覆盖：collaboration、role bindings、active batch（按 id）、latest user task、latest plan、bound activation（按 id）、recovery case、handoffs（一次全量，供 card repair 与 projection tail）、audit high-water mark。`qualifications`（plan tasks）与 `approvalQueue` 属于当前业务事实，按需读取。

`buildProjection` 不再调用完整 `snapshot()`；完整 snapshot 仍作为诊断、恢复、审计和显式调用接口保留。

## 5. 索引结论

- **不新增索引**。现有 schema 已为所有高频/关键查询提供主键或复合索引；没有任何捕获到的查询执行全表 `SCAN`。
- `TEMP B-TREE` 只出现在 ORDER BY 上，且排序对象是当前域的业务行数（bindings、plans、handoffs、open cases），不是 cold audit/communication/tool evidence 历史。
- 新增 `(lead_session_id, event_type, seq)` 索引可进一步降低首次 task-decision fold 的 filter 成本，但需要 schema migration（升版/迁移合同），属于维护者决策边界；M8-C 以 audit high-water mark memo 消除高频成本，不修改 schema。
- 写放大：本轮未新增索引、未修改表结构，写成本不变。

## 6. 判定

| 项 | 判定 |
| --- | --- |
| 真实 SQL 与 bindings | CAPTURED |
| EXPLAIN QUERY PLAN | CAPTURED（32 条，0 failure） |
| 全表 SCAN | 0 |
| 缺失索引导致的 hot-path 退化 | 未观察到 |
| Schema/index 变更 | NOT REQUIRED / NOT EXECUTED（migration 属 M8-D 决策边界） |
| 查询计划证据缺口 | CLOSED |

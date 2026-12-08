# M8-C Projection Read & Publication Optimization（C2 / M8-DEBT-02）

> 实现：`packages/host/src/coordinator.ts`（`projectionFacts`、`snapshot`、`taskDecisionOf`）、`packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts`（窄查询）、`packages/host/src/service.ts`（`publishProjection` / `buildProjection` / statistics fold）；测试：`tests/unit/m8-c-projection-facts.spec.ts`、`tests/native/m8-c-projection-reads.spec.ts`、既有 M7/B2 投影与统计 lane；benchmark：`tests/bench/m8-c-projection.bench.ts`、`m8-c-projection-service.bench.ts`。

## 1. 依赖矩阵（高频 publication）

| Projection 字段 | 来源 | 读取 | 缓存/失效 |
| --- | --- | --- | --- |
| `stateVersion` / `phase` / `epoch` / `stopRequested` | coordinator in-memory authority | 无 SQL | 随 durable transition 更新 |
| `convergence` / `pauseRequested` / `reasonCode` / `activeUserTaskId` / `activeBatchId` | `collaborations` row | `getCollaboration` | 每次 publication 读当前行 |
| `approvals` | `approvals` where state pending/resolving + live hold | `approvalQueue` | live hold 决定 decidable/complete |
| `recovery` | `recovery_cases` open/awaiting oldest | `openRecoveryCase`（state 索引 + LIMIT 1） | 每次读当前 open case |
| `sidekickHistory` / `sidekickIdentityCount` / `sidekickSessionId` | `role_bindings` | `listRoleBindings` | 每次读该域 bindings |
| active batch | `batches` by id | `getBatch` | 仅 activeBatchId 指向的行 |
| `userTaskCompleted` | newest `user_tasks` | `latestUserTask`（LIMIT 1） | 只读最新行 |
| `plan` | newest `plans` + qualified plan tasks | `latestPlan` + `qualifiedPlanTasks(planId)` | 只读当前 plan/task |
| sidekick routing fallback | `activation_intents` by bound activation id | `getActivation` | 只读当前 activation |
| `handoffs` | `handoffs` | 一次全量读取，同时服务 card repair 与 tail 20 | 每次 publication；不额外查询 |
| `taskDecision` | 四类 audit event | `MAX(seq)` memo；变化时读 filtered journal | **Host cache**：key = lead, seq；unload/coordinator 销毁丢弃 |
| `statsAggregate` | folded native counters | `statsAggregates` + bindings signature | scope signature 变化失效 |
| `sessionArchived` | native workspace registry | 无 SQL | 每次查询 registry |
| `routing.lead` | live Agent native selection | 无 SQL | live Agent 不可用 → null |
| `defaultRouting` | deployment config | 无 SQL | volatile leaf |
| cold history（audit/communications/tool_evidence/effects/steering/control/interventions/acceptances/revisions） | — | **不读取** | 完整 snapshot 仍保留为诊断/恢复接口 |

## 2. 实施顺序与结果

| Step | 行动 | 结果 |
| --- | --- | --- |
| 1 重复读取 | `snapshot()` 一次性读取 `batches` / `plans`；publication 一次 `projectionFacts`；publication 一次 handoffs 同时服务 card repair 与 tail；task decision 复用已知 collaboration | `snapshot` list 读取 22 → 19；publication 9 SQL / 0 duplicate (sql, params) |
| 2 窄读取 | `projectionFacts()` 只取 live facts；`buildProjection` 不再调用 `snapshot()` | 5,000 cold audit 时 materialized rows 5,000 → 0（projection path） |
| 3 SQL/Index | 真实 `EXPLAIN QUERY PLAN` 审计；未发现缺失索引；不新增 schema/index | [query plan audit](./m8-c-query-plan-audit.md) |
| 4 冷/热分离 | audit、communication pool、tool evidence、journals、immutable revisions 不进入 publication path | 5,000 cold audit 不改变 SQL 形状与 P50 |
| 5 语义去重 | 保持既有 semantic JSON + revision 单调；重复 publication 不 append | stress：20 次重复 publication，durable append 数不变 |
| 6 Host Cache | `taskDecisionCache`（audit high-water mark） | 高频 publication 不再重复 fold audit；seq 变化才重算 |
| 7 Incremental Read Model | 未引入 | 1–6 已满足测量目标 |

## 3. 语义等价 Oracle

1. **Facts vs full snapshot**（`tests/unit/m8-c-projection-facts.spec.ts`）：同一 durable fixture 上逐字段比较
   - bindings、active batch、latest user task、latest plan、recent 20 handoffs、open recovery case、bound activation；
   - 断言窄读取只调用 `listRoleBindings` 与 `listRecentHandoffs`，不调用任何 cold collection reader。
2. **生产 publication SQL 形状**（`tests/native/m8-c-projection-reads.spec.ts`）：真实 Host + 真实 service，捕获所有 prepared SQL；断言无 cold 表、无完整 audit/user_tasks/plans/batches/activations 读取；bounded `LIMIT 1` 与 `MAX(seq)` 生效；handoffs 恰好一次读取。
3. **既有语义 lane**：M7 projection、M7 stats、M7 closeout stats/routing、B1 routing、B3 task decision/queue 全部通过。
4. **压力**：5000 cold audit 前后 SQL 形状、duplicate、durable append 均不变。

## 4. 性能（同口径）

真实 SQLite + coordinator：

| Audit 行 | Entry snapshot P50 | Final snapshot P50 | Final `projectionFacts` P50 | Final materialized rows |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 0.215 ms | 0.214 ms | 0.081 ms | 0 |
| 100 | 0.326 ms | 0.350 ms | 0.079 ms | 0 |
| 1,000 | 1.087 ms | 1.256 ms | 0.079 ms | 0 |
| 5,000 | 4.536 ms | 5.049 ms | **0.078 ms** | **0** |

真实 native Host publication（Entry 在独立 `71f9fed` worktree 上用同一 bench 测得）：

| 场景 | Entry SQL / duplicate | Final SQL / duplicate | Entry P50 / P95 | Final P50 / P95 |
| --- | ---: | ---: | ---: | ---: |
| warm | 74 / 52 | **9 / 0** | 0.947 / 1.082 ms | **0.222 / 0.333 ms** |
| +5,000 cold audit | 74 / 52 | **9 / 0** | 21.036 / 24.159 ms | **0.224 / 0.347 ms** |
| 第二域（第一域有 cold history） | 74 / 52 | 9 / 0 | 0.914 / 1.140 ms | 0.224 / — |

- 完整 `snapshot()` 仍随历史线性增长（诊断接口，保持不变）；高频 publication 不再使用它。Entry/Final snapshot P50 @5k = 4.536/5.049 ms，约 +0.5 ms 属单次采样/未强制 GC 的 run-to-run 量级，**不宣称诊断接口性能提升**。
- `0.222 → 0.224 ms` 是 Final 内部 warm → cold，不是 Entry→Final 改进；同路径 Entry→Final 为 0.947→0.222 ms（warm）与 21.036→0.224 ms（cold）。
- 真实 projection payload：1,118 B（该 fixture）；完整 snapshot 序列化 823 B–1.24 MB 仅作内存诊断，**不**作为客户端传输量。
- Statistics fold（真实 Host，缺失 Session 的 partial 路径）：0/10/100 scope ≈ 0.013/0.045/0.027 ms（读取 cached projection，不打开 Session）。

原始 artifact：`evidence/m8-c/bench/projection.entry.json`、`projection.final.json`、`projection-service.entry.json`、`projection-service.final.json`。

## 5. 保持的不变量

- SQLite 唯一权威；窄读取只读 durable rows。
- Projection v2 语义、`schemaVersion`、单调 revision、`stateVersion`、Lead scope。
- 重连/重建：durable `plugin:fusion/projection` 记录仍是 fold 权威；缓存不参与授权。
- Handoff card repair：每次合法 sync 仍对比**完整** durable handoffs；失败 card 下一次仍可重发。
- Statistics completeness：历史 Sidekick 仍由 fold 覆盖；scope signature 变化时 aggregate 不发布。
- 合法操作资格：legalActions 仍由 durable authority + native runtime 独立校验。

## 6. 判定

| 项 | 判定 |
| --- | --- |
| 重复查询消除 | VERIFIED（publication 0 duplicate） |
| 窄读取 | VERIFIED |
| 冷/热分离 | VERIFIED（SQL 形状与延迟不随 cold audit 增长） |
| Host cache 失效 | VERIFIED（audit seq / scope signature / unload） |
| 语义等价 | VERIFIED（facts vs snapshot + 既有 lane） |
| 无业务/安全退化 | VERIFIED（full suite + 专项） |
| M8-DEBT-02 | **VERIFIED / CLOSURE CANDIDATE**（等待维护者最终签收） |

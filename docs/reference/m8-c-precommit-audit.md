# M8-C Limited Pre-commit Audit（PC-01～04）

> 本轮只做提交前证据核查、正式签收、文档收尾与提交/推送；不新增 Milestone，不开展新的架构优化研究。最终状态：**M8-C = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**。

## PC-01 — Evidence Reclamation

| 核查项 | 结论 | 证据 |
| --- | --- | --- |
| 同一长期存活 Agent 跨 Batch/Activation 的 matched evidence | **按设计保留到 Agent 终态**。活动 Session 的桶只随自身调用增长，不随其他域/全局历史增长；结束 Session 在 Agent 终态或插件 teardown 整桶释放。live Agent 内不按 Batch/TTL 回收 matched，因为迟到 settle 与新的调用在没有第二 tombstone 权威时不可区分。 | `packages/host/src/evidence.ts`；`tests/unit/evidence.spec.ts`；`tests/native/m8-c-runtime-edge.spec.ts` |
| Pending evidence 正常 release 保护 | `releaseSession` 默认拒绝仍有 pending 的 Session；只有终态 `allowPending: true` 可整桶释放。 | 单测「refuses a normal release while a call is pending…」 |
| Agent 终态/teardown 前的 durable disposition | 每个 PTC 事件先持久化到 `tool_evidence`，索引只是派生缓存；终态释放不删除任何 durable 行。durable 写失败不会让索引成为验收权威。 | `service.ts recordToolEvidenceEvent`；PF-08；CMMR evidence lanes |
| Rehydration 的真实 identity | `rehydrate` 从该 Session 的可信 `ownEvents()` 重新 ingest，保留 `rootCallId` / `parentCallId` / `subCallId` / `startedSeq` / `settledSeq` / content；只对 Fusion 域重建，普通 Session 不进入。 | 单测「rebuilds a released Session…」；native edge「rehydrates…from the trusted log」 |
| 回收后的 duplicate/late evidence | result-before-start 不降级；duplicate start/result 保持单条；索引不参与 acceptance/qualification，验收仍只读 SQLite durable facts。 | 单测 out-of-order/duplicate；CMMR F3 lanes |

**Finding**：无新的源码缺口。跨 Batch matched retention 是已记录限制（M8-D 数据保留政策移交），不是隐藏的全局泄漏。

## PC-02 — Projection / Decision Memo

| 核查项 | 结论 | 证据 |
| --- | --- | --- |
| Audit high-water memo 失效条件 | key = `(leadSessionId, MAX(audit_events.seq))`。同域新增 decision 事件 → seq 变化 → 重算；仅新增无关审计行 → 重算一次但结果相同；跨域各自 key；restart/unload 新 coordinator → 空缓存；audit 写入与状态转换同一事务，回滚不推进 seq。 | `coordinator.taskDecisionOf`；`fusion-store.latestAuditSeq`；B3 decision/queue lanes |
| Projection 语义等价 | `projectionFacts` 对 bindings / active batch / latest user task / latest plan / recent handoffs / open recovery case / bound activation 与完整 snapshot 逐字段相等；生产 publication SQL 捕获证明只读窄事实。 | `tests/unit/m8-c-projection-facts.spec.ts`；`tests/native/m8-c-projection-reads.spec.ts` |
| Revision 单调性 | 既有 durable revision + 进程内缓存；重复 semantic view 不 append；restart 从 durable `plugin:fusion/projection` 继续。 | M7 projection publication semantics；M8-C「20 次重复 publication 0 新增」 |
| LegalActions | 仍由 durable authority + native runtime 独立校验；Pause/Stop/Resume/Approve/Deny/Recover 组合未改。 | M7/B2/B3 lanes + full suite |
| Approval / Recovery | control view 从 `approvalQueue` 与 `openRecoveryCase` 窄读取；approval hold、two-phase decision、recovery case 合同未改。 | M6/M7/B2 lanes + full suite |
| Sidekick History / Statistics | bindings 与 fold 仍覆盖 retained/ended scope；scope signature 变化时 aggregate 不发布。 | M7 stats/closeout；B2 statistics lanes |
| Client reconnect / full synchronization | durable projection record 仍是重建权威；窄读取不改变 wire schema/revision。 | M7 rebuild-from-log test；full suite |
| 第二业务权威 | 未建立：所有 facts 直接读 SQLite；缓存均为 derived，unload/seq/scope 失效。 | 代码审计 + 资源所有权报告 |

**Finding**：无阻断；无因窄读取丢失必要历史事实。

## PC-03 — Performance Evidence

Entry production publication 已在独立 `git worktree`（`71f9fed`）上用同一 `tests/bench/m8-c-projection-service.bench.ts`、同一数据集和真实 native testkit Host 测得；Entry/Final 为**同路径**比较。

| Metric（production publication） | Entry | Final | 说明 |
| --- | ---: | ---: | --- |
| SQL / publication | 74 | **9** | 同一 call path |
| Duplicate `(sql, params)` | 52 | **0** | 同一 call path |
| Warm P50 / P95 / P99 | 0.947 / 1.082 / 1.194 ms | **0.222 / 0.333 / 0.382 ms** | 同路径 |
| +5,000 cold audit P50 / P95 / P99 | 21.036 / 24.159 / 30.706 ms | **0.224 / 0.347 / 0.394 ms** | 同路径 |

- `0.222 → 0.224 ms` 是 **Final 内部 warm → cold** 的比较，含义是“cold history 不再改变发布延迟”，**不是** Entry→Final 的提升幅度。
- 完整 `DomainSnapshot()` @5,000 audit：Entry 4.536 ms → Final 5.049 ms（约 +0.5 ms，单次采样/未强制 GC 的 run-to-run 量级）；它是诊断/审计/恢复接口，保留全历史语义，**不宣称性能提升**。
- 真实 production wire payload = 1,118 B（该 fixture）；完整 snapshot 序列化 823 B–1.24 MB 仅作内存诊断，不作为客户端传输量。
- 固定活动规模：3 Lead × 5 turn、20 次重复 publication、5,000 cold audit + 20 publication；资源与 append 行为稳定。
- 未新增任何无测量依据的固定阈值。

完整表：[m8-c-performance-report.md](./m8-c-performance-report.md)；artifact：`evidence/m8-c/bench/projection-service.entry.json` / `.final.json`。

## PC-04 — M8-B Regression & Identity

| 核查项 | 结论 |
| --- | --- |
| Native Subagent restriction | provider tool list = `['run_code']`，PTC SDK 不声明 delegation 名称，Host Layer 2 denial 角色隔离，child creation = 0；F1-A/F1-B/dispose/resume/unload 修复有专项测试。 |
| Stop / Queue / Handoff / Approval / Recovery / Evidence Causality | full suite + B3 decision/queue + M6 crash + M7 uninstall + M4/M5 headless 全绿；本轮未改这些业务合同。 |
| M8-B crash / 等效安全证据 | `e2e:m6:crash` 11/11（真实 SIGKILL，uncertain 不重放）；M7 uninstall/archive 159/159（1 N/A）。未重跑视觉矩阵，产品 UI 未改。 |
| Queue timing flake | 失败 run `4411ff86-63b1-4b57-82f8-f5b4977d92ea`：`m8-b3-native-task-decision-queue` 在 coverage 负载下等待第二域输入超时（35 s）。该测试未被修改、超时未放宽；最终 run `1043009e…` 与普通 full suite 均通过。保留失败 run 作为证据。 |
| Runtime lanes 与最终 candidate | M3/M4/M5 headless、M5 lock、M6 crash、M7 uninstall 在最终产品源码语义上运行（之后仅有注释/文档编辑）；packed smoke 32/32 在 exact tarball `844e6bef…` 上运行；final `verify:all` 在最终源码上重建并重跑 full suite。 |
| Coverage fingerprints | formal run `1043009e-9e70-4b22-a570-d4a013100e12`；product `f0c56df5…`；engineering `13e8dfa7…`；coverage source `a0b5a25e…`；test harness `e13223ff…`；scope manifest/policy/resolved 与 identity 记录一致。 |
| M8CE-01～38 | [Acceptance Ledger](./m8-c-acceptance-ledger.md) 全部 VERIFIED / CLOSED；无新增例外。 |

**Finding**：无安全合同阻断；无通过弱化断言获得的 PASS。

## 结论

PC-01～04 通过，无源码/测试阻断。M8-DEBT-01/02 可正式 CLOSED；M8-C 可以 COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS 状态进入提交与推送。

# M8-C — Runtime & Resource Optimization 实施计划

> 唯一 M8-C implementation plan（现已归档）。M8-C 的进度、证据入口与验收账本以本文件及其链接报告为准；跨版本状态仍以 [Roadmap](../../roadmap/README.md) 为唯一真源。预提交核查见 [m8-c-precommit-audit.md](../../reference/m8-c-precommit-audit.md)。

## Goal

在不降低 M8-B 已接受产品、安全与运行时合同的前提下：

1. 关闭 **M8-DEBT-01**（PTC Evidence Index 无界容量与 O(全局) 读取）；
2. 关闭 **M8-DEBT-02**（Projection 高频全历史读取与重复查询）；
3. 建立 Fusion Runtime Resource Lifecycle 的明确所有权与回收合同；
4. 关闭 M8-B 提交后发现的 **Native Subagent Restriction 生命周期风险**；
5. 形成可重复、同口径、可审查的 Entry/Final 性能与资源证据；
6. 完成正式 Coverage（Incremental/Cumulative exact 100%×4、Historical PASS）、Engineering Gate 与统一 Packed Candidate。

本计划**不是** UI 开发轮次，也不是 Fusion 架构重写轮次。

## Entry baseline（2026-12-08 实测）

| 项 | 值 |
| --- | --- |
| Repository | `cherrchen/dsh-fusion-preset` |
| Branch | `main` |
| Entry HEAD | `71f9fedc9017c35ed2cc2c586b3081278ea78504` |
| Working tree | clean at entry |
| Version | `v0.0.0` |
| DSH | exact `0.2.2-rc.5` |
| Schema / Wire / Handoff | v12 / v2 / v1 |
| M8-B final packed candidate | `2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6`（543,027 B / 122 members） |
| M8-B final formal sealed run | `ccc060b9-028b-4b27-b713-76104cdb717b` |
| Accepted Coverage Baseline | `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` |
| Incremental base | `71f9fedc9017c35ed2cc2c586b3081278ea78504` |
| Cumulative base | `01ebeae7924aa33a8c16e87595fe7bbb72c41403` |

## C0～C4 工作包

### C0 — Entry Audit & Performance Baseline

- 建立唯一 active plan（本文件）。
- 保留 M8-A 历史 benchmark/artifact 身份；新增 M8-C benchmark：
  - `tests/bench/m8-c-evidence-index.bench.ts`
  - `tests/bench/m8-c-projection.bench.ts`
- 覆盖 Evidence Index 的 300 / 3,000 / 15,000 / 30,000 规模、固定目标 Session + 其他域历史、固定活动规模 + 连续结束、pending/matched 比例、ingest/lookup/records/release/rehydration、Heap/RSS/逻辑对象数。
- 覆盖 Projection 的完整 `coordinator.snapshot()`、实际 `buildProjection()`、实际 `publishProjection()`、Statistics fold、单/多 Lead、0/100/1,000/5,000 Audit 行、SQL 次数/重复次数/物化行数、snapshot payload 与真实 Projection payload、revision/append 次数、P50/P95/P99。
- SQL Query Plan Audit：真实生产 SQL + 参数形态 + 有代表性 fixture 的 `EXPLAIN QUERY PLAN`；保存 inventory。
- Native Subagent Restriction 定向核查（F1-A/F1-B、同 Session dispose/resume、unload/reinstall、角色隔离、普通 Session/Agent Team 无污染）。
- 文档状态有限同步：Roadmap zh/en 总览、Technical Design H.2、historical-exceptions 生效状态、bundle description。

### C1 — PTC Evidence Index Optimization

- 按 Native Session 分桶，pending/matched 分离；`records(sessionId)` 只读该 Session。
- 明确 release 合同：只有已完成因果关联、durable 事实已提交且不再参与合法匹配的记录可回收；Session/域结束释放 bucket；插件 teardown 全量释放。
- 不引入第二套持久化证据权威；缺失时从 SQLite durable facts 重建。
- 未决记录禁止 TTL/LRU 静默丢失。
- 正确性矩阵覆盖：正常/乱序/重复配对、同名同参独立调用、跨 Session 相同 subCallId、Root/Parent/Sub、pending/matched 回收边界、迟到结果、Stop/steering 后结果、durable commit 失败、域释放/恢复、重建失败保守行为、普通 Session 不污染、多域隔离。
- 负向路径断言无 acceptance/handoff/provider wake/durable 副作用。

### C2 — Projection Read & Publication Optimization

- 建立每个 Projection 字段的来源矩阵与消费者清单。
- 强制顺序：重复读取消除 → 窄读取 → SQL/Index → 活动/冷历史分离 → 语义去重 →（仅在必要时）Host Cache →（未经授权不引入）Incremental Read Model。
- 完整 snapshot 作为诊断/恢复/审计接口保留。
- 优化前后语义对照 Oracle：blank/first-init、active/idle、七类 Handoff、Approval、Recovery、Plan/Batch/Task、Stop/continuation、Queue、Continue A/New B、历史 Sidekick、多 Lead、Statistics、Model/Effort、Archive/restart/reconnect、unload/reinstall、并发/stale async。
- 验收：消除已识别重复查询；冷历史不进入高频读取；固定必要事实规模下成本不随无关历史线性增长；同口径延迟改善；无业务/安全退化。

### C3 — Runtime Resource Lifecycle & Stress

- 资源所有权清单（Owner / Authority / Creation / Retention / Release / Rebuild / Race / Oracle），覆盖 M8-B 引入的 Map/Set、Agent Handle、AbortSignal、异步 fold、Timer、Subscription、Projection/Statistics Cache、Evidence Index、Approval hold、Queue identity、Native Capability disposer、SQLite 句柄。
- 仅做最小进程内治理；不删除仍承担 replay protection / generation fencing / approval isolation / 合法业务义务的状态。
- Stress：固定 Lead 大量任务、多域并发、多 Sidekick 创建/结束、大量 PTC evidence、连续 Stop/New Send/Queue Release、Approval wait/取消、Recovery/restart、Archive/restore、Agent dispose/resume、unload/reinstall、重复 cycle 后稳定态、长历史持续 Projection。
- 结论必须结合所有权、活动规模、逻辑对象数量；不得仅凭 RSS/heap 曲线判定泄漏或释放。

### C4 — Integration & Final Revalidation

- 同一 Entry/Final source identity、dataset、harness、environment、build/artifact identity 的 Before/After 复验；独立进程、预热、多轮、样本数与异常值规则。
- 明确区分：合成微基准 / 真实 SQLite+Coordinator benchmark / 真实 Host 生产调用路径 / packed Host 长期运行。
- 重跑受影响的真实生产路径：authority、evidence causality、handoff、plan、stop/queue、continuation、approval/recovery、restart/crash、writer lock、ordinary session、agent team、subagent restriction、unload/reinstall、workbench history/statistics/projection reconnect。
- 未受影响 lane 可 `RETAINED WITH JUSTIFICATION`，但须有实际影响分析与来源身份。
- 正式 Coverage：Incremental 与 Cumulative exact 100%×4；Historical PASS（0/0/0/0）；不接受新例外。
- `pnpm verify:all`、`pnpm compat:check`、`pnpm coverage:scope --audit`、`pnpm docs:check`、`git diff --check`、正式 sealed run 四项资格门。
- 最终冻结源码双 pack 一致性、真实 `dsh plugin add` 隔离安装、统一 packed candidate 身份。

## M8-DEBT traceability

| Debt | 原始 Finding | 实现入口 | 主要 Oracle | 关闭判据 |
| --- | --- | --- | --- | --- |
| M8-DEBT-01 | ChatGPT CR-06 | `packages/host/src/evidence.ts`、`service.ts` ingest/lifecycle | `tests/unit/evidence*.spec.ts`、`tests/native/ptc-integration.spec.ts`、M8-C evidence bench | 每 Session 读取与全局规模无关；pending 不丢；可回收对象实际释放；可重建；F3 因果链保持 |
| M8-DEBT-02 | Astra M10 | `coordinator.snapshot`、`service.buildProjection/publishProjection/scheduleStatsFold` | Projection semantic Oracle、`tests/native/m7-projection.spec.ts`、M8-C projection bench | 重复查询=0；冷历史不进入高频路径；固定事实规模成本不随无关历史线性增长；语义等价 |

## 不变量

- 保持 M8-B 全部冻结合同（Mapping A、原生 Composer/Selector、FALLBACK_EXPLICIT_FUSION_STOP、Statistics FALLBACK_C、Sidekick 只读 Workbench、Seven Handoff、Global Plan/Native Todo 分离、Approval/Recovery/Agent Team、Stop 代际、Queue Release/FIFO、角色级 Native Subagent 封禁）。
- SQLite 是唯一业务权威；Evidence Index / Projection Cache 均为派生、可丢弃、可从 durable facts 重建。
- 不改变 Schema/Wire/Handoff 版本；不新增持久化 Read Model；不引入数据保留/删除政策；不修改上游 DSH；不调用付费 Provider；不发布 npm。
- 不为释放资源删除 replay protection、generation fencing、approval isolation 或合法业务义务状态。
- 真实生产结果与合成微基准分开报告，不混合平均。

## 测量方法

1. **Evidence Index**：独立 `PtcEvidenceIndex` 实例；确定性 dispatch 事件；固定目标 Session 证据量、变化无关域历史；pending 比例；连续 release/rehydrate；Node `process.memoryUsage()` 与逻辑对象计数；P50/P95/P99。
2. **Projection**：真实 SQLite + 真实 `FusionStore` + 真实 `FusionCoordinator.snapshot()`；真实 harness 的 `buildProjection`/`publishProjection`；SQL 计数通过 benchmark 进程内对 `node:sqlite` 语句执行的测试级 trace（不进入生产代码）；payload 分别测量完整 snapshot 与真实 wire view。
3. **Host/stress**：真实 DSH testkit Host、真实 SQLite、Scripted Provider；固定时长/轮次；记录逻辑对象数、SQL、CPU/heap/RSS、provider request、CleanupOutcome。
4. **比较口径**：同一 harness、同一数据集 identity、同一环境；预热后多轮；报告样本数、离散度与异常值处理；不以最快单次为结果。

## 验收矩阵（M8CE-01～38）

> 下表保留开工时的义务合同；最终逐项状态与证据以 [M8-C Acceptance Ledger](../../reference/m8-c-acceptance-ledger.md) 为准（M8CE-01～37 = VERIFIED，M8CE-38 = ACCEPTED）。

| ID | 义务 | 初始状态 |
| --- | --- | --- |
| M8CE-01 | Entry baseline identity | IN PROGRESS |
| M8CE-02 | M8-B frozen contracts | PENDING |
| M8CE-03 | 当前性能基线 | PENDING |
| M8CE-04 | SQL query plan inventory | PENDING |
| M8CE-05 | Native Subagent lifecycle finding | PENDING |
| M8CE-06 | Resource ownership inventory | PENDING |
| M8CE-07 | Evidence causality dependency | PENDING |
| M8CE-08 | Evidence domain partition | PENDING |
| M8CE-09 | Session-local lookup complexity | PENDING |
| M8CE-10 | Pending evidence preservation | PENDING |
| M8CE-11 | Safe matched evidence reclamation | PENDING |
| M8CE-12 | Domain lifecycle release | PENDING |
| M8CE-13 | Durable rehydration equivalence | PENDING |
| M8CE-14 | Duplicate/late/ambiguous evidence | PENDING |
| M8CE-15 | Evidence benchmark improvement | PENDING |
| M8CE-16 | Projection dependency matrix | PENDING |
| M8CE-17 | Duplicate query elimination | PENDING |
| M8CE-18 | Narrow projection reads | PENDING |
| M8CE-19 | Query plan / index validation | PENDING |
| M8CE-20 | Hot/cold separation | PENDING |
| M8CE-21 | Publication deduplication | PENDING |
| M8CE-22 | Cache invalidation or justified omission | PENDING |
| M8CE-23 | Projection semantic equivalence | PENDING |
| M8CE-24 | Projection benchmark improvement | PENDING |
| M8CE-25 | Statistics / History completeness | PENDING |
| M8CE-26 | Queue / Stop lifecycle preservation | PENDING |
| M8CE-27 | Runtime resource release | PENDING |
| M8CE-28 | Long-running stability | PENDING |
| M8CE-29 | Multi-domain isolation | PENDING |
| M8CE-30 | Restart / unload / reinstall | PENDING |
| M8CE-31 | M8-DEBT-01 closure | PENDING |
| M8CE-32 | M8-DEBT-02 closure | PENDING |
| M8CE-33 | Incremental / Cumulative Coverage | PENDING |
| M8CE-34 | Historical Regression | PENDING |
| M8CE-35 | Formal sealed run / Engineering | PENDING |
| M8CE-36 | Unified Packed Candidate | PENDING |
| M8CE-37 | Documentation / Evidence / Cleanup | PENDING |
| M8CE-38 | Final maintainer review readiness | PENDING |

状态语义：`PENDING` / `IN PROGRESS` / `VERIFIED-CANDIDATE` / `CLOSED-CANDIDATE`（等待维护者最终签收）/ `BLOCKED`。

## 风险与维护者决策边界

- 任何 Schema/Wire/Handoff 版本或迁移合同改动 → 停止该变更，提交最小决策包。
- 任何持久化 Read Model / 事件溯源 / 第二业务权威 → 需维护者授权。
- 任何 Evidence Causality 或验收资格语义变化 → 需维护者裁决。
- 任何历史数据删除/保留政策 → 归 M8-D，除非另获授权。
- 性能与正确性冲突且无法在现有边界内解决 → 提交最小决策包。
- 已测量风险：Projection 窄读取若遗漏某消费者字段会改变 UI 语义；Evidence release 若在迟到结果前回收会重复计为工作证据。两者都必须由语义 Oracle 与负向测试守住。

## Evidence Index（本计划）

- Entry performance baseline：`docs/reference/m8-c-entry-baseline.md`
- SQL query plan inventory：`docs/reference/m8-c-query-plan-audit.md`
- Resource ownership inventory：`docs/reference/m8-c-resource-ownership.md`
- Native Subagent lifecycle finding/fix：`docs/reference/m8-c-native-subagent-lifecycle.md`
- Evidence Index design/verification：`docs/reference/m8-c-evidence-index.md`
- Projection design/verification：`docs/reference/m8-c-projection.md`
- Before/After performance：`docs/reference/m8-c-performance-report.md`
- Acceptance ledger：`docs/reference/m8-c-acceptance-ledger.md`
- Final verification：`docs/reference/m8-c-final-report.md`

## Progress

- 2026-12-08：Entry audit 开始；HEAD 核实为 `71f9fed…`；工作树 clean。
- 2026-12-08：C0 完成（entry baseline、query plan inventory、subagent lifecycle、文档状态同步）。
- 2026-12-08：C1/C2 完成候选实现与同口径复测；M8-DEBT-01/02 = VERIFIED / CLOSURE CANDIDATE。
- 2026-12-08：C3 完成 resource ownership、最小释放修复与 stress。
- 2026-12-08：C4 完成 formal sealed run `1043009e…`（四门 PASS）、Incremental/Cumulative 100%×4 CLEAN、Historical PASS、Engineering Gate PASS、packed candidate `844e6bef…`。
- 2026-12-08：真实 Host 回归 lanes：M4 headless 118/118、M5 headless 54/54、M3 headless all、M5 lock 33/33、M6 crash 11/11、M7 uninstall/archive 159/159（1 N/A）、packed install smoke 32/32。
- 最终状态：**COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-08）**；M8-DEBT-01/02 = **CLOSED**；Commit / Push 按授权执行；tag / release / publish **NOT EXECUTED**；plan 已归档。
- 逐项状态：[m8-c-acceptance-ledger.md](../../reference/m8-c-acceptance-ledger.md)；最终报告：[m8-c-final-report.md](../../reference/m8-c-final-report.md)。

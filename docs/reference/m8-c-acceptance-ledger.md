# M8-C Acceptance Ledger（M8CE-01～38）

> 唯一 M8-C 验收账本。状态语义：`PENDING` / `IN PROGRESS` / `VERIFIED` / `CLOSED-CANDIDATE`（等待维护者最终签收）/ `RETAINED` / `BLOCKED`。测试总数不替代逐项义务。

| ID | 验收义务 | 生产实现 | Oracle / 证据 | 实际 run / identity | 判定 | 剩余限制 |
| --- | --- | --- | --- | --- | --- | --- |
| M8CE-01 | Entry baseline identity | — | `git rev-parse HEAD`；clean worktree | `71f9fed…` | VERIFIED | M8-B candidate `2656ad2c…` 仅作入口参考 |
| M8CE-02 | M8-B frozen contracts | 未改变产品合同 | full suite + M6/M7/B1/B2/B3 lanes + real-host headless/lock/crash/uninstall | 122 files / 1209 tests / 1208 passed / 1 skipped；M4 118/118、M5 54/54、M3 all、lock 33/33、crash 11/11、uninstall 159/159（1 N/A）、packed 32/32 | VERIFIED | 视觉组合不重跑，见 §Retained |
| M8CE-03 | 当前性能基线 | — | [entry baseline](./m8-c-entry-baseline.md) | `evidence/m8-c/bench/*.entry.json` | VERIFIED | 单次采样、未强制 GC |
| M8CE-04 | SQL query plan inventory | — | [query plan audit](./m8-c-query-plan-audit.md) | 32 plans / 0 EXPLAIN failure | VERIFIED | 不新增索引（migration 边界） |
| M8CE-05 | Native Subagent lifecycle finding | `service.ts`、`native-capabilities.ts` | [lifecycle report](./m8-c-native-subagent-lifecycle.md)；`tests/native/m8-c-native-subagent-lifecycle.spec.ts` | F1-A/F1-B/dispose/unload 全部 PASS | VERIFIED | Agent Team 真实工作台不重跑（existing lane） |
| M8CE-06 | Resource ownership inventory | — | [resource ownership](./m8-c-resource-ownership.md) | 所有权矩阵 | VERIFIED | Stop/Queue occurrence 保留（见 M8CE-26） |
| M8CE-07 | Evidence causality dependency | `evidence.ts` 记录结构不变 | F3 lanes、PTC integration、PF-08 | full suite | VERIFIED | 无新验收资格 |
| M8CE-08 | Evidence domain partition | per-Session bucket | unit evidence + multi-domain cases | PASS | VERIFIED | 按 Native Session，不按 Lead 合并 |
| M8CE-09 | Session-local lookup complexity | `records()` 桶内读取 | bench：30k lookup 0.083 ms；foreign 0.0063 ms | `evidence-index.final.json` | VERIFIED | 活动 Session 容量随自身调用数 |
| M8CE-10 | Pending evidence preservation | `releaseSession` 默认拒绝 pending | unit pending release / terminal release | PASS | VERIFIED | 无限 pending 无固定上界 |
| M8CE-11 | Safe matched evidence reclamation | 终态整桶释放 | dispose/unload tests；bench release | PASS | VERIFIED | 不在 live Session 内回收 matched（迟到 result 去重需要额外 tombstone 权威） |
| M8CE-12 | Domain lifecycle release | Agent dispose + plugin teardown | lifecycle/stress | PASS | VERIFIED | 域结束但 Agent 存活时不提前释放 |
| M8CE-13 | Durable rehydration equivalence | `rehydrate` + service lazy rebuild | unit rehydrate；empty scope | PASS | VERIFIED | 无 live Agent 时返回空（不猜测） |
| M8CE-14 | Duplicate/late/ambiguous evidence | result-first 不降级；duplicate 单条 | unit matrix | PASS | VERIFIED | Ambiguous 不获得新验收资格 |
| M8CE-15 | Evidence benchmark improvement | — | [performance report](./m8-c-performance-report.md) | Entry/Final artifacts | VERIFIED | 不同 harness 的 M8-A 数字仅参考 |
| M8CE-16 | Projection dependency matrix | `projectionFacts` | [projection report](./m8-c-projection.md) §1 | PASS | VERIFIED | — |
| M8CE-17 | Duplicate query elimination | snapshot 合并；publication 一次 facts；decision 复用 | `tests/unit/m8-c-projection-facts.spec.ts`；service bench 0 duplicate | PASS | VERIFIED | 完整 snapshot 内部 revision 展开按行执行 |
| M8CE-18 | Narrow projection reads | `projectionFacts` + store 窄查询 | facts vs snapshot oracle | PASS | VERIFIED | 冷表仍可被显式 snapshot 读取（诊断） |
| M8CE-19 | Query plan / index validation | 无 schema/index 变更 | 32 plans；0 SCAN | PASS | VERIFIED | 新索引需 migration 授权 |
| M8CE-20 | Hot/cold separation | publication 不读 cold tables | production SQL capture；cold audit bench | PASS | VERIFIED | 完整 snapshot 保留 |
| M8CE-21 | Publication deduplication | 既有 semantic JSON + revision | 20 次重复 publication，0 append | PASS | VERIFIED | 时间戳不参与语义 |
| M8CE-22 | Cache invalidation or justified omission | taskDecisionCache（seq）；stats signature；unload | decision/queue lanes；stress | PASS | VERIFIED | 首次 fold 成本 |
| M8CE-23 | Projection semantic equivalence | 同一 composition 代码 + facts | facts vs snapshot + M7/B2 lanes | PASS | VERIFIED | 视觉 UI 不重跑 |
| M8CE-24 | Projection benchmark improvement | — | [performance report](./m8-c-performance-report.md)；Entry/Final 同路径 service bench | publication warm 0.947→0.222 ms；+5k cold 21.036→0.224 ms；SQL 74→9、duplicate 52→0 | VERIFIED | 完整 snapshot 4.536→5.049 ms 为诊断接口，不宣称提升 |
| M8CE-25 | Statistics / History completeness | fold 仍读全部历史 scope | M7 stats / B2 statistics lanes | PASS | VERIFIED | stats fixture 不重跑 packed 视觉 |
| M8CE-26 | Queue / Stop lifecycle preservation | 未改变 occurrence identity | B3 task decision/queue lanes；full suite | PASS | VERIFIED | Stop/Queue 用户 occurrence 集合进程内保留（M8-D 保留政策） |
| M8CE-27 | Runtime resource release | restriction/guard/evidence/caches | [resource ownership](./m8-c-resource-ownership.md) §2 | PASS | VERIFIED | 见 M8CE-26 |
| M8CE-28 | Long-running stability | stress | 3 Lead × 5 turns；5000 cold + 20 publish | PASS | VERIFIED | 有限时长，非 24h soak |
| M8CE-29 | Multi-domain isolation | per-domain 读取/证据桶 | facts oracle；second-domain bench；B1 BB-07 | PASS | VERIFIED | — |
| M8CE-30 | Restart / unload / reinstall | unload disposer + reinstall re-evaluate | lifecycle/stress；M7 restart lane | PASS | VERIFIED | 不重跑完整 packed Host 视觉 |
| M8CE-31 | M8-DEBT-01 closure | evidence index | 本账本 M8CE-07～15；PC-01 | **CLOSED / VERIFIED** | 维护者 2026-12-08 接受 | 跨 Batch matched 保留；pending 无固定上界 |
| M8CE-32 | M8-DEBT-02 closure | projection path | 本账本 M8CE-16～25；PC-02/03 | **CLOSED / VERIFIED** | 维护者 2026-12-08 接受 | 完整 snapshot 保留为诊断接口 |
| M8CE-33 | Incremental / Cumulative Coverage | — | formal sealed run `1043009e…`；diff `--base 71f9fed…` / `01ebeae…` | Incremental 201/201·101/101·39/39·155/155 CLEAN；Cumulative 2461/2461·2182/2182·448/448·1954/1954 CLEAN | VERIFIED | — |
| M8CE-34 | Historical Regression | — | `pnpm coverage:check` on `1043009e…` | PASS（0/0/0/0；11 exact mappings；exit 0） | VERIFIED | Accepted Baseline 未改变 |
| M8CE-35 | Formal sealed run / Engineering | — | sealed run `1043009e…`；`verify:all` / `compat:check` / `scope --audit` / `docs:check` / `git diff --check` | 四门 PASS；Engineering exit 0 | VERIFIED | — |
| M8CE-36 | Unified Packed Candidate | — | 双 pack 字节一致；隔离 `dsh plugin add`；installed hashes 一致 | SHA-256 `844e6bef…`；548,338 B / 122 members | VERIFIED | 完整视觉矩阵 RETAINED |
| M8CE-37 | Documentation / Evidence / Cleanup | — | `pnpm docs:check` / `git diff --check` / evidence index | 0 errors / 0 warnings；link audit PASS | VERIFIED | — |
| M8CE-38 | Final maintainer review readiness | — | [final report](./m8-c-final-report.md)；[pre-commit audit](./m8-c-precommit-audit.md) | **ACCEPTED** | Commit `e43e5f1…` / Push 已执行；CI docs-link 失败已由 closeout commit 修复 | tag / release / publish NOT EXECUTED |

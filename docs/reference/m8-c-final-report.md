# M8-C Final Verification Report

> 唯一 M8-C 最终报告入口。验收账本：[m8-c-acceptance-ledger.md](./m8-c-acceptance-ledger.md)；实施计划：[2026-12-08-m8-c-runtime-resource-optimization.md](../plans/completed/2026-12-08-m8-c-runtime-resource-optimization.md)。

## 1. 总体判定

```text
M8-B                     = COMPLETED / ACCEPTED
M8-C                     = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS
M8-DEBT-01               = CLOSED
M8-DEBT-02               = CLOSED
Runtime Resource Safety  = VERIFIED
Historical Regression    = PASS
Incremental Coverage     = EXACT 100% x4
Cumulative Coverage      = EXACT 100% x4
Formal Verification      = PASS
Engineering Verification = PASS
Commit                    = EXECUTED (e43e5f1…)
M8-D                      = NOT STARTED
M8-E / F / G              = NOT STARTED
G8                        = NOT RUN
M9                        = NOT AUTHORIZED
Project Version           = v0.0.0
```

G8-04 仅记录 M8-C 建立的候选证据；整体 G8 仍未运行。

## 2. Entry / Final identity

| 项 | 值 |
| --- | --- |
| Entry HEAD | `71f9fedc9017c35ed2cc2c586b3081278ea78504`（clean） |
| Final working tree | Implementation commit `e43e5f1…` 已 commit/push；docs closeout commit 紧随其后；最终源码身份见覆盖 sealed run `1043009e-9e70-4b22-a570-d4a013100e12` 的 source fingerprint |
| Final product source fingerprint | `f0c56df5a4ce5680252f17a6fadde6d55f8fa12175e4f590d72ca4112270807d`（最终 formal run 记录；以该 run manifest 为准） |
| DSH | exact `0.2.2-rc.5` |
| Schema / Wire / Handoff | v12 / v2 / v1（未改变） |
| Accepted Coverage Baseline | `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（未改变） |
| Incremental base | `71f9fed…` |
| Cumulative base | `01ebeae7924aa33a8c16e87595fe7bbb72c41403` |

## 3. C0～C4 完成矩阵

| 工作包 | 内容 | 判定 |
| --- | --- | --- |
| C0 | Entry baseline、SQL query plan、Native Subagent lifecycle、文档状态同步 | COMPLETED |
| C1 | PTC Evidence Index 分桶、释放、重建 | COMPLETED / VERIFIED |
| C2 | Projection 重复读取消除、窄读取、decision memo、hot/cold 分离 | COMPLETED / VERIFIED |
| C3 | Resource ownership、最小释放修复、stress | COMPLETED / VERIFIED |
| C4 | Integration、Formal Coverage、Historical、Engineering、Packed Candidate | COMPLETED（见 §10–§13） |

## 4. Native Subagent Restriction

- **F1-A**（默认 Standard → 选 Fusion → 首请求）：入口缺失 restriction；修复后在 preset selection / 首次 claimed 边界安装。
- **F1-B**（默认 Fusion → 选 Standard → 首请求）：入口 stale restriction 污染普通 Session；修复后在 preset change 时 lift。
- **Dispose/resume**：入口按 Session id 去重导致新 Agent 不安装；修复后 per-Agent disposer，dispose 释放、resume 重装。
- **Unload/reinstall**：入口 restriction 不随插件释放；修复后 unload 释放全部本实例 disposer，reinstall 对 live Agent 重新评估。
- 普通 Native Session / Agent Team 不受影响；Layer 2 execution denial 保持。

证据：[m8-c-native-subagent-lifecycle.md](./m8-c-native-subagent-lifecycle.md)；测试 `tests/native/m8-c-native-subagent-lifecycle.spec.ts`（4/4）。

## 5. M8-DEBT-01 关闭证据

| 证据 | 结果 |
| --- | --- |
| per-Session bucket | `records()` O(该 Session) |
| 30,000 条 lookup P50 | Entry 0.303 ms → Final 0.083 ms |
| 固定 3,000 + 30,000 无关历史 | Entry 0.378 ms → Final 0.0063 ms |
| pending 保护 | 正常 release 拒绝 pending；terminal 才允许 |
| release/rehydrate | 10 Session 释放；pending 拒绝 1；rehydrate 100 条 |
| F3 causality / PF-08 | full suite + 专项通过 |
| 判定 | **M8-DEBT-01 = VERIFIED / CLOSURE CANDIDATE** |

设计：[m8-c-evidence-index.md](./m8-c-evidence-index.md)。

## 6. M8-DEBT-02 关闭证据

| 证据 | 结果 |
| --- | --- |
| `snapshot()` list reads | 22 → 19；duplicate 3 → 0 |
| production publication | 9 SQL / 0 duplicate (sql, params) |
| production publication Entry→Final（同路径） | SQL 74→9；duplicate 52→0；warm P50 0.947→0.222 ms；+5k cold P50 21.036→0.224 ms |
| Final 内部 cold audit 0 → 5,000 | SQL 形状不变；P50 0.222→0.224 ms（表示 cold history 不再改变延迟） |
| `projectionFacts` @5,000 audit | 0 materialized rows；P50 0.078 ms（snapshot 5.05 ms） |
| `taskDecisionOf` @5,000 audit | 4.278 ms → 0.0185 ms（seq memo） |
| 语义等价 | facts vs snapshot + M7/B2/B3 lanes |
| 判定 | **M8-DEBT-02 = VERIFIED / CLOSURE CANDIDATE** |

设计：[m8-c-projection.md](./m8-c-projection.md)。

## 7. Before/After 性能

完整表：[m8-c-performance-report.md](./m8-c-performance-report.md)。核心：

| Metric | M8-A Historical | M8-C Entry | M8-C Final | Verdict |
| --- | ---: | ---: | ---: | --- |
| Evidence 30k lookup P50 | 3.259 ms | 0.303 ms | 0.083 ms | PASS |
| Evidence foreign-history lookup | — | 0.378 ms | 0.0063 ms | PASS |
| Projection snapshot @5k audit P50 | 5.748 ms | 4.536 ms | 5.049 ms（诊断接口） | RETAINED（+0.5 ms，不宣称提升） |
| Production publication warm P50 | — | 0.947 ms | **0.222 ms** | PASS（同路径） |
| Production publication @5k audit P50 | — | 21.036 ms | **0.224 ms** | PASS（同路径） |
| Publication SQL / duplicate | — | 74 / 52 | **9 / 0** | PASS |
| Projection materialized cold rows | — | 5,000+ | 0 | PASS |

## 8. SQL Query Plan

- 32 条真实生产 SQL，0 个全表 `SCAN`；全部使用主键或已有复合索引。
- 未新增索引/schema：新增 `(lead, event_type, seq)` 属于 migration 决策边界；M8-C 用 audit high-water mark memo 消除高频成本。
- 完整 inventory：[m8-c-query-plan-audit.md](./m8-c-query-plan-audit.md)。

## 9. Resource / Stress

- 所有权矩阵：[m8-c-resource-ownership.md](./m8-c-resource-ownership.md)。
- 3 Lead × 5 真实 turn：per-turn 状态回 0；per-domain ≤ 3；restriction = live Fusion Agent 数。
- dispose/resume：restriction/guard 1→0→1；staged/resumed 随 Agent 释放。
- unload：restriction/evidence/stats/projection cache 全部清空；reinstall 重新评估。
- 不删除 Stop/Queue 用户 occurrence 集合（合法 replay protection）；记录为 M8-D 保留政策限制。

## 10. M8-B 回归

| Lane | 结果 |
| --- | --- |
| Full suite | 122 files / 1209 tests / 1208 passed / 1 skipped / 0 failed（最终 formal run） |
| `e2e:m4:headless` | **118/118** checks PASS（真实 Host M4 主链、双域 projection evidence 隔离） |
| `e2e:m5:headless` | **54/54** checks PASS（真实 Host M5 两批链） |
| `e2e:m3:headless` | **all checks PASS**（native effect receipt 完整） |
| `e2e:m5:lock` | **33/33** checks PASS（writer lock / stale marker） |
| `e2e:m6:crash` | **11/11** checks PASS（真实 SIGKILL；uncertain 不重放） |
| packed install smoke | **32/32** checks PASS（exact tarball 隔离安装） |
| `m7-uninstall.mjs` | **159/159** checks PASS（1 N/A；pending-approval 与 archive 生命周期、卸载/重装） |
| Projection / statistics / routing / decision / queue | 专项 + full suite PASS |
| Native restriction | 新旧 Oracle PASS |
| PF-08 / PTC integration | PASS |
| Queue/Stop occurrence | 语义未改变；B3 lanes PASS |
| 视觉 UI 组合 | **RETAINED**（本轮未改 UI/视觉；不重跑 Chromium 视觉矩阵） |
| packed Host / Chromium 集成 | 见 §13（受影响路径 smoke + install；完整视觉组合 RETAINED） |

## 11. Formal Coverage

最终 sealed run：`1043009e-9e70-4b22-a570-d4a013100e12`。

| 门 | 结果 |
| --- | --- |
| Test execution | PASS（122 files / 1209 tests，1208 passed / 1 skipped / 0 failed） |
| Suite completeness | PASS |
| Evidence integrity | PASS |
| Formal baseline eligibility | PASS |

| Changed-code | 结果 |
| --- | --- |
| Incremental（base `71f9fed…`） | statements 201/201、branches 101/101、functions 39/39、lines 155/155 = **100%×4 CLEAN** |
| Cumulative（base `01ebeae…`） | statements 2461/2461、branches 2182/2182、functions 448/448、lines 1954/1954 = **100%×4 CLEAN** |
| Historical Regression | **PASS**（0 regressions / 0 unverified / 0 anomalies / 0 unresolved；11 exact mappings；`verdict: PASS`） |
| Scope audit | OK（0 domain scope problems / 0 audit problems） |
| 新例外 | 0 |

失败的 diagnostic run 保留在 `coverage/` 历史中（例如 flaky queue timeout run），未混入最终证据。

## 12. Engineering Gate

| 命令 | 结果 |
| --- | --- |
| `pnpm verify:all` | 见 §12.1 |
| `pnpm compat:check` | 见 §12.1 |
| `pnpm coverage:scope --audit` | PASS（exit 0） |
| `pnpm docs:check` | 见 §12.1 |
| `git diff --check` | PASS（exit 0） |

### 12.1 执行结果

| 命令 | 结果 |
| --- | --- |
| `pnpm verify:all` | **PASS / exit 0**：lint、四包 typecheck、build、full test、smoke、pack:check、types:packed、smoke:packed |
| `pnpm compat:check` | **PASS / exit 0**：allowlist、peerDependencies、dev pin、installed tree 均为 `0.2.2-rc.5` |
| `pnpm coverage:scope --audit` | **PASS / exit 0**：0 domain scope problems / 0 audit problems |
| `pnpm docs:check` | **PASS**：0 errors / 0 warnings |
| `git diff --check` | **PASS / exit 0** |

补充：`pack:check` 报告 packed artifact complete；`types:packed` 在独立项目安装 tarball + 35 peers，严格 consumer type-check（`skipLibCheck` disabled）通过；`smoke:packed` 32/32。

## 13. Packed Candidate

| 项 | 值 |
| --- | --- |
| File | `dsh-fusion-preset-0.0.0.tgz` |
| SHA-256 | `844e6bef634d75033d470384b3861e345d9d6decb0889bb04278eb7f520ed901` |
| Size | 548,338 B |
| Members | 122 |
| Double pack | 两次独立 pack **字节一致** |
| Isolated install | `DSH_HOME=/tmp/m8c-dsh-home`，`dsh plugin --profile m8c add <tgz>` exit 0 |
| Installed identity | `lib/index.js` / `lib/client.js` SHA-256 与 tarball member 一致；`package.json` 字节一致 |
| Packed smoke | 32/32 PASS（同一 tarball 经 `dsh plugin add` 安装到 scratch profile） |
| 额外 instrumented build | 无；benchmark 使用最终源码，最终 artifact 由同一 build 产出 |

Machine-readable identity（gitignored，不随仓库提交）：`evidence/m8-c/packed-candidate/identity.json`。

> 说明：性能 benchmark 在本仓库最终源码/built module 上执行；packed artifact 通过 byte-identical build + 隔离安装 + composition smoke 证明身份，不把带 instrumentation 的 benchmark build 冒充产品 tarball。

## 14. 已执行 / Retained / NOT RUN / N/A

| 状态 | 项 |
| --- | --- |
| EXECUTED | full suite、coverage run/diff/check/scope、query plan、evidence/projection benchmarks、native restriction lifecycle、runtime stress/edge、M3/M4/M5 headless、M5 lock、M6 crash、M7 uninstall/archive、pack/install/smoke/type/declaration gates |
| RETAINED | M8-B 视觉截图与 109/109 视觉组合、完整 Chromium 主题/Locale/窄窗矩阵、TeamBoard 真实工作台、SIGKILL 8/8 历史 lane（未受本轮共享路径影响的部分）；未重新研究 Native Subagent UI |
| NOT RUN | M8-D 跨平台（Windows/Linux/WSL/SSH）、M9 真实模型、真实付费 Provider、G8 正式验收、24h soak |
| N/A | Native Activity Sentinel、Composer Fork、Fusion-owned Queue、Pause/Resume UI 重开 |

## 15. 文档与证据入口

- Active plan：`docs/plans/completed/2026-12-08-m8-c-runtime-resource-optimization.md`
- Entry baseline：`docs/reference/m8-c-entry-baseline.md`
- Query plans：`docs/reference/m8-c-query-plan-audit.md`
- Evidence index：`docs/reference/m8-c-evidence-index.md`
- Projection：`docs/reference/m8-c-projection.md`
- Resource ownership：`docs/reference/m8-c-resource-ownership.md`
- Subagent lifecycle：`docs/reference/m8-c-native-subagent-lifecycle.md`
- Performance：`docs/reference/m8-c-performance-report.md`
- Acceptance ledger：`docs/reference/m8-c-acceptance-ledger.md`

## 16. Remaining limitations

1. **Stop/Queue user occurrence sets** 保留在 Host 进程内；未建立 TTL/容量上限，删除需要 M8-D 数据保留政策。
2. **完整 `DomainSnapshot()`** 仍读取全历史；它是诊断/恢复接口，不是高频 publication 路径。
3. **首次 task-decision fold** 仍读取 filtered audit journal；cold audit 很大时首次成本约 0.4 ms，之后 flat。
4. **索引/schema** 未改变；`latestPlan` / `latestUserTask` / `recentHandoffs` 仍有 TEMP B-TREE 排序。
5. **无限 pending PTC 工作量** 不承诺固定内存上界；只承诺正常 release 不静默丢弃 pending。
6. **视觉/浏览器组合** 未在本轮重跑（产品 UI 未改）；按影响分析 RETAINED。
7. **M8-DEBT-01/02** 状态为 CLOSURE CANDIDATE，等待维护者最终签收。
8. **G8-04** 仅建立候选证据，整体 G8 未运行。

## 17. 维护者决定（2026-12-08 已记录）

1. **ACCEPTED**：M8-DEBT-01/02 正式 CLOSED。
2. **ACCEPTED**：不新增 schema/index；不建立数据保留政策（M8-D）。
3. **ACCEPTED**：M8-B 视觉证据复用；不要求 24h soak。
4. **AUTHORIZED**：Commit 与 Push；tag / release / publish 仍禁止。

预提交核查记录：[m8-c-precommit-audit.md](./m8-c-precommit-audit.md)。

## 18. Commit / Push

| 项 | 值 |
| --- | --- |
| Implementation commit | `e43e5f149aac1b0ee1edbfc440e87b8b2856880d` |
| Parent | `71f9fedc9017c35ed2cc2c586b3081278ea78504` |
| Subject | `perf(fusion): complete M8-C runtime and resource optimization` |
| Commit URL | `https://github.com/cherrchen/dsh-fusion-preset/commit/e43e5f149aac1b0ee1edbfc440e87b8b2856880d` |
| Push | `71f9fed..e43e5f1 main -> main`（origin/main 实际 HEAD 已核实为 `e43e5f1…`） |
| CI（implementation commit） | **FAILURE**：三个 verify job 均在 `pnpm docs:check` 失败；根因是文档 Markdown 链接指向 gitignored `evidence/m8-c/`（本地存在、fresh checkout 不存在）。已修复为代码路径文本，并随 docs closeout commit 推送。 |
| Docs closeout commit | 记录本文件的最终验收/CI 状态；见最终推送后的远端历史 |
| Tag / Release / Publish | **NOT EXECUTED** |
| Plan archive | **EXECUTED**（`docs/plans/completed/2026-12-08-m8-c-runtime-resource-optimization.md`） |

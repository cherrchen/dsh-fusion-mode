# M8-C Before/After Performance Report（C4 / M8CE-15 / M8CE-24）

> 口径：同一 benchmark harness、同一数据集形态、同一机器与 Node；Entry = `71f9fed…`，Final = M8-C 最终源码（packed candidate 身份见 [final report](./m8-c-final-report.md)）。M8-A 数据仅作历史参考，不与 M8-C 数字混合平均。

## 1. 环境与样本

| 项 | 值 |
| --- | --- |
| 环境 | macOS Darwin arm64；Node v24.18.0；vitest 4.1.12 |
| Entry | `71f9fedc9017c35ed2cc2c586b3081278ea78504` |
| Final | M8-C 最终工作树（见 final report 的 source identity） |
| 数据集 | Evidence：确定性 synthetic dispatch；Projection：真实 SQLite，固定 live facts + 增长 cold audit（0/100/1,000/5,000） |
| 样本 | 每 tier 20–30 次 publication/lookup；benchmark 进程未强制 GC；报告 P50/P95/P99，不取最快单次 |
| 采样边界 | coordinator snapshot 与 `projectionFacts` 为进程内真实调用；production publication 为真实 native testkit Host（SQL 由 `FusionDatabase.prepare` 进程内 trace 计数）。Entry production publication 在独立 `git worktree`（`71f9fed`）上运行同一 `m8-c-projection-service.bench.ts`，因此 Entry/Final 是同一路径、同一数据集、同一 harness |
| Entry artifact | `evidence/m8-c/bench/projection-service.entry.json` |
| Final artifact | `evidence/m8-c/bench/projection-service.final.json` |
| 异常值 | 保留原始 artifact，不用平均值掩盖单点退化；P99 中的 GC 抖动单独说明 |

## 2. Evidence Index

| Metric | M8-A Historical | M8-C Entry | M8-C Final | Change | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| 30,000 条单 Session lookup P50 | 3.259 ms | 0.303 ms | **0.083 ms** | −72.7% vs Entry | PASS |
| 3,000 目标 + 30,000 无关 lookup P50 | 1.169 ms（15,000 总量，25 Session） | 0.378 ms | **0.0063 ms** | −98.3% vs Entry | PASS |
| 0/3,000/30,000 无关历史的 lookup | — | 0.037 / 0.072 / 0.378 ms | 0.0045 / 0.0046 / 0.0063 ms | 与无关历史解耦 | PASS |
| 固定 1,000 条活动量 release | 不支持 | 不支持（保留 1,000） | 10 Session 释放；pending 拒绝 1；rehydrate 100 | 新增安全生命周期 | PASS |
| retained entries | 30,000 | 30,000 | 30,000（活动 Session）；结束 Session 释放 | 容量有界于活动 Session | PASS |

说明：M8-A 的 3.259 ms 是 30,000 条全局 Map 的单 Session 读取；M8-C Entry 的 0.303 ms 来自同一生产类的新 harness（数据集调用形态不同），因此真正的优化收益以 **Entry/Final** 比较为准。

## 3. Projection

### 3.1 Production publication（同路径 Entry/Final）

| Metric | M8-A Historical | M8-C Entry | M8-C Final | Change | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| Publication SQL / 次 | — | **74** | **9** | −87.8% | PASS |
| Duplicate `(sql, params)` / 次 | — | **52** | **0** | −100% | PASS |
| Warm P50 / P95 / P99 | — | 0.947 / 1.082 / 1.194 ms | **0.222 / 0.333 / 0.382 ms** | −76.6% P50 | PASS |
| +5,000 cold audit P50 / P95 / P99 | — | 21.036 / 24.159 / 30.706 ms | **0.224 / 0.347 / 0.394 ms** | −98.9% P50 | PASS |
| Cold audit materialization | — | 全量 audit + cold collections | **0 cold rows；SQL 形状不随 audit 增长** | −100% cold reads | PASS |
| Durable projection append（20 次重复 publication） | — | 0 新增 | 0 新增 | 语义去重保持 | PASS |

说明：`0.222 → 0.224 ms` 是 **Final 内部** warm → +5,000 cold audit 的同路径比较，表示 cold history 不再改变发布延迟；**不是** Entry→Final 的改进幅度。Entry→Final 的同路径改进是表中的 0.947 → 0.222 ms（warm）与 21.036 → 0.224 ms（cold）。

### 3.2 Full snapshot（诊断接口，保留）

| Metric | M8-A Historical | M8-C Entry | M8-C Final | Change | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| `snapshot()` list reads | 22.7 | 22 | 19 | −3 | PASS（重复读取消除） |
| `snapshot()` duplicate reads | ~3.7 | 3 | 0 | −100% | PASS |
| `snapshot()` materialized rows @5,000 audit | 5,167 | 5,000 | 5,000 | 0（by design） | RETAINED |
| `snapshot()` P50 @5,000 audit | 5.748 ms | 4.536 ms | 5.049 ms | +0.513 ms vs Entry | **RETAINED / diagnostic trade-off** |
| `taskDecisionOf` P50 @5,000 audit | — | 4.278 ms | **0.0185 ms** | −99.6% | PASS |

完整 `DomainSnapshot()` 仍是诊断、审计与适用恢复接口，保留全历史语义；其 5,000 audit 行的 P50 在 Entry/Final 间约 +0.5 ms（单次采样、未强制 GC 的 run-to-run 量级），**不宣称该接口有性能提升**。高频 publication 不再调用它。

### 3.3 Payload 口径

- 完整 snapshot 序列化：823 B（空域）至 1,238,608 B（5,000 audit 行），仅用于内存/诊断成本，**不是客户端传输量**。
- 真实 production wire view：该 task fixture 为 **1,118 B**；20 次重复 publication 追加 0 条 durable 记录。
- Statistics fold（真实 Host，缺失 Session 的 partial 路径）：0/10/100 scope ≈ 0.013 / 0.045 / 0.027 ms（读取 cached projection，不打开 Session）。

原始 artifact：`evidence/m8-c/bench/projection.entry.json`、`projection.final.json`、`projection-service.entry.json`、`projection-service.final.json`。

## 4. 长程与多域

| 场景 | 结果 |
| --- | --- |
| 3 Lead × 5 轮真实 turn | per-turn 状态回 0；per-domain 状态 ≤ 3；heap 增量 < 64 MB（宽松上界，非泄漏证明） |
| 5000 cold audit + 20 publication | SQL/延迟/appends 不变 |
| 第二域有 cold sibling | 9 SQL、P50 0.224 ms，与无 cold sibling 相同 |
| 插件 unload/reinstall | restriction/evidence/stats/projection cache 释放；reinstall 重新评估 live Agent |
| Agent dispose/resume | restriction 与 guard 1→0→1 |

## 5. 退化与限制

- 完整 `snapshot()` 仍随历史线性增长：它是诊断/恢复接口，不是高频路径。M8-C 未删除该合同。
- `latestPlan` / `latestUserTask` / `recentHandoffs` 的 ORDER BY 仍使用 TEMP B-TREE；排序对象是业务行数（少量），不是 cold audit。索引优化会触及 schema migration，保留给 M8-D / 维护者裁决。
- `taskDecisionCache` 首次 fold 仍读取 filtered audit journal；5,000 cold audit 时首次成本约 0.4 ms，之后 flat。缓存随 coordinator 实例销毁。
- P99 偶发 GC 抖动（如 15,000 条 lookup 的 1.59 ms）不解释为产品退化；P50/P95 与分布共同报告。
- 未强制 GC，heap/RSS 不是唯一判据；资源结论结合逻辑所有权与对象计数。

## 6. 判定

| 项 | 判定 |
| --- | --- |
| Evidence benchmark 改善 | VERIFIED |
| Projection benchmark 改善 | VERIFIED |
| 长程稳定性 | VERIFIED（有界 stress） |
| 多域隔离 | VERIFIED |
| 退化 | RETAINED（完整 snapshot 与首次 decision fold，均有明确理由） |
| 数据保留 | 未建立 TTL/删除政策（M8-D） |

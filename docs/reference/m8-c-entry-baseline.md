# M8-C Entry Baseline（C0）

> 测量对象：M8-C 入口源码 `71f9fedc9017c35ed2cc2c586b3081278ea78504`（clean worktree）。本文件保留 M8-C Entry 身份；M8-A 历史数据仍以其原始文件为准，不被覆盖。

## 1. 身份与环境

| 项 | 值 |
| --- | --- |
| Entry HEAD | `71f9fedc9017c35ed2cc2c586b3081278ea78504` |
| M8-B packed candidate | `2656ad2c0b50a80f33b84dc6c629b839f8aad044dc239462601f955ebea136d6`（543,027 B / 122 members） |
| Accepted Coverage Baseline | `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` |
| Schema / Wire / Handoff | v12 / v2 / v1 |
| 环境 | macOS Darwin arm64；Node v24.18.0；vitest 4.1.12 |
| Harness | `tests/bench/m8-c-evidence-index.bench.ts`、`tests/bench/m8-c-projection.bench.ts`、`tests/bench/m8-c-query-plan.bench.ts`；`vitest.bench.config.ts` |
| Entry artifacts | `evidence/m8-c/bench/evidence-index.entry.json`、`projection.entry.json`；`evidence/m8-c/query-plans/query-plan-inventory.json` |

Entry 运行命令：`M8C_BENCH_PHASE=entry pnpm exec vitest run --config vitest.bench.config.ts tests/bench/m8-c-evidence-index.bench.ts tests/bench/m8-c-projection.bench.ts`。基准进程未强制 GC、单次采样；Final 复验使用同一 harness 与数据集。

## 2. Evidence Index（M8-DEBT-01）

单一 Session 的 300 / 3,000 / 15,000 / 30,000 次调用：

| 调用数 | retained entries | 单 Session lookup P50 | P99 | heap delta |
| ---: | ---: | ---: | ---: | ---: |
| 300 | 300 | 0.0081 ms | 0.0243 ms | 0.49 MB |
| 3,000 | 3,000 | 0.0567 ms | 0.0927 ms | 4.43 MB |
| 15,000 | 15,000 | 0.2026 ms | 0.2798 ms | 4.96 MB |
| 30,000 | 30,000 | **0.3026 ms** | 0.3475 ms | 14.21 MB |

固定目标 Session（3,000 条）叠加无关域历史：

| 无关调用 | target retained | target lookup P50 |
| ---: | ---: | ---: |
| 0 | 3,000 | 0.0367 ms |
| 3,000 | 3,000 | 0.0719 ms |
| 30,000 | 3,000 | **0.3784 ms** |

结论：读取成本随**全局条目数**增长（约 10× 无关历史 → 约 10× 延迟），与目标 Session 自身大小无关。Entry 实现没有 `releaseSession`/`rehydrate`，固定活动量 1,000 条在连续结束后仍全部保留（`afterReleaseSize = 1000`）。

原始数据：`evidence/m8-c/bench/evidence-index.entry.json`。

## 3. Projection（M8-DEBT-02）

真实 SQLite + `FusionStore` + `FusionCoordinator.snapshot()`；业务事实固定，增长驱动为 cold `audit_events`：

| Audit 行 | store list 读取/次 | 重复读取/次 | 物化行/次 | P50 | P95 | snapshot payload |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 22 | 3 | 0 | 0.215 ms | 0.268 ms | 823 B |
| 100 | 22 | 3 | 100 | 0.326 ms | 0.346 ms | 25,206 B |
| 1,000 | 22 | 3 | 1,000 | 1.087 ms | 1.764 ms | 246,608 B |
| 5,000 | 22 | 3 | 5,000 | **4.536 ms** | 5.769 ms | 1,238,608 B |

- 22 次 list 读取中固定包含 `listBatches` ×3、`listPlans` ×2（`snapshot()` 的 revision/task 展开重复调用）；重复读取 = 3 次/快照。
- `taskDecisionOf` 在 Entry 每次读取**全量** `audit_events`：5,000 行时 P50 4.278 ms，是投影路径的隐藏主成本。
- 完整 snapshot 序列化体积仅用于诊断，不代表客户端 wire payload；真实 projection payload 在 Final 报告中单独测量。

原始数据：`evidence/m8-c/bench/projection.entry.json`。

## 4. SQL Query Plan（摘要）

真实迁移数据库、全部 projection 相关表均有代表行（audit 5,000 / communications 2,000 / tool_evidence 2,000 / 其余 200）。Entry 25 条生产 SQL 全部使用索引 `SEARCH`，无全表 `SCAN`；主要成本是**行物化与重复读取**，不是缺失索引。完整 inventory 与逐条计划见 [m8-c-query-plan-audit.md](./m8-c-query-plan-audit.md)。

## 5. Native Subagent Restriction（Entry finding）

入口实现按 **Session id** 去重 restriction，而原生 `tools.restrict` 绑定 **Agent Context**。定向测试复现三个缺陷：

- **F1-A**：部署默认 Standard → blank Hero 选择 Fusion → 第一次请求：restriction 从未安装（只有 Layer 2 execution denial 兜底）。
- **F1-B**：部署默认 Fusion → blank Hero 选择 Standard → 第一次请求：restriction 留在 Agent Context，普通 Session 丢失 native delegation 工具。
- **Dispose/resume**：同一 Session id 的新 Agent 被旧 `Set` 去重，restriction 不再安装。

修复与最终证据：[m8-c-native-subagent-lifecycle.md](./m8-c-native-subagent-lifecycle.md)。

## 6. 资源所有权（摘要）

Entry 代码中已确认的进程内资源与释放点见 [m8-c-resource-ownership.md](./m8-c-resource-ownership.md)。本表只记录 Entry 已观察到的生命周期风险，不把所有长期 Map 都认定为泄漏。

| 资源 | Entry 行为 | M8-C 处理 |
| --- | --- | --- |
| `PtcEvidenceIndex` | 扁平 Map，无释放 | 按 Session 分桶 + 终态释放 + 可信重建 |
| `nativeDelegationRestricted` | Session id 去重，Context 生命周期不匹配 | 改为 per-Agent disposer + preset 变更/卸载协调 |
| `guarded` | Session id Set，Agent dispose 后不复位 | dispose 时清除，resume 重新安装 |
| Projection 统计/去重缓存 | 部分 teardown 清理 | unload 时清空全部 projection 缓存 |
| Stop/Queue 用户 occurrence 集合 | 进程内保留 replay protection | **不删除**；作为合法长期义务保留，见限制 |

## 7. 结论

| 项 | 判定 |
| --- | --- |
| Entry identity | VERIFIED（`71f9fed…`，clean） |
| Evidence Index 基线 | ESTABLISHED；M8-DEBT-01 OPEN at entry |
| Projection 基线 | ESTABLISHED；M8-DEBT-02 OPEN at entry |
| Query plan 取证 | CAPTURED；无缺失索引证据 |
| Native Subagent lifecycle | **DEFECT REPRODUCED**；修复候选见专项报告 |
| 性能目标 | 不在无测量依据时承诺固定百分比；以同口径 Entry/Final 比较为准 |

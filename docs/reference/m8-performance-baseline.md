# M8 性能基线（Performance Baseline）

> **适用身份**：本文件是 M8-A 初始审计（`4c6e9ea` 工作树）在 macOS Darwin arm64 上的测量结果；Foundation Closure 未重新测量性能，也未修改相关生产代码。**本文件的 M8-A 数字与“OPEN”判词保持历史身份**；M8-C（2026-12-08）已完成同口径复测，M8-DEBT-01/02 = **VERIFIED / CLOSURE CANDIDATE**，见 [m8-c-final-report.md](./m8-c-final-report.md) 与 [m8-c-performance-report.md](./m8-c-performance-report.md)。M8-A 综合状态见 [m8-a-final-report.md](./m8-a-final-report.md)。

覆盖 **M8-DEBT-01**（PTC 原始内存 Evidence Index 无界增长）与 **M8-DEBT-02**（高频 Projection 读取完整协作域历史）。本文件只做调查、测量与方案；**不宣称两项技术债已关闭**。

- 可重复 Harness：`tests/bench/evidence-index.bench.ts`、`tests/bench/projection-snapshot.bench.ts`
- 运行命令：`pnpm bench:m8`（配置 `vitest.bench.config.ts`）
- 原始数据：`evidence/m8-a/bench/evidence-index.json`、`evidence/m8-a/bench/projection-snapshot.json`
- 环境：macOS Darwin arm64、Node v24.18.0、vitest 4.1.12、未强制 GC、单次运行（非多次取均值）

## 1. M8-DEBT-01 — Evidence Index

### 1.1 真实实现

`packages/host/src/evidence.ts:92` `PtcEvidenceIndex`：

```ts
export class PtcEvidenceIndex {
  private readonly bySubCall = new Map<string, PtcToolCallEvidence>()
  ingest(sessionId, event) { /* 写入或覆盖 keyOf(sessionId, subCallId) */ }
  records(sessionId) { return [...this.bySubCall.values()].filter(r => r.sessionId === sessionId) }
}
```

三个结构性事实：

1. **没有容量或生命周期边界**：`Map` 只增不减，没有 `delete`、没有 `clear`、没有 per-Session 回收、没有 session 结束时的清理。
2. **键是跨域扁平的**：键为 `sessionId\0subCallId`，所有 Session 共用一个 Map。
3. **读取是 O(总数)**：`records(sessionId)` 先复制**全部** values 再按 sessionId 过滤；一次会话读取的成本随**其他所有会话**的历史线性增长。

调用点：`packages/host/src/service.ts:486` `readonly evidence = new PtcEvidenceIndex()` —— 插件实例级单例。

### 1.2 测量结果

确定性合成事件（`tool/ptc-dispatch-start` + `tool/ptc-dispatch`），每次调用 2 个事件：

| Batch | 调用数 | 保留条目 | 摄取总耗时 | p50/事件对 | p99/事件对 | `records('session-0')` | Heap Used | RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 300 | 300 | 0.48 ms | 0.6 µs | 7.4 µs | 0.028 ms | 9.2 MB | 70.2 MB |
| 100 | 3,000 | 3,000 | 1.99 ms | 0.4 µs | 1.4 µs | 0.231 ms | 13.7 MB | 71.7 MB |
| 500 | 15,000 | 15,000 | 18.39 ms | 0.4 µs | 2.1 µs | 0.435 ms | 19.9 MB | 82.1 MB |
| 1000 | 30,000 | 30,000 | 42.86 ms | 0.5 µs | 2.5 µs | **3.259 ms** | 35.6 MB | 111.6 MB |

补充序列（同一总调用量、25 个 Session 各 600 次调用，共 15,000 条）：单会话读取 **1.169 ms**，摄取 15.41 ms —— 说明读取成本由**全局条目总数**决定，而不是由被查询会话的长度决定。

### 1.3 根因与结论

| 项 | 结论 |
| --- | --- |
| 增长路径 | 每次 PTC 子调用写入 1 条记录，永不回收；增长由「历史调用总数」而非「活动会话数」决定 |
| 内存成本 | 30,000 条 ≈ 26.4 MB heap 增量（≈ 0.9 KB/条，含 content blocks 引用） |
| 查询成本 | 单会话读取约 0.11 µs/全局条目（30,000 条时 3.26 ms） |
| 是否泄漏 | 条目被 Map 强引用，直到插件实例销毁才释放。这**不是**典型的引用泄漏（有界于进程生命周期），而是**无界容量**问题 |
| 诚信口径 | RSS 不下降**不**能单独证明泄漏；本结论基于对象数量、持有关系与生命周期，而不是 RSS 曲线 |

### 1.4 M8-C 方案候选（对比）

| 方案 | 正确性 | 容量上界 | 迟到结果 | 重放去重 | 跨重启重建 | 额外 SQLite 查询 | 复杂度 | 性能收益 | 可测试性 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **A. 作用域生命周期 + 已完成因果关联回收** | 保持 | 有界于活动 Session | 不影响（只回收已匹配对） | 保留 | 不需要 | 0 | 中 | 高（读取从 O(全局) 到 O(会话)） | 高 |
| **B. 有界非权威辅助索引（LRU/上限）+ Durable Facts 重建** | 保持（DB 为权威） | 显式上界 | 需可重建路径 | 保留 | 需要 | 命中缺失时 1 次 | 中高 | 高 | 中（需证明重建等价） |

两方案都**不得**使用简单 TTL 删除仍有业务意义的未决记录。

推荐：**A 为主 + B 作为缺失时的兜底重建**。具体数据结构与生命周期合同（按 Lead Session 分桶、未决集合独立、结束 Session 整体释放、读取 O(活动)）留 M8-C 冻结。

### 1.5 保持的不变量

F3 Evidence Causality、Ambiguous Evidence 不具有新验收资格、Call occurrence identity、Root/Parent/Sub Call 归属、双域隔离、原始审计、不猜测缺失事实。

## 2. M8-DEBT-02 — Projection 读取

### 2.1 真实调用链

```
Host 状态迁移
→ publishProjection
→ service.buildProjection(leadSessionId)            packages/host/src/service.ts:2626
→ coordinator.snapshot(leadSessionId)                packages/host/src/coordinator.ts:920
→ 23 个 store.list*(leadSessionId) 全历史查询        FusionStore
→ 组装 FusionProjectionView（含 sidekickHistory / statsAggregate / handoffs.slice(-20)）
→ 语义去重 + JSON 序列化
→ 原生 Session projection append
→ Client store → React
```

`coordinator.snapshot()` 每次调用读取 **23 类集合**的**全部**历史行，其中：

- `listCommunications`（通信池，随历史线性增长）
- `listToolEvidence`（原始工具证据，随历史线性增长）
- `listAuditEvents`（审计事件，每个命令一行）
- `listEffects`、`listHandoffs`、`listAcceptances`、`listTaskProgress`、`listControlCommands`、`listInterventions`、`listSteering`、`listContinuations`、`listRepairSupplements`、`listRecoveryCases` —— 均为全域名读取

另外存在**重复查询**：`listBatches` 在一次 snapshot 中被调用 **4 次**（`coordinator.ts:926,937,938` ×2），`listPlans` 被调用 **3 次**（`:934,936,936`）。

### 2.2 测量结果

真实 SQLite 域 + 真实 `FusionStore` + 真实 `FusionCoordinator.snapshot()`，增长驱动为 `audit_events` 行数：

| audit 行数 | 每次 snapshot 的 store 读取次数 | 每次 snapshot 物化行数 | p50 | p95 | p99 | 序列化 payload |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 22.7 | 0 | 0.342 ms | 1.467 ms | 5.493 ms | 823 B |
| 100 | 22.7 | 103 | 0.491 ms | 1.638 ms | 1.717 ms | 24,606 B |
| 1,000 | 22.7 | 1,033 | 1.457 ms | 3.619 ms | 3.724 ms | 240,608 B |
| 5,000 | 22.7 | 5,167 | **5.748 ms** | 7.270 ms | 7.752 ms | **1,208,608 B** |

关键量化：

- **读取次数固定为 ~22.7 次/snapshot**，其中约 3.7 次是重复调用（`listBatches` 4×、`listPlans` 3×）。
- **物化行数随历史线性增长**（0 → 5,167），因此 p50 从 0.34 ms 涨到 5.75 ms（**16.8×**）。
- **序列化体积随历史线性增长**（823 B → 1.21 MB）。注意发布到客户端的 `FusionProjectionView` 已对 handoffs 做了 `slice(-20)` 截断，但 snapshot 本身不截断，payload 测量的是内存对象序列化成本。
- 这些成本发生在**每次**投影发布上；高频状态更新会把它们叠加。

### 2.3 根因

| 根因 | 证据 |
| --- | --- |
| 每次投影重建整域快照 | `snapshot()` 读取 23 类集合 |
| 全历史读取，无活动/冷历史分离 | 增长驱动是 `audit_events` 行数，远超投影实际使用量 |
| 重复查询 | `listBatches` ×4、`listPlans` ×3 |
| 无缓存 | 每次发布重新查询 |
| 无索引假设待验证 | 各 `list*` 使用 `WHERE lead_session_id = ? ORDER BY ...`；索引情况需在 M8-C 用 `EXPLAIN QUERY PLAN` 取证（本轮未做 SQL 计划取证，属已知缺口） |

**已知缺口（诚实记录）**：本轮**未**取得 `EXPLAIN QUERY PLAN` 的实际查询计划，因为缺少足够代表性的历史数据形态来驱动全部 23 条查询。查询计划取证列入 M8-C 第一项。

### 2.4 M8-C 推荐优化顺序

1. **消除重复触发**：合并 `listBatches`/`listPlans` 的重复调用（零风险，立即收益）。
2. **窄读取**：投影只需要每类集合的**当前有效**行（未决 effect、未决 handoff、当前 session 的 acceptance 等），不需要全历史。
3. **合理索引**：对 `(lead_session_id, <排序列>)` 建立复合索引，并以 `EXPLAIN QUERY PLAN` 取证。
4. **活动/冷历史分离**：审计、通信池、工具证据不参与投影决策，应从 snapshot 中移出或改成分页读取。
5. **语义去重**：保持现有 `FusionProjectionView` 的语义去重（`service.ts` 已实现 revision 级去重）。
6. **有明确失效条件的 Host Cache**：只在 `stateVersion` 变化时重算。
7. **必要时增量 Read Model**：只有在 1–6 证明不足时才引入。

**不得**在没有测量依据时引入事件溯源重构。

### 2.5 保持的不变量

SQLite 唯一权威、Projection v2 语义、单调 revision、Generation/Binding/Epoch 围栏、重连可信全量同步、不丢失历史 Sidekick、统计完整性、合法操作资格、Client 不形成第二套业务权威。

## 3. 建议的性能目标（待维护者确认）

以下为**基于本轮实测**的建议，不是承诺：

| 目标 | 建议阈值 | 依据 |
| --- | --- | --- |
| Evidence Index 逻辑容量上界 | 按 Lead Session 分桶；活动 Session 保留未决 + 匹配对，结束 Session 释放 | 30,000 条时单会话读取 3.26 ms，必须消除全局扫描 |
| 单会话读取复杂度 | O(该会话条目数)，与全局条目数无关 | §1.2 补充序列证明现状是 O(全局) |
| Projection 每次读取次数 | ≤ 现有 22.7 次，且**无重复**（目标 ~19 次） | 重复调用可直接消除 |
| Projection 物化行数 | 与**活动事实数量**相关，不与历史长度相关 | §2.2 线性增长 |
| 高频更新延迟 | 以 5,000 行历史为基准，p95 不劣于当前（7.27 ms），M8-C 后应显著下降 | 需在同一数据集上复测 |
| 长时运行稳定性 | 连续 N 次更新后 heap 增量有界 | 需在 M8-C 用同口径复测 |

**不得**在无测量依据时承诺「内存下降 90%」「固定 1 ms 延迟」或「RSS 零增长」。

## 4. 本轮判定

| 项 | 状态 |
| --- | --- |
| Evidence Index 可重复基线 | **ESTABLISHED** |
| Evidence Index 增长根因 | **IDENTIFIED**（无容量边界 + 扁平 Map + O(全局) 读取） |
| Evidence Index 安全回收边界 | **PROPOSED**（已完成因果关联的匹配对 + 域结束释放；未决记录不得 TTL 删除） |
| Projection 可重复基线 | **ESTABLISHED** |
| Projection 实际调用链 | **IDENTIFIED**（23 类全历史读取 + 2 类重复调用） |
| Projection SQL 查询计划 | **NOT CAPTURED**（缺口，M8-C 第一项） |
| 优化方案 | **PROPOSED**（§2.4 顺序） |
| M8-DEBT-01/02 | **OPEN — 实施延后至 M8-C** |

**A-05 判定：PASS。A-06 判定：PASS WITH LIMITATIONS**（缺 SQL 查询计划取证）。

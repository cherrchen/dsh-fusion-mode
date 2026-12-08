# M8-C Evidence Index Design & Verification（C1 / M8-DEBT-01）

> 实现：`packages/host/src/evidence.ts`、`packages/host/src/service.ts`；测试：`tests/unit/evidence.spec.ts`、`tests/native/ptc-integration.spec.ts`、`tests/native/m6-pf08.spec.ts`；benchmark：`tests/bench/m8-c-evidence-index.bench.ts`。

## 1. 因果链与权威

```text
tool/ptc-dispatch-start ─┐
                         ├─→ PtcEvidenceIndex (derived, per Native Session)
tool/ptc-dispatch ───────┘
        │
        └─→ normalizeEvidenceEvent ─→ tool_evidence (SQLite, business authority)
                                     ↳ acceptance eligibility / continuation / recovery
```

- **真实原始证据**：durable `tool_evidence` 行；`PtcEvidenceIndex` 只是 M1 派生缓存。
- **临时匹配辅助**：pending `subCallId` 集合。
- **已持久化事实**：start/result 事件本身仍在 Session log；SQLite `tool_evidence` 是业务权威。
- **可无损重建**：索引可从该 Session 的可信 `ownEvents()` 重新 ingest。
- **不回收的业务义务**：未决调用、acceptance/handoff 所需 durable 事实。

## 2. 目标结构

```text
PtcEvidenceIndex
└── bySession: Map<sessionId, SessionEvidenceBucket>
    ├── records: Map<subCallId, PtcToolCallEvidence>   // first-seen order
    └── pending: Set<subCallId>                        // no settle yet
```

- `records(sessionId)`：只复制该桶，O(该 Session 条目数)。
- `ingest`：start 插入/保持 settled 记录；result 覆盖为 success/failure 并移出 pending。
- `releaseSession(sessionId, { allowPending? })`：
  - 默认拒绝仍有 pending 的 Session；
  - 仅 Agent 终态 dispose / 插件 teardown 允许 `allowPending: true`（此后再无 settle 可能，durable start 已提交）。
- `rehydrate(sessionId, events)`：替换该桶，只 ingest PTC dispatch 事件；空可信 log 也建立空桶。
- `clear()`：插件 teardown。
- `hasSession` / `size` / `sessionCount` / `pendingCount`：诊断/benchmark。

## 3. 安全回收合同

| 条件 | 实现 |
| --- | --- |
| 已完成必要因果关联 | 正常 release 要求 pending 为空 |
| 不再参与合法后续匹配 | 只在 Agent 无后续事件（dispose）或插件 teardown 时整桶释放 |
| durable 事实已提交 | 事件由生产 `recordToolEvidenceEvent` 先持久化；索引非权威 |
| 不破坏去重/迟到结果 | 迟到 result 在 Agent 存活时仍留在桶中；result-before-start 不降级；重复 result 不新增记录 |
| 可重建 | `rehydrate` 从可信 `ownEvents()`；`service.evidenceRecords` 仅对 Fusion 域懒重建 |
| 禁止 TTL/LRU | 无 TTL；正常 release 拒绝 pending；无容量压力删除 |

**不承诺**：无限未决工作负载下的固定内存上界。索引容量有界于当前存活 Session 的调用历史；结束的 Session 在终态边界释放。

## 4. 正确性矩阵

| 用例 | Oracle |
| --- | --- |
| 正常 call-result 配对 | start pending → result success；root/parent/sub/seq 完整 |
| Result 先后顺序异常 | result-first 记录保持 settled；后到 start 不降级 |
| Duplicate start/result | 单条记录；pending 最终 0 |
| 同名同参独立调用 | 两个不同 subCallId 保留为两条 |
| 相同 subCallId 跨 Session | 各 Session 独立；跨域不合并 |
| Root/Parent/Sub 归属 | 记录保留 producer 事实 |
| Pending/matched 回收边界 | 正常 release 拒绝 pending；terminal release 允许 |
| 迟到结果 | 存活 Session 中仍配对；终态后由 durable log/重建负责 |
| Durable commit 失败 | 索引不成为权威；service 记录失败，后续由 durable/recovery 处理 |
| 域释放与 Session 恢复 | `releaseSession` + `rehydrate`；空 log 建立空作用域 |
| 重建失败保守行为 | 无 live Agent / 非 Fusion 域 → 返回空，不猜测 |
| 普通 Native Session 不污染 | `recordToolEvidenceEvent` 先查 `evidenceLeadOf`；PF-08 断言 0 |
| 多域独立运行/回收 | per-Session 桶；release 单域不影响其他域 |

负向路径：证据索引本身不写 acceptance/handoff/durable 副作用；PF-08 断言普通 Session 的 `tool_evidence` 行为 0。

## 5. 性能（同口径 Entry/Final）

| 场景 | Entry | Final | 结论 |
| --- | ---: | ---: | --- |
| 单 Session 30,000 条 lookup P50 | 0.303 ms | **0.083 ms** | 约 3.7× |
| 3,000 条目标 Session + 30,000 无关条 lookup P50 | 0.378 ms | **0.0063 ms** | 无关历史不再线性放大 |
| 0 / 3,000 / 30,000 无关历史 | 0.037 / 0.072 / 0.378 ms | 0.0045 / 0.0046 / 0.0063 ms | Final 基本平坦 |
| 固定 1,000 条活动量，10 Session release | 不支持 | 10 个 Session 释放；pending 拒绝 1；rehydrate 100 条 | 释放/重建可用 |

原始 artifact：`evidence/m8-c/bench/evidence-index.entry.json`、`evidence/m8-c/bench/evidence-index.final.json`。

## 6. 判定

| 项 | 判定 |
| --- | --- |
| 全局扫描消除 | VERIFIED（桶内读取） |
| pending 不丢失 | VERIFIED |
| matched 安全回收 | VERIFIED（终态整桶） |
| 域生命周期释放 | VERIFIED |
| durable rehydration | VERIFIED |
| F3 causality | 保持（记录结构/归属不变；测试全绿） |
| M8-DEBT-01 | **VERIFIED / CLOSURE CANDIDATE**（等待维护者最终签收） |

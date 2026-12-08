# M8-C Runtime Resource Ownership & Lifecycle（C3 / M8CE-06 / M8CE-27）

> 适用范围：Fusion Host 进程内的长期持有对象。结论来自源码所有权审计、真实 native testkit stress 与已有生命周期 lane，不以 RSS 曲线单独判定泄漏或释放。

## 1. 所有权矩阵

| 资源 | Owner | Authority | Creation | Retention | Release | Rebuild | Race / Oracle |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `PtcEvidenceIndex` bucket | Plugin / Native Session | Derived（SQLite `tool_evidence` 为权威） | 首个 PTC dispatch event | 该 Session 的已配对与未决调用 | Agent 终态 dispose；插件 teardown `clear()` | 从该 Session 可信 `ownEvents()` rehydrate（仅 Fusion 域） | 迟到 result 与 release：release 只在 Agent 终止后；pending 默认拒绝释放 |
| `evidence` pending set | Native Session | Derived | dispatch-start | 直到 dispatch result | 随 bucket；终态允许丢弃 | 同上 | 重复 start/result、result-before-start 单测 |
| `nativeDelegationRestriction` | Plugin / Agent Context | Runtime-only | `agent/created`、preset 变更、首次 claimed、插件 mount | 该 Agent 为 Fusion role 期间 | preset 变为 Standard；Agent dispose；插件 unload | 重新评估 live Agent + 新 Agent | F1-A/F1-B、dispose/resume、unload/reinstall 专项 |
| `guarded` | Plugin / Native Session | Runtime-only（durable authority 在 coordinator） | Fusion Lead bind / claimed | 该 Session 的 Agent 生命周期 | Agent dispose；插件 teardown 随 Context | resume 时重新安装 | dispose/resume stress |
| `handles`（ActivationHandleRegistry） | Plugin / Activation | Runtime-only | Activation start/resume | 直到 receipt/settlement/Stop/teardown | 精确 activation release；`clear()` | 无（durable activation 是恢复事实） | Stop/teardown lanes |
| `held`（approval holds） | Plugin / Approval occurrence | Runtime callback + durable approval row | `approval/asked` hold | 直到 two-phase decision 或 unload | 决策 settle；`disposeHeldApprovals()` | 不重建（旧 allowed 不重放） | M6/M7 approval lanes |
| `pendingAsks` | Session / Turn | Runtime-only matching aid | approval ask 观察 | 当前 turn | `turn/end` 或匹配完成 | 无 | approval 回归 |
| `stoppedLeadHolds` / `pendingStoppedLeadHolds` | Domain / stopped generation | Runtime gate + durable Stop/Queue | Stop 后 hold | 直到新可信 Send / release / unload | `release()` / abort / teardown | 从 durable task decision 恢复 | DEC-B3-13 Queue Release lanes |
| `knownLeadUserMessages` / `preStopLeadUserMessages` / `stoppedQueueUserMessages` | Lead Session | Runtime replay protection（durable user message 为事实） | 用户消息进入 inbox | Host 进程生命周期 | **不删除**：仍承担 replay/authorization 义务 | 不重建（新进程重新观察） | Queue/Stop lanes；作为记录限制保留 |
| `activeLeadSignals` / `taskDecisionTurns` | Session / Turn | Runtime-only | pre-step / decision request | 当前 turn | `turn/end` | 无 | stress：turn 后为 0 |
| `runBindings` / `pendingStarts` | Activation | Runtime-only | subagent start/resume dispatch | 直到 subagent end / dispatch 完成 | end / dispatch finally | 无 | Start/resume lanes |
| `resumed` / `closingText` | Session / Activation | Runtime handle + durable activation | resume delivery | 直到 settle / Stop / dispose | settle、withdraw、Agent dispose | durable resume 由 recovery 处理 | dispose/resume stress |
| `staged` | Domain / source Session+root call | Runtime-only | handoff preflight | 直到 source boundary / withdraw | boundary delete、domain withdraw、Agent dispose | 无 | handoff lanes |
| `lastProjection` / `lastProjectionRevision` | Domain | Derived publication cache | 成功 append 后 | Host 进程 / 域 | 插件 unload 清空 | durable `plugin:fusion/projection` 记录 | 语义去重 + 重启 fold 测试 |
| `statsAggregates` / `statsSignatures` / fold generation/in-flight/queued/observed | Domain | Derived aggregate cache | fold commit | 直到 scope 变化 / unload | unload 清空；scope 变化删除 | 重新 fold | statistics lanes |
| `taskDecisionCache`（coordinator） | Domain | Derived fold（durable audit 为权威） | 首次 decision 读取 | 直到 audit high-water mark 变化或 coordinator 销毁 | 插件 unload 随 coordinator 丢弃；seq 变化覆盖 | 从四个 decision event 类型重算 | M8-C projection reads + decision lanes |
| `archiveRepublishTimers` | Domain | Runtime timer | unarchive | 最多有限重试 | 定时器自身删除；插件 unload 全部 clear | 无 | archive lanes |
| `staged` / `frozen` / `runtimeRevoked` / `archiveWithdrawn` | Domain | Process-local safety fence | 写入失败 / 归档 | 直到 restart 或合法恢复 | 显式恢复路径 / restart | 从 durable facts 重新观察 | fail-closed lanes |
| SQLite reader/writer + lock | Plugin | Durable authority | 插件 mount | 插件生命周期 | `database.close()` effect；单 writer lock | 重新 open + recovery | writer lock lanes |
| AbortController / signal listener | Activation / Turn | Runtime-only | start / pre-step | 直到 settle / turn end | release / removeEventListener | 无 | Stop/convergence lanes |

## 2. 本轮修复

1. `PtcEvidenceIndex` 按 Session 分桶；`releaseSession` 默认拒绝 pending，Agent 终态与插件 teardown 才整桶释放；`rehydrate` 从可信 log 重建。
2. `nativeDelegationRestriction` 从 Session-id `Set` 改为 per-Agent disposer Map：
   - preset 变化（`agent-preset/selected`）立即调和；
   - 首次 claimed 输入前安装（F1-A）；
   - 切回 Standard 时 lift（F1-B）；
   - Agent dispose 释放；插件 unload 释放全部，reinstall 对 live Agent 重新评估。
3. `guarded` / `staged` / `resumed` 在 Agent dispose 时清除，避免新 Agent 被旧 Session id 去重。
4. 插件 unload 清空 projection 去重与 fold 队列缓存。

## 3. 明确保留的长期状态

以下状态**不**在本轮删除，因为仍承担合法义务：

- Stop/Queue 的 user occurrence identity 集合：replay protection 与新 Send 授权边界；删除需要新的数据保留政策（M8-D）。
- `frozen` / `runtimeRevoked` / `archiveWithdrawn`：fail-closed 安全围栏，只能由 restart 或合法用户恢复路径解除。
- `lastProjection*` / `stats*` / `taskDecisionCache`：派生缓存，随域数增长而非 turn 数增长；unload 或 scope/seq 变化即失效。
- `policyRestored` / `quarantinedSidekicks`：durable policy / process-local fencing，不由时间决定失效。

## 4. Stress 证据

真实 native testkit（真实 Agent loop、SQLite、PTC、approval、subagent；仅 provider scripted）：

| 场景 | 观察 |
| --- | --- |
| 3 Lead × 5 轮真实 turn | `activeLeadSignals` / `taskDecisionTurns` / `pendingAsks` / `stoppedLeadHolds` / `pendingStoppedLeadHolds` 全部回 0；`taskDecisionCache` / `stats*` ≤ 3 域；`lastProjection` = 3；restriction = 3（每个 live Fusion Agent 一个）；evidence bucket = 0（无 PTC 事件） |
| Agent dispose → resume | restriction 1 → 0 → 1；`guarded` 1 → 0 → 1；旧 Agent 的 staged/resumed 记录随 dispose 清除 |
| 插件 unload | restriction 0、evidence bucket 0、`statsAggregates` 0、`lastProjection` 0 |
| 插件 reinstall | 对 live Fusion Agent 重新安装 restriction；ordinary Agent 不在 restriction map |
| 5000 cold audit + 20 次 publication | SQL 形状与延迟不变；durable projection append 数不变 |

原始测试：[`tests/native/m8-c-runtime-stress.spec.ts`](../../tests/native/m8-c-runtime-stress.spec.ts)；生命周期：[`tests/native/m8-c-native-subagent-lifecycle.spec.ts`](../../tests/native/m8-c-native-subagent-lifecycle.spec.ts)；生产读取形状：[`tests/native/m8-c-projection-reads.spec.ts`](../../tests/native/m8-c-projection-reads.spec.ts)。

## 5. 结论与限制

| 项 | 判定 |
| --- | --- |
| 资源所有权明确 | VERIFIED（本矩阵） |
| 可释放对象实际释放 | VERIFIED（restriction / guard / evidence / projection caches / stats） |
| 未决 evidence 不丢失 | VERIFIED（release 拒绝 pending；rehydrate 等价） |
| 不以 RSS 单独判定 | 遵守；结论基于逻辑对象与所有权 |
| Stop/Queue occurrence 保留 | **RECORDED LIMITATION**：Host 进程内保留，未建立 TTL/容量上限；删除需 M8-D 保留政策 |
| 无限 pending 工作量 | 不承诺固定内存上界；只承诺正常 release 不静默丢弃 pending |
| 平台（Windows/Linux/WSL/SSH） | 不在 M8-C 范围；仍归 M8-D |

# ChatGPT 独立审查 Finding 原始记录（CMRR 来源文档）

本文件是 CMRR（Cross-Milestone Review Remediation）的**独立审查来源记录**，不是实施方摘要。

它逐字保留 ChatGPT 远端独立全仓库静态审查的八项 Finding、其原始严重性、原始证据强度、
受影响里程碑、审查基线源码位置与关闭要求。实施方的可达性结论、运行反例、修复记录与最终判定
保存在 [CMRR Finding Ledger](../cmrr-finding-ledger.md)，**不得回写本文件**。

Astra 独立审查报告是另一份独立来源，保存在仓库已忽略的证据目录
`evidence/full-review-23e5d8a5/`（`report.md`、`inventory.md`、`gates.md`、
`module-graph.json`、运行日志与 `cases/` 反例）。本文件与 Astra 报告具有独立的来源身份。

## 来源与权威

- 原始审查基线：`23e5d8a593d0d1f4f0f1e9b1e41ec7542a0de2eb`
- 审查范围：M1～M7 整体工程（Host Coordinator、Host Service、SQLite Persistence、Native
  Activation、Evidence / Continuation、Client Projection / Connection / Statistics、
  E2E Browser Lifecycle、Bundle / CI / Release）。
- 审查方式：GitHub 远端源码、正式需求、架构文档、测试源码、验证报告与 CI 记录的
  风险驱动静态审查。
- 未执行：Native Testkit、真实 Chromium、原生 Sandbox、E2P 未独立运行；未直接访问本地
  安装的 rc.5 上游依赖与 gitignored 原始运行证据。

因此本文件的 Finding 保留其**原始证据强度**：静态推导的风险不得被描述为已经通过真实运行
复现的缺陷。原始判定：

```text
Review Verdict = REQUEST CHANGES — LIMITED SCOPE

CRITICAL = 0
HIGH     = 4
MEDIUM   = 3
LOW      = 1

Architecture = ACCEPTED
M7 Safety Contract = CONDITIONAL
```

严重性与证据强度在 CMRR 期间的调整只记录在 Ledger 的独立字段（可达性复核、新运行反例、
风险排除证据、修复后根因），不回写本文件。

---

## CR-01 — 工具结果重复投递可能破坏原始证据的因果归属

**Severity：HIGH**

**Evidence Status：CONFIRMED BY SOURCE，原生事件可达性待验证。**

**Affected Milestones：M4 / M5。**

**CMRR Mapping：EVD-01 / WP-03。**

### 原始源码位置

以审查基线 `23e5d8a5` 为准：

- `packages/host/src/coordinator.ts:4596–4651`
- `packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts:1549–1553`
- `packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts:2408–2451`
- `packages/host/src/coordinator.ts:3341–3398`
- `packages/host/src/coordinator.ts:5062–5110`

### 原始问题

`recordToolOccurrence()` 收到工具结果后，通过以下条件查找尚未完成的调用：

```sql
SELECT *
FROM tool_evidence
WHERE lead_session_id = ?
  AND native_session_id = ?
  AND native_call_id = ?
  AND result_event_seq IS NULL
ORDER BY occurrence_seq ASC
LIMIT 1
```

结果事件自身的去重没有充分发生在 pending call 配对之前。如果原生 Call ID 可以重复使用，
或者结果事件可能重复、迟到或重放，旧结果可能错误完成另一次调用。

### 最小反例

```text
Call A:
  nativeCallId = X
  callEventSeq = 10

Result A:
  resultEventSeq = 11
  success

Call B:
  nativeCallId = X
  callEventSeq = 20
  pending

Duplicate Result A:
  resultEventSeq = 11
```

当前 pending 查询可能将最后到达的 Result A 配对给 Call B。即使不存在 Call B，重复结果也
可能产生额外 Evidence Record。另一个问题是，无法匹配原始调用时，结果可能被赋予结果到达时
的当前 RoleBinding，并被标记为 originKnown。

### 实际影响

错误的原始证据可能获得错误的 Task、Batch、Activation、Criterion 与 Evidence freshness。
M5 即使正确检查成功状态、证据来源和复验新鲜度，也可能因为输入证据本身错误而接受不真实的
业务结论。

### 已有防御及证据限制

现有 Evidence Record 已包含 occurrence 和原生事件序列信息；现有 Acceptance 已有证据归属
及新鲜度检查，因此不应重新设计全部证据系统。尚未独立证明精确 rc.5 的正常事件流一定能够触发
上述反例。

### 关闭要求

- 核实实际原生 Call/Result/Turn/Root Call 合同。
- 先验证结果事件身份，再进行调用配对。
- 原始业务归属绑定调用发生时的事实。
- 无法匹配的结果不得获得伪造业务归属。
- 重复结果不能完成其他 pending call。
- 重复结果不能创建错误的第二条证据。
- 旧结果不能满足新版 Criterion 的新鲜证据要求。
- 必要时实施单调数据库迁移。

### CMRR 判定

本轮必须处置。可以通过修复和回归关闭，或者以充分的精确上游合同及防御性测试证明原风险不可达。
不能仅以既有 G4 测试通过作为关闭依据。

---

## CR-02 — 热卸载没有完整撤回尚未取得 Native Receipt 的 Effect

**Severity：HIGH**

**Evidence Status：PLAUSIBLE RISK，源码存在明确生命周期缺口。**

**Affected Milestones：M2 / M3 / M7。**

**CMRR Mapping：AUTH-03 / WP-01。**

### 原始源码位置

- `packages/host/src/service.ts:633–636`
- `packages/host/src/service.ts:3501–3596`
- `packages/host/src/service.ts:3597–3674`
- `packages/host/src/infrastructure/dsh/activation/handle-registry.ts:120–183`

### 原始问题

`ActivationHandleRegistry` 区分取消和正常释放。`cancel()` 先 `AbortController.abort` 再
release；而 `clear()` 主要逐项调用 `release()`。数据库生命周期清理使用
`handles.clear()`，因此需要核实：未取得原生 Receipt 的在途操作，是否可能在插件开始卸载、
Handle 已被释放之后，继续完成原生发布。

### 最小风险时序

```text
Register Activation Handle

Begin asynchronous Native Start / Resume / Delivery

Native Receipt not yet available

Plugin teardown begins

handles.clear()
  -> release
  -> AbortSignal may remain active

Earlier asynchronous operation completes

Native effect may publish
or late receipt may arrive

Storage / plugin scope is already closing
```

### 实际影响

- 卸载过程中产生新的原生执行。
- 迟到 Native Receipt。
- 已失去控制入口的 Agent。
- 清理操作跨越数据库关闭边界。
- Dispose 失败后留下未清理资源。
- 未知 Effect 的错误收敛。

### 已有防御及证据限制

现有 `bind()` 已对 Handle 释放后的迟到 Receipt 进行防御，并尝试释放迟到 disposer；该机制
值得保留。Final Closeout 已验证活动态待决审批热卸载、活动态长时工具热卸载与同一 Host 存活
期间的原生回合结束，但这些证据并不直接覆盖 Start、Resume、Delivery 尚未获得 Receipt 的
中间阶段。尚未证明精确 rc.5 原生生命周期无法自行关闭上述窗口。

### 关闭要求

- 核实 Cordis 和 rc.5 的真实 dispose 合同。
- 明确 teardown admission fence。
- 在需要时主动撤回在途 AbortController。
- 在异步 Effect 最终发布前重新核实执行资格。
- 正确处理迟到 Receipt。
- 不因单个 disposer 失败跳过其他资源撤权。
- 不在关闭存储后错误处理业务写入。
- 不伪造 settled，不重放 Effect。

使用确定性异步 barrier 覆盖 Start、Resume、Delivery 和 report 的中间阶段。

### CMRR 判定

本轮必须处置。与 Astra H1 及 CR-03 共享执行生命周期调查，但必须保留独立验收。

---

## CR-03 — 持久化失败后的运行时撤权缺少统一安全围栏

**Severity：HIGH**

**Evidence Status：PLAUSIBLE RISK，源码确认多个异常入口的防御不一致。**

**Affected Milestones：M6 / M7。**

**CMRR Mapping：AUTH-04 / WP-01。**

### 原始源码位置

- `packages/host/src/service.ts:978–1000`
- `packages/host/src/service.ts:1150–1175`
- `packages/host/src/service.ts:2852–2877`
- `packages/host/src/service.ts:3168–3224`

### 原始问题

当前存在 `turnLatch`、`frozen`、`archiveWithdrawn` 与 SQLite durable execution
authority。这些状态分别保护不同异常路径，但尚未形成统一的执行资格判断。例如：

- Stop 持久化失败后尝试原生取消，但未明确建立统一的运行时冻结。
- Archive Pause 失败设置 `archiveWithdrawn`，但常规 `executionDenial()` 未充分使用该状态。
- Steering 持久化失败主要记录诊断。
- Approval Hook 主要依赖 Coordinator 的持久化资格，未完整共享进程内撤权条件。

### 最小风险时序

```text
Sidekick currently holds execution authority

User requests Stop / Pause / Archive / Steering

Durable transaction fails

SQLite still contains previous execution authority

Native cancellation requested
but not yet converged

A subsequent tool / approval / native effect
attempts admission
```

### 实际影响

- 用户发起停止但旧工具仍具有资格。
- 新 Approval 被错误接纳。
- 迟到 Effect 或报告继续发布。
- 已被隔离的旧 Sidekick 恢复运行。
- 数据库恢复后旧资格自动重新生效。

### 已有防御及证据限制

项目已经具有持久化 Owner/Epoch/Phase 门禁、原生取消、部分运行时冻结及恢复机制。原始审查
没有实际复现旧工具在数据库故障期间成功逃逸。不能将此 Finding 描述为已发生的授权绕过事故。

### 关闭要求

在现有业务状态机上统一必要的运行时 admission/revocation 判断，覆盖：普通业务工具、PTC
内层工具、`collab_*`、Native Approval、Native Effect、Handoff、fallback report、
Resume/Rework。故障时先撤回新的执行资格，再进行原生取消。运行时撤权不能被冒充为 durable
Stop 或 Pause 已经成功持久化。必须保留普通 Mode 隔离、双 Lead 隔离、历史 Sidekick 隔离、
Stop 永久性、Unknown Effect 保守恢复。通过实际数据库故障注入验证。

### CMRR 判定

本轮必须处置。与 Astra H6、CR-02、Astra H1 共享执行权威工作包，但不能因其他 Finding 通过
而自动关闭。

---

## CR-04 — Chrome 清理存在 PID/PGID 所有权误判风险

**Severity：HIGH**

**Evidence Status：PLAUSIBLE RISK，未观察到真实外部进程误杀。**

**Affected Scope：FC-07 / E2E Resource Ownership。**

**CMRR Mapping：RES-01 / WP-07。**

**Duplicate Mapping：Astra H5。**

### 原始源码位置

- `scripts/e2e/browser.mjs:721–757`
- `scripts/e2e/browser.mjs:861–866`
- `scripts/e2e/browser.mjs:1415–1435`
- `scripts/e2e/browser.mjs:1509–1532`

### 问题 A：历史 PID 被当作进程实例身份

部分降级路径只检查 `this.#knownPids` 中的数值是否仍然存活，再直接对其发送信号。PID 当前
存在不能证明其仍是原先登记的进程。

### 问题 B：未知 Group 成员被直接认领

残留清理循环先把枚举到的组成员加入 `knownPids`，再调用归属判断；而后续保护又依赖
`knownPids` 过滤未知成员，这使未知成员检查失去意义。

### 问题 C：Lease Reaper 的降级身份

初始 Lease 可能具有较强归属证据，但 TERM 与 KILL 之间仍需重新验证当前进程实例。

### 实际影响

可能终止 PID 已被重新分配的其他进程、无法证明属于当前 Run 的进程组成员、已不属于旧 Lease
的资源。本次审查没有观察到用户 Chrome 被实际误杀。

### 关闭要求

- 可靠进程实例身份。
- 每次终止信号前重新核实。
- 不直接认领未知 Group 成员。
- 处理 leader 退出。
- 防止陈旧 Lease 与 PID/PGID 重用。
- 身份不足时只报告，不发信号。
- 使用受控进程 fixture 和 fake inspector 验证。

不得在真实外部进程上进行破坏性复现。

### CMRR 判定

本轮 P0 工程安全项。与 Astra H5 合并为 RES-01，不重复计数。

---

## CR-05 — Chrome 清理失败后仍删除所有权恢复材料

**Severity：MEDIUM**

**Evidence Status：CONFIRMED BY SOURCE。**

**Affected Scope：FC-07。**

**CMRR Mapping：RES-02 / WP-07。**

**Duplicate Mapping：Astra M11。**

### 原始源码位置

- `scripts/e2e/browser.mjs:120–155`
- `scripts/e2e/browser.mjs:868–918`

### 原始问题

部分清理路径即使发现进程仍残留或清理错误，最终仍在 `finally` 中删除 Lease、Run Directory
与 Browser Profile，破坏后续安全 Reaper 所需的所有权证明。同时 `pidsInGroup()` 等进程
查询可能将枚举执行失败解释为空数组；无法枚举进程与实际没有进程具有不同含义。

### 实际影响

- 清理失败后无法可靠恢复。
- 残留进程失去归属记录。
- 无法证明零残留却错误报告成功。
- 后续 Agent 被迫使用不安全的名称匹配清理。

### 关闭要求

明确区分 `VERIFIED_CLEAN`、`RESIDUAL`、`UNVERIFIABLE`、`CLEANUP_ERROR`。只有
`VERIFIED_CLEAN` 才能清除必要归属材料；其他状态应保留受控恢复材料并如实报告失败。必须覆盖
进程枚举失败、关闭失败、残留、重复 dispose、恢复重试。Astra M11 另外指出的 Chrome spawn 与
Lease finalization 之间的窗口应在同一个 RES-02 中处理。

### CMRR 判定

本轮必须修复。与 Astra M11 合并，不重复计数。

---

## CR-06 — 生产 Host 的原始 PTC 内存证据索引无界增长

**Severity：MEDIUM**

**Evidence Status：CONFIRMED BY SOURCE。**

**Affected Milestones：M1 / M4。**

**CMRR Mapping：M8-DEBT-01。**

**Disposition：DEFERRED TO M8。**

### 原始源码位置

- `packages/host/src/evidence.ts:92–152`
- `packages/host/src/service.ts:3119–3147`

### 原始问题

`PtcEvidenceIndex` 使用 `private readonly bySubCall = new Map<string, PtcToolCallEvidence>()`
保存工具参数、结果与错误。M4 已有正式持久化 Evidence Index，但 M1 的原始内存索引仍接收生产
事件，缺少明确的容量及生命周期预算，可能随长时间运行和工具调用累积而增长。

### 实际影响

Host 长期内存增长、大体积工具结果重复保留、历史 Session 结束后仍留存不必要数据、增加多
Lead 长程运行资源压力。尚未通过长期运行 Benchmark 量化实际增长速度或生产 OOM。

### 建议

M8 中首先确认该旧索引是否仍承担真实必要的生产职责。若仅用于测试或历史验证，应收敛至适当
层级；若必须保留，应建立容量、字节预算、生命周期回收及长期稳定性测试。正式原始证据仍由
持久化索引维护。

### CMRR 判定

维护者已授权延期至 M8。本轮只登记 Backlog，不展开完整缓存重构。注意：本项与 Astra M9 的
普通 Session 缓存污染不同，后者属于本轮 ISO-01，仍必须修复。

---

## CR-07 — 发布流程没有强制使用同一份已验收 Tarball

**Severity：MEDIUM**

**Evidence Status：CONFIRMED BY SOURCE。**

**Affected Scope：Release Engineering。**

**CMRR Mapping：M8-DEBT-03。**

**Duplicate Mapping：Astra I1。**

**Disposition：DEFERRED TO M8。**

### 原始源码位置

- `.github/workflows/release.yml:51–81`

### 原始问题

Release Workflow 先生成正式 Tarball 并执行相关验收，但 npm 发布阶段使用目录再次
`pnpm publish`，GitHub Release 则上传之前的 `$TARBALL`。两个发布目标来自同一源码，但没有
强制使用同一份经过验收的字节产物。Astra I1 进一步指出部分发布成功后的恢复问题：npm 发布
已经成功、GitHub Release 尚未成功时，重试不能无条件重新发布已存在的 npm 版本。

### 建议

M8 实施 `Build → Pack once → Verify exact artifact → Record SHA-256 → Publish same
artifact to npm → Upload same artifact to GitHub Release`，核实 Trusted
Publishing/OIDC 与 Tarball 发布的兼容方式，并为部分成功建立幂等恢复合同。

### CMRR 判定

属于 M8 发布验收硬门槛，不属于本轮 M7 最终产品验收阻塞。本轮只记录，不实施正式发布。

---

## CR-08 — GitHub Actions 依赖未固定到不可变提交

**Severity：LOW**

**Evidence Status：CONFIRMED BY SOURCE。**

**Affected Scope：CI / Release Supply Chain。**

**CMRR Mapping：M8-DEBT-04。**

**Disposition：DEFERRED TO M8。**

### 原始源码位置

- `.github/workflows/ci.yml`
- `.github/workflows/release.yml`

### 原始问题

部分 GitHub Actions 使用可变版本标签（例如 `actions/checkout@v4`、
`actions/setup-node@v4`）。Release Job 具有发布相关权限，其第三方 Action 依赖值得采用更
严格的供应链固定策略。普通 CI 与 Release 权限已有区分，普通验证采用只读权限，应保留该最小
权限设计。

### 建议

M8 发布级安全验收中固定关键 Action 至经过核实的不可变 Commit SHA、保留可读版本注释、建立
正常升级机制、核实 Release Job 最小权限并保留 provenance 与 Trusted Publishing。

### CMRR 判定

延期至 M8。不阻塞 M7 最终产品验收。

---

## 综合映射与去重权威

| ChatGPT ID | Severity | Astra 相关 ID | CMRR ID | 本轮归属 |
|---|---|---|---|---|
| CR-01 | HIGH | 无直接重复 | EVD-01 | WP-03 |
| CR-02 | HIGH | H1 相关但独立 | AUTH-03 | WP-01 |
| CR-03 | HIGH | H6 相关但独立 | AUTH-04 | WP-01 |
| CR-04 | HIGH | H5 直接重复 | RES-01 | WP-07 |
| CR-05 | MEDIUM | M11 直接重复 | RES-02 | WP-07 |
| CR-06 | MEDIUM | M9/M10 相关但独立 | M8-DEBT-01 | M8 |
| CR-07 | MEDIUM | I1 直接重复 | M8-DEBT-03 | M8 |
| CR-08 | LOW | 无直接重复 | M8-DEBT-04 | M8 |

ChatGPT 八项 Finding：五项进入 CMRR 当前整改，三项延期至 M8，三组与 Astra Finding 直接
重复。全部双路独立审查合并结果：

```text
Original ChatGPT Findings = 8
Original Astra Findings   = 20
Direct Duplicate Groups   = 3

Combined Findings        = 25
In-scope CMRR Findings    = 21
Deferred to M8            = 4
```

上述编号映射在 CMRR 期间保持稳定，不因修改文件、实现合并或工作包调整而丢失原始来源身份。
Astra 原始报告的来源引用见 [CMRR Finding Ledger](../cmrr-finding-ledger.md) 的来源列。

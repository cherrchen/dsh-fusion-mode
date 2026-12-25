# M8-B3-R4 Final Evidence Report

本报告保留 R4 的原始证据口径；当前最终状态、候选与验收以 [M8-B-FR-Closeout 最终报告](./m8-b3-fr-closeout-report.md) 与 [COE-01～32 账本](./m8-b3-fr-closeout-ledger.md) 为准。

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **FINAL EVIDENCE REPORT / FINAL MAINTAINER ACCEPTANCE PENDING**；不是维护者签收 |
| 日期 | 2026-12-07 |
| 当前总体判定 | **IMPLEMENTATION COMPLETE / FINAL ACCEPTANCE PENDING MAINTAINER**：DEC-B3-13/14 合同已实现并真实 packed Host + Chromium 验证；Formal Coverage = **PASS WITH EXPLICIT HISTORICAL EXCEPTION**（Incremental / Cumulative exact 100%×4、Historical 0 regressions / 0 anomalies / 11 raw unverified 全部为已裁决精确例外 / 0 unresolved）；七个 Handoff 主链、Statistics、Workbench、Agent Team 等历史 lane 保留但未在 R4 全量重跑 |
| 决策权威 | [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) DEC-B3-13/14；[ADR-0039](../decisions/ADR-0039-coverage-governance-historical-exception-scope-identity-and-crash-harness.md) DEC-B3-15/16/17 |
| 唯一计划 | [M8-B3 active plan](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r4-合同修正工程整改与统一验收总账2026-12-07) |
| 本报告范围 | R4 合同修正、工程整改、统一候选与当前可核对证据；不覆盖 R1/R2/R3 历史记录，不授权 commit/push/tag/Release/publish |

本报告把 **VERIFIED**（当前同一候选的真实证据）、**RETAINED**（历史 lane 证据保留但未在本轮全量重跑）、**PARTIAL**（实现或局部证据存在）、**NOT RUN** 与 **OPEN** 分开记录。测试总数、局部 harness 通过或历史 artifact 证据都不等于最终产品验收。**Final M8-B UI Acceptance 仍未由维护者签收；G8-03 未运行；不宣称整体 READY。**

## A. Product Contracts

### A.1 DEC-B3-13 — User-authorised Queue Release（IMPLEMENTED / VERIFIED）

维护者裁决（R4）：Global Stop 永久撤回当前执行代际并撤销旧内部 Handoff / Continuation / fallback 自动续跑，但独立排队的用户意图 B、C 保留在真实 Native Queue 中并保持原生 occurrence identity。用户再次明确发送 D 时，**B、C、D 一起获得新的合法执行准入**，随后通过 DSH 原生队列机制执行；不拼接 Prompt、不合并 Native Message、不强制并发、不强制同一 UserTask、不复活旧代际。

实现合同：

- 一次可信新用户 Send 在同一个 durable 事务内授权 Host 观测到的全部 still-pending 真实用户 occurrence（native order），随后才释放 pre-claim hold（durable-before-release）。
- 可信 occurrence 身份 = native prompt Remote 铸造的 `source.rpcId`；Stop 边界仍在队列中的真实 occurrence 由 Stop 快照证明；裸 `user` source 的内部自动化不是可信用户发生。
- 旧内部输入（Fusion 内部 Handoff、未证明的自动化输入、重放）在 Stop 与释放时被抑制，既不授权也不作为 FIFO 队首阻塞真实用户队列。
- 原生 queue edit 保留同一 MessageId，按“队列变更”处理，绝不解锁 hold；原生 queue remove 让该 occurrence 不再执行且不恢复；原生 steer 仅在 running 时可达（hold 期间 Agent 为 idle，故 hold 期间不可达），Fusion 不重排。
- 重复 occurrence / transport replay 不产生第二个 admission 或第二个 execution generation。
- 模型 omission 不会吞掉仍获授权的队列：同一 admission 可在后续 native turn 为已授权 occurrence 重新获得一次 decision request（必须携带该 claimed admitted occurrence identity）。

### A.2 DEC-B3-14 — Native Queue Lifecycle Parity（IMPLEMENTED / VERIFIED WITH ACCEPTED UPSTREAM LIMITS）

接受 DSH rc.5 原生 Queue 生命周期限制：

- graceful disposal（ready Agent teardown `cancel({kind:'disposed'}, {keepInbox:!ready})` → `keepInbox:false` → `inbox.clear()`）可能清空 pending Queue；这是原生行为，Fusion 不建立第二套 Queue、不持久化消息正文、不重建、不伪造 MessageId/rpcId/InboxItemId、不自动重发。
- 异常退出后若 Native Queue 仍真实存在（durable inbox projection 恢复出无 clear 记录的 pending 项），恢复绑定后在合法 idle 边界重新建立 hold，不自动解除旧 Stop、不自动授权、不产生新模型请求，等待新的可信用户 Send。
- Queue 已不存在时清理失效引用，不伪造恢复、不继续等待不存在的 FIFO head。
- Fusion 自有数据（UserTask、Global Plan、Batch、Acceptance、Handoff、Evidence、Stop record、Epoch、Approval、Unknown Effect、Task selection admission）的持久化与恢复合同不变。
- 原 Q10 跨 Host restart 队列持久化要求由本决策取代；历史 `it.fails` failure oracle 与原生源码根因保留。

### A.3 Frozen architecture（保持不变）

```text
Native Stop Primary          = REJECTED / CAPABILITY LIMITED
Control Architecture         = FALLBACK_EXPLICIT_FUSION_STOP
Native Activity Sentinel     = NOT SHIPPED
Statistics Architecture      = FALLBACK_C
Native Delegation Folding    = NOT PROVIDED BY DESIGN
Sidekick Footer              = ACCEPTED P3 NATIVE-STYLE PRESENTATION
Native Resize                = NATIVE BEHAVIORAL PARITY
DSH                          = 0.2.2-rc.5 (exact)
SQLite Schema v12 / Projection Wire v2 / Handoff Contract v1 / Project Version v0.0.0
```

原生 Composer、Send/Steering/Model/Permission/Attachment、Native Queue、独立 Fusion Global Stop、无常规 Pause/Resume 用户控件、Native Cancel 局部语义、单 Fusion Statistics 胶囊、原生 ActivityPill/UsagePill/ContextMeter、单 Session Sidekick Footer、原生内部委派消息与原生右栏布局行为全部保持。

### A.4 旧合同 supersession

| 旧合同 | 当前状态 |
| :--- | :--- |
| Q06“旧 non-admitted FIFO head 不被消费且新 D 单独获授权” | **SUPERSEDED BY DEC-B3-13**：不再要求 B/C 保持未授权；一次新 Send 统一授权，随后按原生 FIFO 执行 |
| Q10“跨 Host restart 保存原生 Queue occurrence” | **SUPERSEDED BY DEC-B3-14**：接受原生 disposal/restart 丢失；不重建、不重放；surviving Queue 不自动授权 |
| R3 “11 项 = Type D invalid baseline anchor” | **CORRECTED BY R4 独立复核**：tuple 是候选坐标翻译锚点，baseline 对象合法且有覆盖；见 [R4 historical ledger](./m8-b3-r4-historical-object-ledger.md) |
| R3 “Scope manifest 字节指纹必须相同” | **REPLACED BY DEC-B3-16**：Scope Policy / Resolved Manifest / Historical Object Universe 三个身份分离 |
| R3 “两个 crash harness 缺口需 scope 例外治理” | **REPLACED BY DEC-B3-17**：库化 + 薄 driver，Vitest 真实执行覆盖，无 scope 例外 |

## B. Queue & Task Lifecycle

### B.1 实现位置

- `packages/host/src/coordinator.ts`：`noteUserInput` 一次事务授权全部 pending 真实 occurrence（`pendingNativeMessageIds`）；重复/重放不重复授权；`taskDecisionFromAudit` 允许多次严格递增的 decision request；`beginTaskDecisionRequest(lead, turn, claimedOccurrenceId?)` 只有携带已授权 claimed occurrence 时才允许后续 turn 重新请求。
- `packages/host/src/domain/queue-occurrence.ts`：trusted user-send 身份解析（native prompt `rpcId`）。
- `packages/host/src/service.ts`：Stop 边界快照、pending occurrence 枚举、durable-before-release、queue mutation 识别、旧内部输入抑制、恢复后 hold、pre-step 只把 durable admitted occurrence 送入 decision request、selected-turn 与 empty-claim 语义。
- 未建立 Fusion-owned Queue、未使用 `inbox.prepend`/requeue 绕行、未修改私有 inbox 状态、未伪造消息或 claim。

### B.2 真实 packed Host + Chromium Queue Release lane（VERIFIED）

最终候选 packed artifact、真实 Web Host、真实 Chromium、真实 native composer 输入与 trusted Fusion Stop click：

- 运行中通过原生 Composer 排队 B、C（composer `contenteditable=true`，这是原生允许排队的真实阶段）；queue identity 与顺序由原生 `session/state` 验证。
- Trusted Fusion Stop：唯一 Stop 按钮，pointerdown/pointerup/click 三个事件均 `isTrusted=true` 且命中该按钮。
- Stop 后：B/C 保留相同 MessageId、顺序不变、`running=false`、无自动模型请求；queue 不自动执行。
- 新 Send D（原生 Composer）：一次 release 后原生 FIFO 依次执行 B（selection request）→ C → D；B 是首个 claim，selection request 不包含 C/D；provider capture 顺序为 B、B（同 turn continuation）、C、D；队列清空并回到 idle。
- durable admission：`task-decision.admitted` 的事件 detail 为 `[B, C, D]`（native order），UserTask 为同一个 active task，未新建任务，epoch 单调推进。
- 第二场景：再次 Stop 后排队 E、F，通过真实公开 `session/updateQueue remove` 删除 E —— 合法队列变更不释放 hold；新 Send G 释放后只执行 F、G，E 永不执行；durable admission 为 `[F, G]`，不含 E。
- 视觉：5 张真实 Chromium 截图（运行中含队列、Stop 后 held queue、release 后执行、窄窗、终态）。

证据（最终候选）：`.work/m8-b3/r4/queue-probe/evidence/2026-12-07T08-43-36-140Z/`（`run-report.json`、`checks.json`、`provider-capture.jsonl`、`domain.json`、`observations.json`、5 张 PNG）；该 run 以 `R4_EXPECTED_SHA=3e2089fe…` 校验 packed artifact。原生队列源码审计见 [m8-b3-r4-native-queue-send-audit.md](./m8-b3-r4-native-queue-send-audit.md)。

### B.3 Native Queue Lifecycle Parity（VERIFIED，harness 级）

`tests/unit/m8-b3-native-task-decision-queue.spec.ts` 以真实 native agent loop 验证：

1. **Graceful restart**：native disposal 清空 pending inbox；Fusion 不重建、不重放、无模型请求；durable Stop / UserTask 保留；重启后的新 Send 合法启动新请求。
2. **Surviving queue（crash snapshot）**：异常退出快照保留的真实 pending occurrence 在恢复后仍存在、Fusion 在合法 idle 边界重新 Hold、无自动请求；新 Send 一次授权 `[B, C, D]` 后按原生 FIFO 执行。
3. **Replay / queue mutation**：重放已消费 pre-Stop occurrence 被抑制；原生 remove 的 occurrence 不执行；重复 admission 不产生第二 generation。
4. **Selection omission**：每个已授权 occurrence 各自获得一次有界 decision turn，用户输入不被吞掉。

限制（如实记录）：本项为 harness 级 native lifecycle 验证；未在本轮对真实 Host 进程做 SIGKILL 后的原生 Queue survival 浏览器验证。

### B.4 Q01～Q18 修订矩阵

| Q | 验收 | 当前状态 | 证据 |
| :--- | :--- | :--- | :--- |
| Q01 | Stop without Queue | VERIFIED | harness；R3 Stop lane；Queue lane Stop 阶段 |
| Q02 | Queue Hold | VERIFIED | Queue lane（B/C identity、无自动 request） |
| Q03 | Send D and Continue A | VERIFIED | Queue lane（FIFO B→C→D、同 UserTask、epoch 推进） |
| Q04 | Send D and New B | PARTIAL | coordinator 历史测试；R4 未重跑真实 New B browser lane |
| Q05 | Mixed User / Internal Queue | VERIFIED（harness） | queue spec + service-admission：旧内部输入不授权/不阻塞 |
| Q06 | Stop / Claim Race | PARTIAL | native harness 覆盖 claim before/after、release、uncertain fail-closed；未做原子 claim veto（产品合同不要求） |
| Q07 | Concurrent Send | VERIFIED（harness） | racing Stop + input 单一 admission、stoppedEpoch/epoch 断言 |
| Q08 | Repeated Stop | VERIFIED（harness） | 幂等、不重复撤回、不删除队列 |
| Q09 | Late Completion | PARTIAL | R3 fallback 回归保留；R4 未新增真实迟到 completion browser lane |
| Q10 | Native Queue Lifecycle Parity | VERIFIED（harness）/ 真实 graceful lane 保留 | 见 B.3 |
| Q11 | Ordinary Native | VERIFIED | 普通 Session FIFO/停止非干扰 harness 测试 |
| Q12 | Multi-domain | VERIFIED（harness） | 两个 Fusion Lead 的 Stop/Queue/Task 隔离 |
| Q13 | Native Manual Queue Send | **NOT APPLICABLE / REQUIREMENT WITHDRAWN（FR）** | R4 源码审计原样保留；rc.5 无 send-now；steer 仅 running；hold 期间 edit/remove 合法且不释放（Queue lane 实测 remove） |
| Q14 | Queue Release Idempotency | VERIFIED（harness） | 重复 noteUserInput 不产生第二 admission/epoch |
| Q15 | Queue Mutation | VERIFIED | Queue lane：native remove 后 admission 跟随真实 occurrence |
| Q16 | Release Failure | PARTIAL | durable 失败路径实现并有注入测试（hold 保留 + runtime 撤回）；Host lock/plugin unload race 未在 R4 重跑 |
| Q17 | Task Boundaries within Released Queue | PARTIAL | Queue admission 与 task selection 分离已实现；真实 A/B 选择矩阵保留 R3 证据 |
| Q18 | Empty or Lost Queue | VERIFIED（harness） | graceful clear 后不重建、新输入合法启动 |

### B.5 Provider 请求计数

Queue lane 使用 scripted provider（零真实付费请求）：Stop 前 2 次请求、Stop 后 0 次自动请求；新 Send 后 4 次请求（B selection request、B 同 turn continuation、C、D）；第二场景 Stop 后 0 次自动请求，new Send 后 3 次请求（F selection request、F 同 turn continuation、G）。所有标记顺序与 FIFO 一致。

## C. Crash Safety

### C.1 历史真实 SIGKILL（RETAINED）

R3 的真实独立进程 SIGKILL 8/8 证据保留；**R4 在冻结 build 上重跑真实矩阵 8/8 PASS**（`evidence/m8-b3/task-crash-recovery/2026-12-07T08-45-41-428Z/run.json`，`realParentSigkill=true`，8 个 case 均为 `SIGKILL`/`code=null`）：stop-before/after-commit、admission-before/after-commit、request-started-before/after-commit、continue-a-after-commit、new-b-after-commit；每个 case 记录真实 child PID、真实父进程 SIGKILL、exit signal、durable before/after、SQLite/WAL/SHM 副本与 recovery 结果。

### C.2 R4 Crash Harness 工程重构（DEC-B3-17，IMPLEMENTED / VERIFIED）

- 655 行两个 driver 重构为 6 个库模块（`scripts/lib/m8-b3-task-crash-{protocol,process,scenario,evidence,oracle,matrix}.mjs`）+ 两个各 1 条语句的薄 driver，真实调用路径、case id、marker phase、run.json schema 与 4 个 documented uncovered lane 不变。
- Vitest 以真实行为覆盖库逻辑（marker 身份、PID/存活、真实父 SIGKILL、SQLite 快照完整性、recovery oracle、cleanup、失败分类、真实 SIGKILL 矩阵）；driver 残余执行路径只占 1 statement each。
- 真实 SIGKILL 证据与 Coverage 证据分离：SIGKILL 仍为真实 independent process kill，不因 Coverage 改为 graceful shutdown。
- 本轮修复一项测试装置竞态：marker 文件创建后字节尚未落盘时，等待器现在重试 partial/empty marker（持续不可读仍为 harness error），避免全量并发下把 transient 读误判为最终失败。
- 限制：R4 未新增 K-R4-01～08 的全部新边界（request-in-progress scripted provider SIGKILL、hold-release service-level boundary、late internal effect、native queue survival 的进程级 SIGKILL 等），这些仍是 R4E-17 的剩余义务。

## D. Coverage Governance

### D.1 11 项 Historical 对象独立复核（VERIFIED，修正 R3 结论）

逐项复核结论（不沿用 R3 的 Type D 前提）：11 个 tuple **不是** baseline provider anchor，而是候选坐标下的**历史翻译锚点**。对应 baseline 对象均合法且有覆盖；真实缺陷在历史比较层：

- branch 的 `locationIndex` 未随插入的兄弟操作数漂移（如 index 8→12、4→10、6→13）；
- statement 的零计数插入位于结束行时，真实 provider span 延长而翻译结束行停在插入前。

合计：1 个 statements + 10 个 branches，全部位于 `packages/client/src/stats.ts`；逐项 baseline key、当前 provider key、classification 与证据见 [m8-b3-r4-historical-object-ledger.md](./m8-b3-r4-historical-object-ledger.md) 与 `scripts/coverage/historical-exceptions.json`。

### D.2 精确例外实现（DEC-B3-15）

- `scripts/coverage/historical-exceptions.json`：11 个精确 tuple 的机器可读 ledger；绑定 Accepted Baseline 路径/SHA-256/runId、base revision、source/scope/historical universe 指纹与 per-file digest。
- `scripts/coverage/check.mjs`：exact-tuple 校验与应用、baseline 绑定校验、`PASS WITH EXPLICIT HISTORICAL EXCEPTION` verdict；raw 计数保持、`acceptedInvalidHistoricalAnchors` / `unresolvedHistoricalObjects` 单独显示。
- 负向测试：同名 key 他文件不豁免、新增 invalid anchor 不豁免、真实 uncovered 不豁免、错误 baseline/base/metric 不豁免、tampered/duplicate/wildcard ledger 不豁免、candidate-baseline 不适用、changed-code 不受影响。

### D.3 Scope Identity（DEC-B3-16）

- 三个身份：`scopePolicyFingerprint`（规则）、`scopeResolvedFingerprint`（当前 resolved 文件集合）、`historicalObjectUniverseFingerprint`（历史对象宇宙）；全部写入 sealed run identity 与 collect/baseline identity sidecar。
- 历史配对从 base revision 重建 baseline-era manifest；合法新增文件/全增量 policy 变化允许比较，移除覆盖历史文件的 include 规则、隐藏历史文件的 exclude、policy 丢弃历史文件、manifest 不可重建或指纹篡改均 FAIL；历史文件合法删除记录为删除义务。
- 当前 drift 事实：resolved manifest 与 baseline 的差异仅来自 R3 合法新增文件声明；Scope Policy 未改变。

### D.4 Formal Historical verdict（同一最终候选）

```text
verdict                        = PASS WITH EXPLICIT HISTORICAL EXCEPTION
Historical regressions         = 0
Historical anomalies           = 0
Raw unverified objects         = 11
Accepted invalid-anchor objects = 11 (exact tuples, DEC-B3-15)
Unresolved historical objects  = 0
deletedObjects / addedObjects  = 558 / 8140
Pairing                        = changed / verified / base 21d0272fd6a2beeba0c150e9f38083a86e1f9590
```

Accepted Baseline `scripts/coverage/baseline.accepted.json` SHA-256 保持 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`，未被修改；未新建 Baseline、未修改 Bootstrap Exception。

## E. Engineering Coverage

### E.1 Crash Harness

| 文件 | 重构前 | 重构后 |
| :--- | ---: | ---: |
| `scripts/e2e/m8-b3-task-crash-child.mjs` | 239 行 | 20 行（1 statement） |
| `scripts/e2e/m8-b3-task-crash-recovery.mjs` | 416 行 | 18 行（1 statement） |
| 新增库模块 | — | 6 个，全部由 Vitest 真实行为覆盖 |

R3 的 422 statements / 295 branches / 73 functions / 360 lines Changed-code 缺口由该重构关闭；无 scope 例外、无 ignore、无 fake coverage。

### E.2 Product Coverage 缺口

`packages/host/src/service.ts` 与 `coordinator.ts` 的 R3 未命中 guard/分支由真实行为测试补齐：`holdStoppedLead` 非 idle/teardown guard、idle re-hold 判定、durable admission 失败撤回、release 前置检查、queue mutation、replay 分类、pending occurrence 身份判定、selected-turn/empty-claim 语义、fold 的 malformed/superseded/重复请求分支。新增测试文件：`tests/unit/m8-b3-queue-release-internals.spec.ts`（18）、`tests/unit/m8-b3-task-decision-fold.spec.ts`（7）、queue spec 扩展（11）。

### E.3 Formal sealed run（同一最终候选）

```text
runId                 = efd21be5-8b5b-4e83-8c92-e743ab0f4afd
test execution gate   = PASS (exit 0; 114 files / 1168 tests: 1167 passed, 0 failed, 1 skipped)
test suite completeness   = PASS
coverage evidence integrity = PASS
formal baseline eligibility = PASS
```

| Scope | Statements | Branches | Functions | Lines | Verdict |
| :--- | ---: | ---: | ---: | ---: | :--- |
| Incremental（base `4f7f9477…`） | 1602/1602 | 1424/1424 | 255/255 | 1276/1276 | **CLEAN 100% ×4** |
| Cumulative（base `01ebeae7…`） | 2288/2288 | 2027/2027 | 395/395 | 1821/1821 | **CLEAN 100% ×4** |

### E.4 工程门禁

最终候选上的实际执行结果：

| 命令 | 结果 |
| :--- | :--- |
| `pnpm verify:all`（lint / typecheck / build / test / smoke / pack:check / types:packed / smoke:packed） | **PASS（exit 0）**：oxlint 0 errors；四包 typecheck；build 成功；Vitest 114 files / 1167 passed / 1 skipped / 0 failed；composition smoke 32/32；pack:check 完整；types:packed 严格消费方 type-check（skipLibCheck=false）通过；packed smoke 通过 |
| `pnpm compat:check` | **PASS**：allowlist / peerDependencies / dev pin / installed tree 一致（0.2.2-rc.5） |
| `node scripts/coverage/scope.mjs --audit` | **OK**：domain scope problems 0、audit problems 0；product-source 99、engineering-source 62 |
| `pnpm docs:check` | **PASS**：0 errors / 0 warnings |
| `git diff --check` | **CLEAN** |
| Formal sealed run `efd21be5…` | **四门 PASS**：test execution / test suite completeness / coverage evidence integrity / formal baseline eligibility |

未执行的检查不写成 PASS；历史 lane 的 RETAINED/PARTIAL 状态见 §F。

## F. Runtime / UI

| Surface | R4 状态 | 证据 |
| :--- | :--- | :--- |
| Trusted Fusion Global Stop | VERIFIED | Queue lane（running Lead 中 trusted click、唯一按钮、无 Pause/Resume、原生 Composer 保留）+ R3 Stop lane 保留 |
| Native Queue hold / release | VERIFIED | Queue lane 两场景 + harness |
| Native Composer / Send | VERIFIED | Queue lane 全程真实 composer 输入与发送 |
| Native Queue manual operations | VERIFIED（remove）/ 审计（edit/steer） | Queue lane remove；源码审计见 native queue audit |
| Recovery Browser | VERIFIED（R4 重跑，runId `m7-recovery-mxd0ztvf-27305-d044fd09`） | `scripts/e2e/m7-recovery.mjs` 43/43 checks（`evidence/m7/recovery-web`）；真实 Host 重启、stale version 拒绝、刷新、二次重启、零模型请求、cleanup VERIFIED_CLEAN |
| Seven Handoff | RETAINED（R3 主链 55/55、forced 9/9） | R4 未重跑；interrupt 独立 lane 未完成 |
| Statistics / Sidekick Footer | RETAINED（R3 50/50） | FALLBACK_C 生产实现不变 |
| Workbench / Files / History | RETAINED（R3 lanes） | Native resize parity 与右栏行为不变 |
| Agent Team / TeamBoard / 普通 Session | RETAINED（R3 TeamBoard 114/114） | R4 未重跑 |
| Approval / reconnect | RETAINED（R3 82/82） | R4 未重跑 |
| Global Plan / native Todo | RETAINED（R3 51/51） | R4 未重跑 |
| Settings | RETAINED（R3 52/52） | R4 未重跑 |
| M8B1-D-F01 Native Control Placement | **REMEDIATED BY DEC-B3-05（旧相邻义务 SUPERSEDED）/ 最终视觉签收待维护者** | R3 trusted Stop lane（唯一 Stop、原生 Composer/模型/权限控件保留、无 Pause/Resume）+ R4 Queue lane 复验；本报告不作为最终视觉 PASS |
| M8B2-D-F01 Statistics Information Architecture | **REMEDIATED BY DEC-B3-11（FALLBACK_C 已批准）/ 最终视觉签收待维护者** | R3 packed stats 50/50 保留；R4 生产实现未变 |
| Offline / archived / stale / replay / plugin unload 全矩阵 | PARTIAL | R3 局部证据保留；R4 未新增 |

**视觉矩阵**：R4 新增 5 张真实 Chromium 截图（queue running/held/released/narrow/final，zh-CN light），索引见 `evidence/m8-b3/r4-review/index.html`（与 `evidence/m8-b3/r3-review/index.html` 的 R3 12 张共同构成当前审查包）。R4 未重跑 light/dark × zh/en × narrow × keyboard/focus/tooltip/paired comparison 的完整笛卡尔矩阵，代表性视觉证据保留 R3 记录。

## G. Final Artifact

```text
Packed artifact            = .work/m8-b3/r4/final-candidate/dsh-fusion-preset-0.0.0.tgz
SHA-256                    = 3e2089fe6956b3f8496aaef5728cdebed1142272e1560132d2324b5fb4328c28
Bytes                      = 537,709
Tar members                = 121
Product Source fingerprint = 1c87638a56facde0122cf68ace96c750ae3000c68c76d5fbf9b2707157a8acdb
Engineering Source fingerprint = bc548eae902a957c47d37291913d3ea08e1e7535324ed79b5a0e4f338918f5e8
Coverage Source fingerprint = 80bd2f0b7de35627052565f12e84d3d19e9f75f46fdeff6fa4d0e4beff6e7c20
Test Harness fingerprint   = cc6ec9323c263b401b285f8d265225c7359d7589a01064fb1a483b559a42d63d
Scope Manifest fingerprint = 61348ffa43c6d450581a7bd084e8df89ed8ed691eaa9a43c8a88987dab36cf16
Scope Policy fingerprint   = 517ed8d290b05c78ad873525dcca7ff1bcf8bc492455859e8bd158d64849a10f
Resolved Scope fingerprint = f31054890d7e8eaa73e6bfeece301e27dfa1f70ae1142ca8ccc3ea8403805529
Coverage Config fingerprint = b55bfab9321a416deef253fc4a8235ebf0b4b1be8b70c9ce1e7261c7b3aecdc3
Lockfile fingerprint       = 656e6b1942cf971e8721be9dea033eb67fe75c33bfe95ade9acbdf19778bf225
Sealed run                 = efd21be5-8b5b-4e83-8c92-e743ab0f4afd
Historical snapshot base   = 21d0272fd6a2beeba0c150e9f38083a86e1f9590
```

Artifact 安装/运行证据：Queue lane 通过真实 `dsh plugin add` 安装本 tarball 到隔离 `DSH_HOME` 并运行真实 Host + Chromium（`R4_EXPECTED_SHA` 校验通过）；`pnpm verify:all` 的 pack:check / types:packed / smoke:packed 使用同一 release build 生成的 tarball；独立重复 `pnpm pack` 得到字节一致的同一 SHA-256（可复现）。Recovery lane 由 canonical runner 在运行时 `pnpm pack` 同一 build 并安装。未使用真实付费 Provider 请求（全部 scripted provider）。

## H. Remaining Maintainer Decisions

1. **精确历史例外最终签收**：11 个精确 tuple（`scripts/coverage/historical-exceptions.json`）需要维护者确认。对象清单与证据见 [R4 historical ledger](./m8-b3-r4-historical-object-ledger.md) §2；不需要重新审批整个 Accepted Baseline。
2. **Final M8-B UI Acceptance / M8-B3 最终签收**：本报告提供 R4 候选与证据，不自行签收；G8-03 未运行、G8-03 = NOT PASSED。
3. **R4 剩余运行时矩阵**（验收活动，不是新架构决策）：R4E-17 的 K-R4-01～08 新 SIGKILL 边界、Seven Handoff interrupt 独立 lane、Stop 全矩阵（Sidekick slow tool / waiting approval / pending handoff / offline / archived / stale / replay / plugin unload / multi-domain）、TeamBoard 同候选复验、完整视觉笛卡尔矩阵。

以下产品决定已经明确，不再请求：Native Stop Fallback、Statistics C、Native Resize parity、Native delegation presentation、Queue restart parity、B/C/D 用户队列重新授权。

## R4E-01～32 最终验收总账

| 编号 | 验收项 | Verdict | Evidence / Limitation |
| :--- | :--- | :--- | :--- |
| R4E-01 | R3 candidate / historical evidence preservation | **PASS（RECORDED）** | R3 artifact、sealed run、失败记录、Accepted Baseline 全部保留 |
| R4E-02 | DEC-B3-13 / 14 | **PASS（RECORDED）** | ADR-0038 |
| R4E-03 | Global Stop preserves current native user Queue | **PASS** | Queue lane：相同 MessageId、顺序、running=false、零自动请求 |
| R4E-04 | New Send authorizes eligible B/C/D | **PASS** | Queue lane：durable admission [B,C,D]，一次 release |
| R4E-05 | Native Manual Queue Send | **NOT APPLICABLE / REQUIREMENT WITHDRAWN（FR）** | R4 完成审计，不等于实现；新可信 Native Send 是唯一 Release 入口 |
| R4E-06 | No new Queue UI / second queue authority | **PASS** | 生产 diff：无第二 Queue、无第二 UI |
| R4E-07 | FIFO and native ordering | **PASS** | Queue lane：B→C→D；E removed 不执行；F→G |
| R4E-08 | Durable-before-release | **PASS（实现 + 注入测试）** | 失败场景 hold 保留 + runtime 撤回；durable admission 先于释放 |
| R4E-09 | Stop / claim / release race | **PARTIAL** | harness 覆盖 claim before/after、release、uncertain fail-closed；无 atomic claim veto（合同不要求） |
| R4E-10 | Old internal input suppression | **PASS（harness）** | 内部/重放输入不授权、不阻塞 |
| R4E-11 | Continue UserTask A | **PASS** | Queue lane：同 UserTask、epoch 推进、旧 generation 不复活 |
| R4E-12 | Start New UserTask | **RETAINED** | coordinator/native 历史测试保留；R4 未重跑真实 New B lane |
| R4E-13 | Task boundaries independent of Queue Release | **PARTIAL** | admission 与 task selection 分离已实现；真实 A/B 选择矩阵保留 R3 |
| R4E-14 | Native Queue Lifecycle Parity | **PASS（harness）** | graceful clear / surviving queue / no reconstruction / no replay |
| R4E-15 | Restart with surviving Queue | **PARTIAL** | crash-snapshot harness 已测；真实进程级 SIGKILL survival lane 未做 |
| R4E-16 | Restart with cleared Queue / no reconstruction | **PASS（harness）** | 清空后不重建、新输入合法启动 |
| R4E-17 | Remaining real SIGKILL boundaries | **PARTIAL** | R3 8/8 保留 + 库化后真实矩阵重跑；K-R4-01～08 新边界未全部实现 |
| R4E-18 | Independent verification of 11 historical objects | **PASS** | 修正 R3 结论；11 项逐 tuple 复核 |
| R4E-19 | Exact historical exception governance | **PASS（待维护者签收）** | ledger + 负向测试 + verdict |
| R4E-20 | Scope identity drift reconciliation | **PASS** | policy/resolved/universe 三身份与负向测试 |
| R4E-21 | Crash Harness engineering coverage | **PASS** | 库化 + Vitest 真实覆盖；driver 1 statement each |
| R4E-22 | Product Coverage gaps closed | **PASS** | service/coordinator 未命中分支全部由真实测试补齐 |
| R4E-23 | Incremental / Cumulative exact 100%×4 | **PASS** | CLEAN 100% ×4 双 scope |
| R4E-24 | Formal Historical verdict | **PASS WITH EXPLICIT HISTORICAL EXCEPTION** | 0 regressions / 0 anomalies / 11 raw = 11 accepted / 0 unresolved |
| R4E-25 | Recovery Browser wrapper and rerun | **PASS** | canonical runner 43/43，wrapper 缺陷根因确认（ad-hoc wrapper 传入不完整 packed identity） |
| R4E-26 | Explicit Fusion Stop full matrix | **PARTIAL** | Queue lane 覆盖 running Lead + trusted stop；其余矩阵保留 R3 / 未全量重跑 |
| R4E-27 | Seven Handoff including interrupt | **RETAINED / PARTIAL** | R3 主链 55/55、forced 9/9 保留；interrupt 独立 lane 未完成 |
| R4E-28 | Native Subagent / Agent Team non-interference | **RETAINED** | R3 TeamBoard 114/114 保留；R4 未重跑 |
| R4E-29 | Statistics / Workbench closure | **RETAINED** | R3 50/50 与 resize parity 保留 |
| R4E-30 | Unified packed artifact | **PASS** | 最终 tarball 与安装/运行证据；见 §G |
| R4E-31 | Final visual review package | **PARTIAL** | R4 5 张 + R3 12 张真实 Chromium 截图；完整矩阵未重跑 |
| R4E-32 | Documentation / formal evidence / cleanup | **PASS** | 文档同步、失败证据保留、资源清理记录；见 §G/§I |

## I. CleanupOutcome

- Queue lane / Recovery lane 使用独立 `DSH_HOME`、独立 workspace、独立 SQLite、独立 Chromium profile 与 run context；每个 run 记录 `browser-run.json` 与 cleanup summary，实际结果 = `VERIFIED_CLEAN`（无 residual process、无 residual lock、profile/lease 已清理）。
- Host / Chromium / Vitest 未留下本轮拥有的后台进程；未清理任何无所有权系统进程。
- 未提交、未 push、未 tag、未 Release、未 publish；active plan 未归档；Project Version 仍为 `v0.0.0`。

## J. Current Overall Verdict

```text
M8-B3-R4 contract + engineering closure = IMPLEMENTATION COMPLETE
Queue Release Contract                  = VERIFIED
Native Manual Queue Send                = NOT APPLICABLE (FR amendment; R4 audit retained)
Native Queue Ordering                   = VERIFIED
Old Internal Input Suppression          = VERIFIED
Stop / Claim / Release Safety           = PARTIAL (no atomic veto by design; harness coverage)
Native Queue Lifecycle Parity           = VERIFIED (harness; real-process survival lane remains)
UserTask Continuation                   = VERIFIED (Continue A)
Lead Task Decision Authority            = VERIFIED
Old Generation Revival                  = PREVENTED
New Persistence Crash Safety            = RETAINED (R3 8/8) + library regression
Historical Raw Objects                  = 11
Accepted Invalid-anchor Objects         = 11
Unresolved Historical Objects           = 0
Historical Regression                   = PASS WITH EXPLICIT HISTORICAL EXCEPTION
Scope Identity                          = VERIFIED
Incremental Changed-code                = EXACT 100% ×4
Cumulative Changed-code                 = EXACT 100% ×4
Formal Coverage                         = PASS (test/suite/integrity/eligibility)
Engineering Verification                = PASS (see §G)
Recovery Browser                        = VERIFIED
Seven Handoff                           = RETAINED / interrupt lane OPEN
Native Compatibility                    = RETAINED
Statistics / Sidekick Footer            = RETAINED
Native Resize Parity                    = RETAINED (DEC-B3-12)
Final Packed Candidate                  = VERIFIED
Final Visual Evidence                   = READY FOR MAINTAINER REVIEW (partial matrix)
Final M8-B UI Acceptance                = PENDING MAINTAINER
Commit Readiness                        = READY FOR MAINTAINER REVIEW (no commit performed)
M8-C～G                                 = NOT STARTED
M9                                      = NOT AUTHORIZED
G8                                      = NOT RUN
G8-03                                   = NOT PASSED
```

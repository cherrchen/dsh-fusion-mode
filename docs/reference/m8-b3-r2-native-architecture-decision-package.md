# M8-B3-R2 Native Architecture Decision Package

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **EVIDENCE PACKAGE COMPLETE / RECOMMENDATION FOR MAINTAINER**；不是产品实现验收或最终视觉签收 |
| 日期 | 2026-12-06 |
| 基线 | DSH exact 0.2.2-rc.5；packed Fusion artifact e192e162de1c1b394d8eb8575e71c813fa8f3b882e28c376abe7ef010165b9d6（514,778 B / 120 members） |
| 决策背景 | [ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) 的 DEC-B3-04～09 |
| 唯一执行计划 | [M8-B3 active plan §R2](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r2-治理裁决与验收总账2026-12-06) |
| 范围 | Native Session 活动、Native Stop → Global Stop、独立排队发生、统计 footer/pill 组合 |
| 非范围 | 不修改上游；不宣称 sentinel 已 shipped；不替代最终 packed Host/Chromium、Coverage 或维护者签收 |

## 1. Executive Summary

R2 的独立真实 probe 把“原生活动可见且可取消”与“Native Stop 已成为 Fusion Global Stop”明确分开：

- **Native Session 活动候选 = VERIFIED FOR LIVE WAIT / NATIVE STOP ONLY。** public pre-step sentinel 在真实 packed rc5 上让 Lead 与 Sidekick 的 Agent.status 同时为 running，Native Stop 可见且 trusted click 可取消；held 期间 queueLength=0、requestStarts=0、sentinelUserMessages=0。
- **Global Stop bridge = NOT PROVEN。** Native Stop 后 Fusion runtime fallback 立即插入 fusion-handoff 并唤醒 Lead；两个排队用户分别在 Turn 3/4 被 claim，fallback 在 Turn 5 发起请求，provider capture 从 3 增至 6。活动候选不能升级为 Global Stop。
- **Queue pre-claim hold = REAL-VERIFIED 16/16。** public inbox/inserted 与 runMaintenance 可在 idle/abort 收敛后、B/C 被 claim 前保持独立发生；B/C 的 id/rpcId 不变，held 期间零新请求，release 后 A/B/C FIFO。
- **Selected Sidekick P3 footer = IMPLEMENTED WITH LIMITATIONS。** 真实 sessionStats / tokenUsage / contextPressure / contextBreakdown 已进入 footer，focused changed-code 100%×4；三个 stats dialogs 已实现。精确 DEC-B3-02 的 Lead native pill per-Session suppression 在 rc.5 不可用，完整 per-request model history 仍是限制。
- **Historical Accepted Baseline = OPEN**：16 个对象 unverified（14 个不可执行 anchor、1 个 EOF 外、1 个无 exact mapping）；source digest 匹配但位置不可能，mapping fix 不清除。只能经维护者授权的新 formal Accepted Baseline 解决，禁止手改。
- **推荐**：采用 queue pre-claim hold 作为独立发生保护候选；采用已实现的 selected Sidekick P3 footer 并如实记录 Lead pill 限制；**不 shipped production sentinel**；Native Stop → Global Stop strict bridge 保持 **BLOCKED / NOT YET VERIFIED**，直到最小公开控制接缝与真实域级证据存在。

## 2. Evidence Identity

以下路径均为 gitignored 本机证据，仅以路径文本记录；不创建 clean checkout 中不存在的必需链接。

| 证据 | 身份 | 结果 / 边界 |
| :--- | :--- | :--- |
| Queue pre-claim hold | .work/m8-b3/r2-queue-probe/evidence/2026-12-06T15-06-33-544Z/ | run-report.json passed=true；checks.json 16/16；packed rc5 e192 |
| Native sentinel v9 | .work/m8-b3/r2-native-probe/evidence/lifecycle-51135/ | checks.json 33/33；packed rc5 e192；活动与 Native Stop 已验证，Global Stop 失败 oracle 保留 |
| Queue 关键文件 | 同 queue run | observations.json、checks.json、post-abort-marker.json、provider-capture.jsonl |
| Sentinel 关键文件 | 同 sentinel run | native-probe-summary.json、checks.json、native-probe-events.jsonl、capture.jsonl |
| 资源清理 | 两个 browser-run / run-report | Chromium VERIFIED_CLEAN；不替代最终统一候选清理 |
| Task continuation 实现 | source frozen | focused 42/42；typecheck/lint PASS；无 real SIGKILL；native claim 后下游拒绝可能消费输入；root verify:all PASS（107 files / 991 passed / 1 skipped）；coverage regression remediation 进行中 |

Queue run 的 post-abort marker 在 sequence 17 完成，此时 signalAborted=true；abort observation 在 sequence 15 已观察到 aborted。该 marker **不是** pre-cancel durability 证明。

## 3. Exact rc.5 Facts

### 3.1 Activity ownership

- InputBar 的 running 来自 SessionSnapshot.running，最终只反映 agent.status。
- Agent.runMaintenance() 从真正的 idle phase 同步 claim；任务执行期间 public status 保持 idle，waking input 留在 inbox，直到 task settle 才释放。
- 没有 agent/cancel-requested 事件。Native Stop 的可观察结果是 active signal 被 abort，随后才出现 turn/end 或 status 变化。
- 因 running 不覆盖 maintenance，reactive signal 或 turn-end listener 不能提供“取消前已 durable”的同步公开接缝。

精确源码（upstream tag dsh-v0.2.2-rc.5）：

- packages/client/ui-conversation/src/client/skeleton/InputBar.tsx:366–383,538–584：primaryStops、interruptible、native-owned Stop 与 primary Send。
- packages/core/agent-loop/src/agent.ts:189–221：cancel(cause, {keepInbox}) 与 runMaintenance。
- packages/core/agent/src/runtime-types.ts:205–232：public cancel / whenIdle / runMaintenance 合同。

### 3.2 Native cancellation payload and trust

- Native session.cancel payload 只有 {sessionId}。
- Host 侧调用形态为 agent.cancel({kind:'user'}, {keepInbox:true})。
- signal.reason 的 cause 是 abort 后读取的粗粒度意图；没有 authenticated principal、requestId 或 Fusion command identity。
- 内部调用者也使用 {kind:'user'}，因此不能把 cause 当作可信用户来源。
- keepInbox:true 保留 pending work，但不保证 Stop 已持久化，也不禁止后续 fallback/wake。

### 3.3 Public pre-step sentinel

- sentinel 通过 public pre-step 接缝进入真实 Agent 活动；不是模型请求，也不是用户消息。
- held 时 Lead/Sidekick Agent.status=running，Native Stop 可见；requestStarts=0、sentinelUserMessages=0。
- trusted Native Stop 产生 cause.kind='user'，child interrupt 后 idle / end。
- **失败 oracle**：Stop 后 Fusion fallback 插入 fusion-handoff，Lead 被自动唤醒，排队用户与 fallback 依次产生新请求。
- 因该失败 oracle，sentinel 只保留为 PoC；**no production sentinel shipped**。

### 3.4 Queue pre-claim hold

- public inbox/inserted 提供真实用户发生；runMaintenance 在 true idle phase 同步 claim，后续 waking input 留在 inbox。
- queue probe 在 Native Stop 后、B/C claim 前进入 hold：public status idle，nextTurn=[B,C]，providerRequestCount=1。
- release 后 claim、user message 与 provider marker 均为 A/B/C FIFO；B/C 的 inserted/claimed id 与 rpcId 完全一致，identity.no-canceled-splice-for-b-c=[]。
- 该证据支持独立发生保存与无自动越界，不证明 Native Stop 的域级 Global Stop 语义。

### 3.5 Statistics composition

- rc.5 的原生 activity / usage 是 conversation.composer.dock 的独立条目；组件未从包入口导出。
- 同 id 注册可以整体 shadow，但不能按 Session 退回被覆盖的原生组件；返回 null 不能取得 scoped same-cell fallback。
- selected Sidekick P3 footer 已使用真实 sessionStats / tokenUsage / contextPressure / contextBreakdown；三个 stats dialogs 已实现，focused changed-code 100%×4。
- 精确 DEC-B3-02 的 Lead native pill per-Session suppression 不可用；完整 per-request model history 仍为限制。不得把 focused coverage 写成整体 Changed-code Gate PASS。

## 4. Candidate Matrix

| 候选 | 真实结果 | 可支持 | 不可支持 | 处置 |
| :--- | :--- | :--- | :--- | :--- |
| C-01 reactive signal / turn-end cancellation | 已核实因果顺序 | 观察 abort 后结果 | pre-cancel durable、可信 principal、requestId | **REJECTED for control authority**；仅保留诊断 |
| C-02 direct Native Stop bridge | Native Stop 可点击并 abort | 当前原生 Turn / child 活动取消 | Fusion Global Stop、fallback 抑制、可信来源 | **BLOCKED**；不得宣称已桥接 |
| C-03 public pre-step sentinel | 33/33 activity-only | 真实 running、Native Stop 可见、零模型请求 | Global Stop；Stop 后 fallback 仍 wake | **VERIFIED FOR LIVE WAIT / NATIVE STOP ONLY**；no production sentinel shipped |
| C-04 queue pre-claim hold | 16/16 real packed probe | 独立发生保存、id/rpcId、FIFO、零自动越界 | Native Stop 域级权限与 durable-before-cancel | **REAL-VERIFIED (PoC)**；推荐作为发生保护候选 |
| C-05 selected Sidekick P3 footer | 已实现；focused 100%×4 | 真实 selected Sidekick stats/context footer | Lead native pill per-Session suppression | **IMPLEMENTED WITH LIMITATIONS**；保留限制 |
| C-06 combined queue hold + footer + strict bridge | 部分证据 | 发生保护与统计呈现 | 完整 Global Stop 与最终候选验收 | **RECOMMENDED DIRECTION**；strict bridge 仍 BLOCKED |

## 5. Blocker Records（每项十个字段）

### B-01 — Native Stop trusted origin / durable-before-cancel

1. **ID**：B-01。
2. **Status**：BLOCKED / NOT YET VERIFIED。

**Requested ten-field view**：exact source = InputBar.tsx:366–383,548–584、agent-loop/src/agent.ts:189–221、core/agent/src/runtime-types.ts:205–232；public interface = session.cancel({sessionId})、agent.cancel(cause,{keepInbox})、runMaintenance；attempted candidates = reactive signal、turn-end、post-abort marker、direct Native Stop bridge；failure oracle = FO-01/FO-02；unsatisfied contract = authenticated principal/requestId 与 pre-cancel durable admission；alternatives = public pre-step sentinel（仅活动）、queue hold（仅发生保存）；minimum architecture change = 同步公开 pre-cancel control envelope；safety = 不以 abort cause 授权、不补写 durable；effort = 3–5 工程日（不含上游发布）；recommendation = strict bridge 保持 BLOCKED，优先实现公开同步 admission hook。

3. **Requirement**：DEC-B3-07 的可信原生命令路径；Stop 必须在 native cancellation 前完成 Host durable withdrawal。
4. **Observed fact**：session.cancel 仅带 sessionId；signal.reason 是 abort 后粗粒度 cause；内部调用者也使用 user。
5. **Expected contract**：Host 在调用 native cancel 前验证并记录 authenticated principal、command/request identity、domain、generation 与 payload。
6. **Exact source**：InputBar.tsx:366–383,548–584；agent-loop/src/agent.ts:189–221；core/agent/src/runtime-types.ts:205–232。
7. **Evidence**：queue probe abort seq15 / marker seq17；sentinel pre-step-abort cause.kind=user；无 principal/requestId。
8. **Failure oracle**：post-abort marker 不能证明 pre-cancel durable；相同 user cause 无法区分用户 Stop 与内部取消。
9. **Safety impact**：不得以 UI 点击、abort cause 或 turn-end 作为 Global Stop 授权与持久化证明。
10. **Minimum public seam / next action**：增加同步、公开的 pre-cancel admission hook，接收 Host 已验证的 control envelope，并在 native abort 前返回 accepted/refused；不采用 reactive listener。

### B-02 — Native Stop does not prove Global Stop; fallback wakes Lead

1. **ID**：B-02。
2. **Status**：BLOCKED / NOT PROVEN。

**Requested ten-field view**：exact source = InputBar native Stop path、Agent.cancel keepInbox、Fusion runtime fallback；public interface = native Stop action、agent/inbox events、runMaintenance；attempted candidates = direct Native Stop bridge、pre-step sentinel、queue hold；failure oracle = FO-04（Stop 后 fallback wake，Turn 3/4/5，capture 3→6）；unsatisfied contract = 用户 Global Stop 后无自动 fallback/wake/claim；alternatives = 不 shipped sentinel；queue hold 仅保存发生；minimum architecture change = Session-scoped action/control seam + 同一 durable generation fence；safety = 旧代际不复活、unknown effect 不重放；effort = 3–6 工程日，依赖 B-01；recommendation = strict bridge 保持 BLOCKED，不宣称 Global Stop。

3. **Requirement**：DEC-B3-07 Lead Stop = Global Stop；DEC-B3-08 Stop 后不得自动续接。
4. **Observed fact**：sentinel Stop 后 child interrupt→idle/end，但 Fusion fallback 立即插入 fusion-handoff 并 wake Lead。
5. **Expected contract**：用户 Global Stop 撤回当前执行代际，抑制该域的自动 fallback/wake；独立排队发生保持但不自动 claim。
6. **Exact source**：InputBar native Stop path；Agent.cancel keepInbox；Fusion runtime fallback 在 abnormal-end 后发布 objective forced handoff。
7. **Evidence**：lifecycle-51135 events seq20–27；queued users Turn 3/4；fallback Turn 5；capture 3→6。
8. **Failure oracle**：33/33 activity checks 全通过，但 Stop 后仍发生三次新 provider request，证明 activity-only 不能升级为 Global Stop。
9. **Safety impact**：旧自动工作可在 Stop 后继续产生模型请求与副作用；严格 bridge 不得关闭。
10. **Minimum public seam / next action**：公开 Session-scoped action/control seam 必须携带可信 Global Stop 意图，并使 native InputBar 与 Fusion fallback 共同遵守同一 durable generation fence；真实域级矩阵通过前保持 BLOCKED。

### B-03 — Exact Lead native pill suppression unavailable

1. **ID**：B-03。
2. **Status**：BLOCKED for exact DEC-B3-02 Lead layout；selected Sidekick footer IMPLEMENTED WITH LIMITATIONS。

**Requested ten-field view**：exact source = ui-chat/src/client/apply.ts:357–365、ui-conversation InputBar footer、ui-slots list priority；public interface = conversation.composer.dock list/same-id shadow；attempted candidates = scoped same-id entry、return null、selected Sidekick P3 footer；failure oracle = FO-06；unsatisfied contract = 仅 Fusion Lead 隐藏 native pills 且普通 Session 原生 fallback；alternatives = 接受 selected Sidekick footer 限制；minimum architecture change = 可选 Session-scoped dock filter/footer composition；safety = 禁止 CSS 隐藏、全局 shadow 与伪造 stats；effort = 2–4 工程日（可选）；recommendation = 保留 P3 footer 与限制，不宣称精确 DEC-B3-02 符合。

3. **Requirement**：DEC-B3-02 的 Lead footer 不重复原生 Activity/Usage。
4. **Observed fact**：native activity/usage 是独立 dock entries；same-id shadow 会作用于所有 Session，不能按 Session 退回原生项。
5. **Expected contract**：仅已初始化 Fusion Lead 隐藏或重排 native Lead pills；普通 Session/Subagent/Team 保持原生行为。
6. **Exact source**：ui-chat/src/client/apply.ts:357–365；ui-conversation InputBar footer；ui-slots list priority semantics。
7. **Evidence**：R3 synthetic same-id probe；selected Sidekick P3 footer 已实现；root 确认精确 Lead suppression 不可用。
8. **Failure oracle**：返回 null 的 scoped entry 不能恢复 native same-cell fallback；全局 shadow 会污染普通 Session。
9. **Safety impact**：不得用 CSS 隐藏、全局遮蔽或伪造 native stats 冒充精确信息架构。
10. **Minimum public seam / next action**：可选 public Session-scoped dock filter / native footer composition；在它存在前接受 selected Sidekick P3 footer 的实际限制，不宣称 DEC-B3-02 完全符合。

### B-04 — Historical Accepted Baseline object positions are unverifiable

1. **Exact source**：Accepted Baseline run caa03602-b465-453f-a352-ac8f347dba6a、source revision 21d0272fd6a2beeba0c150e9f38083a86e1f9590、SHA-256 38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459；object audit 位于 .work/m8-b3/r2-historical/historical-objects-audit.json 与 .work/m8-b3/r2-historical/historical-objects-audit.md。
2. **Public interface**：coverage historical-object mapping / Accepted Baseline consumer；不新增 Public API。
3. **Attempted candidates**：按 source digest 核对、逐对象 anchor/excerpt 检查、corrected mapping 对照、current exact object 查找。
4. **Failure oracle**：16 个对象保持 UNVERIFIED：14 个 baseline position 不可执行、1 个位置在 EOF 之外、1 个无 exact object mapping；source digest 匹配但位置不可能。
5. **Unsatisfied contract**：Historical Regression 所依赖的 Accepted Baseline 对象身份与可执行位置必须可证明；mapping fix 不清除这 16 项。
6. **Alternatives**：保留 accepted baseline 原样并报告 unverified；禁止手改 object、删除对象、改 scope 或削弱 Bootstrap Exception。
7. **Minimum architecture change**：无代码架构变更；需要维护者授权的一次新的 formal Accepted Baseline，必须来自 reviewed sealed run 与真实匹配 manifest。
8. **Safety**：不改 scripts/coverage/baseline.accepted.json、candidate、bootstrap-exception-gaps；不把旧报告挂到新 source identity；不把 unverified 写成 zero-regression。
9. **Effort**：一次完整 formal sealed run、对象审计与维护者 review；不是局部映射修补。
10. **Recommendation**：**OPEN / BLOCKED for historical 0/0/0**；16 unverified 继续保留，最小动作是维护者授权的新 formal Accepted Baseline，而非手改。

## 6. Failure Oracles（必须保留）

| Oracle | 输入 / 操作 | 期望 | 实际 | 结论 |
| :--- | :--- | :--- | :--- | :--- |
| FO-01 post-abort durability | Native Stop 后观察 signal/marker | Stop durable 先于 abort | marker seq17，signal 已 aborted | **FAIL for pre-cancel durability** |
| FO-02 trusted origin | 读取 cancel cause | 可区分可信用户与内部取消 | 仅 user；内部调用者相同 | **FAIL for trusted origin** |
| FO-03 sentinel activity | pre-step hold + trusted Native Stop | running 可见、零请求、可取消 | 33/33；child idle/end | **PASS for activity-only** |
| FO-04 sentinel Global Stop | FO-03 后观察 fallback/queue | 无自动 wake/claim/request | fallback 插入；Turn 3/4/5；capture 3→6 | **FAIL for Global Stop** |
| FO-05 queue hold | B/C inserted 后 idle hold | id/rpcId 保留、零请求、FIFO | 16/16；A/B/C；无 splice | **PASS (PoC)** |
| FO-06 Lead pill suppression | scoped same-id dock entry | 仅 Fusion Lead 隐藏，普通 Session 原生 | 无法按 Session fallback | **FAIL / BLOCKED** |
| FO-07 maintenance activity | runMaintenance 期间观察 running | 不伪造真实 Agent Turn | public status idle | **CONFIRMED limitation** |

FO-03 的 PASS 只覆盖 live wait/native Stop；FO-04 是同一次真实运行中的失败 oracle，不能被 FO-03 覆盖。

## 7. Minimum Public Seam Recommendation

上游修改**不是默认开发前置条件**。当前 rc.5 上优先使用公开 inbox/inserted、runMaintenance、pre-step 与 dock 接缝完成已有能力；只有 strict Global Stop 与精确 Lead pill 布局需要新增公开 seam。

最小控制接缝应同时满足：

1. **Session-scoped action presentation**：位于 native-owned Stop 之后、primary Submit 之前；默认原生呈现，仅已初始化 Fusion Lead 选择扩展。
2. **Native ownership retained**：InputBar 继续拥有 Editor、Draft、Attachment、SubmitMachine、primary Submit/cancel、键盘与 shortcut state；扩展只呈现动作并调用公开回调。
3. **Trusted control envelope**：Host 验证后的 principal、commandId/requestId、Session/domain、expected generation、action 与 payload；Client id 不作授权。
4. **Synchronous pre-cancel admission**：在 native abort 前同步完成 durable generation withdrawal，并返回 accepted/refused/unknown；不得由 abort listener 补写。
5. **Unified stop fence**：native Stop、Fusion fallback、auto resume、wake driver 与 queue release 读取同一 durable generation fence；用户 Stop 禁止自动 fallback/wake。
6. **Occurrence-preserving hold**：公开 hold/release 适配器使用真实 inbox occurrence；不得合并、删除、重排或静默 claim。
7. **Optional dock filter**：若追求精确 DEC-B3-02，提供 Session-scoped native dock filter/footer composition；不得全局 shadow。

## 8. Safety and Idempotence Constraints

- Host / SQLite 仍是唯一业务权威；Client、native UI、sentinel 与 probe 均不获得业务授权。
- Stop 必须在 native cancellation 前 durable；旧 generation 永久撤回，不因新输入自动复活。
- sentinel 不是用户发生，不得进入模型上下文、用户历史或生产路径；本包不授权 shipped sentinel。
- queue hold 只保存发生，不选择 Continue A / New B；Lead model 选择，Host 验证并记录新代际。
- 所有 sent/uncertain effect、approval、handoff 与 activation 保持原有幂等、unknown-effect 与恢复不重放合同。
- 普通 Session、Subagent、Agent Team、第三方 contribution 与卸载恢复不得被全局遮蔽。
- PoC、focused coverage、文档检查与阶段截图均不等于最终候选 PASS。

## 9. Rough Effort

| 工作项 | 粗略工作量 | 前提 |
| :--- | --- | :--- |
| Queue hold 生产适配与发生身份对账 | 2–4 工程日 | 使用现有 public inbox/runMaintenance；需 crash/reentry 矩阵 |
| Selected Sidekick footer / dialogs 收口 | 1–3 工程日 | 实现已存在；完整 model history 与视觉验收另计 |
| Trusted control envelope + pre-cancel admission | 3–5 工程日 | 需 Host/native 公共接缝；不含上游发布 |
| Native Stop → Global Stop fence/fallback 抑制 | 3–6 工程日 | 依赖上一项；需真实双角色域级矩阵 |
| Session-scoped dock filter（可选） | 2–4 工程日 | 若接受 footer 限制则不做；否则需公开 seam |
| 统一 packed Host/Chromium、Coverage、视觉 | 3–6 工程日 | 同一最终候选；不含维护者等待时间 |

以上为工程估算，不是排期或验收承诺。

## 10. Recommendation and Open Verdicts

1. **采用 C-04 queue pre-claim hold 作为推荐候选**：真实 16/16 支持独立发生保存、id/rpcId、FIFO 与零自动越界；生产化仍需 crash/reentry、stop fence 与统一候选证据。
2. **采用 C-05 selected Sidekick P3 footer**：真实字段与 focused coverage 已确认；精确 Lead native pill suppression 保持 BLOCKED，完整 per-request model history 限制保留。
3. **不 shipped C-03 production sentinel**：33/33 只证明 live wait/native Stop；FO-04 已证明 Stop 后 fallback 自动 wake，不能作为 Global Stop。
4. **Native Stop → Global Stop strict bridge = BLOCKED / NOT YET VERIFIED**：可信 origin、pre-cancel durable、fallback 抑制与域级收敛均未满足。
5. **Task continuation = SOURCE FROZEN / FOCUSED 42/42 / FINAL ACCEPTANCE OPEN**：typecheck 与 lint 通过；无 real SIGKILL。rc.5 没有 atomic claim veto，downstream agent/pre-step rejection 可能消费已被 native claim 的输入，因此完整 R2E-19 / R2E-20 不 PASS。root verify:all 正在运行，最终结果未返回。
6. **Historical Regression = OPEN**：既有历史诊断为 0 regressions / 16 unverified / 0 anomalies；最终 0/0/0 仍需 root formal 证据。
7. **Final candidate = NOT PASS**：本包不是统一最终 packed Host/Chromium、Coverage 或视觉验收；Final M8-B UI Acceptance 仍 BLOCKED，G8-03 NOT PASSED。

# M8-B1-B/C/D/E — Native Fusion Integration & Lifecycle Completion

> 状态：**COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**（2026-12-05；已正式阶段性签收并归档）。B1-B/C/D/E 实施、F1 生命周期整改、FR 最终验证与 CRG Historical Regression 整改均已完成；正式工程门禁见 `91427446-4e0e-40a4-a92d-dd0259a6fdb7`。Native Control Placement = **DEFERRED / NOT CONFORMANT**（M8B1-D-F01，M8-B3 强制整改），Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED**。验收报告：[m8-b1-b-e-verification-report.md](../../reference/m8-b1-b-e-verification-report.md)、[m8-b1-fr-final-closure-report.md](../../reference/m8-b1-fr-final-closure-report.md)。

## Goal

在正式基线 `3e45f6385a08173b3adbbd17ec9731be6c3946c0` 之上，以一次授权、串行推进的方式完成 M8-B1 剩余工作包：

- **B1-B**：Routing Lifecycle & Execution Evidence —— 在真实双 Agent 生命周期中验证 ADR-0037 / Mapping A 与 B1-A-Closeout 的路由、配置、历史证据、恢复与隔离合同。
- **B1-C**：Native Model Selector Slot Composition —— 在原生 `conversation.input.model.options` 中追加 Sidekick Model / Effort / Reset，移除旧独立 Fusion Model Menu，保留原生 Composer/Selector 与第三方贡献。
- **B1-D**：Native Collaboration Controls —— 以原生图标/组件呈现 Pause / Resume / Global Stop，验证 Native Send 与 Steering 合同，关闭或正式分类 M8A-V10-F1。

## Final Verification Closure — FR-B1～FR-B4（2026-12-05 维护者授权增量）

维护者审查结论：M8-B1 Implementation = **SUBSTANTIALLY COMPLETED**；Verification = **PENDING FINAL CLOSURE**；Commit Readiness = **READY WITH CONDITIONS**；Maintainer Acceptance = **PENDING**；M8-B2 Authorization = **NOT AUTHORIZED**。本增量仅做有限最终验证与必要缺陷修复，不重开架构调查、不扩大生产实现范围、保持 ADR-0037 / Mapping A。

### FR-B1 — Formal Coverage & Engineering Gate

- 目标：在合法非嵌套环境执行 Full test suite、完整 sealed coverage run、Test Execution Gate、Suite Completeness、Evidence Integrity、Formal Baseline Eligibility、Incremental Changed-code（base `3e45f638…`）、Cumulative B1 Changed-code（base `01ebeae7…`）、Historical Regression、完整 `verify:all`。
- 约束：不跳过 2 个失败测试、不降测试范围、不新增 Coverage Ignore、不使用 M8-A Bootstrap Exception、不改资源所有权测试适配受限环境、不把诊断 Coverage 描述为正式通过、不拼接身份不一致 sealed run；不可得时提交精确命令 + 候选身份 + 复验步骤，不虚构外部验证。
- 记录：本会话已尝试 `danger-full-access` 升级探测 `/bin/ps`，批准不可用（120 s 超时），无法在本会话取得非嵌套环境；交付可复制执行包与复验步骤。

### FR-B2 — Interrupted Initialization & Recovery（真实 SIGKILL）

- 复用 B1-A-Closeout 的 durable initialization 与故障注入装置，但终止方式必须是**真实 SIGKILL**（独立 OS 进程），普通 restart / in-process exception / JSONL image / SQLite rollback 不得冒充。
- 至少覆盖：① intent 后、native select 前；② native select 后、completion transaction 前；③ completion transaction 原子性（fault-injection 证据须单独标注非 SIGKILL）；④ completion 后 rebind 不重复初始化；⑤ 恢复前 deployment defaults 变化；⑥ 恢复前 native selection 变化；⑦ 已有历史请求与 Sidekick Freeze 保持。
- CR-01～06 逐项真实证据分类；若原生 Session 无 durable content 无法 resume，验证保守隔离与业务执行拒绝，不伪造恢复成功。
- 同时核实既有 Activation/Batch/Continuation/Handoff/Recovery/多 Lead/并发/实际请求路由证据是否充分，缺失核心 Oracle 补齐，不以测试数量代替矩阵。

### FR-B3 — Native Control Placement & Steering

- 保持原生 Composer 与现有公开 Slot 实现，不因视觉位置重新 Fork；提供实际运行截图、原生接缝限制说明。
- 证明 Pause/Resume 与 Global Stop 可操作、Global Stop 与 Native Send 独立可达、Lead/Sidekick 执行期间合法 Steering 正常、Native Editor/Draft/Attachment/Keyboard/SubmitMachine 保持；核实 M8A-V10-F1 的 trusted click 与 runtime convergence 完整证据。
- 仅严格相邻布局偏差可提交维护者裁决；功能不可达/执行资格错误/Steering 失败不得归类为纯视觉偏差；不得修改 UI-C04 或宣布布局偏差已批准。

### FR-B4 — Native UI & Compatibility Closure

- 补齐未运行的真实交互矩阵：原生 `/model` popup（搜索/选择/取消/Escape/键盘/实际请求）、深浅主题、中英文、正常/窄窗口、Sidekick Model/Effort/Reset、Agent Team 真实启用/停用/确认及相关 TeamBoard、普通 Session 安装前后非干扰、插件卸载恢复、Native Send/Steering 未完成核心场景；区分第三方 Slot 渲染兼容与实际功能兼容。
- F1 有限安全回归：默认非 Fusion + Hero 选 Fusion；默认 Fusion + Hero 选普通 Mode；首发送后 Mode 锁定；Sidekick 与原生 addressed subagent 身份；历史 Session 恢复；普通 Session 不产生 Fusion domain；确认 `effective-preset.ts` 未引入角色识别/执行授权回归。

### 最终退出与边界

- 逐项复核 B1BCE-01～40，verdict 只能取 PASS / PASS WITH EXPLICITLY ACCEPTED LIMITATION / BLOCKED / NOT RUN / NOT APPLICABLE（须真实依据）；未经维护者批准的核心缺口不得标为 PASS WITH RECORDED LIMITATIONS。
- 若仅补测试证据且生产候选身份未变，可复用既有 packed artifact 与真实 Host 证据；若改产品源码/测试/工程配置，必须重新核实候选身份并重跑受影响门禁。
- 保留原始失败记录、外部正式 Coverage 工件、故障注入与真实 restart 证据、实际 Provider Request、Global Default 写入时间线、最终 packed artifact SHA-256、截图编目、CleanupOutcome；零真实付费请求。
- 完成技术硬门禁后停止，等待维护者最终布局裁决与签收；不自行归档 active plan；不 commit/push/tag/Release/publish；不进入 M8-B2/B3。


### 2026-12-05 — Final Verification Closure（FR-B1～FR-B4）执行记录

- **FR-B1 = BLOCKED BY ENVIRONMENT**：本会话嵌套沙箱拒绝 `/bin/ps`（T04c/T14/S32 真实失败，855/859 passed），`danger-full-access` 升级 120 s 未获批准。已交付非嵌套执行包 `.work/m8-b1-bce/fr-B1/{HANDOFF.md,FORMAL_VERIFY.sh,attempt-log.md}`（候选七指纹、预期判定、全部命令）。未宣称 formal PASS。
- **FR-B2 = PASS**：真实跨进程 SIGKILL 装置（`.work/m8-b1-bce/kill/`）7/7 windows（6 REAL_SIGKILL + 1 FAULT_INJECTION reused），权威 run `evidence/m8-b1-bce/kill/2026-12-05T09-14-35-857Z/run.json`；CR-01/02/03(b)/04/05/06/07 均通过，CR-03(a) 明确标注非 SIGKILL；resume 全部使用 changed deployment defaults；清理无残留（ps 被拒时如实标 UNVERIFIABLE）。
- **（历史记录，已被 DEC-B1-01 取代）FR-B3 = PASS WITH EXPLICITLY ACCEPTED LIMITATION**：真实 DOM rect 证明 Global Stop 在 Native Send 左侧且不重叠（gap 185 px），中间为原生 Model/Effort seat；Pause/Resume/Stop trusted click、Send 独立可达、Editor/Draft/Keyboard 保持；M6 pause 43/43、steer 38/38、stop-active 40/40。布局偏差已提交维护者裁决，未改 UI-C04。
- **（历史记录，见下节 F1-Closure 执行记录）FR-B4 = PASS WITH EXPLICITLY ACCEPTED LIMITATION，但 F1 = FAIL / BLOCKED BY ARCHITECTURE**：/model popup（搜索/Escape/键盘/真实请求 mock-sidekick/恢复）、主题（设置 UI 深浅）、Locale、Agent Team 启停确认、历史恢复、卸载恢复、窄窗均真实执行；**F1 两个方向均未修复**：默认非 Fusion + Hero 选 Fusion 首轮无 authority（session header standard、无 selection 事件、SQLite 空、/fusion refused），默认 Fusion + Hero 选普通 Mode 残留 Fusion domain。根因 = Host 在 `agent/created` 绑定，早于 Hero 的 durable preset 选择；`effective-preset.ts` 无法独立修复。已提交方案 A/B/C 供维护者裁决，本轮不实施、不改 UI-C04。
- **结论**：M8-B1 技术硬门禁未全部通过（FR-B1 环境阻塞 + F1 架构阻塞）；Commit Readiness = READY WITH CONDITIONS；M8-B2 = NOT AUTHORIZED。报告：[m8-b1-fr-final-closure-report.md](../../reference/m8-b1-fr-final-closure-report.md)。


### F1-Closure（维护者授权增量，2026-12-05）

维护者授权：仅 F1 生命周期缺陷定向调查与修复、受影响的初始化/恢复/执行资格回归、剩余有限 UI 验收、最终候选与正式工程门禁准备；不回退现有工作、不重开架构调查、不 commit/push/release/publish、不进入 M8-B2/B3。**修复前状态（历史记录）：F1-A/F1-B = FAIL（原始证据已保留）；FR-B2 = PASS；FR-B1 = BLOCKED BY ENVIRONMENT；Commit Readiness = NOT READY。** F1-Closure 结果见本节末执行记录。

**F1-01 生命周期与权威边界**：精确定位 Hero Mode Selection → Native Agent Creation → Session Header → Agent Preset Selection RPC → `agent-preset/selected` 持久化 → Binding → 首次发送 → Native Model Selection → Request configuration resolution → `agent/pre-step` → Native request preparation → 首次业务请求 → Mode 锁定 → rebind/restart 的真实顺序与可信身份来源；回答：Hero 选择的真实状态来源、是否成功持久化、Host 在首个业务请求前何时获得可信有效 preset、`agent/pre-step` 是否晚于模型配置解析、发送前 Sidekick 配置能否继续合法工作。不得仅凭"创建过早"推导就假设延迟绑定可解决。

**F1-02 最小合法绑定方案**：优先验证延迟/事件驱动的持久化绑定（A 推迟到可信生命周期接缝；B 合法 preset 选择事件幂等绑定；C 发送前临时配置与最终 durable initialization 分离）。约束：不改上游、不 Monkey Patch、不 Fork Composer、不依赖不可信 Client Payload 授予执行资格、不建第二套 Lead 权威、不删除持久化历史掩盖错误 domain、不强制部署默认 Fusion、不取消 Hero Mode 合同；不得未经验证直接把全部初始化移到 `agent/pre-step`；保持用户选择优先、发送后 Mode 锁定、Sidekick 配置独立、GD-B。

**F1-03 Test-first 双向真实回归**：packed Host + Chromium 矩阵（部署默认 Standard/Fusion/PTC × Hero 最终选择 Fusion/Standard/PTC/Minimal），并验证 Hero 多次切换、发送前离开 Hero、发送前原生 Lead 模型选择、发送前 Sidekick 配置、用户选择优先、首次 Lead/Sidekick 请求路由、发送后 Mode 锁定、Sidekick 与 addressed subagent 身份隔离、多 Lead、历史恢复、restart、普通 Session 零 Fusion 持久化副作用、无重复 intent/completion/Activation、GD-B 零写入；必须查 Native Session Log、SQLite、Host binding、实际请求、Projection，不得只看 DOM。

**F1-04 Durable Initialization 回归**：保持 intent/completed、原生 Lead 唯一权威、Sidekick 冻结、历史 evidence、pending/malformed fail-closed、不重复初始化、不覆盖用户选择；把 CR-01～06 窗口重映射到修复后生命周期，重跑受影响 Oracle（intent→native select 间、native select→completion 间、completion 原子性、恢复幂等、changed defaults、Sidekick freeze 不被覆盖）；可复用证据必须证明实现路径与 Oracle 未受影响，不得直接沿用修复前结论。

**剩余 UI 验收**：English→中文切回、Agent Team TeamBoard 真实功能、普通 Session 非干扰、Fusion 模型菜单/控制按钮、Native Send/Steering 回归；保持当前 Global Stop 合法 Slot 布局；严格相邻偏差仍待裁决。

**最终门禁**：先完成全部生产源码与测试整改，再更新 `.work/m8-b1-bce/fr-B1/HANDOFF.md` 与 `FORMAL_VERIFY.sh` 使其匹配最终候选七指纹/artifact SHA-256；旧 artifact `7525477d…` 与 sealed run `7f03a629…` 仅作历史证据。正式四门、Incremental/Cumulative 100%、Historical Regression、完整工程门禁须由维护者在非嵌套环境执行（若本机仍受限则交付匹配候选的验证包）。

**退出报告**：F1-A/F1-B 实际结果、最终合法初始化接缝、首次请求路由 Oracle、Hero 发送前配置 Oracle、普通 Session 非干扰 Oracle、Durable Initialization 回归、FR-B2 受影响证据复验、剩余 UI 验收、FR-B1 状态、最终候选身份、实际 Commit Readiness。保持 ADR-0037、DSH rc.5、Schema v12、Wire v2、Handoff v1、v0.0.0。若不存在合法接缝满足现行合同，提交最小维护者决策包，不擅自改产品需求；完成后停止。


### 2026-12-05 — F1-Closure 执行记录（实现 + 验证）

**F1-01 源码时序（已证明，非猜测）**
- Hero 选择由客户端调用原生 `agentPresets.select`；原生 registry 先 recompose 组合、后 append durable `agent-preset/selected`（上游源码顺序）。真实 probe 在**首次发送前**的 Session JSONL 中已解码到该 selection；`header.agentPreset` 仍为部署默认（不可变创建事实）。
- blank Hero Session 的 native Agent 在用户选择之前已创建，因此 `agent/created` 必然早于最终选择，不能作为最终 preset 的绑定时机。
- `agent/pre-step` 位于 `model.current()`、`tools.resolve`、`systemPrompt.assemble` 之后；`agent/request` 明确拒绝在 step preparation 后改变路由，因此 pre-step 不能修正首个请求路由。
- Session append 在发布栈内禁止重入；任何 `session/event` 监听器内都不能同步 append 初始化记录。
- 唯一同时满足"最终 preset 已 durable + 首个请求 modelSelection 尚未读取 + 允许同步 append"的公开接缝是 `agent/inbox/claimed`（preStep 读取 modelSelection 之前同步 emit，且不在 append 发布栈内）；已用 native probe 证明在该 seam 同步 `agent.model.select` 会改变**首个真实请求**的 model。

**F1-02 采纳的最小合法方案**
- 删除 blank root Fusion Lead 在 `agent/created` 的创建时初始化路径；首个 `agent/inbox/claimed` 同步执行两阶段 durable initialization（`route.initialization-intent` → native `agent.model.select` → `route.initialization-completed`）、安装 fail-closed guard、记录 turn 所有权并发布 projection。
- pending intent 必须复用完成，禁止重写；`agent/created` 只处理 resume 且已有 pending input/intent 的 Session。
- 部署默认的 native 归一化（adapter 默认 effort 等）在 service 启动时预热为缓存；首个 claim 的同步路径使用缓存，缺失/配置变化时退回 configured route 并异步刷新，避免在同步 seam 内 await。
- 拒绝 pre-step 绑定（晚于路由冻结）与 preset-selection 事件绑定（append 重入；Hero 多次切换会留下无法合法撤销的 stale domain）。未修改上游、未 Monkey Patch、未 Fork Composer、未依赖 client payload 授予执行资格、未建立第二 Lead 权威、未删除持久化历史、未强制所有 Session 使用 Fusion 默认、未取消 Hero mode 合同；GD-B 保持零写入。

**F1-03 真实 packed Host + Chromium 双向矩阵**
- 最终 fusion-default run（`2026-12-05T11-31-31-766Z`）与 standard-default run（`2026-12-05T11-18-03-502Z`）均为真实 packed Host + Chromium + scripted provider（0 真实付费请求）。
- F1-A：部署默认 Standard + Hero 选 Fusion → 首轮真实请求完成（不再 "已停止"），SQLite 在**首次发送时**产生恰好一个 domain 的 intent/completed，header 保持 standard，selection 为 fusion；F1-B：部署默认 Fusion + Hero 选普通 Mode → 首轮完成后无任何 Fusion domain/selection/controls，system prompt 为标准组合。
- 同矩阵覆盖首次请求路由、发送后 mode lock、Sidekick rows、原生 /model popup、主题、Agent Team 启停确认、restart、remove、窄窗、ordinary 零 Fusion 副作用。
- 已知限制（如实记录）：TeamBoard 真实看板在 scripted provider 组合下未 materialise durable team task，标 **NOT RUN**（不伪造）；standard-default run 的 `disable-confirmation`/`switch-to-english` 两项断言在装置修复前执行失败，其产品行为已由同一装置的 fusion-default final run PASS + 截图证实（见报告 §11）。

**F1-04 Durable Initialization / SIGKILL 回归**
- kill-lab 适配为"首个 claimed 输入触发初始化"后重跑：新权威 run `evidence/m8-b1-bce/kill/2026-12-05T10-54-03-025Z/run.json` = **7/7 PASS**（6 REAL_SIGKILL + 1 FAULT_INJECTION reused）；CR-01～07 窗口全部重映射并通过，resume 使用 changed deployment defaults，清理全部 killed pid 已死/无残留。
- 新增 native oracles：`tests/native/m8-b1-f1-lifecycle.spec.ts`（A/B/首请求路由/预置 native selection）、`m8-b1-f1-claimed-guards.spec.ts`（pending intent、malformed、coalesce、validation、storage-unavailable）、`m8-b1-f1-async-creation-guards.spec.ts`（resume/pending input 的 async 创建路径错误分支）；B1-A-Closeout / lead-authority / m3-chain / m7 suites 按新生命周期重映射并通过。

**产物与门禁**
- 最终候选七指纹与 packed artifact SHA-256、Changed-code 诊断与 formal gate 结果：见 FR 报告 §11；旧的 `7525477d…` artifact 与 sealed run `7f03a629…` 仅作历史证据。
- FR-B1 仍 **BLOCKED BY ENVIRONMENT**（本机嵌套沙箱拒绝 `/bin/ps`，T14/S32 环境失败；`danger-full-access` 批准不可得）；已交付匹配最终候选的非嵌套执行包。

**结论**：F1-A = PASS；F1-B = PASS；首次请求路由 Oracle = PASS（native + 真实 packed request）；Hero 发送前配置 Oracle = 见报告 §11（deployment defaults 在首个 claim 边界生效；发送前不存在 domain 因而无 /fusion Sidekick 写入路径）；ordinary Session 非干扰 = PASS；Durable Initialization 回归 = PASS；FR-B2 = PASS（修复后重跑）；剩余 UI 验收 = 见报告 §11；Commit Readiness = **READY WITH CONDITIONS**（产品候选已变更并通过受影响验证；正式覆盖门禁仍受环境阻塞）；M8-B2 = NOT AUTHORIZED。


### 2026-12-05 — DEC-B1-01 / M8B1-D-F01（Native Control Placement 延期整改）

维护者 Decision **DEC-B1-01**：**不接受** Global Stop 与 Native Send 非严格相邻作为最终产品设计；当前实现仅作为 M8-B1 阶段性生产候选保留，本次授权的是**整改时点延期**，不是产品合同修改或永久豁免，也不得归类为 Unavoidable Upstream Limitation。

- 正式目标布局：`[Pause / Resume] [Global Stop] [Native Send]`；Pause/Resume 与 Stop 紧凑组合、Stop 与 Native Send 严格相邻、Stop/Send 独立可达；保持 Native Send/Steering、原生 Composer/Editor/Draft/Attachment/SubmitMachine 与权限选择器。
- 独立 Finding：**M8B1-D-F01**（[m8b1-d-f01-native-control-placement.md](../../reference/m8b1-d-f01-native-control-placement.md)），状态 **DEFERRED / NOT CONFORMANT**；必须在 **M8-B3** 关闭，不得标记 CLOSED / ACCEPTED VISUAL DIFFERENCE / Unavoidable Upstream Limitation。
- Finding 记录：真实截图、DOM rect（Pause 941/933/36/28、Stop 981/933/36/28、Send 1202/928/34/34）、Stop→Send 185 px、原生 Model/Effort seat 位置；当前已通过的 Pause/Resume/Stop/Send/Steering 功能证据（M6 43/43、38/38、40/40）；UI-C04、UI-04、UI-05、UI-24 原有布局要求不降低、不修改。
- M8-B3 强制工作包：审查精确 DSH 0.2.2-rc.5 原生 Subagent 控制实现（组件、Slot、Factory、控制权威、布局组合）；优先通过合法原生接缝完成整改；禁止 Composer Fork 恢复、上游修改、Monkey Patch、DOM/CSS 绕过；整改后重新执行真实 Chromium/运行状态/可信用户操作/视觉验证并交维护者 G8-03 签收。
- 未关闭前：Native Control Placement = **DEFERRED / NOT CONFORMANT**；Final M8-B UI Acceptance = **BLOCKED**；G8-03 = **NOT PASSED**。该 Finding 不阻塞 M8-B1 提交与 M8-B2 实施；M8-B1 可在其余全部正式硬门禁通过后，以带明确延期整改义务的阶段性状态完成签收。


### 2026-12-05 — DEC-B1-02 / DEC-B1-03 / 有限最终核查（维护者最终验收轮）

维护者 2026-12-05《M8-B1 — Final Maintainer Acceptance & Conditional Commit》：原则接受 B1-B/C/D/E、FR 最终验证与 F1-Closure 生产实现；DEC-B1-01～03 已正式作出（记录：[m8-b1-final-acceptance-decisions.md](../../reference/m8-b1-final-acceptance-decisions.md)）。**正式 COMPLETED / ACCEPTED 记录尚未写入**——必须先取得合法非嵌套环境的 FR-B1 四门 PASS、Incremental/Cumulative 100%、Historical Regression PASS 与完整工程门禁 PASS。

- **DEC-B1-02（Blank Hero Configuration Boundary）**：接受首个合法 `agent/inbox/claimed` 作为 Fusion durable initialization 边界；blank Hero 允许 Native Mode / Native Lead Model·Effort 配置，不提前建立 Fusion Domain、不建立临时 Sidekick Session 配置权威；Sidekick 首次配置按 Deployment Default / Native Lead inheritance 在合法初始化后完成；当前 Session 的 Sidekick Model/Effort/Reset 在初始化完成后开放。此前"发送前 Sidekick 配置"要求按此重新解释，不再标为无依据 NOT APPLICABLE。
- **DEC-B1-03（Agent Team Remaining Evidence）**：接受 Agent Team 菜单贡献、启用、停用确认、取消与普通 Session 兼容证据；**TeamBoard 仍为 NOT RUN**，纳入 **M8-B3 真实第三方工作台兼容回归**（真实 Host + Chromium、真实团队任务/看板路径），不宣称通过、不取消义务。
- **有限最终核查（已完成）**：F1-A/F1-B 双向矩阵（最终两 run）；`agent/inbox/claimed` 先于首次 request configuration resolution（源码 + native oracle）；普通 Session 零 Fusion domain；Hero 用户选择优先；durable init 幂等；F1 修复后 SIGKILL 7/7；Native Send/Steering（M6 43/43、38/38、40/40）；M8A-V10-F1 真实关闭（trusted click + 下一真实请求 + M6 收敛）；最终 artifact `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116 members，不使用旧 `7525477d…`）。
- **启动预热缓存实际行为（已核实，记录为限制）**：live volatile deployment default 的 provider/model 在 claimed 边界立即生效；配置变化后**第一个**新 Session 使用 raw configured route（effort 可能为 null，由 adapter 默认在请求时生效），异步刷新后**后续**新 Session 使用归一化缓存；**纯 native catalog 默认 effort 变化（配置不变）不会自动被新 Session 感知**，需服务重启/配置变化后的缓存刷新。当前不扩大实现范围。
- **Lockfile Identity**：旧基线 fingerprint `162afdf1…`（base `3e45f638…`）→ 当前 `2724a91c…`；唯一变化为 `packages/client` devDependencies 增加 type-only `@deepseek-ai/dsh-client-ui-model-selection@0.2.2-rc.5`（`import type {}` 使用，不进运行时 bundle），lockfile +3 行 importer；DSH 精确 `0.2.2-rc.5`、peer 合同、Accepted Baseline / Scope Manifest 均未变；无未授权或无关依赖变化。
- **FR-B1 正式外部验证 = BLOCKED**：当前仍为嵌套 DSH Host sandbox，`/bin/ps` 被拒绝，无法执行合法非嵌套正式验证；按维护者 §4 指示，**停止签收与提交**，等待维护者提供实际外部验证结果。现有 sealed run `e51b3fe5-c6a0-4c4b-93b0-258710fb3b2d` 仅诊断，不作为正式通过证据；未修改/跳过/放宽 T04c/T14/S32，未修改 Accepted Baseline / 历史 Candidate / Bootstrap Exception / Scope Manifest。
- **Commit / Push = NOT PERFORMED**；不进入 M8-B2/B3；未 tag / Release / npm publish；M8-B2 Authorization = NOT AUTHORIZED。


### 2026-12-05 — FR-B1 正式外部验证结果（FAIL：Historical Regression）

维护者在合法非嵌套环境执行 FR-B1 正式外部验证（证据：`evidence/m8-b1-bce/fr-formal/2026-12-05T12-05-12Z/`）。**总体判定 = FAIL，唯一阻断项 = Historical Regression。**

- 环境：Darwin 24.6.0 arm64，node v24.18.0 / pnpm 11.25.0 / npm 11.16.0；`ps` 成功、非嵌套；HEAD `3e45f638…`，工作树 44 项，前后 `git status` 摘要一致；七指纹全部精确匹配。
- 正式 sealed run：`298657a4-1ea8-41d7-a011-dfe8d0c9b69c`；**四门全部 PASS**；测试 94 files / 875 tests / **874 passed / 0 failed / 1 skipped**（T04c、T14、S32 均 passed）。
- Incremental（base `3e45f638…`）CLEAN / exit 0：335/335、250/250、70/70、251/251。
- Cumulative（base `01ebeae7…`）CLEAN / exit 0：502/502、389/389、89/89、384/384。
- 工程门禁：compat/lint/typecheck/build/test/pack:check/types:packed/smoke/smoke:packed/docs:check/verify:all **全部 PASS**。
- **Historical Regression = FAIL**：`coverage:check --json` → REGRESSION-FAIL / exit 1 / **regressions=3**，均为 `packages/host/src/service.ts` 分支对象（`1369:cond-expr:0`、`1621:cond-expr:1`、`4073:cond-expr:1`，当前计数 0）；基线 key 映射后源码逐字相同、verified=true、unverified=0；`--base 3e45f638…` 不是合法替代路径。
- Artifact：`pnpm pack` 精确复现 `1696e79f…`（492,310 B / 116）；脚本用 `npm pack` 得到 `fbff3701…`（490,023 B），仅 package.json workspace 重写差异；候选 artifact 身份成立。
- 交接脚本缺陷 A/B 已记录：`-- --json` 原样转发导致 exit 2（补验 `pnpm coverage:check --json` = exit 1）；脚本打包工具应为 `pnpm pack`。下次复验前修正脚本，不改门禁/测试/基线。
- 处置：**停止签收与提交**；不写入 B1-B/C/D/E = COMPLETED 或 Maintainer Acceptance = ACCEPTED WITH EXPLICITLY APPROVED LIMITATIONS；不归档 plan。
- 整改方向（需维护者授权后实施，不改变产品合同）：为三个真实分支补测试（healthy `/fusion status`；live Lead 显式 effort 下的 Sidekick reset/继承；async `agent/created` + `config.routing.sidekick` 的新 Session 路由），并修正交接脚本 A/B；然后重新执行完整正式外部验证。不得只补跑 Historical 或使用诊断 run。


### 2026-12-05 — CRG-01～07 整改与最终正式复验（PASS）

维护者授权仅处理 Historical Regression 三个对象、补真实行为测试、修正交接脚本 A/B、重算候选身份并重跑完整正式验证；不重开架构调查、不扩大生产功能、不修改产品源码。**最终结论：FR-B1 = PASS；Commit Readiness = READY FOR MAINTAINER REVIEW（未自行签收）。**

**CRG-01 — 对象身份与比较边界**

| 当前 key | 源表达式 | Accepted Baseline key | 失败 run `298657a4…` | 最终 run `91427446…` |
| --- | --- | --- | --- | --- |
| `1369:cond-expr:0:1369:42` | `this.failures.length === 0 ? '' : '; diagnostics=…'` 的 `''` 分支 | `1329:cond-expr:0:1329:42`（covered） | 0 | 1 |
| `1621:cond-expr:1:1621:54` | `current.reasoningEffort === undefined ? {} : { reasoningEffort: … }` 的对象分支 | `1589:cond-expr:1:1589:54`（covered） | 0 | 1 |
| `4073:cond-expr:1:4073:52` | `this.routing.sidekick === undefined ? {} : { sidekick: … }` 的对象分支 | `3768:cond-expr:1:3768:52`（covered） | 0 | 2 |

- Accepted Baseline 只保存 covered 集合与 totals/fingerprints，不保存命中次数；失败/最终计数来自各自 sealed `coverage-final.json`。
- 三个对象均为同一表达式经 Git hunk 映射（base `21d0272…`，mode=changed，verified=true，unverified=0），不是位置键碰撞、对象错配、跨 run 混用或身份不一致。
- 三个对象均不在 Incremental（base `3e45f638…`）或 Cumulative（base `01ebeae7…`）changed-code obligations 中。Changed-code 只检查新增/修改行，Historical Regression 检查全部基线 covered objects；因此 100%×4 与 FAIL 可同时成立，整改后同时 PASS。

**CRG-02～04 — 真实行为测试（仅 tests/）**

- CRG-02 `1369:cond-expr:0`：`tests/native/m8-b1-f1-async-creation-guards.spec.ts` 新增 healthy `/fusion status`（真实 awaited `agent/created` + pending input；合法 Lead binding/projection；`service.diagnostics` 为空；无 `diagnostics=`；无额外模型/工具请求或 Session 事件）。
- CRG-03 `1621:cond-expr:1`：`tests/native/m8-b1-b-routing.spec.ts` 新增 live Lead 显式 effort 下的 `/fusion route-reset sidekick` 继承（无 deployment Sidekick default；sidekick route/projection 为 high；Lead native selection 不被改写；无 Activation/Handoff/额外请求；下一真实请求 high）。
- CRG-04 `4073:cond-expr:1`：`m8-b1-f1-async-creation-guards.spec.ts` 新增显式 `config.routing.sidekick` 的 awaited creation 路径（provider/model/effort 完整冻结；intent/completion 各 1；第二 turn 幂等；ordinary Session 无 Fusion domain/binding/audit）。
- 负向控制：同文件新增真实不可用 configured Lead default 的 `diagnostics=` status 测试。

**CRG-05 — 交接脚本修正**

- `pnpm coverage:check -- --json` → `pnpm coverage:check --json`。
- 最终 artifact 改由 `pnpm pack --out <evidence>/dsh-fusion-preset-0.0.0.pnpm-pack.tgz` 生成；不再使用 `npm pack`；实际 SHA-256 运行时计算。
- 环境探针改用 `/bin/ps -p 1` 与 `/bin/ps -p "$PPID"`（agent shell 的虚拟 `$$` 会被 macOS `ps` 拒绝；最终 run 未出现 `PS_UNAVAILABLE`）。
- 门禁退出码逐项传播；Historical Regression FAIL 时拒绝整体 PASS。

**CRG-06 — 候选身份**

- 测试计数 875 → **879**（新增 4 项）；94 files / 879 tests / 878 passed / 1 skipped / 0 failed。
- 仅 Test Harness 指纹变化：`7ec0fd5f…` → `a127d66c78759e73f7fe5e5676e4ac39f596beaf7458c318cb8df992a6e5a334`；Product/Engineering/Coverage/Scope/Config/Lockfile 六项与失败 run 相同。
- 未修改产品源码、依赖、lockfile、Coverage Scope/Config、Accepted Baseline、历史 Candidate 或 Bootstrap Exception；未新增 Coverage Ignore。
- Accepted Baseline SHA-256 保持 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`；失败 run `298657a4…` 及其 coverage 工件保留。

**CRG-07 — 最终正式复验（PASS）**

- 命令：`CI=true .work/m8-b1-bce/fr-B1/FORMAL_VERIFY.sh`；证据：`evidence/m8-b1-bce/fr-formal/2026-12-05T12-50-45Z/`。
- 环境：Darwin 24.6.0 arm64，node v24.18.0，pnpm 11.25.0；`/bin/ps -p 1`/`$PPID` 可见（487 processes）；HEAD `3e45f638…`；T04c/T14/S32 passed。
- 正式 sealed run：`91427446-4e0e-40a4-a92d-dd0259a6fdb7`；四门 PASS；94 files / 879 tests / 878 passed / 0 failed / 1 skipped。
- Incremental（base `3e45f638…`）CLEAN / exit 0：335/335、250/250、70/70、251/251；Cumulative（base `01ebeae7…`）CLEAN / exit 0：502/502、389/389、89/89、384/384。
- Historical Regression PASS / exit 0：regressions=0、unverified=0、anomalies=0；目标分支 1/1/2 命中。
- 工程门禁全部 PASS；artifact `1696e79f2f541faeb80b265e2b2af3a9507d872047fe65bfc86edb403af80dd6`（492,310 B / 116）。
- 中间尝试 `5f88e22a…` 与并发命令重叠，仅作诊断；最终结论只以 `91427446…` 为准。

```text
FR-B1                           = PASS
Historical Regression           = PASS
Incremental Changed-code        = PASS
Cumulative B1 Coverage          = PASS
Engineering Verification        = PASS
Commit Readiness                = READY FOR MAINTAINER REVIEW
```

本轮未自行签收 M8-B1，未归档 active plan，未 commit/push/tag/Release/publish；不进入 M8-B2/B3。Native Control Placement = DEFERRED / NOT CONFORMANT（M8B1-D-F01，M8-B3 必须关闭），Final M8-B UI Acceptance = BLOCKED、G8-03 = NOT PASSED。


## 2026-12-05 — Final Maintainer Acceptance & Plan Closure

维护者审阅 B1-B/C/D/E Implementation Report、FR Final Closure Report、F1 Lifecycle Remediation Report、FR-B1 历史失败记录、CRG-01～07 整改与最终正式验证报告后，正式作出阶段性签收：

```text
B1-B = COMPLETED
B1-C = COMPLETED
B1-D = COMPLETED WITH DEFERRED REMEDIATION
B1-E = COMPLETED WITH RECORDED LIMITATIONS
M8-B1 = COMPLETED
Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
```

- 本签收是 M8-B1 阶段性签收，不是完整 M8-B 视觉签收；`M8B1-D-F01` Native Control Placement = **DEFERRED / NOT CONFORMANT**，必须在 **M8-B3** 强制整改并重新视觉签收；Final M8-B UI Acceptance = **BLOCKED**、G8-03 = **NOT PASSED**。
- DEC-B1-01/02/03 按 `docs/reference/m8-b1-final-acceptance-decisions.md` 记录执行；不新增产品合同豁免。
- 正式工程证据：sealed run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`、`evidence/m8-b1-bce/fr-formal/2026-12-05T12-50-45Z/`；历史失败 run `298657a4…` 保留。
- 本 Plan 已从 `docs/plans/active/` 迁入 `docs/plans/completed/` 归档；M8-B2/B3、M8-C～G、M9 仍 NOT AUTHORIZED。

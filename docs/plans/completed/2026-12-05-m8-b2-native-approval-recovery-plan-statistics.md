# M8-B2 — Native Approval、Recovery、Global Plan 与 Statistics 集成实施计划

## Goal

M8-B2 的真实目标不是“换一层更好看的 UI”，而是在不破坏 M1～M8-B1 已验收的业务、安全、持久化与执行权威的前提下，把四类 Lead 主区域呈现正式迁移到 DSH rc.5 原生组件/扩展惯例：

1. **B2-A Native Held Approval Integration**：Fusion held approval 通过公开 `conversation.approval.card` SlotFactory 或有证据支持的必要视觉适配呈现；授权仍只经 Fusion Host trusted command。
2. **B2-B Native Recovery Presentation**：持久 Recovery Case 以原生交互卡片层级呈现；不伪装模型 Question、无自动超时、保留观察版本冻结。
3. **B2-C Native-style Global Plan**：Fusion 自有 `conversation.input.dock` list 条目与原生 `todo` 并列，按真实 `TodoPanel` 源码 P3 复刻；默认折叠、只读、accepted/effective total。
4. **B2-D Native Statistics Pill Integration**：Fusion 聚合统计迁入公开 `conversation.composer.dock` pill 机制，移除旧重复统计文本块，同时保留原生单 Session 语义。
5. **B2-E Integrated Verification & Regression**：真实 Host/Chromium/packed 候选、B1 非回归、Coverage/Historical Regression/工程门禁与证据收口。

原生呈现与 Host 业务权威必须分离：UI 只呈现权威投影并把用户意图交给可信命令；Client 不结算审批、不确认 Recovery、不写 Plan、不聚合出第二套事实来源。M7 已实现的 Approval/Recovery/Plan/Statistics 业务机制保持，本阶段迁移呈现层并只作最小必要修复。

## Entry Gate

已于 `.work/m8-b2/entry-gate.md` 记录：HEAD/origin/main 均为正式实施基线 `0a193d9a712bb6e6f6db83e10c0f8a69cbd9738e`；CI Run `47524624333` 五项 job success；Node v24.18.0、pnpm 11.25.0、Cordis 4.1.0、DSH exact `0.2.2-rc.5`；Accepted Baseline SHA-256 `38f2d170…` 完整；B1 历史 run/artifact 仅作历史证据。当前环境 nested `sandbox-exec` probe 失败，正式外部验证若仍受限制，必须按 B1 模式交接非嵌套验证，不得把诊断结果写成 formal PASS。

## Current State

- `packages/client/src/control.tsx` 当前把状态条、审批队列、Recovery、PlanBar、StatsBlock 全部放在一个 `conversation.input.dock` entry `fusion-status` 中。
- 审批当前是自定义卡片：提交 `/fusion approve|deny <approvalId> <observationToken>`；未使用 `conversation.approval.card`。
- Recovery 当前是自定义卡片：保留 `nextRecoveryObservation()` / `recoveryDecisionOf()` 观察冻结合同。
- Global Plan 当前是简单 `<details>`，不是原生 TodoPanel 层级。
- Statistics 当前由 `StatsBlock` 在状态条内展开；`stats.ts` 已有正式聚合 Store、Host fold、覆盖/缺失和去重合同。
- B1 架构（ADR-0037 / Mapping A）、原生 Composer/Model Selector、Sidekick options、GD-B、两阶段 durable initialization 与普通 Session 零副作用不变。

## Frozen Contracts / Non-goals

- DSH `0.2.2-rc.5`、SQLite Schema v12、Projection Wire v2、Handoff Contract v1、Project Version `v0.0.0` 不变。
- 不恢复 Composer Fork；不修改上游或用户安装的 DSH；不 Monkey Patch、DOM Injection、CSS 隐藏、全局遮蔽第三方 Contribution。
- 不伪造 `PendingApproval`、Session identity、Native Question、Todo identity 或 Statistics identity。
- 不写 native Todo store；不扩展硬编码 `ContextMeter`；不建立第二套统计事实来源；不新增虚构 Cost Estimate。
- 不提前整改 M8B1-D-F01；不执行 TeamBoard 专项；不进入 M8-B3～G 或 M9。
- 不关闭 H.2 其他开放事项（Python coverage、EXPLAIN QUERY PLAN、跨平台、数据保留、Mutation、B3 类型治理等）。

## Design Decisions Recorded for This Round

- **DEC-B2-01**：接受 Global Plan 依据精确 rc.5 原生 `TodoPanel` 源码进行有限 P3 Native Visual Replication；Fusion 注册自有 `conversation.input.dock` list entry，与原生 `id:'todo'` 并列，不写原生 Todo 存储，默认折叠、只读、accepted/effective total。
- **DEC-B2-02**：接受通过公开 `conversation.composer.dock` native pill 机制呈现 Fusion 聚合统计入口。最终采用新增 Fusion-owned pill 还是合法条件性组合，必须先以真实接缝验证；不得全局覆盖 `activity`/`usage` 或损害普通 Session、第三方 contribution、卸载恢复和原生单 Session 语义。

## Work Packages

### B2-A — Native Held Approval Integration

1. **BA-01 Audit**：追踪 Host approval waterfall、durable occurrence、Observation Token、Projection、`installPendingInteractions()` 与现有 `FusionStatusView`；建立字段-授权事实矩阵。
2. **BA-02 Capability verification**：在精确 rc.5 源码复核 `ApprovalCardInput`、Factory 调用、child detail、Enter/Esc、pending submission 与 Always Allow 行为。
3. **BA-03 Test-first**：先写 jsdom characterization/failing oracle：完整事实的 held approval 通过 native factory；不完整事实 Allow 不可用但 Deny 合法；旧 token/重复/错域仍由 Host 拒绝。
4. **BA-04 Implementation**：最小 Authority Adapter。`onAllow/onReject` 只提交 trusted `/fusion` 命令；不把 UI 点击当结算成功。若 rc.5 Factory 无法表达 deny-only（`canAnswer` 同时控制 Allow/Reject），保留源码证据并采用有限的 P3 视觉适配，而不是启用不应存在的 Allow。
5. **BA-05 Real verification**：真实 Native Host + Scripted Provider + Chromium trusted click；覆盖 AP-01～15 的代表矩阵，多项审批与 native pending interactions 共存。
6. **Internal Gate**：授权身份、Allow Once/Deny-only、stale/replay、多 pending、普通 Session、真实 trusted click 与 Coverage 通过后进入 B2-B。

### B2-B — Native Recovery Presentation

1. **BR-01 Audit**：Recovery Case、StateVersion、observation freeze、Host restart/Stop/Unknown Effects 与现有 UI。
2. **BR-02 Native-style card**：参考 Approval Card / Ask User Question / Action Card 层级；展示真实故障摘要、合法操作、stale/offline/unknown effect 与重新观察入口。
3. **BR-03 Contract preservation**：确认仍绑定用户实际观察到的 Case ID + StateVersion；同 Case 更新不自动升级旧观察；新故障独立身份；Stop/offline/restart 拒绝。
4. **BR-04 Verification**：RC-01～15 代表矩阵，优先可信时间控制与真实持久化证据，不降低 Oracle。
5. **Internal Gate**：durable case、无模型 Question 伪造、无超时、stale/offline/restart/Stop、Chromium 交互通过后进入 B2-C。

### B2-C — Native-style Global Plan

1. **BP-01 Native source audit**：复核 rc.5 `dsh-client-ui-conversation/src/client/skeleton/TodoPanel.tsx`、CSS、图标、折叠逻辑与许可证义务。
2. **BP-02 Slot composition**：注册 Fusion 自有 `conversation.input.dock` list entry（建议 `fusion-global-plan`），与 native `todo` 并列；只对真实初始化 Fusion Lead 渲染；Blank Hero/普通 Session 不产生 Fusion 副作用。
3. **BP-03 Read-only presentation**：默认折叠；折叠态只显示 accepted/effective total；展开真实有效任务与状态；无编辑、勾选、重排、分工、acceptance 修改或进度条。
4. **BP-04 Count semantics**：accepted/effective total 来自 Host 权威投影；implemented 不计入，cancelled/superseded 不计入有效分母；revision 回落与 global acceptance pending 如实显示；空 Plan 不渲染 0/0。
5. **BP-05 Verification**：生命周期、revision、reload/reconnect/restart、多 Lead、native Todo 共存与零额外请求/写入。
6. **Internal Gate**：P3 证据、合法 entry、native Todo 隔离、计数/revision、只读、普通 Session 与 Chromium 证据通过后进入 B2-D。

### B2-D — Native Statistics Pill Integration

1. **BS-01 Audit**：复核 `stats.ts` 的 live native projections + Host-folded historical Sidekick aggregate、`statsComplete`、coverage/missing、in-flight fence、generation/binding/epoch。
2. **BS-02 Native pill capability**：验证 `conversation.composer.dock` registration/order/id、native pill 行为、third-party coexistence、unload restoration。优先新增 Fusion-owned aggregate pill；只有证明合法且不损害原生语义时才考虑条件性替换。
3. **BS-03 Six semantics**：Lead single、Fusion overall、per-role、all historical Sidekick、non-additive metrics、Unknown/Partial 明确区分。
4. **BS-04 Metric matrix**：逐指标核实原生字段与聚合规则；cache ratio 由匹配作用域原始计数计算；decode rate 按真实计量合同；不虚构费用。
5. **BS-05 Historical fidelity**：实际请求模型来自 `lastUsed` / request evidence，不用当前配置改写历史。
6. **BS-06 Regression matrix**：ST-01～20 以 E1/E2 精确验证聚合边界，再用代表性真实 Host/Chromium 验证生产链。
7. **BS-07 Store hygiene**：不重复 Store/订阅/聚合；卸载释放；无额外模型/工具请求；不激活历史 Sidekick。
8. **Internal Gate**：合法 pill、旧重复块移除、范围/unknown/non-additive/model fidelity/多 Lead/ordinary Session/ContextMeter、真实验证与资源生命周期通过后进入 B2-E。

### B2-E — Integrated Verification & Regression

1. 拆分 `control.tsx` 为清晰模块，避免无关全仓重构；旧 `FusionStatusStrip` 只保留仍必要的状态/工作区控制，不重复渲染四类业务组件。
2. Cross-feature matrix E-01～12：normal、active collaboration、held approval、多审批、native pending interactions、Recovery、Plan revision、多域、历史 Sidekick、connection lifecycle、plugin lifecycle、ordinary Session。
3. B1 regression：F1-A/B、Blank Hero、首次 claimed init、Native Lead Authority、Sidekick options、`/model`、Native Send/Steering/Pause/Resume/Global Stop、GD-B、双角色执行、durable init、多 Lead、普通 Session、M8A-V10-F1 trusted path。
4. Visual conformance：NUI-04/05/06/07 对照，浅/深、中/英、正常/窄窗、长文本、多审批、deny-only、Recovery stale/offline、Plan fold/expand、Stats detail、focus/hover/disabled/pending/tooltip/keyboard。
5. Real packed Host verification：`pnpm pack` artifact、SHA-256、isolated DSH_HOME/workspace/SQLite、Scripted Provider、零真实付费请求、完整 request/native/durable/screenshot/cleanup evidence。
6. Coverage：Incremental base `0a193d9…` exact 100%×4；Cumulative base `01ebeae…` exact 100%×4；Historical Regression PASS（0/0/0）；Formal gates与 `verify:all`、`compat:check`、`coverage:scope`、`docs:check`、`git diff --check`。

## Test-first Strategy

每个工作包遵循：Characterization → Native capability verification → Failing oracle → Minimal implementation → Targeted regression → Real verification → Internal Gate。不得删除或放宽现有 Approval/Recovery/Plan/Stats/B1/ordinary Session/lifecycle 测试；必要 DOM hook 调整必须说明原因。UI Oracle 不以按钮消失替代 Host receipt、native decision、tool effect、durable record、projection 与 UI 更新核验。

## Safety Invariants

- Host/SQLite 是唯一业务权威；Native DSH 保留原生审批与 Sandbox 权威；Client 不产生第二授权路径。
- Allow Once 只绑定实际观察的一个合法 occurrence：Lead、Sidekick Session、Activation/Epoch、tool occurrence、operation facts、Observation Token、legalActions、未 Stop/Recovery 作废、当前连接可写。
- Operation facts 不完整时 Allow 不可用、Deny 保持；模型理由永不替代操作事实。
- UI 禁用不是安全边界；所有 stale/duplicate/replay/wrong-domain/offline/restart/Stop 决策由 Host fail-closed。
- Recovery confirmation 绑定 observed Case ID + StateVersion；不自动刷新观察、不超时、不重放 unknown effect。
- Plan/Stats 读取与展开零模型请求、零工具请求、零 mutation、零新 Session/Activation/Handoff。

## Resource & Evidence Governance

- 使用独立端口、目录、数据库、Workspace、DSH_HOME/Chrome profile；及时释放 Host/Browser；不执行无所有权全系统清理。
- 证据根：`evidence/m8-b2/`；临时装置 `.work/m8-b2/`。保留首次失败与修复后证据，不只保留最终成功。
- 每 run 记录 Run ID、baseline/candidate、DSH、命令、scenario、oracle、result、failure classification、raw/native/durable capture、provider requests、screenshots、cleanup outcome 与 SHA-256。
- gitignored 证据只作为位置文本记录，不在正式文档创建 clean checkout 不存在的必需相对链接。

## Documentation Impact

同一变更同步更新：本 active plan、`docs/reference/m8-b2-verification-report.md`、M8 Technical Design、UI-C 需求/能力矩阵/视觉差异矩阵、验收追踪、Evidence Index、Roadmap 中英文、AGENTS.md、必要 Knowledge Notes 与决策记录。DEC-B2-01/02 按现有治理正式记录；不重写 M7/M8-A/B1 历史验收事实。

## Completion Criteria

只有 B2-A～E 各自硬门禁通过、Approval/Recovery/Plan/Statistics 安全权威保持、普通 Session 非干扰、B1 核心能力保持、真实 Host/Chromium/packed verification 通过、Incremental/Cumulative exact 100%×4、Historical Regression PASS、Formal Coverage 四门 PASS、完整工程门禁 PASS、文档/证据/B3 义务完整后，才可报告：

`M8-B2 = COMPLETED / READY FOR MAINTAINER REVIEW`

不得自行宣布维护者签收、归档 active plan、commit/push/tag/release/publish，或进入 M8-B3。若外部正式验证无法在当前嵌套环境完成，最终状态必须如实为 BLOCKED/PENDING 并交付非嵌套 handoff。

## Execution Log — 2026-12-05 Working Snapshot

当前状态仍是 **implementation in progress**，不是 M8-B2 完成状态。

已完成的生产实现拆分：

- `control.tsx` 只保留协作状态、offline/sync notice、archive notice 与 Sidekick workspace controls。
- `approval.tsx` 使用公开 `conversation.approval.card` Factory 呈现完整且 Host legalActions 同时承认 approve/deny 的在线 held approval；deny-only/offline/archived/token 缺失场景使用保守适配卡。`onAllow/onReject` 仍只提交 trusted `/fusion approve|deny <approvalId> <observationToken>`；不调用原生 UI 对象授权。
- `recovery-card.tsx` 使用独立原生风格持久卡；保留 `nextRecoveryObservation()` / `recoveryDecisionOf()`，无 timeout、无 Native Question 伪造。
- `plan.tsx` 注册为 `fusion-global-plan` input-dock entry，按 rc.5 TodoPanel 结构有限 P3 复刻；默认折叠、只读、accepted/effective total。
- `stats-pill.tsx` 注册为 `fusion-stats` composer-dock entry；保留原生 activity/usage，pill 显示整体聚合，详情分角色；复用既有 `FusionStatsStore`。
- `stats.ts` 修正 cache-hit denominator，使 cache-write tokens 按 rc.5 原生 UsagePill 的 billed-input 口径计入分母。

已通过的定向验证：

- `packages/client` typecheck PASS。
- `tests/unit/m8-b2-surfaces.spec.tsx` 8/8 PASS。
- `tests/unit/m8-b1-client-apply.spec.ts`、`tests/unit/m7-controls.spec.ts`、stats 相关 targeted tests PASS。
- 全量 vitest 曾运行到 95 files / 887 tests：884 passed、1 skipped、仅 coverage-scope 两个硬编码 Product 文件数失败；该硬编码已按新增 4 个 Product source file 更新为 98 后 `tests/engineering/coverage-scope.spec.ts` 29/29 PASS。
- `pnpm build` PASS，包括 bundle declaration assembly；未发现 `@deepseek-ai/dsh-client-ui-approval` runtime dependency 被打包。
- `pnpm lint` PASS 无 warning；`pnpm docs:check` PASS；`git diff --check` PASS。

真实 packed Host/Chromium 状态：

- 已多轮运行 `pnpm e2e:m7`（allow scenario），packed tarball 经真实 `dsh plugin add` 安装，真实 Web Host/Chromium/TCP proxy 均启动成功。
- 截图已证明：`fusion-global-plan` 原生风格折叠条、native ApprovalCard 外壳/按钮/warning pill、Fusion aggregate statistics pill、原生 activity/usage pill、状态条和 Sidekick pane 可同时真实渲染。
- 前五次运行失败均是浏览器驱动适配问题，不是 Host 审批拒绝证据：旧驱动仍寻找自定义 `[data-fusion-action]`；随后 selector template、factory wrapper 标记名、native 决策按钮识别逐轮修正。失败记录保存于 `.work/m8-b2/evidence-logs/`。

未完成/不得宣称完成：

- 尚未取得最终同一候选上的完整真实 packed allow/deny/recovery/plan/stats matrix PASS。
- 尚未运行 B2 Incremental/Cumulative Changed-code exact 100%×4、Historical Regression、formal sealed run 或完整 `verify:all`。
- 尚未完成深浅主题、中英文、窄窗、keyboard/focus/hover/disabled 的系统视觉矩阵。
- 本 plan 仍在 active；M8-B2 不得报告 COMPLETED。

## Execution Log — Continuation 1 (Mandatory Continuation Directive)

### R0 — Model Menu five-failure root cause (RESOLVED)

历史 run（68 checks / 63 passed / 5 failed，artifact `ead2ca26…`，日志 `.work/m8-b2/evidence-logs/m8b2-e2e-allow6.log`）保留为部分通过的真实历史证据，不标记 PASS。

五项失败的分类：

| 失败检查 | 分类 | 依据 |
| --- | --- | --- |
| the model menu exposes the two role layers | **A/B 过时 Oracle**（M7 两层角色菜单语义已被 ADR-0037 取代） | `git show HEAD:scripts/e2e/drive-m7.mjs` 的 `button(controls,'model')` 读取 `[data-fusion-controls] [data-fusion-action="model"]`，B1 已删除该独立 FusionModelMenu；Lead 配置现为原生 Model Selector |
| the model menu lists the native catalog models for the chosen role | 同上 | 旧 Oracle 点击"主导 ·"二级；Mapping A 中 Lead 行是原生行，Sidekick 二级来自 `conversation.input.model.options` |
| the model menu is reachable from the composer | **C 测试装置选择器**（B2 首轮替换用 `选择模型` aria-label 过窄） | 原生 trigger 以 `button[aria-haspopup=menu]` + label/文本含 `模型/Model` 定位（与 B1 real-host driver 一致） |
| the model menu is a disabled write affordance while disconnected | A/B 过时 Oracle | 原生 trigger 断线后仍可打开；写资格必须看 Sidekick 行 `data-fusion-sidekick-disabled` |
| the model menu is writable again after the authoritative re-sync | 同上 | 同上 |

无 D（B2 修改导致的产品回归）或 E（B1 遗留产品缺陷）证据。替代 Oracle 已迁入 `scripts/e2e/drive-m7.mjs` / `m7-web.mjs`：真实 Chromium 打开原生 Model Selector，读取 Sidekick Model/Effort/Reset 行及其启用状态，打开 Sidekick 二级目录核对原生 catalog，断线时三行均 disabled（菜单可访问 ≠ 写资格），重连后恢复；探测期间仅在菜单真实打开时发送 Escape，避免 Escape 误触原生审批卡 Reject。

重跑（`pnpm e2e:m7` allow，日志 `m8b2-e2e-allow7.log`）= **70 checks / 70 passed**。旧 68→新 70 的 Oracle 映射：5 项旧 model-menu 检查 → 7 项现行检查（Sidekick 三行存在、原生 Lead 行保留、行可写、二级 catalog、原生 selector 可达、断线非写资格、重连写资格）。

### R1 — Cache-hit denominator 核实（rc.5 源码）

`dsh-client-ui-chat/src/client/chat/StatsPills.tsx`：`billedInputTokens = uncachedInputTokens + cacheReadTokens + cacheWriteTokens`；`cacheHitPercent = formatCacheHitPercent(cacheReadTokens, billedInputTokens)`；原生 session 投影的三个桶总是存在（非 optional）。Fusion 口径与之一致，但 `cacheHitRatioOf` 的 `cacheWrite = 0` 默认参数会把"缺失"当作"真实 0"，违反缺失/零值区分——待修复（见 B2-D 工作项）。

## Execution Log — Continuation 2 (E3)

当前 continuation 的目标是在**未提交 worktree 候选**上完成真实 packed Host/Chromium E3 oracle、修补过时 harness Oracle、重跑 M6/M7 家族与 B1 非回归，并记录仍然阻塞完全闭环的事项。生产 TS 源码未改动；所有修补均为 `scripts/e2e/*.mjs` harness/Oracle 迁移或断言收紧，没有降低业务断言。

### 已通过的 oracle / scenario

| Oracle / family | 结果 | 证据 / 日志 |
| --- | ---: | --- |
| `tc-multi-approval` | **29/29 PASS** | `evidence/cmrr-cc-tc/tc-multi-approval`; `.work/m8-b2/evidence-logs/e3-tc-multi-approval-8.log` |
| `tc-incomplete-approval` | **25/25 PASS** | `.work/m8-b2/evidence-logs/`（run 记录见 e3-state） |
| `tc-mixed-plan` | **34/34 PASS** | `.work/m8-b2/evidence-logs/` |
| `m7-recovery-crash` | **28/28 PASS** | `.work/m8-b2/evidence-logs/` |
| `m7` family | allow 78/78, deny 62/62, stop 63/63, dual 67/67, lifecycle 67/67, connection 81/81, settings 52/52, menu 46/46, closeout 54/54, uninstall 159/159, nonfusion-approval 28/28, archive PASS | 对应 `e3-*.log` |
| `m6` family | e2e 38/38, stop 40/40, deny 40/40, pause 43/43, restart 41/41, abandon 38/38, sandbox 46/46, crash 11/11, steer/stop-active PASS | 对应 `e3-*.log` |
| B1 non-regression | **70 checks / 0 failures** | `evidence/m8-b1-bce/2026-12-06T04-48-35-046Z`; `.work/m8-b2/evidence-logs/e3-b1-bce-3.log` |

### Oracle 迁移 / 重分类

- M7 slash-command driver：用真实 typing + Enter 提交 slash command，不再依赖会被 native slash popup 吞掉的 Send click；stale approval refusal 接受真实用户可见文本 `no pending approval ... in this Host process`；first-settled 等待按 approval id 消失而非 zero-card；clickElement 采用 hit-test verified click loop。
- `tc-multi-approval`：两个独立 occurrence 中一张 Allow、一张 Deny；Allow 真实效果 exactly once，Deny 无效果；Host 对已结算旧审批返回真实 `no pending approval` refusal；durable decision exactly two。run 8 为最终 PASS。后续只收紧 harness precedence，未改业务断言；已确认既有证据满足收紧后的检查。
- B1 boot 检查重分类：原 `b1c.boot.deployment-default-fusion-lead` 期望 blank boot 时已有三行 Sidekick 配置，违反 DEC-B1-02。已迁移为 `b1c.boot.blank-hero-no-premature-sidekick-authority`（blank boot 0 行），正面三行仍在首个合法初始化后由 `b1c.fusion.options.*` 验证。最终 B1 run 70/0。
- B1 SIGKILL matrix 未重跑：`git diff` 显示 worktree 相对 `0a193d9…` 的 host/contracts 无差异，相对 B1 baseline `3e45f63…` 仅为已签收的 F1 初始化修复（`effective-preset.ts`、`service.ts`），因此复用既有 SIGKILL 历史有依据。

### 候选与覆盖身份

- 本 continuation 所有真实浏览器运行使用同一 packed artifact：SHA-256 `c8cbd14bd7dc8377e5fc14c6e86a8a09dfe0c9ce046c8862ffa2612dc9659888`，509244 B，120 members。
- Coverage identities 已记录在 `.work/m8-b2/e3-state.md`。M6/M7 场景使用同一 continuation 打包候选；详细 artifact/manifest 记录见 state 文件。

### 仍然不能宣称完全闭环的 E3 项

1. **Plan/native todo coexistence 存在结构性阻塞**：当前 Fusion preset (`packages/host/src/presets.ts`) 未挂载 `@deepseek-ai/dsh-tool-todo`，`tc-mixed-plan` 的真实 provider capture 也没有任何 `todo_write` binding。因此 Fusion Lead 在当前产品组合中根本无法调用 native `todo_write`；handoff 所要求的 “Fusion Global Plan AND native todo_write in the same Session” 不能用 harness 真实达成。必须做出产品/需求决策：要么接受把 todo tool 纳入 Fusion preset（生产变更，会使当前候选与既有证据失效），要么正式修改该 oracle 目标为 Fusion Global Plan 与 native Todo 的兼容边界/不可共存说明。
2. **Recovery** 已覆盖创建、合法确认、Host restart 不升级冻结 observation、第二个独立 Case、stale version refusal、dead process refusal；但尚未形成一个浏览器内完整 `stale observation → explicit re-observe → legal confirmation` 链。
3. **Statistics** 已覆盖两个历史 Sidekick scope、native pill 对照、reload 不重复计数、分角色 dialog；尚未显式覆盖 Host restart 不重复计数与“模型名按历史请求而非当前配置”的真实 oracle。
4. Multi approval 的 literal “two simultaneous pending approvals” 受 PTC 串行执行约束，真实 oracle 已迁移为两个独立 occurrence 的并发点击/结算矩阵；restart/reconnect/stop 后不可再结算由 connection/restart/stop/uninstall 家族交叉覆盖。

### 缺陷结论

本 continuation 未发现新的产品运行时缺陷。所有失败重跑均可归类为过时 harness Oracle、选择器/交互适配或断言实现 bug；没有生产 TS 修改，没有 commit/push/tag。

> Continuation 3 follow-up: 上文第 1 项已完成合法 seam 调查并实跑 dock coexistence，但生产 model-tool coexistence 仍是维护者决策项；第 2 项 Recovery 浏览器链已关闭；第 3 项 Statistics restart/model fidelity/dialog 已关闭；第 4 项仍保持为架构迁移说明，不回溯声称 literal simultaneity。



## Execution Log — Continuation 3 (E3 closure)

### 范围与候选

本轮只改 harness/Oracle 与文档状态；生产 `packages/*/src` 未改，因此继续复用 packed artifact `c8cbd14bd7dc8377e5fc14c6e86a8a09dfe0c9ce046c8862ffa2612dc9659888`（509,244 B / 120 members）。没有 commit/push/tag，没有真实付费 provider。

### 关闭的 Oracle

| Oracle | 最终结果 | 关键真实证据 |
| --- | ---: | --- |
| Plan revision + native Todo coexistence | **51/51 PASS** | 初始 `0/3 revision=1`；合法 revision 后 `1/2 revision=2`；C durable superseded；implemented B 不进 numerator；global-acceptance-pending 只在 user task active 时出现；completion 后消失；reload/Host restart 保持；native `todo` 与 `fusion-global-plan` 同 Session 同时渲染、slot 顺序正确、fold 独立、只读、零模型请求、无 cross-write |
| Recovery stale → re-observe → legal confirmation | **43/43 PASS** | version 22 frozen observation；合法控制写推进到 23；stale 可见；stale confirmation 被 Host visibly refused 且状态不变；显式 refresh 后合法 confirmation 成功；runtime/durable/restart/reload 一致 |
| Statistics | **50/50 PASS** | ≥2 historical Sidekicks；Host restart 不 double-count；native/Fusion 数字交叉一致；当前 Sidekick route 改变后历史请求模型仍按 provider capture 的原始 request model 显示；Escape 与 outside click 均关闭 dialog |
| Incomplete/offline approval | **30/30 PASS** | 真实 TCP interruption 下审批 stale/non-decidable、offline notice 可见、无模型请求；reconnect 后同一 deny-only approval 可决议；deny 无 marker effect，durable 只有合法 decision |
| Multi approval | **30/30 PASS** | 两个独立 pending occurrences、自有 id/token/facts；一 Allow 一 Deny；Allow effect exactly once、Deny none；exactly two accepted decisions；stale command visible refusal 且不新增 accepted decision |

### Oracle/harness 迁移记录

- `tc-mixed-plan` 不再试图在一个长 scripted model turn 中观测多个中间投影；改为多个真实 user continuation turns。原因：生产投影在真实 turn boundary 发布，单 turn 内连续 mutation 不会形成用户可见的中间投影。这不是降低断言，而是用真实输入创建真实可观测边界。
- native Todo seam 使用 test-only slash command + public `session.append('todo/write')`。这证明真实 event-sourced native projection/dock 与 Fusion dock 可共存；它不证明 production Fusion Lead model 可调用 `todo_write`，也不改变 frozen preset。新 probe 被折叠进既有 exact-path classified `m6-approval-probe.mjs`，没有编辑 coverage exclusion。
- targeted session 账户断言保持业务强度：Lead+original Sidekick 必须覆盖整个 collaboration；blank Hero Session 只允许 parentless/uninitialized/inert。该迁移符合 DEC-B1-02，且继续断言浏览不创建 Sidekick/Activation/Handoff。
- 首失败记录保存在 `.work/m8-b2/e3-state.md` UPDATE 5；全部归类为 harness timing、oracle 适配或 verifier scope bug，没有产品缺陷。

### 最终非回归矩阵

| scenario | final result | evidence | log |
| --- | ---: | --- | --- |
| m6 abandon | 38/38 PASS | `evidence/m6/e2e-web-abandon` | `.work/m8-b2/evidence-logs/e3-m6-abandon-10.log` |
| m6 allow | 38/38 PASS | `evidence/m6/e2e-web` | `.work/m8-b2/evidence-logs/e3-m6-allow-10.log` |
| m6 crash | 11/11 PASS | `evidence/m6/crash-recovery` | `.work/m8-b2/evidence-logs/e3-m6-crash-10.log` |
| m6 deny | 40/40 PASS | `evidence/m6/e2e-web-deny` | `.work/m8-b2/evidence-logs/e3-m6-deny-10.log` |
| m6 pause | 43/43 PASS | `evidence/m6/e2e-web-pause` | `.work/m8-b2/evidence-logs/e3-m6-pause-10.log` |
| m6 restart | 41/41 PASS | `evidence/m6/e2e-web-restart` | `.work/m8-b2/evidence-logs/e3-m6-restart-10.log` |
| m6 sandbox | 46/46 PASS | `evidence/m6-s/sandbox-e2e` | `.work/m8-b2/evidence-logs/e3-m6-sandbox-10.log` |
| m6 steer | 38/38 PASS | `evidence/m6/e2e-web-steer` | `.work/m8-b2/evidence-logs/e3-m6-steer-10.log` |
| m6 stop | 40/40 PASS | `evidence/m6/e2e-web-stop` | `.work/m8-b2/evidence-logs/e3-m6-stop-10.log` |
| m6 stop-active | 40/40 PASS | `evidence/m6/e2e-web-stop-active` | `.work/m8-b2/evidence-logs/e3-m6-stop-active-10.log` |
| m7 allow | 81/81 PASS | `evidence/m7/e2e-web` | `.work/m8-b2/evidence-logs/e3-m7-allow-10.log` |
| m7 closeout lifecycle | 54/54 PASS | `evidence/fc05/lifecycle` | `.work/m8-b2/evidence-logs/e3-m7-closeout-lifecycle-10.log` |
| m7 connection | 81/81 PASS | `evidence/m7/e2e-web-connection` | `.work/m8-b2/evidence-logs/e3-m7-connection-10.log` |
| m7 deny | 62/62 PASS | `evidence/m7/e2e-web-deny` | `.work/m8-b2/evidence-logs/e3-m7-deny-10.log` |
| m7 dual | 67/67 PASS | `evidence/m7/e2e-web-dual` | `.work/m8-b2/evidence-logs/e3-m7-dual-10.log` |
| m7 lead approval | 25/25 PASS | `evidence/m7/e2e-web-lead-approval` | `.work/m8-b2/evidence-logs/e3-m7-lead-approval-10.log` |
| m7 lifecycle | 67/67 PASS | `evidence/m7/e2e-web-lifecycle` | `.work/m8-b2/evidence-logs/e3-m7-lifecycle-10.log` |
| m7 menu | 46/46 PASS | `evidence/m7/e2e-web-menu` | `.work/m8-b2/evidence-logs/e3-m7-menu-10.log` |
| m7 nonfusion approval | 28/28 PASS | `evidence/m7/e2e-web-nonfusion-approval` | `.work/m8-b2/evidence-logs/e3-m7-nonfusion-approval-10.log` |
| m7 recovery | 43/43 PASS | `evidence/m7/recovery-web` | `.work/m8-b2/evidence-logs/e3-m7-recovery-10.log` |
| m7 recovery crash | 28/28 PASS | `evidence/m7/recovery-two-faults` | `.work/m8-b2/evidence-logs/e3-m7-recovery-crash-10.log` |
| m7 settings | 52/52 PASS | `evidence/m7/e2e-web-settings` | `.work/m8-b2/evidence-logs/e3-m7-settings-10.log` |
| m7 simple | 23/23 PASS | `evidence/m7/e2e-web-simple` | `.work/m8-b2/evidence-logs/e3-m7-simple-10.log` |
| m7 statistics | 50/50 PASS | `evidence/m7/e2e-web-stats` | `.work/m8-b2/evidence-logs/e3-m7-stats-10.log` |
| m7 stop | 63/63 PASS | `evidence/m7/e2e-web-stop` | `.work/m8-b2/evidence-logs/e3-m7-stop-10.log` |
| tc incomplete approval | 30/30 PASS | `evidence/cmrr-cc-tc/tc-incomplete-approval` | `.work/m8-b2/evidence-logs/e3-m7-tc-incomplete-approval-10.log` |
| tc mixed plan | 51/51 PASS | `evidence/cmrr-cc-tc/tc-mixed-plan` | `.work/m8-b2/evidence-logs/e3-m7-tc-mixed-plan-10.log` |
| tc multi approval | 30/30 PASS | `evidence/cmrr-cc-tc/tc-multi-approval` | `.work/m8-b2/evidence-logs/e3-m7-tc-multi-approval-10.log` |
| tc pause | 32/32 PASS | `evidence/cmrr-cc-tc/tc-pause` | `.work/m8-b2/evidence-logs/e3-m7-tc-pause-10.log` |

### 门禁与范围

- `pnpm coverage:scope` PASS：557 files / 557 classified / 0 unclassified / audit OK。`scripts/e2e/m6-approval-probe.mjs` 按既有 manifest exact path 分类为 scenario probe/driver，不进入 Engineering statistical denominator；没有新增 exclusion。
- `node --check`、`pnpm lint`、`pnpm typecheck`、`pnpm docs:check`、`git diff --check` 均 PASS。
- 仍待维护者决策：是否把 `@deepseek-ai/dsh-tool-todo` 纳入 Fusion Lead preset（产品合同变化），或正式接受 native `todo_write` 不属于 Fusion Lead tool surface。当前只能说 native dock/projection coexistence 已验证，不能说 production model-tool coexistence 已验证。

## Visual Matrix — 2026-12-06

视觉矩阵证据已生成于 `evidence/m8-b2/visual/b2-visual-20261206T135855/`，索引为同目录 `INDEX.md` / `index.json`，完整分析为 `.work/m8-b2/visual-report.md`。

**生产代码已变化，artifact identity 已变化。** 原始冻结 artifact `c8cbd14bd7dc8377e5fc14c6e86a8a09dfe0c9ce046c8862ffa2612dc9659888` 不再是最终视觉候选；最终当前 packed artifact 为 `df866a457344a35075e0b211c59d030ede0fdaafb9d5c09b754cf71797b4b6b6`（509,885 bytes / 120 members，重复 pack 可复现）。中间 rows 还包括 `cc182858…` 与 `b579353…`，INDEX 逐行披露 artifact，不得把它们静默视为最终 artifact evidence。

已修复的小型生产视觉缺陷：Recovery 长文本窄窗 wrapping、Plan checklist/chevron 几何对齐、Plan native elevation-stroke token。最终 artifact 上 `tc-mixed-plan` 51/51 PASS、`stats` 50/50 PASS；Plan/Todo 最终测量 36 rows / 32 comparison groups / 0 deviations；Approval 中间 artifact 测量 16 rows / 8 comparison groups / 0 deviations。真实截图检查未发现新的未修复产品视觉缺陷。

诚实限制：该矩阵是多 artifact 复合矩阵，不是 strict single-SHA 最终矩阵。Approval/Recovery rows 主要来自中间 artifact（最终 delta 为 Plan-only，但若维护者要求严格 final-artifact acceptance，必须全量或受影响面重跑）；Plan blocked live row 当时未捕获（后续 final-runner residual closure 已查明：该 in-batch 流程不存在非干扰性的 blocked 投影边界，最终视觉证据诚实记录 blocked 写入窗口内仍发布的 running 行）；Approval Enter 最终 provenance 未记录；multi-approval 只有顺序独立卡片截图，不能宣称 simultaneous stacking。D-02 结论为“可区分但静止状态并非完全无歧义”：Fusion pill 有 `整体` 与 Sidekick count，dialog 明确解释 native Activity/Usage 是 Lead-only；但 native pills 静止文本不标 Lead-only，且 `缓存命中 0%` 文本重复。合法改进建议是仅把 Fusion-owned pill copy 改为 `Fusion 整体` / `Fusion overall`，不覆盖、不隐藏、不伪造 native surfaces。

本轮最终门禁：`pnpm lint`、`pnpm typecheck`、`pnpm docs:check`、`git diff --check`、`pnpm coverage:scope` 均 PASS；unit visual suite 13/13 PASS；最终扫描无 owned e2e/Host 进程残留。

## Final Freeze / Runner Preparation — 2026-12-06

维护者授权的 D-02 copy-only 修复已落地：`statsOverall` 现为 `Fusion overall` / `Fusion 整体`，用于在静止状态区分 Fusion overall scope 与 native Lead-only Activity/Usage pills；未覆盖、隐藏或伪造 native surfaces。生产冻结后的最终 packed candidate 为 `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4`（509,888 B / 120 members），build 后重复 pack 仍完全一致；身份与 coverage identity 记录在 `.work/m8-b2/final-candidate.md`。因此此前 `df866a45…` 也已成为 superseded visual artifact，不能作为最终 strict single-artifact evidence。

最终顺序 runner 已写入 `.work/m8-b2/run-final-e3.sh`：`bash -n` PASS，先验证 artifact identity，再依次跑 M7 全家族、recovery/crash/closeout/uninstall/archive、M6 全家族、B1 real-Host driver，并把 visual capture 环境折叠进 allow/nonfusion-approval/stats/tc-incomplete/tc-mixed-plan/tc-multi-approval/recovery 七个真实场景，最后生成 single-artifact `INDEX.md` / `index.json` / measurement comparison。后台 agent 未启动该长时运行。

Harness evidence-gap closure 已合入既有 classified e2e 文件：blocked Plan 由真实 workspace marker 同步且 25s hold 保持；后续证实该流程无中性 blocked 投影边界，因此视觉行诚实记录 blocked 写入窗口内仍发布的 running 状态；Approval Enter provenance 记录为 `enter-key` / `fallback-click` / `not-captured`；multi-approval 增加真实 simultaneous two-card wait/capture，但 rc.5 ordered PTC approval exposure 仍按上游顺序暴露审批，不伪造 upstream 不能产生的 simultaneity。`pnpm coverage:scope` 仍为 0 unclassified，未编辑 scope manifest/exclusions。

本阶段门禁：`pnpm build` PASS 且 post-build artifact identity 不变；`pnpm test` 101 files / 937 passed / 1 skipped / 0 failed；`pnpm lint`、`pnpm typecheck`、`pnpm docs:check`、`git diff --check`、`pnpm coverage:scope` 均 PASS。没有 commit/push/tag。

## Final Runner Residual Closure — 2026-12-06

最终 artifact 保持 `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4`；本轮没有生产源码变化、没有 commit/push/tag。

`tc-mixed-plan` 首个 final-runner 失败的根因不是 25/45 秒窗口错过，而是 harness 错误假定 durable `blocked` 会在 batch 内自发成为 live projection。成功复跑证据中 durable audit 明确有 B `running→blocked`（seq 24）再到 `implemented`（seq 25），但 Session projection stream 从 revision 7 的 `running` 直接跳到 revision 8 的 `implemented`，没有 blocked frame。实际链路为：`coordinator.ts` 的 `taskProgress` 只提交 durable 状态并刷新内部 authority；`service.ts` 只在 turn/model/approval/control 等合法边界 append projection。该流程中下一个业务状态是 `implemented`，因此不存在非干扰性的中间 `blocked` 投影帧。实跑还证明用户 observation prompt 不是中性边界：它会被记录为 `user-steering` 并取消 activation/interruption batch，不能用于证据。修复后脚本在 blocked durable transition 后、25 秒 hold 前写真实 workspace marker，driver 同步该 marker 并诚实捕获仍显示的 `running` 投影（surface `plan-state-accepted-running-during-blocked-write-live`）；51 条业务断言没有降低。复跑结果：**51/51 PASS**，日志 `.work/m8-b2/evidence-logs/final-m7-tc-mixed-plan-2.log`。

`archive-lifecycle` 的 0-output 根因是该文件历史上只是被 `m7-uninstall.mjs` import 的模块，直接 `node` 执行没有入口。已增加真实 direct-execution entrypoint；复跑结果：**97/97 PASS / 1 N/A**，日志 `.work/m8-b2/evidence-logs/final-archive-lifecycle-2.log`。final runner 继续使用同一命令，并新增 zero-PASS 防护：scenario step 即使 exit 0，只要没有任何 `[PASS]` 行也计为失败；artifact identity 与 visual index 两个 utility step 显式豁免。

无效的 user-steering 实验视觉行已从 final visual root 移除；重新生成索引后为 119 deduplicated final-artifact entries / 151 raw records、27 surfaces、78 measurement rows、56 comparison groups、0 deviations。最终 visual root 中 blocked-window 证据诚实命名为 `running-during-blocked-write`，不伪造 blocked 像素。

## Execution Log — 2026-12-06 documentation closure

**Final status: IMPLEMENTATION COMPLETE / READY FOR MAINTAINER REVIEW; Maintainer Acceptance = PENDING; final formal verification record = FR-B2 run 2 PASS (sealed run 00c95c24…); M8-B3 = NOT AUTHORIZED.** Canonical evidence and closure analysis moved to [m8-b2-verification-report](../../reference/m8-b2-verification-report.md)。本 Plan 保持 active，不重复维护证据矩阵。

冻结 artifact = `76848bfd22c92a7f7a9dbc230ec80cf64b28b9559cf7aa38e8a9b51b04af93c4`（509,888 B / 120 members）；最终 E3 修正后 oracle 矩阵、单 artifact 视觉矩阵、changed-code exact 100%×4 与已知限制以验证报告为准。首次 formal run 的两项 stats resize changed-code 缺口已由 2 个 test-only 行为测试关闭；新的 formal sealed run 尚未执行。未 commit / push / tag；真实付费 provider 未使用。

## Closure — 维护者最终阶段性签收（2026-12-06）

本 Plan 已按仓库 Plan 生命周期归档至 `docs/plans/completed/`。

正式结果：

```text
B2-A Approval    = COMPLETED / PASS
B2-B Recovery    = COMPLETED / PASS
B2-C Global Plan = COMPLETED / PASS WITH APPROVED EVIDENCE BOUNDARY
B2-D Statistics  = COMPLETED WITH DEFERRED REMEDIATION
B2-E Integration = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS

M8-B2 = COMPLETED
Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS
```

- DEC-B2-01～06 正式入库：[m8-b2-design-decisions](../../reference/m8-b2-design-decisions.md)。
- 新 Finding：[M8B2-D-F01](../../reference/m8b2-d-f01-statistics-information-architecture.md)（OPEN / M8-B3 强制整改）。
- B2E-01～40 原始验收对账、最终 formal run、七指纹、证据边界与限制：[m8-b2-verification-report](../../reference/m8-b2-verification-report.md)。
- M8-B3 强制义务保持：M8B1-D-F01 Native Control Placement、M8B2-D-F01 Statistics Information Architecture、Agent Team TeamBoard。
- M8-B3 = **NOT AUTHORIZED / NOT STARTED**；Final M8-B UI Acceptance = **BLOCKED**；G8-03 = **NOT PASSED**。

本签收是 M8-B2 阶段性签收，不降低原始安全、业务或 UI 最终合同。

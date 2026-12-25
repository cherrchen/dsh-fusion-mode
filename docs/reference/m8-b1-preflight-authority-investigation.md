# M8-B1-PRE 补充调查 — ARCH-02 输入权威与 ARCH-03 配置权威专项报告

| 文档属性 | 内容 |
| :--- | :--- |
| 工作包 | M8-B1-PRE 补充（AUTH round）；不新增 Milestone，不进入 B1-A～E |
| 仓库 / 基线 | `dsh-fusion-preset` / `main`；HEAD `d95eeeb7cafad116b347c3b7c18b31c626252df6`（工作树仅含未提交的 B1-PRE 文档） |
| DSH 基线 | 精确 `0.2.2-rc.5`（334 个 `@deepseek-ai/dsh*` 包；上游 tag `dsh-v0.2.2-rc.5` = commit `9c2670d3bce5275e0d1610272958121af87787bb`） |
| 日期 | 2026-12-04 |
| 状态 | **补充调查完成**；结论见 §1。三项架构裁决（ARCH-01/02/03）仍由维护者决定，本轮不改写 ADR-0036，不 commit/push/tag/release |
| 权威关系 | 本文件是 ARCH-02/ARCH-03 专项调查的权威入口；综合结论仍由 [m8-b1-preflight-report.md](./m8-b1-preflight-report.md) 汇总。许可证矩阵与依赖闭包附件不变 |
| 后续裁决（2026-12-04） | 维护者选择 **Mapping A**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）：ARCH-01 = NOT APPLICABLE TO SELECTED ARCHITECTURE；ARCH-02 = AVOIDED BY SELECTED ARCHITECTURE；ARCH-03 原合同 = **SUPERSEDED BY APPROVED ROLE AUTHORITY CONTRACT**；**ARCH-03 Production Remediation = NOT IMPLEMENTED**。本报告的 ARCH-02/03 事实与负面发现保留 |
| 证据 | 原始运行证据 `evidence/m8-b1-preflight/authority-investigation/poc/<runId>/`（gitignored）；装置 `.work/m8-b1-preflight/authority-investigation/`（gitignored，证据目录内 `apparatus/` 有副本） |
| 任务边界 | 只读源码调查 + 隔离 PoC + 文档；无生产代码、无依赖变更、无 Schema/Wire/Handoff 变更、无基线变更、零真实付费 Provider 请求 |

> 阅读提示：本报告把“已观察事实”“源码推导”“尚待验证的推断”分开标注。凡称 `VERIFIED` 的条目都有真实 Host/Chromium 运行或逐行源码证据；仅源码可证者标 `SOURCE-VERIFIED`；没有证据者一律 `NOT VERIFIED`。

## 1. 结论摘要

### 1.1 判定总表（本轮增量）

| 维度 | 判定 | 关键依据 |
| --- | --- | --- |
| **M8-B1-PRE（总体）** | **PASS WITH LIMITATIONS（结论不变；补充调查使两个架构 Finding 的根因与边界闭合）** | ARCH-02/03 均有逐行源码根因与真实运行证据；但两者在 rc.5 均无法仅靠公开接缝获得完整解 |
| **Authority Investigation（本轮）** | **COMPLETED — PASS WITH LIMITATIONS** | AUTH-E01～20 全部有结论；推荐架构与最小上游合同已给出；未实现任何产品功能 |
| **ARCH-01（子槽所有权）** | **OPEN / MAINTAINER DECISION REQUIRED**（沿用，未变） | 本轮未出现推翻 PRE-04 结论的新证据 |
| **ARCH-02（输入权威）** | **ROOT CAUSE ESTABLISHED；rc.5 完整解 BLOCKED BY ARCHITECTURE；rc.5 可行回退方案 VERIFIED WITH LIMITATIONS** | 无公开 fallback 卸载/运行时复用接缝；但 `conversation.blocks` + 自包含派生壳的“用户可见单输入权威”有真实证据 |
| **ARCH-03（配置权威）** | **ROOT CAUSE ESTABLISHED；rc.5 完整解 BLOCKED BY UPSTREAM** | 所有 selection 写经 `AgentModel.select()`、所有全局默认写经 `saveSelection()`，两处均无 hook；owner 浏览器无前置授权/拦截接缝 |
| **Input Authority（单一输入权威）** | **VERIFIED WITH LIMITATIONS（仅限“用户可见输入”）**：R1+R2 方案下，隐藏原生壳被 public `conversation.blocks` 置为 inert；粘贴/拖放/焦点路径被关闭 | 本轮 PoC：接管中 document paste 被隐藏壳接收（负向证据）；block 后同一 paste 不再被接收，clear 后恢复（正向/负向对照） |
| **Native Runtime Reuse** | **PARTIAL / VERIFIED WITH LIMITATIONS** | 公开面 `InputState + InputActions + SessionInput` 可驱动真实原生 shell（本轮 PoC：draft/submit/附件/持久化全通过同一运行时）；**但** Lexical editor、键盘/触发/粘贴/焦点面不公开 |
| **Native Runtime Exclusivity** | **NOT AVAILABLE ON rc.5（BLOCKED BY UPSTREAM）** | fallback 恒挂载（`overlay:true` 硬编码；无 per-entry suspension 选项）；官方无先例；私有 ledger 操作不可接受 |
| **Configuration Authority** | **NOT SINGLE AUTHORITY（负面发现保留并强化）** | 原生 `/model`、owner RPC、通用 settings RPC、登录初始化均可写 Lead 模型/全局默认；Fusion 路由本身不写全局默认（源码 0 命中） |
| **Global Default Isolation** | **NOT VERIFIED（Fusion 路径自身不写；原生路径仍写）** | Fusion `/fusion route` 链无 `saveSelection`；但 `/model` 与 `settings.*`/登录路径仍写 profile 配置 |
| **Native Command Integration（/model）** | **NOT SUPPORTED（client contribution 不可按 Session 替换/移除）** | `/model` 是 client `commandUi.register` contribution；重名抛错、与宿主命令撞名抛错、无中间件/优先级；宿主命令的 per-Agent 遮蔽机制对它无效 |
| **Owner RPC Integration** | **NOT SUPPORTED（无写前授权/分派接缝）** | 浏览器 = owner；gateway 只对非 owner 调 `remoteAccess.decide`；owner 调用无 interceptor；唯一 /api interceptor 已归 gateway |
| **Recommended Architecture** | **R1+R2（rc.5 可行回退）** 与 **R4+R5（最小上游，首选方向）** | 见 §5/§6；两者都需要维护者裁决；不自行实施 |
| **Upstream Change Required** | **YES（推荐方向）**；若坚持 rc.5-only 则 **NO（回退方案可运行，但需接受限制）** | R4 fallbackRetention + R5 ComposerKeyboard/editor 公开；CA-E `agent/model-select` 写前 bail |
| **ADR-0036 Impact** | **决策正文保持不变；需新增补充 ADR 或冻结实施合同**（ADR-0036 未批准“接管层级/运行时所有权/配置权威写前授权”） | 本报告 §5.3/§10 |
| **B1-A Source Fork Readiness** | **READY WITH CONDITIONS（不变，条件更新）** | ARCH-02/03 裁决 + 上游取向 + 许可/构建/coverage 条件 |
| **B1-C Readiness** | **NOT READY** | 依赖 ARCH-03 裁决；rc.5 无单一配置权威 |
| **B1-A～E / M8-B2～G** | **NOT STARTED** | — |
| **G8** | **NOT RUN** | — |
| **Project Version** | **v0.0.0** | — |

### 1.2 对维护者 10 个问题的直接回答

1. **ARCH-02 是否有优雅、合法、可维护的解决方案？**
   在 rc.5 上：**没有一个能同时满足“零双运行时 + 复用原生运行时 + 公开合同”的方案**。可维护的 rc.5-only 组合是 **R1（chain 条件接管 + 自包含派生 Composer）+ R2（`ctx.conversation.blocks` 将隐藏原生壳置为 inert）**：用户可见输入权威单归 Fusion，但隐藏 shell/editor 仍存活（程序化可写），并且需要 Fork ≈10k 行。真正优雅的方案需要最小上游扩展（R4+R5）。

2. **能否只 Fork Composer View，而复用原生 Runtime？**
   在 rc.5 的**公开合同**下：**不能**。原生 editor 实例、键盘/触发/粘贴/焦点面和 bar inject 都不公开；公开的只有 `InputState + InputActions + SessionInput`（可驱动提交面，但不能绑定编辑器）。运行时对象 `SessionInputShell` 的 `editor` 等成员可从 `ctx.conversation.input.for(actx)` 类型断言得到（INTERNAL-BUT-REACHABLE），但不属于公开合同，不得用于产品架构。

3. **是否能够完全避免双输入权威？**
   rc.5：**不能完全避免“双运行时存在”**（fallback 恒挂载），但可以在**用户可见输入路径**上做到单权威：R2 关闭隐藏壳的编辑/提交/粘贴/拖放/文件选择；本轮 PoC 用真实 document paste 验证了关闭前后差异。程序化 `InputActions`/`setDraft` 仍可写隐藏壳（不作为用户输入途径，但属于残余风险）。上游 R4 才能真正卸载 fallback。

4. **ARCH-03 能否通过 DSH 现有 Mode、Command、RPC 或 Service 接缝解决？**
   **不能。** 唯一“单一漏斗”（`AgentModel.select()`、`AgentDefaultModelConfig.saveSelection()`）没有 hook；`/model` 是 client contribution（不可按 Session 替换）；owner RPC 无前置授权；Agent Preset 只是宿主 Cordis 子树，不能替换根服务、不能进浏览器、不能成为“授权者”。唯一完整路径是最小上游写前 bail（CA-E）。

5. **是否存在同时解决两个 Finding 的统一架构？**
   **rc.5 客户端不存在**“按 Session/Preset 的 Mode-specific Runtime Composition”：客户端插件图在启动时全局装配，per-Session 只有数据/selector；宿主 Agent Preset 是 per-Session 插件子树但只影响 Host，且不能成为模型写授权者。统一解只能由上游同时提供“组合层接缝”（R4/R5/R7）与“模型写前 hook”（CA-E）。

6. **原先约 9,000 行的 Fork 闭包是否仍然必要？**
   **视选择而定**：rc.5-only R1+R2 需要 **≈10.2–10.9k 行**（含 self-contained input shell；PRE-02 的 A 4,313 + F1-shell 1,813 + B-core 4,120 + 适配层）；若上游 R4+R5 落地，Fork 可降到 **≈1.5–2.5k 行**（只派生 view/布局/Fusion 控件，编辑器与提交机复用）。R3（无编辑器、仅公开 InputActions 的降级视图）≈5–6k 但不满足原生行为等价，不作为主路径。

7. **是否能够在 rc.5 上完成全部核心合同？**
   **不能。** 输入权威只能做到“用户可见单权威（有残余）”；配置权威无法闭合（无写前授权）。两项都需要维护者裁决：接受限制 + 登记残余，或请求上游。

8. **如果不能，最小上游改动是什么？**
   (a) **Fallback suspension**：chain 注册选项 `fallbackRetention?: 'keep' | 'unmount'`（默认 keep），仅 ui-slots/ui-renderer 两个包，现有行为不变；
   (b) **Runtime handle**：把 `ComposerKeyboard` 类型公开并让 `SessionInput` 暴露 `keyboard`/（或 `editor`）；shell 已结构满足，运行时无需改动；
   (c) **Model-selection pre-write hook**：在 `AgentModel.select()` append 前增加 `agent/model-select` bail 事件（agent-scope，带 `{agent, selection}`），否决时抛 typed 错误并由 `commands.selectModel` 包装为友好失败（`saveSelection` 不再执行）。
   三者均为通用扩展（非 Fusion 专用），合计约 3 个包的小改动；详见 §6。

9. **推荐采用哪一种架构？**
   **首选（需上游）**：IA-A 的正式化 = 上游 R5（公开 composer runtime handle）+ R4（fallback suspension）+ Fusion chain 派生 view；配置侧 CA-E 写前 hook。Fork 小、单一运行时、可维护。
   **rc.5 回退（无需上游）**：R1+R2（自包含派生 Composer + `conversation.blocks` 隐藏壳 inert），保留残余风险并登记；B1-A 可在此前提下推进，但 B1-C/UI-C04 的“单一配置权威”必须由维护者限定口径（产品 UI 唯一入口 + 残余 API 登记）。
   **不推荐**：全局遮蔽、DOM/CSS 伪装、Monkey Patch、私有 ledger 操作、类型断言取 editor。

10. **正式 B1-A 前还需要维护者批准哪些事项？**
    见 §10：ARCH-02 取向（上游 vs rc.5-only R1+R2）、ARCH-03 取向（CA-E 上游 vs 限定 UI-C04 口径并登记残余）、ARCH-01 结构性差异、LIC-01～09、构建依赖授权、coverage manifest 两处配套变更、Hero/Pending 合同冻结。

### 1.3 本轮相对上一轮的新增事实（高价值）

1. **`conversation.blocks` 是 rc.5 真实公开的 per-Session Composer inert 接缝**（`IConversation.blocks.set/storeFor/forget`），官方消费者是 LiveShare viewer（`viewer-session-plugin.ts`）。上一轮 ARCH-02 未列入该缓解手段；本轮用它做了真实 PoC。
2. **隐藏原生壳仍是 document 级粘贴/拖放的合法目标**（overlay 只用 `display:none`，没有 `hidden/inert`；`file-intake.addressable()` 不检查 display），本轮 PoC 观察到接管中 document paste 被隐藏原生 composer 接收（attachmentIds 增长），block 后同一路径被关闭，clear 后恢复。
3. **`ctx.conversation.input.for(actx)` 的返回对象在运行时是 `SessionInputShell`**（公开类型只有 `SessionInput`），其原型暴露 `editor/draftSnapshot/caretSpan/arbitrate/space/paste/bindFilePicker` 等；本轮 PoC `facadeProbe` 记录了 `editorAccess.present=true`。这是内部泄漏，不是公开接缝。
4. **模型选择的单一漏斗无 hook**：全部 selection 写经 `AgentModel.select()`（5 个原生写者 + Fusion），全部全局默认写经 `saveSelection() → configEditor.edit()`；两者都无 ctx/hook/event。`/model` 是唯一 client contribution；宿主命令的 per-Agent 遮蔽机制存在（`dsh-commands`），但无法作用于 client contribution。
5. **浏览器是 owner**：gateway 只在非 owner 时调用 `remoteAccess.decide`；owner 直接 ALLOW；唯一 `connection.rpc.intercept('/api')` 已被 API gateway 占用（重复注册抛错）。owner RPC 无写前授权。
6. **请求时无法改路由**：selection 在 `agent/pre-step` 之前捕获；`agent/request` 改 provider/model/effort 会抛错；`llm/stream` 请求深冻结、`next()` 无参数。唯一“否决”是 `pre-step reject`（吞输入，发生在写之后）。
7. **rc.5 只有 4 处 `renderSlotChain` 调用点，且只有 `conversation.composer` 使用 overlay**——说明 overlay 语义事实上是为这个单一 chain 定制，最小上游扩展的爆炸半径很小。

### 1.4 MSF-10b 补充判定（2026-12-04，Native `/model` Session-aware Presentation）

> 维护者在 MSF round 中追加的定向补充：Fusion Lead Session 中能否让原生 `/model` 显示 Fusion 专属界面并把选择路由到 Fusion Route Command，普通 Session 保持原生。详细证据见 §12。

| 维度 | 判定 | 关键依据 |
| --- | --- | --- |
| Session-aware `/model` Visibility | **NOT SUPPORTED（rc.5）** | 原生 contribution 的 `available` 不可被第三方扩展；无 exclude/filter/suppress API；重复注册抛错；host-only decoration 永不命中 |
| Session-aware `/model` Presentation | **NOT REPLACEABLE（native-owned shell）** | `/model` 的 popupSelect shell/controller 归 ui-commands；第三方不能替换其 options/onSelect；Fusion Session 中 popup 内容与原生一致 |
| Session-aware `/model` Write Authority | **NOT INTEGRABLE** | 原生 `/model` 仍写 native state + native global default；运行证据：Fusion routing 与 native selection 分离 |
| Ordinary Session Compatibility | **VERIFIED** | 原生 `/model` 键盘/补全/popup/选择行为不变；Fusion 专属命令在 Standard Session 不可见（`available=false`） |
| Owner RPC Residual Authority | **UNCHANGED / NOT REDUCED** | owner RPC 直接写 native state + global default，无写前授权；运行复验 |
| Fusion-specific Session-aware Command | **SUPPORTED — VERIFIED WITH LIMITATIONS** | 新增 contribution + `available(session)` + native popupSelect shell + onSelect → `/fusion route`；真实运行 51/51 checks |

**总体**：原生 `/model` 在 rc.5 **不能**变成 Fusion 专属界面，也**不能**仅在 Fusion Session 隐藏/禁用；合法可得的 Session-aware 模型入口只能是**新增 Fusion 专属命令**，它与原生 `/model` 并存，后者仍是**残余第二写者**。Fusion-owned command 的写路由可以做到内部一致并排除全局默认写入；**Strict Single Configuration Authority 仍未达成**。本补充不改变任何 Accepted 决策，不进入正式实施。

### 1.4 MSF-10b 补充判定（2026-12-04，Native `/model` Session-aware Presentation）

> 维护者在 MSF round 中追加的定向补充：Fusion Lead Session 中能否让原生 `/model` 显示 Fusion 专属界面并把选择路由到 Fusion Route Command，普通 Session 保持原生。详细证据见 §12。

| 维度 | 判定 | 关键依据 |
| --- | --- | --- |
| Session-aware `/model` Visibility | **NOT SUPPORTED（rc.5）** | 原生 contribution 的 `available` 不可被第三方扩展；无 exclude/filter/suppress API；重复注册抛错；host-only decoration 永不命中 |
| Session-aware `/model` Presentation | **NOT REPLACEABLE（native-owned shell）** | `/model` 的 popupSelect shell/controller 归 ui-commands；第三方不能替换其 options/onSelect；Fusion Session 中 popup 内容与原生一致 |
| Session-aware `/model` Write Authority | **NOT INTEGRABLE** | 原生 `/model` 仍写 native state + native global default；运行证据：Fusion routing 与 native selection 分离 |
| Ordinary Session Compatibility | **VERIFIED** | 原生 `/model` 键盘/补全/popup/选择行为不变；Fusion 专属命令在 Standard Session 不可见（`available=false`） |
| Owner RPC Residual Authority | **UNCHANGED / NOT REDUCED** | owner RPC 直接写 native state + global default，无写前授权；运行复验 |
| Fusion-specific Session-aware Command | **SUPPORTED — VERIFIED WITH LIMITATIONS** | 新增 contribution + `available(session)` + native popupSelect shell + onSelect → `/fusion route`；真实运行 51/51 checks |

**总体**：原生 `/model` 在 rc.5 **不能**变成 Fusion 专属界面，也**不能**仅在 Fusion Session 隐藏/禁用；合法可得的 Session-aware 模型入口只能是**新增 Fusion 专属命令**，它与原生 `/model` 并存，后者仍是**残余第二写者**。Fusion-owned command 的写路由可以做到内部一致并排除全局默认写入；**Strict Single Configuration Authority 仍未达成**。本补充不改变任何 Accepted 决策，不进入正式实施。

## 2. 范围、方法与判定纪律

### 2.1 范围

- **ARCH-02**：原生 Composer Runtime 架构与所有权；`overlay:true` 真实语义；候选架构 IA-A～IA-E；最有希望方案的隔离 PoC（正向/负向 Oracle、生命周期与 Session 隔离）；ARCH-02 裁决。
- **ARCH-03**：模型选择写权威穷举；`/model` 命令的 Session/Preset 归属；owner RPC 与 Host 侧授权；候选 CA-A～CA-E；配置权威 PoC（正向、绕过、原子性/竞态）。
- **联合**：统一 Mode-specific Runtime Composition 调查；Fork 边界重估；联合架构决策包（含 ADR-0036 影响）。
- **不在范围**：正式产品实现、Composer Fork 落地、Model Selector 实施、B1-A～E、ADR-0036 修订、CI/覆盖率基线变更、上游 PR。

### 2.2 方法

1. **精确 rc.5 源码审计**：全部 `@deepseek-ai/dsh*@0.2.2-rc.5` 安装包 `src/`（334 包）逐行检索与阅读；关键文件逐行引用（见各节与附录）。
2. **独立交叉审计**：两个只读子审计分别覆盖 ARCH-02 组合接缝（`seam-hunt`）与 ARCH-03 写权威（`ca-audit`），产出 `seam-report.md` / `write-matrix.md` 作为交叉证据（子审计不运行 Host；其源码结论由本报告复核后采用）。
3. **真实 Host + Chromium PoC**：DSH 精确 `0.2.2-rc.5` Web Host（隔离 `DSH_HOME`、Scripted Provider、真实 Chrome、M7 Managed Browser / RunContext / Lease），AUTH 探针 bundle 通过真实 `dsh plugin add` 安装；两阶段（prep + authority）在真实 Fusion Lead Session 上执行输入/配置权威实验。
4. **区分证据等级**：`VERIFIED`（真实运行）/ `SOURCE-VERIFIED`（逐行源码）/ `VERIFIED WITH LIMITATIONS` / `NOT VERIFIED` / `BLOCKED BY ...`。源码存在不等于公开导出，公开导出不等于可直接复用；运行观察不冒充产品缺陷结论。

### 2.3 判定纪律（本轮执行）

- ARCH-02：把“已通过实验观察到的双挂载”“已观察到的真实状态冲突”“源码推导的潜在风险”“尚未验证的假设”分开写；不把潜在风险写成已发生缺陷。
- ARCH-03：区分用户意图、配置事务、Native State 写入、模型请求解析；不把所有原生 Model State 写入都视为非法（路由执行/恢复是合法内部写入）。
- `/model` 与 owner RPC 的处理必须发生在状态修改前；事后监听/延迟覆盖只记录为防护手段，不能关闭“单一配置权威”。
- 即使 PoC 成功也不把未正式实施的产品问题标为 CLOSED。

## 3. ARCH-02 — 输入权威专项

### 3.1 原生 Composer Runtime 架构与所有权

**源码事实（SOURCE-VERIFIED）**。精确 rc.5 中，Composer 的“运行时”与“视图”并不在同一个对象里：

- `conversation.composer` 是 `chain` slot（owner props `sessionId / session / pendingInteraction`），由 `ConversationContent` 渲染：
  `renderSlotChain('conversation.composer', {...}, { fallback: composerBar, fallbackOnly: sessionId===undefined, overlay: true })`
  （`@deepseek-ai/dsh-client-ui-conversation/src/client/skeleton/ConversationContent.tsx:174-179`；slot 声明 `src/client/apply.ts:350`）。
- 原生 Composer 本体是 `conversation.composer.bar`（single / session-maybe）槽的 `InputBar` 注册；它在**自己的注册处**声明 9 个子槽（attachments/overlay/permission/left/plan/right/model/activity/composer.dock），并通过 per-registration inject 取得 `keyboard: SessionInputShell`：
  `src/client/apply.ts:465-582`（children 声明 `469-477`，inject `479-581`）。
- **输入运行时（不是视图）**：`InputHub` 用 `WeakMap<SessionBinding, SessionInputShell>` 为每个 Session 保留一个 shell，首次解析该 Session 的 input source 时创建（通常发生在 `ctx.uiSession.provide(...).resolve` 物化时，即 bar 挂载之前）：
  `src/client/input/hub.ts:58-60, 75-83, 99-185`；`apply.ts:319-335`（provide：hooks `conversation,input`；props `inputActions`）。
- `SessionInputShell`（package-private）拥有：**Lexical editor**（`DraftEditorRuntime`）、**SubmitMachine**、attachmentIds、notices、lexicon 句柄、draft 持久化 writer、file-picker 绑定；在 Session scope 销毁前不会因 bar 卸载而销毁：
  `src/client/input/facade.ts:1-10, 138-200, 608-617, 629-664`；`src/client/input/editor/runtime.ts:84-135`；生命周期 `hub.ts:155-176`。
- 公开面：`InputState`（draft projection/draftRev/phase/attachmentIds/occurrences/queue/claim）与 `InputActions`（setDraft/insertText/insertQuote/persistDraft/addAttachments/removeAttachment/pruneAttachments/submit/captureInsertion）经 `uiSession.provide` 提供给所有 session-scope Slot 组件（`contract/input.ts:258-326`；`contract/slots.ts:395-411`）；`ctx.conversation.input.for(actx)` 返回 `SessionInput`（`contract/input.ts:184-239`；`service.ts:40-42`）。
- `ComposerKeyboard`（editor/submit(mode)/steerQueue/paste/caretSpan/arbitrate/space/dismissPopup/bindFilePicker）**明确 package-internal, never across a plugin boundary**（`contract/draft-editor.ts:67-108`；`hub.ts:196-208`）。
- 视图侧 listener：keymap、键盘 dismissal、wheel、file-picker 绑定、focus/reveal effect 由 `InputBar` 自己的 effect 安装（`skeleton/InputBar.tsx:176-239, 298-322`；`input/editor/view-binding.ts:19-28,69-118,127-166`）；**document 级粘贴路由**由所有已挂载 composer 共享（`input/file-intake.ts:41-98`：document `paste`/`focusin`，首个 target 安装、最后一个卸载；`addressable()` 只检查 `isConnected` 和 `[inert]/[hidden]`，**不检查 display**）；附件拖放 router 随 `ComposerAttachments` 挂载（`@deepseek-ai/dsh-client-ui-attachment/.../drop-events.ts`）。
- `conversation.blocks`：公开的 per-Session Composer inert 注册表 `set(sessionId,{reason}|undefined)/storeFor/forget`（`@deepseek-ai/dsh-client-ui-conversation/src/client/contract/composer-blocks.ts:10-28`；`IConversation.blocks` `service.ts:44-47`）；`ConversationContent` 用它把 bar 以 `{blocked, reason}` 渲染（`ConversationContent.tsx:146-163`），`InputBar` 将其折叠为 disabled/locked（禁止编辑、提交、文件选择、drop 接受）并跳过 focus effect。官方消费者：LiveShare viewer（`@deepseek-ai/dsh-experimental-liveshare/src/client/viewer-session-plugin.ts`），模块注释自称 “the one way another plugin stops a session's input … an affordance, not enforcement”（`input/blocks.ts:1-13`）。

**所有权矩阵（本轮结论）**

| Runtime / State | 创建者 | 生命周期所有者 | 作用域 | 读取者 | 写入者 | 停用机制 | 公开接缝 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Lexical editor + draft 真值 | `SessionInputShell` 构造 `DraftEditorRuntime` | Session binding scope（hub effect） | 每 Session | bar 视图；shell 内部 | shell 内部（edit/insert/paste/setDraft） | 仅 Session scope 销毁；bar 卸载不会销毁 | **无**（editor 仅 bar inject；`SessionInput` 类型不含） |
| SubmitMachine（phase/claim/attempt） | shell 构造 | Session scope | 每 Session | shell / InputState | shell 内部 | 同上 | `InputActions.submit()`（单一入口投影） |
| attachmentIds（浏览器 draft 归属） | shell | Session scope | 每 Session | `InputState` | `InputActions.addAttachments/removeAttachment/prune` | Session scope | **公开**（唯一 owner 语义） |
| draft 持久化（localStorage `dsh.conversation.<sessionId>`） | shell + ConversationSession 绑定 writer | Session scope | 每 Session | reload 种子 | shell 的 persistDraft（publish 时） | 解绑 writer | 读：无公开；写：`persistDraft()` |
| notices / lexicon / filePicker | shell | Session scope | 每 Session | bar | shell / bar bind | Session scope | `notify()`；filePicker 为 bar-internal |
| keymap / focus / wheel / 键盘 dismissal | `InputBar` effect | bar mount | 每 bar 实例 | — | 编辑器事件 | bar unmount | **无** |
| document 粘贴路由 | 首个挂载 bar 的 `registerFileIntake` | 首个 target 安装、最后 target 卸载 | 浏览器文档，跨 Session | 所有 bar target | 路由到“最后 focus 的 target，否则 main occurrence” | 所有 bar 卸载 | 仅 bar inject |
| document 拖放路由 | `ComposerAttachments` | 附件视图 mount | 浏览器文档 | 所有附件视图 | 同上 | 附件视图卸载 | 仅 bar 子槽 |
| Composer inert block | 任意插件（`conversation.blocks`） | Session（可 clear） | 每 Session | ConversationContent/InputBar | **公开 API** | clear | **公开** |
| Composer chain election | slot ledger | root | 每 Session（select 输入） | 渲染器 | 各 entry 注册 | 注销 entry | **公开**（chain） |

**关键结论**：原生 Composer 的“运行时”属于 **Session binding**，而“用户可交互的输入面”属于 **bar 视图**；两者生命周期不同。因此 (a) bar 卸载不会销毁 editor/draft（上游 R4 可行且不丢草稿）；(b) bar 隐藏（overlay）时 editor 仍存活，但**用户难以聚焦隐藏 editor**（本轮 PoC：display:none 下 `focus()` 无效）；(c) 但 document 级粘贴/拖放路由**仍会命中隐藏 bar**（本轮 PoC 真实观察到，见 §3.4）；(d) `conversation.blocks` 是 rc.5 唯一公开的 per-Session “让 bar 用户不可输入” 的接缝。

### 3.2 `overlay:true` 的真实语义与官方先例

**观察（SOURCE-VERIFIED + 运行）**：`overlay` 是 `renderSlotChain` 的 owner 参数，不是 entry 属性；rc.5 只有 `ConversationContent` 的 `conversation.composer` 使用它（全安装树 4 处 `renderSlotChain` 调用点）。语义（`@deepseek-ai/dsh-client-ui-renderer/src/client/scoped-slots.tsx:1512-1531`）：

```text
if (!opts?.overlay) return elected ?? <>{opts?.fallback ?? null}</>
return (<><Anchor data-chain-overlay-fallback={slotKey} style={{display: elected===null?'contents':'none'}}>{fallback}</Anchor>{elected}</>)
```

即：**fallback 永久挂载，仅 display 切换**；all-decline 时显示 fallback；elected component 只收到 `{...ownerProps, matched}`，**拿不到 fallback/children**。`fallbackOnly: sessionId===undefined` 时完全不解析 chain。

**官方先例（全部“保留 fallback”，没有“卸载 fallback”的先例）**：

| Entry | 包 | priority | select 依据 | 接管时 fallback | 备注 |
| --- | --- | ---: | --- | --- | --- |
| ApprovalPanel | `ui-approval` | 1 | `pendingInteraction instanceof PendingApproval` | 保留隐藏 | 真实审批可达性依赖它 |
| QuestionComposer | `ui-user-questions` | 0（默认） | `PendingQuestion` | 保留隐藏 | 自己声明子槽 `conversation.plan-review.actions` |
| ReadOnlyComposer（Subagent） | `ui-subagent` | -10 | `owner.session.subagent` | 保留隐藏 | 最接近的“整壳接管”先例；不处理双壳 |
| ApplicationApproval | `dsh-cua` | -1 | CUA question intent | 保留隐藏 | 可选插件 |
| Fusion Sidekick ReadOnly | 本仓库 | 0 | agentPreset==='fusion-sidekick' | 保留隐藏 | M7 既有 |

**未找到**：任何 entry 级 fallback 悬挂/卸载选项、任何能让 elected entry 请求卸载 fallback 的 API、任何官方“fallback 不挂载”先例、任何 per-Session bar 替换接缝。SlotRegistry 无 hide/unmount/abdicate 公开方法。私有 ledger / `_core.reportEntryError` 可运行时触达但**不可接受**（ADR-0036 禁止，且无失效通知）。

**结论**：`overlay:true` 的设计目的确实是“保留草稿/DOM 状态”（overlay doc 明说），但它同时保留了**整个隐藏 bar 的用户输入面**（粘贴/拖放/文件选择）与焦点尝试；这不是“复用”，而是“让两套输入同时存在于 DOM”。R2（`conversation.blocks`）是 rc.5 上唯一公开手段把隐藏 bar 变为用户不可输入；真正的卸载需要上游 R4。

### 3.3 候选架构 IA-A～IA-E 调查

| 候选 | 结论 | 依据摘要 |
| --- | --- | --- |
| **IA-A：Native Runtime + Forked View** | **公开合同下 NOT AVAILABLE**；**部分公开（A12）VERIFIED WITH LIMITATIONS**；完整“只换视图”需要上游 R5 | 无公开 component/factory/render-prop/handle；`InputBar/DraftEditor/ComposerContentEditable/SessionInputShell` 只在 ui-conversation 内部；`ComposerKeyboard` 不导出；bar child 无 inject 声明。公开可得的只有 `InputState/InputActions/SessionInput`（不能绑 editor/keymap/paste/chips）。运行时泄漏（`input.for()` 返回 `SessionInputShell`，原型含 `editor`）已验证，但属 INTERNAL-BUT-REACHABLE，不采用 |
| **IA-B：条件互斥 Runtime Takeover** | **NOT AVAILABLE ON rc.5（BLOCKED BY ARCHITECTURE/UPSTREAM）** | 无 per-entry suspension；bar 是 single slot，遮蔽全局；factory 不可重注册、children 不可重声明；无 per-Session registration predicate；无官方 unmount 先例 |
| **IA-C：原生 Runtime 保留但严格非活动** | **rc.5 唯一可落地路径；VERIFIED WITH LIMITATIONS（用户可见输入）** | editor 不可用户聚焦（PoC）；但 document paste/drop 仍命中隐藏壳（PoC 负向证据）；`conversation.blocks` 可关闭编辑/提交/文件选择/paste/drop（PoC 对照）；程序化 `InputActions/setDraft` 仍可写 shell（残余） |
| **IA-D：更适当的原生组合层** | **未发现** | hoc 只有 `conversation.hero.frame`（包裹整个 scroll body，root scope，不按 Session 分派）、markdown fence、sidebar action；`conversation.content` factory 的 local slots 只有 views/widthControls；`conversation.composer.bar` 全局 single；官方 slot catalog 对 composer 两个 seat 均标注 `slotInject: ''`、bar `replaceRisk: 'shadows-shipped-ui'` |
| **IA-E：最小上游扩展合同** | **SUPPORTED（推荐方向）** | R4（fallbackRetention）+ R5（ComposerKeyboard/editor 公开）+ 可选 R6/R7；爆炸半径小（只有 1 个 overlay consumer） |

**新发现（相对上一轮）**：

1. `conversation.blocks` 是公开 per-Session inert 接缝（上一轮未列），且官方 LiveShare 已用；
2. 隐藏壳仍是 document paste/drop 目标（真实用户可达路径，PoC 已证）；
3. `input.for()` 运行时泄漏 `SessionInputShell`（`facadeProbe` 记录 `editorAccess.present=true, root=bound`）；
4. `ComposerBarInjected` 类型导出但 `ComposerKeyboard` 不导出；composer seat 的官方 catalog 无 inject face；
5. `./src/*` 导出 + 随包 src **不**能用于浏览器插件深导入（client module table 只解析 package row/client.js/factory），因此“直接 import 内部模块”也被关闭；
6. 只有 4 处 `renderSlotChain` 调用，只有 composer 使用 overlay → 上游 R4 的兼容风险低。

### 3.4 IA 实验（真实 Host + Chromium）

**装置**：AUTH 探针 bundle（`dsh-fusion-m8b1-auth-probe`，经 `pnpm pack` + 真实 `dsh plugin add`）注册一个 priority 2 的 `conversation.composer` chain entry；其派生视图在公开面上做实验（`data-auth-textarea` + textarea Enter → `inputActions.submit()`），并通过 `window.__AUTH__` 暴露只读观测与诊断操作（`setText/submit/addDraftFile/pasteFile/rpcSelectModel/facadeProbe/execCommand/setBlock/clearBlock`）。真实 Fusion bundle 来自当前构建（`9535513c…`，与 M8-A 参考件一致）；scripted provider `mock`；隔离 `DSH_HOME`；真实 Chrome。**零真实付费 Provider 请求**。

**正向 Oracle（本轮真实运行）**：

| ID | Oracle | 结果 |
| --- | --- | --- |
| AUTH-IA-P1 | 派生视图写入公开 `InputState`：`setDraft` 后 `input.draft` 等于写入值，且隐藏原生 editor DOM 文本同步、localStorage 草稿同步 | **PASS**（`AUTH-HYBRID-1`；draftRev 前进；hidden nativeEditorText 同步） |
| AUTH-IA-P2 | 派生视图 Enter 触发原生 SubmitMachine：真实产生一次合法 Session Prompt，接受后清空 native draft/editor | **PASS**（`AUTH-HYBRID-DONE` 回复；draft=''；nativeEditorText=''） |
| AUTH-IA-P3 | 附件单一归属：公开 `createDrafts + addAttachments` 加入 1 个 attachment，提交后由原生 shell 接受并清空 | **PASS**（upload ready；提交后 attachmentIds=[]） |
| AUTH-IA-P4 | 同一时刻唯一有效 draft writer（本轮交互）：`InputState` 由唯一 shell 发布，派生视图仅经公开 actions 写入 | **PASS（本轮交互范围）** |
| AUTH-IA-P5 | 隐藏原生 editor 在 overlay 下不可被用户聚焦（display:none 下 `focus()` 不生效） | **PASS**（focused=false） |

**负向 Oracle（本轮真实运行）**：

| ID | 场景 | 结果 |
| --- | --- | --- |
| AUTH-IA-N1 | 接管中在 document 上派发带文件的 `paste`（非 editable target） | **观察：被隐藏原生 composer 接收**：`attachmentIds` 从 0 变 1（`defaultPrevented=true`）。这是 **真实存在的双输入路径**，不是推断 |
| AUTH-IA-N2 | 设置公开 `conversation.blocks`（inert reason）后同一 paste | **PASS：不再被接收**（attachmentIds 不变） |
| AUTH-IA-N3 | clear block 后同一 paste | **PASS：恢复接收**（对照证明 R2 确实关闭该路径，而非 paste 机制整体失效） |
| AUTH-IA-N4 | 通过公开 `SessionInput.setDraft` 写隐藏 shell（程序化） | **观察：隐藏 editor/InputState 仍被写入**（残余风险；非用户输入路径） |

**生命周期 / Session 隔离**：Standard Session 在 authority 阶段新建后仍为真原生 Composer（`probe=null, nativeCard=true`）；Fusion Lead 在隐藏/恢复之间切换、entry 重新挂载后派生视图恢复；PRE-03 的 Standard/PTC/Minimal/Hero/Sidekick/Subagent/reload/reconnect 结论未被本轮推翻（本轮未重复全套生命周期矩阵）。**未覆盖**：Host 重启（沿用上一轮 NOT VERIFIED）、双 Fusion Lead 同屏、Sidekick 与本轮派生视图同屏交互。

### 3.5 ARCH-02 裁决

- **Root Cause**：原生 Composer 的 runtime 属于 Session binding，而输入面属于 bar 视图；`overlay:true` 为保留草稿而永久挂载 fallback，因此接管后仍存在第二套**用户可达**输入路径（document paste/drop、文件选择、焦点尝试），且 chain entry 没有公开的 runtime/editor 复用面。不是“隐藏即安全”。
- **已确认现象**：双挂载（fallback 恒挂载 display:none）；隐藏 editor 不可用户聚焦；隐藏 bar 仍接受 document paste（本轮）；隐藏 shell 可被公开 `setDraft` 写入（本轮）；官方 chain entries 全部依赖 overlay 保留 fallback。
- **已确认风险**：粘贴/拖放误入隐藏草稿（本轮为**已观察**，不是潜在）；若派生 Composer 自包含 shell，则草稿/附件/提交机存在第二套状态（源码推导 + 上一轮结论）；焦点恢复/卸载恢复的行为差异。
- **未确认风险**：Host 重启后的双壳状态；移动端键盘行为；第三方 Composer 扩展在派生视图内的可见性（ARCH-01 范围）。
- **可行候选**：R1（自包含 fork + chain 接管，rc.5 可用）、R1+R2（加 `conversation.blocks`，rc.5 用户可见单权威，本轮验证）、R4+R5（上游，首选）、R6/R7（上游备选）。**排除**：全局遮蔽、DOM/CSS/Monkey Patch、私有 ledger、深导入/类型断言取 editor。
- **推荐**：优先请求上游 R4+R5（把派生视图变成“只换 View、复用唯一 runtime”的合法架构）；若维护者要求 rc.5-only，则采用 R1+R2，并显式接受“隐藏 shell 存活 + 程序化写残余 + ≈10k 行 Fork”，同时把 paste/drop 纳入 B1-A 隔离 PoC 的强制负向 Oracle。
- **是否需要上游支持**：**是**（完整解）；rc.5-only 回退无需上游但需维护者接受限制。
- **是否阻塞正式源码 Fork**：**是（条件性）**——R1+R2 下可开始，但必须先冻结“hidden-shell inert + paste/drop 负向 Oracle + 卸载恢复”合同；上游路线下需先取得版本承诺。

## 4. ARCH-03 — 配置权威专项

### 4.1 模型选择写入权威穷举（CA-01）

**单一漏斗（SOURCE-VERIFIED，逐写者核对）**：

- **所有 Session 模型选择状态写**都经 `AgentModel.select()` → `session.append('model/selection', …)`（`@deepseek-ai/dsh-agent/src/model-selection.ts:112-120`）。写者全集：`session/selectModel` Remote（`@deepseek-ai/dsh-api-session-controller/src/commands.ts:179`）、ACP session config（`dsh-acp/src/model-control.ts:70,81`）、SDK JSON-RPC resume（`dsh-sdk-jsonrpc-server/src/server.ts:590`）、headless resume（`dsh-headless/src/index.ts:381`）、agent-loop 声明式 `agents[]`（`dsh-agent-loop/src/index.ts:382`）、以及本仓库 Fusion（`packages/host/src/service.ts:1627,3852,4164`）。**没有第二个 append 点**。
- **所有全局默认写**都经 `AgentDefaultModelConfig.saveSelection()` → `configEditor.edit()`（`@deepseek-ai/dsh-agent-default-model/src/index.ts:82-94`；`@deepseek-ai/dsh-config-editor/src/index.ts:87-153`）。原生调用者：`SessionController.selectModel`（后台，`commands.ts:180-184`）、`SessionController.initializeDefaultModel`（登录，`src/index.ts:326-341`）；通用 settings RPC（`dsh-settings/src/index.ts:302-391` + `api-settings-controller/src/index.ts:151-185`）可写任意 active entry 的 volatile 字段（含 `agent-default-model` 的 provider/model），`settings.openSettingsDocument` 可打开 profile patch 手改。
- **两处漏斗都没有 hook**：`AgentModel.select` 无 ctx/guard（`model-selection.ts:98-121`；契约说明 caller owns validation），`session.append` 是 post-commit 事件（`dsh-session/src/index.ts:66-79,853-871`），`saveSelection` 无前置校验。
- **请求时解析**：selection 在 `agent/pre-step` 之前被 `this.model.current()` 固定（`dsh-agent-loop/src/agent.ts:294`），`agent/pre-step` payload 的 `modelSelection` 只读，只能改 messages 或 `reject`（`agent.ts:302-318,350-357`；`dsh-agent/src/runtime-types.ts:138-146,339-351`）；`agent/request` 若改 provider/model/effort 会**抛错**（`agent.ts:636-646`）；`llm/stream` 看到的是深冻结请求，`next()` 无参数、只能读取/短路/抛错（`dsh-llm/src/index.ts:63-76,1014-1032,1185-1199`；`cordis/src/events.ts:246-261`）。**结论：rc.5 没有“请求前把选择换成 Fusion 路由”的合法 hook；官方文档化的改变方式就是提前 `agent.model.select()`（runtime-types.ts:363-366）**。
- **恢复/re-bind**：`AgentModel.current()` = 已记录 `pending ?? lastUsed`，否则 live `AgentOptions`；SessionController 的 AgentOptions 是动态 getter 读 `agentDefaultModel.currentSelection()`（`api-session-controller/src/agent.ts:453-461`）。恢复 setup 先安装 model selection、再过 preset mount（`agent.ts:261-318`）；Fusion `bindAgent` 在 resume 前应用 route 快照（`packages/host/src/service.ts:3639-3668,3849-3862,4163-4169`）。持久 Session 的模型状态 = log 投影；重启不改变。

**写入权威矩阵（压缩版；完整 16 行见子审计 `write-matrix.md` §5）**

| # | Entry Point | Caller | Scope | 写入对象 | 写全局默认 | 写前校验可扩展 | 条件分派 | 证据 |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `/model` popupSelect `onSelect` | 浏览器 owner | 单 Session | `model/selection` | **是**（side effect） | 否 | 否 | `client-ui-model-selection/src/client/index.ts:125-166`；`directory.ts:92-129` |
| 2 | Composer seat `conversation.input.model` | 浏览器 owner | 单 Session | 同上 | 是 | 否 | 否 | `index.ts:169-195`；`ModelSelect.tsx:370` |
| 3 | Remote `session/selectModel` | owner（浏览器/任何 owner client） | 单 Session | 同上 | 是 | 否（仅原生 requireModel/resolveCallConfig） | 否 | `api-session-controller/src/commands.ts:166-195` |
| 4 | Remote `session/initializeDefaultModel` | 登录 UI | 全局部署 | profile 配置 | 是（本体） | 否 | 否 | `api-session-controller/src/index.ts:326-341` |
| 5 | 通用 settings update/mutate/replace | owner settings RPC | 全局部署 | 任意 active entry volatile 字段（含 agent-default-model） | 是 | 否 | 否 | `dsh-settings/src/index.ts:302-391` |
| 6 | `settings.openSettingsDocument` | owner（桌面原生编辑器） | 全局部署 | profile patch 文本 | 是 | 否（外部编辑器） | 否 | `api-settings-controller/src/index.ts:160-185` |
| 7 | `agent.model.select()`（进程内公开写 API） | 同进程插件/驱动 | 单 Agent | `model/selection` | 否（除非另调 saveSelection） | 否 | 否 | `dsh-agent/src/model-selection.ts:98-121` |
| 8 | agent-loop 声明式 `agents[]` | cordis.yml 部署配置 | 指定 Agent | 启动/resume 时 selection | 否 | 否 | 仅启动时 | `dsh-agent-loop/src/index.ts:372-383` |
| 9 | ACP / SDK / headless resume | 各 driver | 单 Session | `model/selection` | 否 | 否 | 仅 resume/启动 | `dsh-acp`、`dsh-sdk-jsonrpc-server`、`dsh-headless` |
| 10 | Fusion bind/route/resume | Fusion 插件 | Lead/Sidekick Agent | `model/selection` + 自库 route_overrides | **否（有意不写）** | 仅 Fusion 自路径 | 是（Fusion 自己） | `packages/host/src/service.ts:1606-1635,3639-3668,3849-3862` |

**非法/不可行路径（已核实不存在）**：owner RPC 拦截（gateway 仅非 owner 走 policy；owner=ALLOW；唯一 /api interceptor 已占用）；给 owner 注册 policy（类型排除）；替换根 `sessionController`/`agentDefaultModel`（同 realm 重复 provide 抛错）；追加/覆盖 `/model` client contribution（全局 Map、重名抛错、无中间件）；注册同名宿主命令（与 contribution 撞名在候选合成时抛错）；拦截 `Model.select`/`Session.append`（无 hook）；Preset 携带 route（`PresetDefinition` 无 route 字段）；Preset 给浏览器加插件（client graph 只来自 host loader rows）。

### 4.2 `/model` 命令的 Session/Preset 归属（CA-02）

- `/model` **不是宿主命令**，而是 `@deepseek-ai/dsh-client-ui-model-selection` 的 **client contribution**：`ctx.commandUi.register({name:'model', available: session => sessions.subagentAddress(session.sessionId) === undefined, ui:{kind:'popupSelect', options/onSelect}})`（`src/client/index.ts:125-166`）；onSelect → `ModelDirectory.select` → `ctx.remote.session.selectModel`（`directory.ts:92-129`）。Composer seat 也调用同一 directory。
- **client contribution 不能按 Session 替换/移除**：注册表是全局 `Map`，重复名抛错（`ui-commands/src/client/service.ts:139-149`）；与宿主目录撞名在候选合成时抛错（`:236-240`）；`decorate()` 只能装饰**可解析的宿主命令**（`contract.ts:116-132`）；无 middleware/priority；注册 disposer 只归注册 fiber。
- **宿主命令确实支持 per-Agent 作用域与遮蔽**：`commands.register` 按调用 ctx 的 scope 落 layer；`view(agent)` 沿 scope 链 merge，最近 scope 覆盖 global 同名；JSDoc 明示 per-agent variant 应挂到 `agent.ctx` 下的 command-injected plugin（`@deepseek-ai/dsh-commands/src/index.ts:256-300,314-330,469-472`；`@deepseek-ai/dsh-scope/src/store.ts:201-217`）。**但这对 `/model` 无效**：`/model` 是 client contribution，不是宿主命令；Fusion preset 即使注册一个 per-preset 宿主 `model` 命令，也会与原生 contribution 撞名而在菜单合成时抛错。
- `available(session)` 谓词只由注册方固定，第三方不能追加/覆盖；`sessions.subagentAddress(sessionId)===`undefined 是唯一条件。Sidekick（subagent）因此不可用 `/model`（native 限制）。

**结论**：rc.5 上无法通过合法的 Session/Preset 配置“不加载原生模型命令提供者”；也无法“只针对 Fusion Session 注册同名命令的适配实现”。只能在 Fusion 自有 Composer 的**自有裁决层**拦截（若采用自包含 fork），或接受原生 `/model` 仍可被输入；两者都不是“原生命令权威”的解决。

### 4.3 Owner RPC 与 Host 侧授权（CA-03）

- 浏览器 Peer **硬编码为 owner**（`@deepseek-ai/dsh-client-connection/src/rpc-host.ts:94,169-173`）；gateway 只在 `principal.kind !== 'owner'` 时解析资源并调用 `remoteAccess.decide`（`dsh-api-gateway/src/index.ts:802-826`）；`decide()` 对 owner 直接 ALLOW（`dsh-api-remote-access/src/index.ts:199-222`），`registerPolicy` 类型排除 owner（:153）；`connection.rpc.intercept('/api')` 每通道只允许一个，已被 gateway 占用（`rpc-host.ts:279-301`；gateway `:249-254`）。LiveShare 的 endpoint 表把 `session/selectModel`/`initializeDefaultModel` 标为 owner-only（`experimental-liveshare/src/endpoint-classification.ts:102-105`）作为旁证。
- **授权边界（项目应支持的权威边界）**：正常产品操作、DSH 公开命令/RPC、正常插件合法交互、受信任 Host 内部调用。恶意改安装文件/直接改 SQLite/注入宿主代码不属于“配置权威合同”。在此边界内，**公开 owner RPC 造成的正常产品状态不一致必须被承认**：任何浏览器脚本/插件都能调 `ctx.remote.session.selectModel`，且无前置授权。
- **是否存在合法能力扩展合同**：Preset 是宿主 Cordis 插件子树（`PresetDefinition` 只有 id/name/description/order/plugins，无 route；`agent-preset-registry/src/definition.ts:4-11`），可 provide 但必须 isolate（`mount.ts:204-215`），不能替换根服务（`cordis/src/reflect.ts:303-305`），不进浏览器插件图（`dsh-client-modules/src/index.ts:677-696`）。因此 preset 不能成为“其他写者的授权者”。它可以是自己的 Agents 的写者（现状），也可注册 per-preset 宿主命令做自校验——这也是 rc.5 唯一可用的“模式化能力组合”形态，但不覆盖 `/model` 与 owner RPC。
- **可参考的最近似范式**：`dsh-tool-subagent` 的 `SubagentModelSelectionConfig` 策略 + 写前断言（`src/model-selection-settings.ts:54-76`；`model-selection.ts:100-150`）——它是**创建者自有**策略（subagent tool 在创建子 Agent 前校验），不是拦截别人的写。上游 CA-E 可以照此模式提供通用的写前 hook。

### 4.4 候选配置权威架构 CA-A～CA-E

| 候选 | 判定 | 最强证据 | 说明 |
| --- | --- | --- | --- |
| **CA-A Fusion Host 写前授权**（拦截原生 `/model` 与 owner RPC） | **NOT SUPPORTED（对原生路径）** | gateway 仅非 owner 走 policy；owner=ALLOW；无 append/select hook | 只能 post-hoc 监听 `session/event(model/selection)` 再补偿——补偿写入是新事件、全局默认已写，且属“事后纠正”，不满足单一权威 |
| **CA-B Mode/Preset 能力组合** | **PARTIAL** | preset 无 route 字段、不能替换根服务、不进浏览器；宿主命令有 per-Agent 遮蔽 | 可让 Fusion preset 提供自有宿主命令（如 `/fusion`）与自校验写；不能移除/替换原生 client contribution，也不能改 `session.selectModel` 语义 |
| **CA-C 最终请求配置权威** | **改写 NOT SUPPORTED / 否决 PARTIAL** | selection 在 pre-step 前固定；agent/request 改 selection 抛错；llm/stream 冻结只读 | 只能在请求前 reject（吞输入）或抛 turn error；即使否决，selection 事件与全局默认已写，残留仍在 |
| **CA-D 显式拒绝冲突写** | **PARTIAL** | 无 typed denial 接缝；pre-step reject 发生在写后且丢输入 | 若上游 CA-E 提供写前 bail，则“显式拒绝”可行（发生在状态修改前、有真实错误反馈、不影响普通 Session、不写全局默认）。rc.5 自身不可行 |
| **CA-E 最小上游扩展** | **SUPPORTED（唯一完整路径）** | 单一漏斗无 hook；`commands.selectModel` 已能把非 RemoteError 包成 typed 失败（`commands.ts:186-193`） | 在 `AgentModel.select()` append 前加 agent-scope bail（`agent/model-select`，payload `{agent, selection}`）；否决即抛 typed 错误 → `commands.selectModel` 不再执行 `saveSelection`；可选为 `saveSelection` 加同类 hook。1 文件 + 1 构造参数即可覆盖全部写者 |

**事实性修正**：不存在“原生设置页写默认模型”的专用 UI；实际是通用 `settings.update/mutate/replace` 可写任意 active entry 的 volatile 字段 + `settings/openSettingsDocument` 打开 profile patch 手改（`agent-default-model` 以 `settings.configure({auto:false})` 退出自动页）。**Sidekick 例外**：origin=subagent 的 Session 被 `resolveAgent` 拒绝（`api-session-controller/src/agent.ts:170-173,279-281,305-307`；`dsh-subagent/.../child-agent.ts:150`），原生 `/model` 写不了 Sidekick 模型；残留集中在 **Lead Session** 与 **全局默认**。

### 4.5 CA 实验（真实 Host + Chromium）

**主证据 run**：`evidence/m8-b1-preflight/authority-investigation/poc/2026-12-04T05-29-43-414Z/`（真实 Fusion Lead Session；DSH 精确 rc.5；隔离 `DSH_HOME`；真实 Chrome；Scripted Provider；零真实付费请求；Cleanup VERIFIED_CLEAN）。该 run 的 authority phase 有 28 项 check（23 PASS / 5 FAIL）；其中 4 项失败是**本报告在运行时用错 Oracle**（用 `/fusion status` 文本判断路由，而 status 文本不含 routing），1 项是**自动化未完成 popup 点击**；从同一 run 的 `observations` 可直接读出正确事实（下表按 observation 重新判定，并标明原始 check 状态）。

| ID | Oracle | 观察证据（run 05-29-43） | 判定 |
| --- | --- | --- | --- |
| CA-P1 | `/model` contribution 在 Fusion Lead Composer 命令菜单可见 | 命令菜单 listbox 出现“模型 / 选择本会话使用的模型”行（另两个 run 05-26-05/05-27-55 复现）；**popup 打开/行点击未在自动化中完成**（原始 check `model-popup-open` FAIL） | **VERIFIED（命令可达）**；**NOT VERIFIED（popup 交互）** |
| CA-P2 | 原生模型写入：`modelSelection.next` 变为所选模型 | `authority-ca-route-exec`：native next=mock-sidekick；`authority-ca-after-rpc-lead`：next=mock-lead；两次 owner RPC 均返回 `{selected:{provider:'mock',model:...}}` | **PASS（owner RPC 路径）**；`/model` 点击路径未自动化 |
| CA-P3 | owner RPC 残留：页面插件直接 `ctx.remote.session.selectModel({sessionId, provider, model})` 成功 | 同上；`rpc.ok=true`，modelSelection 随之变化（sidekick → lead） | **PASS** |
| CA-P4 | 全局默认污染：原生写路径使 profile `cordis.patch.yml` 出现 `agent-default-model` 行（mock-lead） | `patch-timeline.json`：route 事务时间点在 05:28:15.986，首个 `agent-default-model` 行在 05:28:25.135 出现（在随后 owner RPC 写入之后）；最终 model=mock-lead | **PASS（native 写路径致全局默认写）**；具体归因到 RPC 路径（/model 点击未完成） |
| CA-P5 | Fusion 路由本身不写全局默认 | 05:28:15.986 route 事务成功（`Session lead configuration saved: mock/mock-sidekick`），05:28:25.135 之前 timeline 无 `agent-default-model` 行；源码 `packages/host/src/` 对 `saveSelection/agentDefaultModel` 0 命中 | **PASS（源码 + 时间窗口）** |
| CA-P6 | 请求最终配置跟随 native state 而非 Fusion 路由 | route 后 Fusion `routing.lead.model = mock-sidekick`（`authority-ca-route-exec` observation）；随后 native 选择被写为 mock-lead；`AUTH-CA-REQUEST` 的 capture 记录 `provider=mock, model=mock-lead` | **PASS（capture.jsonl + routing observation）** |
| CA-P7 | 原子性：原生选择已变、Fusion 路由未变的窗口内可发新请求，且无合法 pre-write 拦截 | selection 在 `agent/pre-step` 前固定；`agent/request` 改 selection 抛错；该窗口内真实发送并观察 native 模型生效 | **SOURCE-VERIFIED + 运行观察** |

**原始 check 失败的分类（诚实记录）**：

1. `fusion-route-updates-fusion-authority` / `model-command-leaves-fusion-routing-stale` / `split-native-lead-vs-fusion-sidekick`：FAIL 原因是驱动用 `/fusion status` 文本判断 routing（status 只返回 phase/convergence/epoch/stateVersion，不含 routing）；同一 run 的 `authority-ca-route-exec` observation 明确有 `routing.lead.model=mock-sidekick`。**属 Oracle 缺陷，不是产品失败**；本表已用 observation 重新判定。
2. `model-popup-open`：自动化的“命令菜单 → 点行 → popup”序列未完成（popup 未在观察窗口内出现）；**属自动化限制**；`/model` contribution 在菜单中可见已证。
3. `hidden-native-editor-mirrors`（authority 阶段早期）：页面刚加载时 Lexical root 尚未绑定（`editorAccess.root=unbound`），`setDraft` 后 DOM 文本为空；同 run 后续与另两个 run（含 05-26-05）在 root bound 时该 Oracle 为 PASS。**属时序限制**；报告中有效结论以 root bound 的观察为准。

**限制**：`/fusion route` 通过公开 client `remote.commands.execute` 执行（与 Composer 提交同一宿主命令路径），不是 UI 键盘输入；`/model` 通过命令菜单可达性 + owner RPC 写入验证，popup 点击路径未自动化；Fusion projection 在部分时序读不到（`fusion=null`），以 route-exec observation 与 `/fusion status` 文本互补；未覆盖 Host 重启、多 Lead 同屏、Sidekick 同屏。

**额外观察（重要）**：`/model` 的 `available` 谓词只看 `subagentAddress`，因此 Fusion Lead 永远可用；Composer seat 是 single slot，若用 profile 级 priority 遮蔽会**全局**影响普通 Session（不可接受）。这两者共同证明“靠 Composer Fork 替换选择器”最多移除 seat 入口，不能移除 `/model` contribution 与 owner RPC。

### 4.6 ARCH-03 裁决

- **Root Cause**：模型选择状态与全局默认是**两个独立状态**，唯一的写入漏斗都不暴露 hook；`/model` 是 client contribution（不可按 Session 替换），owner RPC 无写前授权，请求时又禁止改路由。Fusion `/fusion route` 是第三个写者（有意不写全局默认），但不是授权者。
- **完整写入权威图**：见 §4.1 矩阵；`/model` 处理机制见 §4.2；owner RPC 处理机制见 §4.3；全局默认处理见 §4.1/§4.4。
- **请求创建前的最终配置合同**：selection 在 `preStep` 读取并固定；`agent/request` 只能改 controls 且必须保持 provider/model/effort；`llm/stream` 只读。**Fusion 无法在请求前成为最终配置权威**（除非上游 hook）。
- **剩余合法写入路径**：原生 `/model`、owner `session/selectModel`、通用 settings RPC、登录初始化、ACP/SDK/headless resume、Fusion 自身路由/恢复（合法执行状态）。
- **是否真正达到单一配置权威**：**否**。即使 Fork 掉 Composer 内选择器并拦截输入裁决，API 级 owner RPC 与 settings RPC 仍可写；且/或全局默认仍可被这些路径写入。**SP-01 的 NOT SINGLE AUTHORITY 负面发现完整保留并强化。**
- **是否阻塞 B1-C**：**是**。B1-C 的“唯一模型入口 + 单一配置权威”无法在 rc.5 仅靠客户端闭合；必须维护者裁决（CA-E 上游，或限定 UI-C04 口径并登记残余 API），否则 B1-C 只能交付“产品 UI 单入口 + 文档化残余”。

## 5. 联合架构裁决（JA）

### 5.1 JA-01：统一 Mode-specific Runtime Composition 调查

**问题**：DSH 是否存在一个原生机制，能同时提供 Fusion Lead 专属 Composer、输入 Runtime 复用或互斥、Fusion 专属模型选择能力、原生 Host 命令/RPC 的合法路由，且不影响普通 Session 与 Sidekick？

**结论：rc.5 不存在统一客户端机制；Host 侧存在“per-Session Agent Preset 插件组合”，但它与浏览器插件图不连通。**

| 机制 | 真实能力 | 能否解决 ARCH-02 | 能否解决 ARCH-03 |
| --- | --- | --- | --- |
| Agent Preset（`plugins[]` 子 Cordis 插件） | **per-Session Host 插件子树**：`PresetDefinition` 由 `dsh-agent-preset` 行声明，`agent-presets` 在 session/agent scope 里 mount 独立 tree；scope key 绑定 agent；必须 isolate 才能 provide；不能替换根服务；不进浏览器 | 否（client 无 per-Session 组合） | 部分（可做自己的写者/自校验命令；不能成为拦截者） |

### 5.2 JA-02：Fork 边界重估

| 方案 | Fork 内容 | 估算规模 | 运行时实例 | 构建影响 | 维护成本 |
| --- | --- | ---: | ---: | --- | --- |
| R1（自包含派生 Composer，当前设想） | A 4,313（seam 版）+ F1-shell 1,813 + B-core ≈4,120 + adapters | **≈10.2k–10.9k 行** | 2（原生隐藏 + Fusion） | CSS Modules + lexical 系 devDeps + 内联 | 高 |
| R1+R2（rc.5 可行回退） | 同 R1 + `conversation.blocks` 生命周期 + paste/drop 负向 Oracle | 同 R1（+200–300 行） | 2（隐藏壳用户不可输入） | 同 R1 | 高 |
| R3（仅公开 InputActions 的降级视图） | 自绘 editor + 同步层 | ≈5k–6k 行 | 2（互相同步） | 中 | 高（语义不等价，不推荐） |
| **R4+R5（上游首选）** | Fusion View/布局/控件 + 适配；editor/输入机/附件/持久化复用 | **≈1.5k–2.5k 行** | **1** | 小（无 lexical 内联、无 CSS Modules 管线变更） | 低 |

**重新评价**：PRE-02 的 B-core ≈9,081 行估算仍成立且偏保守（未把 input shell 全计入自包含方案）。真正能把 Fork 降到 2k 行以内的是 **R4+R5**；不要为了把 LOC 从 10k 压到 8k 而选语义不等价的 R3。ARCH-01 在 R4+R5 下**部分缓解**（自有子槽 + 公开 runtime handle），但原生/第三方 composer 子槽贡献仍不可直接复用，需上游 R6/R7 或维护者裁决。

### 5.3 JA-03：联合架构决策包

**A. ARCH-02 最终判定**：Root Cause 见 §3.5。已确认现象=双挂载、隐藏 editor 不可用户聚焦、隐藏 bar 接收 document paste（本轮）、隐藏 shell 可被公开 API 写入（本轮）、官方 chain entries 全部依赖 fallback 保留。已确认风险=paste/drop 误入隐藏草稿（已观察）、自包含 fork 第二套草稿/附件/提交状态（源码推导）、焦点/卸载恢复差异。未确认风险=Host 重启双壳、移动端键盘、第三方 composer 扩展可见性。可行候选=R1 / R1+R2 / R4+R5 / R6 / R7；推荐 R4+R5（首选）、R1+R2（rc.5-only）；需要上游（完整解）或维护者接受限制（回退）；条件性阻塞正式 Fork。

**B. ARCH-03 最终判定**：完整写入权威图见 §4.1；`/model` 处理机制见 §4.2；owner RPC 见 §4.3；全局默认处理见 §4.1/§4.4；请求前最终配置合同=selection 在 pre-step 前固定、agent/request 不得改、llm/stream 只读；剩余合法路径见 §4.6；**未达到单一配置权威**；**阻塞 B1-C**。

**C. 联合技术方案**：

```text
首选（需上游）
Host:  route_overrides + /fusion route（不变）
       + 上游 CA-E: agent/model-select bail（Fusion 会话把原生写接管到 Fusion 事务或显式拒绝，不写全局默认）
Client: conversation.composer chain entry（公开）
       + 上游 R5: SessionInput 暴露 ComposerKeyboard/editor（唯一 runtime）
       + 上游 R4: entry 声明 fallbackRetention='unmount'（接管时卸载原生 bar；draft 由 shell 持有）
       + Fusion View / 控件 / 自有子槽；第三方 composer 贡献按 ARCH-01 裁决

备选（rc.5-only）
Client: chain entry 渲染自包含派生 Composer（R1）
       + 挂载时 conversation.blocks.set(sessionId,{reason}) 隐藏壳 inert，卸载/让位时 clear（R2）
       + paste/drop/文件选择/焦点作为强制负向 Oracle；B1-C 仅交付“产品 UI 唯一入口 + 残余登记”
```

**D. ADR-0036 影响**：三选一——(a) 保持不变仅冻结实施合同（仅当选 rc.5-only 且接受限制时成立）；(b) **推荐：补充 ADR/ADR-0037** 冻结接管层级、运行时所有权、fallback 保留策略与配置写前授权；(c) 对 ARCH-03 与“完整 runtime 复用/互斥”而言，当前目标无法在 rc.5 满足，需维护者重新决策。**本轮不自行修改 ADR-0036。**

## 6. 最小上游扩展合同（IA-E / CA-E）

### 6.1 R4 — Chain fallback suspension（ARCH-02 的 (ii)）

- 现状：`overlay` 是 owner 参数，rc.5 只有 `conversation.composer` 使用；fallback 恒挂载；`ChainEntryOptions` 只有 `select/priority`（`ui-slots/src/index.ts:819-887`）。
- 最小改动：chain 注册选项增加 `fallbackRetention?: 'keep' | 'unmount'`（默认 `'keep'`，完全保持现行为）；`register()` 原样保存；renderer 在 chain dispatch 时把 elected entry 的 flag 传入 `renderChainResult`——`'unmount'` 走非 overlay 分支（fallback 不渲染），`'keep'` 保持今天行为。**仅 ui-slots + ui-renderer 两个包**；不改 `overlay` 语义；不影响现有注册。
- 语义要求：elected entry 必须自行渲染等价 Composer；draft 由 Session shell 持有，卸载/重挂不丢（`SessionInputShell` 生命周期已保证）；pending interaction 让位时 fallback 重新挂载。
- 风险：bar 卸载移除 keymap/focus/file-picker/附件 drop；对“派生 View + 复用 runtime”是期望行为，对自包含 fork 则由 entry 自理视图层。
- 替代：R6（native bar 作为 fallback ReactNode 传给 entry）适合“包装而非替换”；R7（selector-routed bar seat，仅 ui-conversation）最小但语义最窄。

### 6.2 R5 — 公开 Composer runtime handle（ARCH-02 的 (i)）

- 现状：`ComposerKeyboard` 存在但不导出（`ui-conversation/src/client/contract/draft-editor.ts:67-108`；`src/client/index.ts:87` 只导出 `ComposerBarInjected`）；`SessionInput`（`contract/input.ts:184-239`）不含 `keyboard/editor`；运行时 shell 已结构满足。
- 最小改动：导出 `ComposerKeyboard` 类型，并在 `SessionInput` 增加 `readonly keyboard: ComposerKeyboard`（或 `readonly editor: LexicalEditor` + 公开 binding 函数）。运行时无需新对象，只涉及类型/re-export 可见性。
- 契约要求：`editor` 每 Session 唯一；派生视图必须通过 `editor.setRootElement` 绑定唯一 contenteditable；不得与原生 bar 同时绑定（R4 解决）。**必须与 R4 成对发布**，否则会出现两个 root binding。

### 6.3 CA-E — Model selection pre-write hook（ARCH-03）

- 现状：`AgentModel.select()` 直接 `session.append('model/selection')`（`dsh-agent/src/model-selection.ts:112-115`）；`SessionController.selectModel` 随后后台 `saveSelection`（`api-session-controller/src/commands.ts:179-184`）。
- 最小改动：在 append 之前加 agent-scope bail 事件 `agent/model-select`，payload `{agent, selection}`；监听者可拒绝（或替换 selection），拒绝时抛 typed 错误；`commands.selectModel` 已能把非 RemoteError 包成 `session/model-unavailable`（`commands.ts:186-193`），**因此 `saveSelection` 不会执行**。可选：`saveSelection` 前同类 hook，用于拦截 settings/登录路径对全局默认的写。
- 覆盖范围：全部 5 个原生写者 + Fusion（同一漏斗）；按 Session/Agent Preset 条件由监听者判断 `agent.session.header.agentPreset` / 绑定；普通 Session 默认放行。
- 语义保证：拒绝发生在状态修改前、有真实错误反馈、不写全局默认；Fusion 可把该写转发到 `route_overrides` 事务（或显式拒绝）。
- 兼容/风险：新增 bail 事件，默认无监听者=现行为；不改 `/model` contribution；不改变 `agent.model.select()` 作为公开写 API 的地位。

### 6.4 必要性证据

ARCH-02：公开面确实无法绑定 editor/keymap/paste/chips（R5 缺失）；fallback 确实无法卸载（R4 缺失）；rc.5-only 只能 blocks + 自包含 ≈10k 行 fork。ARCH-03：所有写路径确实经过两个无 hook 漏斗；owner 确实无前置授权；`/model` 确实是不可替换的 client contribution；请求期确实禁止改路由。因此“在 rc.5 内再找接缝”已无剩余空间；CA-E 是唯一完整解。

## 7. 证据与复现

**主证据 run**：`evidence/m8-b1-preflight/authority-investigation/poc/2026-12-04T05-29-43-414Z/`（prep + authority；真实 Host/Chrome/Scripted Provider；零真实付费请求；Cleanup VERIFIED_CLEAN）。该 run 的 authority phase 28 checks（23 PASS/5 FAIL）；失败分类见 §4.5。诊断迭代 run：`05-26-05`、`05-27-55`、`05-33-24`、`05-36-24`、`05-38-08`（探针/导航/popup 自动化排查，不作结论依据）。

环境：DSH 精确 `0.2.2-rc.5`；Node `v24.18.0`；真实 Chrome；隔离 `DSH_HOME`；Fusion tarball `9535513c…`（=M8-A 参考件）；AUTH probe tarball SHA-256 记录在 `probe-artifact.json`。

证据文件：`run.json`、`prep/checks-prep.json`、`authority/checks-authority.json`（含 observations）、`capture.jsonl`、`provider-capture-analysis.json`、`patch-before.json`/`patch-timeline.json`/`patch-after-*.json`、截图、`apparatus/`。装置：`.work/m8-b1-preflight/authority-investigation/poc/`；复现：`node .work/m8-b1-preflight/authority-investigation/poc/run.mjs`（env `AUTH_PHASES/AUTH_EVIDENCE_ROOT/AUTH_FUSION_TARBALL`）。

限制：popup 点击未自动化；`/fusion route` 经 `remote.commands.execute` 而非 UI 键盘；Fusion projection 部分时序读不到（`fusion=null`）；Host 重启/多 Lead/Sidekick 同屏未覆盖。

## 8. 退出验收 AUTH-E01～20

| ID | 验收事项 | Verdict | 阻塞 B1-A | 阻塞 B1-C | 需维护者决策 |
| --- | --- | --- | --- | --- | --- |
| AUTH-E01 | Composer Runtime 创建与所有权完整追踪 | **VERIFIED** | 否 | 否 | 否 |
| AUTH-E02 | `overlay:true` 真实生命周期语义确认 | **VERIFIED** | 否 | 否 | 否 |
| AUTH-E03 | 已观察冲突与潜在风险明确区分 | **VERIFIED** | 否 | 否 | 否 |
| AUTH-E04 | Native Runtime + Forked View 实质调查 | **VERIFIED（结论：公开面 NOT AVAILABLE；R5 为最小扩展）** | 条件 | 否 | 是 |
| AUTH-E05 | 条件互斥 Runtime Takeover 实质调查 | **VERIFIED（结论：BLOCKED BY UPSTREAM）** | 条件 | 否 | 是 |
| AUTH-E06 | 更适当原生组合层与官方先例调查 | **VERIFIED（未发现）** | 否 | 否 | 否 |
| AUTH-E07 | 最有希望输入权威方案具有真实运行证据 | **VERIFIED WITH LIMITATIONS** | 否 | 否 | 否 |
| AUTH-E08 | Draft/Submit/Attachment/Keyboard 单一权威 Oracle | **VERIFIED WITH LIMITATIONS** | 否 | 否 | 否 |
| AUTH-E09 | 普通 Session/Hero/Sidekick/Pending 隔离 | **VERIFIED WITH LIMITATIONS** | 否 | 否 | 否 |
| AUTH-E10 | 原生模型配置写入路径与授权边界完整 | **VERIFIED** | 否 | 是 | 否 |
| AUTH-E11 | `/model` 命令 Session/Preset 接缝明确 | **VERIFIED（结论：不可替换）** | 否 | 是 | 是 |
| AUTH-E12 | Owner RPC 写前授权/分派接缝明确 | **VERIFIED（结论：无）** | 否 | 是 | 是 |
| AUTH-E13 | Native Model State 与全局默认写入路径明确 | **VERIFIED** | 否 | 是 | 是 |
| AUTH-E14 | 最有希望配置权威方案具有真实运行证据 | **VERIFIED WITH LIMITATIONS** | 否 | 是 | 是 |
| AUTH-E15 | 双写者、并发与模型请求配置 Oracle | **VERIFIED WITH LIMITATIONS** | 否 | 是 | 否 |
| AUTH-E16 | 统一 Mode-specific Runtime Composition 可能性 | **VERIFIED（结论：不存在）** | 否 | 否 | 否 |
| AUTH-E17 | Fork 依赖闭包与维护成本重新评价 | **VERIFIED** | 否 | 否 | 是 |
| AUTH-E18 | 推荐/备选/不可行方案具有证据 | **VERIFIED** | 是 | 是 | 是 |
| AUTH-E19 | 无合法接缝时提出最小上游扩展合同 | **VERIFIED** | 否 | 否 | 是 |
| AUTH-E20 | 无生产实现、无大规模源码复制、无基线变更、无越权 | **VERIFIED** | 否 | 否 | 否 |

**总体**：AUTH-E01～E20 全部有结论；E04/E05/E07/E08/E09/E14/E15 为 `VERIFIED WITH LIMITATIONS`，其余 `VERIFIED`。没有“调查完成 = 问题已解决”的表述：ARCH-02/03 完整解仍为未解决/需上游/需维护者裁决。

## 9. Findings、残余风险与未验证事项

### 9.1 Findings

| ID | 级别 | Finding | 影响/处置 |
| --- | --- | --- | --- |
| AUTH-ARCH-02-01 | 高 | 隐藏原生 bar 在 overlay 下仍是 document paste/drop 的合法目标（display:none 无 inert；本轮真实观察） | B1-A 强制 paste/drop 负向 Oracle；R2 可关闭；上游 R4 根治 |
| AUTH-ARCH-02-02 | 高 | chain entry 无公开 runtime/editor 接缝，无法“只换 View” | 上游 R5 或 R1+R2 的 10k 行 fork |
| AUTH-ARCH-02-03 | 中 | `input.for()` 运行时泄漏 `SessionInputShell`（含 editor） | 不得使用；建议仅通过 R5 正式公开 |
| AUTH-ARCH-02-04 | 中 | 官方 chain entries 全部依赖 fallback 保留；无 unmount 先例 | 上游 R4 需谨慎设计 |
| AUTH-ARCH-03-01 | 高 | `/model` 是 client contribution，不可按 Session 替换/移除；Fusion Lead 永远可用 | 产品 UI 单入口只能靠自有 Composer 拦截或上游；B1-C 不能宣称闭环 |
| AUTH-ARCH-03-02 | 高 | owner RPC 与通用 settings RPC 可写 Lead 模型与全局默认，无写前授权 | CA-E 上游；否则登记残余 |
| AUTH-ARCH-03-03 | 高 | 请求期禁止改 selection（agent/request 抛错），Fusion 无法成为最终配置权威 | 只能提前 `agent.model.select` |
| AUTH-ARCH-03-04 | 中 | Fusion `/fusion route` 自身不写全局默认（源码 0 命中；timeline 支持） | 保留该隔离 |
| AUTH-ARCH-03-05 | 中 | Sidekick 被 `resolveAgent` 拒绝，原生 `/model` 写不了 Sidekick | 残留集中 Lead + 全局默认 |
| AUTH-JA-01 | 中 | rc.5 无统一 per-Session Mode-specific Runtime Composition | 两 Finding 需分别上游 |
| AUTH-POC-01 | 低 | AUTH 探针只用于证据，不是产品实现 | 证据目录 gitignored；不得提升为产品代码 |

### 9.2 残余风险（rc.5-only R1+R2）

1. 隐藏 native shell/editor 仍存在（不可用户聚焦，但程序化 `InputActions/setDraft` 可写）；第三方插件直接调 `input.for()` 可写隐藏状态。
2. 隐藏 bar 的 document paste/drop 需由 R2 在接管期间保持 block；任何 block 生命周期漏洞都会让文件落入隐藏草稿（本轮已证 paste 可达）。卸载/重连/切换必须重新施加 block 并验证。
3. 自包含 fork ≈10.2–10.9k 行，上游漂移成本高；lexical/CSS Modules 构建链变化风险。
4. 模型侧：原生 `/model`、owner RPC、settings RPC、登录初始化仍可写 Lead 模型/全局默认；B1-C 不可宣称单一配置权威。
5. ARCH-01 子槽/第三方 composer 扩展不可见仍存在。

### 9.3 未验证事项

1. Host 重启后双壳/block 状态恢复（沿用上一轮 NOT VERIFIED）。
2. 双 Fusion Lead 同屏、Sidekick 与本轮派生视图同屏、第三方 Composer 扩展在派生视图中的行为。
3. IME/组合输入、移动端键盘、可访问性（派生视图路径）。
4. 上游 R4/R5/CA-E 的实际实现与回归成本（仅源码级 sizes）。
5. 若上游拒绝，是否有第三条路（官方 Composer 组合 API）；本轮未发现。
6. `/model` 产品 UI 拦截在自包含 fork 中的完整覆盖（命令菜单、直接输入、paste、历史恢复）。
7. 自动化限制：`/model` 的“命令菜单 → 点行 → popup”序列未完成（菜单可达已证，popup 交互 NOT VERIFIED）；`/fusion route` 经公开 `remote.commands.execute` 执行而非 UI 键盘输入；隐藏 editor 镜像 Oracle 在 root 未绑定时序下暂时为空（时序限制，非产品语义）。
8. 主证据 run 的 4 项 CA check 失败使用错误 Oracle（用 `/fusion status` 文本判断 routing），已在 §4.5 用 observation 重新判定；不得把原始 check 数字当作产品失败数。

## 10. 维护者决策清单（进入 B1-A 前）

| # | 决策 | 选项 | 本轮建议 |
| ---: | --- | --- | --- |
| D1 | ARCH-02 路线 | (a) 上游 R4+R5（首选，Fork≈2k、单 runtime）(b) rc.5-only R1+R2（Fork≈10k、用户可见单权威、残余风险）(c) 暂缓 | 优先 (a)；若上游不可得则 (b) + 合同化残余 |
| D2 | ARCH-03 路线 | (a) 上游 CA-E（单一权威可闭环）(b) 限定 UI-C04 为“产品 UI 唯一入口”并登记 API 残余 (c) 暂缓 B1-C | (a) 优先；(b) 需明确不宣称单一配置权威 |
| D3 | ARCH-01 结构性差异 | 接受原生/第三方 composer 子槽不可见 + 自有扩展点 / 请求上游 R6/R7 / 重新评估 | 沿用上一轮选项 |
| D4 | 许可义务 LIC-01～09 | 随 B1-A 落地 | 必须 |
| D5 | 构建依赖授权 | CSS Modules + lexical 系 devDeps | 若 R1+R2 必须；R4+R5 可能不需要 |
| D6 | Coverage manifest 两处配套变更 | `nonSourceContent` CSS + `*.d.ts` 谓词修复 | 与首批代码同批 |
| D7 | Hero/Pending 合同冻结 | 沿用 B1-PRE 结论 | 冻结 |
| D8 | 是否提出上游 issue/RFC | R4/R5/CA-E 草案见 §6 | 维护者决定（本轮不提交） |
| D9 | B1-C 验收口径 | 单一权威 / 产品 UI 单入口 + 残余登记 | 取决于 D2 |
| D10 | ADR 补充 | 保持不变 / 补充 ADR（推荐）/ 重新决策 | 推荐补充 ADR 冻结 D1/D2 |

## 11. 结论

- M8-B1-PRE 的 ARCH-02/ARCH-03 调查已闭合到“根因 + 候选 + 最小上游合同”层面：不是“再找找就有接缝”，而是**公开接缝确实不存在**。
- ARCH-02：rc.5 可用 **R1+R2** 获得“用户可见单输入权威”，但隐藏 runtime 仍存在、Fork ≈10k 行；真正优雅的 **R4+R5** 需要上游，Fork 可降到 ≈2k 行且单 runtime。
- ARCH-03：rc.5 **没有**写前授权/分派接缝；原生 `/model`、owner RPC、settings RPC、登录初始化均可写，Fusion 路由本身不写全局默认；**单一配置权威在 rc.5 不可达**，唯一完整解是上游 **CA-E**。
- 推荐：以 **R4+R5+CA-E** 为首选方向（需维护者决定是否推进上游）；若必须在 rc.5 完成，则采用 **R1+R2** 并显式接受、登记、测试残余风险，B1-C 口径由维护者限定。
- 本轮**未**修改 ADR-0036、**未**实现产品功能、**未**复制原生 Composer 源码进仓库、**未**变更任何基线、**未** commit/push。

---

## 12. MSF-10 补充 — Native `/model` Session-aware Presentation（2026-12-04）

| 文档属性 | 内容 |
| :--- | :--- |
| 工作包 | M8-B1-PRE / MSF round / MSF-10 定向补充（MSF10B-01～05）；不扩大至整个 Composer 或命令系统重构 |
| 状态 | **补充调查完成**；结论见 §12.1；不改写任何 Accepted 决策，不进入正式实施 |
| 运行证据 | `evidence/m8-b1-preflight/model-selector-fork/poc/2026-12-04T10-30-07-240Z/`（**51 checks / 0 failures**；CleanupOutcome = VERIFIED_CLEAN；零真实付费请求） |
| 装置 | `.work/m8-b1-preflight/model-selector-fork/poc/`（runner + driver + probe bundle + 逐行源码审计 `source-audit-msf10b.md`） |
| 源码身份 | DSH exact `0.2.2-rc.5`；上游 tag `dsh-v0.2.2-rc.5` = commit `9c2670d3bce5275e0d1610272958121af87787bb` |
| 本文件关系 | 本文件是 ARCH-03 / 原生命令权威的权威入口；§12 是 `/model` 呈现与写入边界的补充，不推翻 §4 的任何结论 |

### 12.1 结论摘要（五个维度分别判定）

| 维度 | 判定 | 关键依据 |
| --- | --- | --- |
| **Session-aware `/model` Visibility** | **NOT SUPPORTED（rc.5）** | 原生 `/model` contribution 的 `available(session)` 由其注册方固定；`CommandUiContract` 只有 `register/decorate/dismiss/popupFor`，无 exclude/filter/suppress/override；重复注册同名 contribution 抛错；host decoration 只对**宿主命令**生效 |
| **Session-aware `/model` Presentation** | **NOT REPLACEABLE（native-owned shell）** | `/model` 只提供 `options/onSelect`；popupSelect shell 与 per-session controller 归 ui-commands；第三方无法替换另一 contribution 的 options/onSelect；Fusion Session 中 popup 内容与普通 Session 相同（真实运行） |
| **Session-aware `/model` Write Authority** | **NOT INTEGRABLE（原生仍是第二写者）** | 原生 `/model` → `ModelDirectory.select` → `session/selectModel` → `agent.model.select` + `agentDefaultModel.saveSelection`；运行中 Fusion routing 与 native selection 分离 |
| **Ordinary Session Compatibility** | **VERIFIED** | 原生 `/model` 键盘输入、补全、popup 打开、popup 键盘选择全部正常；Fusion 专属命令在 Standard Session 的 `available=false`，菜单不出现 |
| **Owner RPC Residual Authority** | **UNCHANGED / NOT REDUCED** | owner RPC 直接写 native state + global default，无写前授权；本轮运行复验 |
| **Fusion-specific Session-aware Command** | **SUPPORTED — VERIFIED WITH LIMITATIONS** | 新增 contribution + `available(session)` + **原生 popupSelect shell** + onSelect → `/fusion route`；真实运行：仅 Fusion Session 可见、原生 shell 复用、routing 更新、无全局默认写入 |

**综合判定**：
- **Native `/model` Session-aware Presentation = NOT SUPPORTED / BLOCKED BY CLIENT COMMAND CONTRACT**。
- **Fusion-owned Session-aware Model Command = SUPPORTED（legal, public contribution API）**，但它是**新增入口**，不是对原生 `/model` 的 Session-aware 改造。
- **Fusion-owned UI Authority = VERIFIED（仅限该新增命令）**；**Strict Single Configuration Authority = NOT ACHIEVED**（原生 `/model` 与 owner RPC 残留不变）。
- **Ordinary Session = VERIFIED（零改动）**；不得宣称“原生 /model 已在 Fusion Session 被替换/隐藏”。

### 12.2 客户端命令系统事实（rc.5 源码）

路径缩写：`ui-commands/` = `@deepseek-ai/dsh-client-ui-commands@0.2.2-rc.5/src/client/`；`model-selection/` = `@deepseek-ai/dsh-client-ui-model-selection@0.2.2-rc.5/src/client/`。

| 事实 | 源码证据 |
| --- | --- |
| `CommandContribution` = name/label/description/icon/`available(session)`/`ui`；`available` 是“每个 candidate pass 用新 projection 调用”的能力过滤 | `ui-commands/contract.ts:101-114` |
| `CommandDecoration` = 挂在**一个宿主命令**上的 UI decoration；**不制造行**：没有宿主 catalog 条目的名字永远到不了 decoration | `ui-commands/contract.ts:118-133` |
| `CommandUiContract` = `register`（重名抛错）、`decorate`（重名抛错）、`dismiss(name)`、`popupFor(actx)`；没有其它会话级控制面 | `ui-commands/contract.ts:135-150` |
| 菜单候选 = 宿主 catalog + 通过 `available(session)` 的 contributions；contribution 与宿主命令撞名在候选合成时抛错 | `ui-commands/service.ts:224-249` |
| dispatch 顺序 = contribution（若 available）→ 宿主 catalog resolve → decoration（仅在宿主 descriptor 存在后） | `ui-commands/service.ts:253-278` |
| Enter 路径 = contribution（bare token + available）→ 宿主 descriptor → decoration；popupSelect/action 不 claim 参数 | `ui-commands/service.ts:319-368` |
| popupSelect 调用 = 打开当前 Session 的**共享** `PopupSelectController`；per-session controller 按 SessionBinding 缓存、随 Session scope 销毁 | `ui-commands/service.ts:192-220, 372-385` |
| popup shell 由 ui-commands 注册为 `conversation.input.overlay` 的 `command-popup` entry（id/order 1），inject 该 Session 的 controller | `ui-commands/index.ts:64-74` |
| 公开值导出 = `CommandUiRuntime`、`CommandDirectory`、`filterOptions`、`PopupSelectController`；`PopupSelectView` 组件**不是**值导出（仅类型） | `ui-commands/index.ts:23-28` |
| controller `open` 把 `state.command` 设为 contribution 名；reopen 会 abort 旧 shell；`select` → `onSelect` → consume token → close → 回焦 composer | `ui-commands/popup.ts:152-211, 253-331` |
| `conversation.input.overlay` 是原生 bar 声明的 `list/session` 子槽 | `dsh-client-ui-conversation/src/client/apply.ts:469-477`（overlay 为 :470） |
| 原生 `/model` = client `commandUi.register({name:'model', available: session => sessions.subagentAddress(session.sessionId) === undefined, ui:{kind:'popupSelect', options, onSelect}})` | `model-selection/index.ts:128-168` |
| `/model` 的 onSelect → `ModelDirectory.select` → `remote.session.selectModel` | `model-selection/index.ts:149-166`；`model-selection/directory.ts:92-129` |
| Host 写：`agent.model.select(selected)` 后 `agentDefaultModel.saveSelection(selected)` | `dsh-api-session-controller/src/commands.ts:179-184` |
| 所有 Session selection 写的唯一漏斗 `AgentModel.select()` → `session.append('model/selection')`，无 hook | `dsh-agent/src/model-selection.ts:112-114`（§4.1 已登记） |

**结构性结论**：
1. Session-aware 可见性只能由**新增 contribution** 自己的 `available(session)` 提供；不能改变原生 `/model`。
2. popupSelect 的**呈现**（search/键盘/焦点/错误/retry/risk gate/outside-click）属于 ui-commands shell；业务只提供 options/onSelect。任何新 contribution 都自动获得同一 native shell——这是合法的复用面。
3. “仅 Fusion Session 的模型选择界面”可以通过**新命令**实现；但原生 `/model` 仍是独立 contribution，不可能被包装/替换/隐藏。

### 12.3 真实运行（同一真实 Host + Chromium）

**环境**：DSH exact `0.2.2-rc.5`；真实 Web Host（隔离 `DSH_HOME`、隔离 profile、临时 workspace）；真实 Chrome through M7 Managed Browser；Scripted Provider（mock）；Fusion artifact 由当前构建 pack（SHA-256 `9535513c…`，476,306 B / 114 members，与 M8-A 参考件一致）；探针 bundle 为 `dsh-fusion-m8b1-msf10b-probe`（SHA-256 `0d8a552d…`，15,508 B），经真实 `dsh plugin add` 安装；**零真实付费 Provider 请求**（3 次请求全部 provider=mock）。

**流程**（全部通过公开/受信任路径）：
1. 通过 owner Session Remote 创建真实 Fusion Lead Session（AUTH round 已验证的路径），打开并等待 `agentPreset=fusion` 投影。
2. 通过 Host 侧一轮 scripted prompt（`MSF-SETUP-1`）物化 user-visible Lead Session；原生 Composer 可编辑（`phase=active`，draft 空，`nativeCard=true`）。
3. 在真实原生 Composer 上以真实键盘事件输入 slash 命令，观察 completion menu、native popup、选择与写入；在 Fusion Session 与 Standard Session 分别重复。
4. 通过探针命令 `msf-fusion-model` 验证“Fusion-only contribution + native popupSelect shell + onSelect → /fusion route”。
5. 通过 `patch-timeline` 观察 profile 设置文档中 `agent-default-model` 行的出现时间，区分 Fusion 命令与原生 `/model` 路径。

**结果：51/51 checks，0 failures**（driver 30 checks + runner 21 checks），关键观测：

| # | 观测 | 证据 |
| --- | --- | --- |
| 1 | 命令运行时只暴露 `register/decorate/dismiss/popupFor`；`hide/disable/suppress/remove/replace/filter` 均不存在 | `msf-command-contract`（methodCount=21） |
| 2 | 重复注册 `name:'model'` contribution → `ui-commands: duplicate contribution for /model` | `msf-negative-duplicate-contribution` |
| 3 | `decorate({name:'model'})` 注册成功但**全程未触发**（没有宿主 `model` 命令） | `msf-negative-decoration` + `msf-events-after-standard` 无 `decoration-run` |
| 4 | Fusion Session slash 菜单同时出现「模型 / model」与「Fusion model (probe) / msf-fusion-model」 | `msf-fusion-slash-menu-all` |
| 5 | Standard Session slash 菜单只有「模型 / model」，没有 Fusion 命令；`available` 记录 Standard Session `verdict=false` | `msf-standard-slash-menu`、`msf-standard-command-availability` |
| 6 | Fusion 命令复用原生 popupSelect shell：listbox aria `/msf-fusion-model 匹配项`、2 options、搜索框「筛选选项」焦点；controller `state.command='msf-fusion-model'` | `msf-fusion-command-popup`、`msf-fusion-command-popup-controller` |
| 7 | 选择 `Mock Sidekick` → 探针执行 `/fusion route lead mock mock-sidekick`（ok=true）；Fusion 投影 `routing.lead.model=mock-sidekick`，native `next=mock-sidekick(medium)` | `msf-fusion-command-select-calls`、`msf-fusion-command-applied` |
| 8 | 同一 Fusion Session 的原生 `/model`：completion 出现「模型 / model」→ popup 为原生 shell（controller `state.command='model'`，2 行 Mock Lead/Mock Sidekick）→ 点击 Mock Lead → native `next=mock-lead`，Fusion routing 仍 `mock-sidekick`（stale） | `msf-native-model-menu`、`msf-native-model-popup`、`msf-native-model-applied` |
| 9 | Standard Session 键盘路径：输入 `/model` → completion → Enter 打开 popup → 输入 `lead` + Enter 选择 → native `next=mock-lead` | `msf-standard-model-popup-after-enter`、`msf-standard-model-applied` |
| 10 | `/fusion status`：`phase=lead-active; convergence=idle; ...; stateVersion=7`（命令成功执行） | `msf-fusion-command-applied.status` |
| 11 | owner RPC `session.selectModel({mock,mock-lead})` ok；native `next=mock-lead`，Fusion routing 仍 `mock-sidekick`（stale） | `msf-owner-rpc-residual` |
| 12 | 下一真实请求 `MSF-REQUEST-1` 的 capture：`provider=mock, model=mock-lead`（native state），不是 Fusion route 的 `mock-sidekick` | `provider-capture-analysis.json` |
| 13 | 全局默认：patch-before 无 `agent-default-model` 行；Fusion 命令执行于 `t=1796380231051`，首个 `agent-default-model` 行出现在 `t=1796380253343`（>2.2s 后，在原生 `/model` 路径之后），值为 `mock/mock-lead` | `patch-timeline.json`、`msf-fusion-command-applied` |
| 14 | 截图：`msf-fusion-native-composer.png`、`msf-fusion-route-applied.png`、`msf-native-model-split.png`、`msf-standard-native-model.png`、`msf-fusion-owner-rpc-split.png` | `msf/` |

**渲染/行为观察**：
- Fusion 命令的选项构建复用 `ctx.modelDirectories.directoryFor(sessionId).load()`，与原生 `/model` 共享同一 ModelDirectory 目录；探针没有创建第二套目录。
- Fusion 命令 popup 与原生 `/model` popup 是**同一个 per-session controller** 的两次 `open`（先后 `command='msf-fusion-model'` / `'model'`）；同一时刻只有一个 popup shell。
- 原生 `/model` 在 Fusion Session 中呈现的内容与普通 Session 完全一致（provider/model 行），没有 Fusion 专属内容；这是“Presentation 不可替换”的直接运行证据。

### 12.4 对维护者 8 个问题的直接回答

1. **`commandUi.register` 的 `available(session)` 是否存在合法扩展/过滤/装饰/委托机制？**
   **只对新增 contribution 生效**（候选 pass 用它过滤行）。对**已存在的** contribution（原生 `/model`）没有扩展/过滤/装饰/委托 API；`decorate` 是宿主命令专用且不会给已有 contribution 增加行。`dismiss(name)` 只能在 popup 打开后关闭。
2. **`CommandDecoration` / `CommandContribution` / `CommandUiContract` 是否支持按 Session 调整原生命令的 label/availability/options/onSelect？**
   **否。** Decoration 只替换**宿主命令**的 bare invocation UI（且宿主 catalog 无 `model` 条目，永远不命中）；Contribution 是独立命令，不是原生命令的修饰；Contract 无 setter/decorator。运行证据：decoration 注册成功但未触发；重复 contribution 抛错。
3. **能否通过公开接口仅在 Fusion Session 替换 `/model` 的 PopupSelect 内容与选择回调？**
   **否。** options/onSelect 闭包在原生 contribution 内；shell 与 controller 由 ui-commands 持有；第三方拿到 controller 只能读状态/关闭，不能替换另一个 command 的 spec。Fusion Session 中打开的原生 `/model` popup 与普通 Session 完全同构。
4. **是否存在合法方式仅在 Fusion Session 隐藏或禁用原生 `/model`，普通 Session 不受影响？**
   **否（rc.5）。** 无 suppression API；`dismiss('model')` 是打开后的关闭，不是禁用；重复注册/装饰均不可用；DOM/CSS 隐藏被合同禁止且本轮未采用。因此原生 `/model` 在 Fusion Session 保持可见可用。
5. **如果只能新增 Fusion 专属命令，可见性条件与原生 `/model` 残留是什么？**
   可见性 = contribution 自己的 `available(session)`（例如 `agentPreset==='fusion'` 且非 subagent）；运行验证 Standard Session 不出现。残留 = 原生 `/model` 仍在 Fusion Session 可见可用，仍写 native state + native global default；产品必须显式接受并登记，或另行裁决（不得宣称已隐藏/替换）。
6. **`conversation.input.overlay` 的 `command-popup` 合法组合与 `PopupSelectController` 复用？**
   overlay 是公开 `list/session` slot；ui-commands 注册 `command-popup` entry 并 inject 该 Session 的 controller。第三方可以注册**额外的** overlay entry，但不能替换 `command-popup` entry；任何 `popupSelect` contribution 都会自动渲染在 native shell 中，**无需重新实现命令系统**（也不应绕过）。`PopupSelectView` 组件值不导出，但 controller 是公开值导出；本补充只读 controller 状态，未使用私有内部。
7. **原生 `/model` 经键盘输入、命令补全、直接选择、popup 提交的真实行为？**
   已验证：真实键盘事件输入 `/model` → completion menu 出现「模型 / model」→ Standard Session 按 Enter 打开 popup；popup 内搜索+Enter 选择，native state 更新；Fusion Session 点击 completion 行打开 popup、点击行选择，native state 更新；focus 回 composer。popup 键盘导航/搜索属于 native shell（`PopupSelectView`）。
8. **Fusion 专属命令的选择能否进入 `/fusion route`，且不产生原生全局默认写入？**
   **能。** onSelect 通过公开 client `ctx.remote.commands.execute(sessionId, '/fusion route lead …', [])` 提交；运行中 route 事务成功（`/fusion status` = lead-active），`routing.lead=mock-sidekick`，native execution state 同步，`patch-timeline` 在 Fusion 命令时间点之后 2.2s 内没有 `agent-default-model` 行（写入来自后续原生 `/model` 路径）。

### 12.5 对 MSF round 的直接输入

- **MSF-10 残余配置权威结论不变**：Fusion-owned command 可以做到“自有入口内部一致 + 不写全局默认”，但原生 `/model`、owner RPC 仍是可达的第二/第三写者；**Strict Single Configuration Authority 不能通过 Session-aware presentation 达成**。
- **合法可维护的 Session-aware 模型入口** = “新增 Fusion 专属 popupSelect contribution + 复用 native shell/controller + 写 Fusion Route Command”，而不是“改造/替换原生 `/model`”。
- **原生 `/model` 残留**必须在 UI-C04 / B1-C 口径中保留；不得把“新增命令”写成“替换原生命令”。
- 本补充**不改变** ADR-0036、UI-C04 既有决策正文，不进入 B1-A～E，不实施正式产品功能。

### 12.6 限制与未验证

1. `/model` completion→popup 的键盘 Enter 路径只在 Standard Session 自动化；Fusion Session 使用 completion 行点击（两条路径都覆盖，但未在同一 Session 内重复两种）。
2. 未覆盖 IME、mobile、暗色主题、英文 locale 下的 popup 交互；只覆盖 zh locale、1440×1000。
3. 全局默认写入的**归因粒度**：Fusion Session 的原生 `/model` 选择值等于当前部署默认（mock-lead），因此 patch 首次写入出现在 Standard Session 键盘选择之后；“原生 `/model` 路径写全局默认”已由路径 + 时间线证明，但无法在两个原生 `/model` 会话之间逐次归因。
4. Host restart、多 Lead 同屏、Sidekick 同屏、命令菜单在插件卸载/重载后的行为未覆盖（沿用 AUTH round 限制）。
5. `/fusion route` 通过公开 client `remote.commands.execute` 执行（与既有 Fusion 控制面一致），不是物理键盘输入；命令 token 的 completion/焦点行为属于 native shell，已由普通 `/model` 路径覆盖。
6. `msf-fusion-model` 是隔离探针命令，不是产品设计；不得进入正式实现或作为 UI 方案宣称。

### 12.7 退出验收 MSF10B-E01～E07

| ID | 验收事项 | Verdict | 阻塞正式 Fusion Model Command | 需维护者决策 |
| --- | --- | --- | --- | --- |
| MSF10B-E01 | `available(session)` 合法能力与限制明确 | **VERIFIED** | 否 | 否 |
| MSF10B-E02 | Decoration/Contribution/Contract 能否按 Session 调整原生命令明确 | **VERIFIED（结论：不能）** | 否 | 否 |
| MSF10B-E03 | 仅 Fusion Session 替换 `/model` 内容/回调的可行性明确 | **VERIFIED（结论：NOT SUPPORTED）** | 否 | 否 |
| MSF10B-E04 | 仅 Fusion Session 隐藏/禁用原生 `/model` 的可行性明确 | **VERIFIED（结论：NOT SUPPORTED）** | 否 | 否 |
| MSF10B-E05 | Fusion 专属命令的可见性、原生 `/model` 残留与普通 Session 兼容性明确 | **VERIFIED WITH LIMITATIONS** | 否 | **是**（残留接受/裁决） |
| MSF10B-E06 | 原生 `/model` 真实交互路径（键盘/补全/popup/写入）具有真实运行证据 | **VERIFIED WITH LIMITATIONS** | 否 | 否 |
| MSF10B-E07 | Fusion 专属命令写路由与全局默认隔离具有真实运行证据，Owner RPC 残余权威如实登记 | **VERIFIED WITH LIMITATIONS** | 是（作为产品入口的取舍） | **是**（B1-C 口径） |

**总体**：MSF10B-E01～E07 全部有结论；E05/E06/E07 为 `VERIFIED WITH LIMITATIONS`。**没有**把“调查完成”写成“原生 `/model` 已可 Session-aware”。

### 12.8 证据与复现

- 主证据 run：`evidence/m8-b1-preflight/model-selector-fork/poc/2026-12-04T10-30-07-240Z/`
  - `run.json`：checksRun=51、failures=[]、phases（driver 30 checks/0 failures、34 observations）、`probeArtifact`、`fusionArtifact`、Cleanup。
  - `msf/checks-msf.json`：30 checks + 34 observations（命令合同、可见性、popup、写入、Standard Session、owner RPC、final request）。
  - `patch-before.json` / `patch-timeline.json` / `patch-after-all.json`：全局默认写入时间线。
  - `capture.jsonl`、`provider-capture-analysis.json`：3 次 mock 请求，`MSF-REQUEST-1` 使用 `mock-lead`。
  - `msf/msf-*.png`：5 张运行截图。
  - `apparatus/`：runner/driver/probe bundle 副本与逐行源码审计 `source-audit-msf10b.md`。
- 可重建装置：`.work/m8-b1-preflight/model-selector-fork/poc/`；运行命令：`env -u CI npm_config_verify_deps_before_run=false node run.mjs`（env `MSF_EVIDENCE_ROOT/MSF_PHASES/MSF_FUSION_TARBALL`）。
- 清理：浏览器与 Host 均 `VERIFIED_CLEAN`；隔离 `DSH_HOME` 删除；真实付费 Provider 请求 = **0**。

### 12.9 结论

维护者的问题有一个明确、可审计的答案：**rc.5 的原生 `/model` 不能按 Session 变成 Fusion 专属界面，也不能仅在 Fusion Session 被隐藏/禁用**；合法的 Session-aware 能力只能通过**新增 Fusion 专属 popupSelect command** 获得，并且它自然地复用原生 popup shell/controller 与原生 ModelDirectory，写路径可统一到 `/fusion route` 且不写原生全局默认。代价是原生 `/model` 与 owner RPC 作为**残余写者**继续存在，Strict Single Configuration Authority 仍未达成。该结论作为 MSF-10 的输入登记，不改变任何 Accepted 决策，不进入正式实施。

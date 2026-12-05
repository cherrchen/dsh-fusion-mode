<div align="center">

# M8 Foundation 与能力审计知识笔记

中文 | [English](./m8-foundation.en.md)

</div>

## 用途与权威

本笔记只记录 M8-A 确立、后续会反复使用且重新调查成本较高的**技术事实与工程经验**，不维护第二份进度总账或验收报告。

- 当前状态与发布口径：[路线图](../../docs/roadmap/README.md)
- M8-A 综合交付入口：[m8-a-final-report.md](../../docs/reference/m8-a-final-report.md)
- 原生能力权威：[M8 原生 UI 能力矩阵](../../docs/reference/m8-native-ui-capability-matrix.md)
- 覆盖率方法与数值：[方法与范围](../../docs/reference/m8-coverage-scope-and-methodology.md) / [基线](../../docs/reference/m8-coverage-baseline.md)
- 证据导航：[m8-evidence-index.md](../../docs/reference/m8-evidence-index.md)
- Finding 状态：[m8-a-foundation-closure-finding-ledger.md](../../docs/reference/m8-a-foundation-closure-finding-ledger.md)

## 必须记住的 rc.5 事实

1. **rc.5 发布包内含原始 `src/`**。安装树 `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*/…/src/` 可直接读真实 TypeScript，不需要上游 main 分支。这是能力审计的首选证据来源。
2. **116 个 SlotMap 键 + 13 个 SlotFactory**，可用随包发布的 `dsh-cordis-client-runner/src/client/slot-catalog.ts` 交叉校验完整性。
3. **`conversation.input.model` 是 single 槽**：最低 priority 渲染；同 priority 重复注册抛错；被遮蔽 entry 留在 ledger，dispose 后原生恢复。
4. **遮蔽会丢失子槽**：原生模型席位声明了 `.label` / `.options`；换人渲染后这两个子槽一并失去渲染权，会破坏其他插件（如 Agent Team）的既有扩展。**不要整槽接管模型选择器。**
5. **`conversation.input.model.options`（list）是官方扩展点**，上游 `dsh-client-ui-agent-team` 已在用；条目获得 `{locked, dismiss, reportFailure}`，`dismiss()` 关闭原生菜单并聚焦触发按钮。
6. **`ModelSelect` 组件未导出**；`ModelDirectory` / `ModelDirectoryResolver` 公开导出且可直接复用。判断任何原生能力都要分开三条维度：源码存在 / 公开导出 / 可直接复用，不得互相替代。
7. **`conversation.approval.card` 是 SlotFactory**，注释写明 "caller owns authorization and persistence"，正好匹配 Fusion 的审批权威切分。
8. **原生 `TodoPanel` 存在**，但位于 `dsh-client-ui-conversation` 的 `conversation.input.dock` 的 `id: 'todo'` 条目；**未公开导出、无内容替换接口 → 不可直接复用**（P3 复刻依据是"存在但不可直接复用"，不是"上游没有组件"）；`dsh-client-ui-plan` 是 Plan Mode，不声明新槽。
9. **原生统计 pill**（`ActivityPill` / `UsagePill`）是 `conversation.composer.dock` 的 `id` 条目，源码注释支持"按 id 替换或新增单个 pill"；组件未导出，按 id 的 slot 条目是 P2 扩展点而非组件级复用；`ContextMeter` 硬编码不可扩展。
10. **rc.5 没有 "File Change Summary" 卡片**（UI-C06 归类为 `Unavoidable Upstream Limitation`）；Handoff 只能按通用 Action Card / `turnTail` 视觉惯例复刻。
11. **`conversation.chat.node` 的 key 是封闭 `ChatNodeKind` 联合**；Fusion 当前用 `as never` 注册 handoff 节点，M8-B3 必须消除。
12. **SP-01 的四维度必须分开**：Native Capability = VERIFIED；Fusion Integration PoC = VERIFIED（隔离 PoC 75/75）；Configuration Authority = **NOT SINGLE AUTHORITY**（原生 Model 行与 Fusion 行双写者，原生实时模型变化不跟随 Fusion 路由快照）；Final Menu Architecture 的历史状态为 PENDING，随后由 **MD-02 Composer Selective Native Fork** 取代。SP-01-B（整体替换二级面板）在 rc.5 无法合法实现，Composer Fork 也不改变这一结论。
13. **`conversation.composer` 是 chain 槽**：Fusion Sidekick `ReadOnlyComposer` 已用 `select` 证明逐 Session 接管能力。M8-B1 目标架构（ADR-0036）只用该槽接管 Fusion Lead；普通 Session 必须保留真正原生 Composer，Sidekick 保留只读 Composer。完整可行性、许可证与依赖闭包 = PENDING B1-PRE，不得把目标架构当成已验证实现。
14. **M8-A 最终状态（2026-12-03）**：MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS；Coverage Accepted Baseline = ACCEPTED（`scripts/coverage/baseline.accepted.json`，run `caa03602…`）；Plan 已归档；视觉参考 = ACCEPTED AS FOUNDATION，最终 UI 验收 = DEFERRED TO M8-B。Changed-code Gate 仍为 UNCOVERED / M8-A-only 例外；M8A-V10-F1 = OPEN；H07 根因未确立。

## 必须记住的工程事实

13. **测试按相对路径导入 `packages/*/src`**，不是构建产物；因此覆盖率统计的是源码。
14. **52 条不变量**（`AGENTS.md`）在 M8 全程有效；M8-B～F 不得以 UI/性能为名改变授权、持久化或执行权威。
15. **覆盖率必须诚实**：未加载的生产文件以 0% 计入分母（已用正负对照证明）；不得以缩小分母或 unapproved ignore 达成 100%。
16. **Engineering 域包含 `scripts/e2e/browser.mjs` 等资源治理代码**，不得整体排除 `scripts/e2e/`。
17. **Evidence Index 的设计事实**：`PtcEvidenceIndex` 无容量边界、单会话读取 O(全局)；M8-DEBT-01 仍开放。
18. **Projection 的设计事实**：`coordinator.snapshot()` 每次执行 23 类全历史读取，含 `listBatches`×4、`listPlans`×3 重复调用；M8-DEBT-02 仍开放。
19. **发布工程事实**：一次发布运行打包 7 次、无 SHA-256 记录、部分发布不可恢复、17 个第三方 action 全部可变 tag；M8-DEBT-03/04 仍开放。
20. **Coverage 身份是测量运行的属性，不是 Collection 的属性**。最终合同：`run.mjs` start → execute → seal，消费者只接受已验证 manifest；对象级比较；candidate/accepted 基线生命周期；全仓库 Scope 审计；Changed-code 四类对象判定。正式资格要求无选择器完整计划 + 真实 `vitest-results.json` + sealed 身份 + 报告摘要；partial/filtered/sharded 只作诊断。**不得把旧报告重新赋予新身份，不得重新 accept 或编辑 `baseline.accepted.json`，不得把 PASS-CANDIDATE 读作历史零退化。**
21. **一次性 Bootstrap Exception 仅限 M8-A**：Changed-code Gate = UNCOVERED / exit 1；M8-B～G 代码不得引用；闭合义务为 M8-E E-01。
22. **H07 = NON-DETERMINISTIC，根因 NOT ESTABLISHED**：失败路径已确立，合同未改，225 次重复未复现；不得宣称已修复或用 retry/sleep 掩盖。**M8A-V10-F1（Pause→Resume trusted click）= OPEN**，根因/产品缺陷/harness 缺陷均未确立；M8-B2 前置。
23. **独立验证不是第二台物理机**：同一物理宿主上的独立 clean checkout，维护者 Environment Waiver = APPROVED；它不替代 M8-D 的平台验证。证据身份以七项内容指纹绑定，不以可移动 `origin/main` 或后续文档提交代替验证源码候选 `21d0272…`。

## M8-B1-PRE 事实（2026-12-04）

22. **rc.5 源码身份已全量核实**：334 个 `@deepseek-ai/dsh*` 0.2.2-rc.5 包全部 MIT、全部随 tarball 发 `src`；**3,070/3,070** 个 src 文件与上游 tag `dsh-v0.2.2-rc.5` = commit `9c2670d3bce5275e0d1610272958121af87787bb` 逐字节一致，安装树不存在 tag 之外的源码。派生/再分发 = **PERMITTED WITH OBLIGATIONS**（MIT 保留版权与许可文本；NOTICE、品牌资产不可复制、Montserrat OFL、非 MIT 包排除等 LIC-01～09）。

23. **Composer chain 的真实选举语义**：`conversation.composer`（chain/session/owner=`{sessionId,session,pendingInteraction}`）按 **priority 升序**尝试、首个非 null `select` 当选、全 null 回退 fallback；同 priority 按注册顺序。**混合优先级表（rc.5）**：Subagent -10、CUA -1（可选）、UserQuestions 0、Fusion Sidekick 0、**Approval 1**。因此低 priority entry 会先于原生审批当选——「原生审批 priority 1 仍优先」的 M7 表述不成立（ADR-0035 已加事实更正）；B1-A 必须让位（pendingInteraction 存在时 select 返回 null）或 priority > 1。

24. **chain entry 不能渲染或重新声明原生 Composer 子槽**：原生 `conversation.composer.bar`（single，全局注册于 `slots.inject('main')`）声明 9 个 `conversation.input.*`/`composer.dock` 子槽；slot 声明排他（重复声明抛 already declared），entry 的 `renderSlot` 只允许自身 children。接管后原生子槽仍挂载但 display:none；派生 Composer 必须复制渲染器、改自持 slot key、重建 inject，第三方对原生键的贡献默认不可见。

25. **`overlay: true` 保留原生输入权威**：接管时原生 Composer 全树（InputHub/SessionInput shell、Lexical 编辑器、keymap、file-intake、focus）仍挂载；chain entry 拿不到 `ComposerBarInjected`/`ComposerKeyboard`（package-internal、never across a plugin boundary），`uiSession.provide` 不接受第二个输入面提供者 → 自包含派生 Composer 会形成双输入壳（草稿/附件/提交/焦点/paste 冲突面）。必须由维护者裁决（接受 + 隔离 PoC，或上游 unmount/suppress 语义）。

26. **Hero 与重渲染**：只要存在空白 Session，Hero 阶段 chain 即解析（owner.sessionId 为该 Session）；preset 投影变化本身**不触发** select 重跑，接管发生在下一次 owner 渲染（键入/ledger 变化）；投影未 ready 时 select decline 不接管；`sessionId===undefined` 的纯 Hero 分支在本 web profile 运行不可达（仅源码 fallbackOnly）。

27. **配置权威残留**：Fusion `/fusion route` 只写 `route_overrides` + 原生执行态，当前**不写** `agentDefaultModel.saveSelection`；但替换 Composer 内模型选择器只能移除主 UI 入口，`/model` 客户端命令与 owner Remote RPC 仍可达，rc.5 无 per-session 命令抑制接缝 → SP-01 的 NOT SINGLE AUTHORITY 负面发现保留，B1-C/UI-C04 需维护者裁决。

28. **B1-PRE 裁决（2026-12-04）**：M8-B1-PRE = **PASS WITH LIMITATIONS**；B1-A Readiness = **READY WITH CONDITIONS**（ARCH-01 子槽所有权 / ARCH-02 输入权威 / ARCH-03 配置权威残留，三项需维护者裁决 + LIC/BUILD/COVERAGE/HERO/PENDING 等前置条件）；B1-A～E = **NOT STARTED**。闭包：A = 30 文件/4,961 行；B-core ≈9,081 行；公开组件复用 NEGATIVE；端到端 Fork 构建 NOT VERIFIED。权威报告：[m8-b1-preflight-report.md](../../docs/reference/m8-b1-preflight-report.md)。

## 未决事项

维护者决策与剩余事项见[综合报告 §10](../../docs/reference/m8-a-final-report.md#10-维护者决策清单)与[技术设计 §H](../../docs/architecture/m8-technical-design.md#h-维护者决策与剩余待决清单m8-a--m8-b)。MD-01 已接受 Coverage Accepted Baseline；MD-02 已批准 Composer Selective Native Fork 目标架构；**B1-PRE 已完成 = PASS WITH LIMITATIONS，B1-A Readiness = READY WITH CONDITIONS**（三项架构裁决 + 六项前置条件，见 B1-PRE 报告）；MD-03 已把视觉参考与最终 UI 验收分离。M8-A = **ACCEPTED WITH RECORDED LIMITATIONS**；B1-A～E 与 M8-B 其余 = **NOT STARTED / NOT AUTHORIZED**。不得自行重新接受基线、批准架构、关闭 Finding 或启动后续阶段。


## M8-B1-PRE AUTH 补充调查事实（2026-12-04）

29. **Composer runtime 与视图所有权分离**：`SessionInputShell`（package-private）由 `InputHub` 按 `SessionBinding` 用 WeakMap 持有，拥有 Lexical editor、SubmitMachine、attachmentIds、notices、draft 持久化与 file-picker 绑定；它在 Session scope 销毁前不因 bar 卸载而销毁。`ComposerKeyboard`（editor/keymap/paste/trigger 面）**不导出**、chain entry 与其它插件拿不到；公开面只有 `InputState/InputActions` 与 `ctx.conversation.input.for(actx)` 的 `SessionInput`。运行时对象实际是 `SessionInputShell`（原型含 `editor`）——属 INTERNAL-BUT-REACHABLE 泄漏，不得用于产品架构。

30. **overlay 语义与隐藏输入权威**：`overlay:true` 只在 `conversation.composer` 使用（rc.5 仅 4 处 `renderSlotChain`）；fallback 恒挂载、仅 display 切换；隐藏原生 bar 仍接受 document file paste/drop（`file-intake.addressable()` 不检查 display）——本轮真实观察到 attachmentIds 增长。`ctx.conversation.blocks` 是公开 per-Session inert 接缝（LiveShare 已用），可关闭编辑/提交/paste/drop（本轮 PoC 对照：block 后同一 paste 不再接收、clear 后恢复）。真正卸载 fallback 需上游 `fallbackRetention`；只换 View 复用 runtime 需上游公开 `ComposerKeyboard/editor`。

31. **模型选择写权威单一漏斗但无 hook**：所有 Session selection 写经 `AgentModel.select() → session.append('model/selection')`（Remote selectModel、ACP、SDK、headless、agent-loop、Fusion 共 6 类写者）；所有全局默认写经 `AgentDefaultModelConfig.saveSelection() → configEditor.edit()`（selectModel 后台、登录初始化、通用 settings RPC）。两处均无 ctx/hook/event；`agent/pre-step` 不能改本步 selection（写后），`agent/request` 改路由抛错，`llm/stream` 只读 → 请求前无法成为 Fusion 配置权威。

32. **`/model` 是 client contribution，不可按 Session 替换/移除**：`commandUi.register({name:'model', available: subagentAddress===undefined, ui:popupSelect})`；client contribution 全局 Map、重名抛错、与宿主命令撞名在候选合成时抛错、无 middleware/priority；宿主命令的 per-Agent 遮蔽机制（`dsh-commands` scope layer）只对宿主命令有效。浏览器 Peer=owner，gateway 只对非 owner 调 `remoteAccess.decide`，owner 无写前授权/拦截。→ ARCH-03 完整解需上游 CA-E（`agent/model-select` bail），rc.5 = **NOT SINGLE AUTHORITY**。



34. **MSF-10b：原生 `/model` 无 Session-aware 呈现/替换接缝（2026-12-04）**：`/model` 是 client `commandUi.register` contribution；`CommandUiContract` 只有 `register/decorate/dismiss/popupFor`，没有按 Session 隐藏/过滤/替换另一 contribution 的 API；`decorate` 只对宿主命令生效，重复注册 `model` 抛错。原生 `/model` 的 popupSelect shell 与 per-session controller 归 ui-commands，业务只提供 options/onSelect，因此 Fusion 专属界面只能通过**新增 popupSelect contribution** 获得：`available(session)` 控制可见性、自动复用原生 shell/controller、onSelect 经公开 `remote.commands.execute` 写 `/fusion route`，且该路径不写原生全局默认（真实运行：51/51 checks；Fusion routing 更新、原生 `/model` 仍留下 stale 的双写者）。普通 Session 原生 `/model` 行为不变。结论：**原生 `/model` Session-aware Presentation = NOT SUPPORTED；Fusion-owned command = SUPPORTED；Strict Single Configuration Authority 仍未达成**。报告：同 33 的 §1.4/§12。

35. **MSF round：模型选择器只能全局派生 + Session 分派（2026-12-04）**：rc.5 的 `conversation.input.model` 是 single slot，election 只看全局 priority，没有 session predicate；slot 也没有 entry 委托/hoc/renderer，子槽声明与渲染权不可转移——按 Session 只替换模型选择器不可行。唯一可行路线是全局派生（priority -1）+ 组件内按 Fusion projection 分派：普通 Session 变成 NATIVE-DERIVED 且 `.label`/`.options` 三方贡献在所有 Session 丢失（真实 PoC：test contribution 派生菜单不可见、dispose 后原生恢复）；Fusion 分支角色化 Model/Effort 写 `/fusion route` 且不写全局默认。原生输入运行时单一未变（ARCH-02 AVOIDED BY SCOPE REDUCTION）；ARCH-03 仍 NOT SINGLE AUTHORITY。Fork 闭包 3 文件/1,071 行。真实 PoC 55/55 checks。推荐 MSF-B、次选 MSF-F；RC.5 无完全合规解，D1～D8 待维护者裁决。报告：`docs/reference/m8-b1-preflight-model-selector-fork.md`。
36. **MSF-14：虚拟 Fusion 模型被 VM-G1 阻断（2026-12-04）**：rc.5 无合法 Session-aware 模型目录过滤接缝。公开 `ctx.llm.registerAdapter()` 可注册 `fusion/fusion` 并在原生 Composer 与 `/model` 中全局可见/可选；Fusion 中真实模型仍可选；选择 Fusion 写入 Session Native State 与部署默认（patch timeline：mock-lead → fusion → mock-lead → mock-sidekick → fusion → mock-sidekick；新建 Standard Session 继承 Fusion）；Native `.options` 只能追加，不能过滤/禁用。VM-05～09 = **NOT RUN — BLOCKED BY VM-G1**；推荐不改变当前架构（保留 MSF-B，次选 MSF-F）；报告：`docs/reference/m8-b1-preflight-virtual-model.md`。

37. **Mapping A：原生 Lead 权威与 Sidekick Slot 组合（2026-12-04，最终架构 ACCEPTED）**：维护者已正式选择 Mapping A 作为 M8-B1 目标架构（DEC-A1～A7，ADR-0037），并部分取代 ADR-0036 的 Composer Fork 实施路线。原生 Model Selector 与 Composer 完整保留；原生 Session Model Selection 成为 Lead 唯一 Session 配置权威，Fusion 只派生 `routing.lead`；旧 `route_overrides.lead` 保留为历史/初始化证据，rebind/restart 不再 apply。真实隔离 PoC **82 checks / 0 failures**（含页面 reload 与真实 Host restart）：新 Fusion Session 由 Deployment Default 初始化 Lead 且不写原生全局默认；用户 Hero 选择、reload、Host restart 后原生 mock-lead 保留；旧快照 mock-sidekick 与实际请求 mock-lead 共存；Fusion-only Sidekick 行只改 Sidekick；`/fusion route lead` 被拒绝；probe remove 后原生菜单恢复。**GD-A = NOT SUPPORTED；GD-B = ACCEPTED BY MAINTAINER**；Lead per-batch freeze、两层 Lead 菜单/Reset、UI-C04 与 AGENTS 39/40 已按 M8 架构演进更新；Schema v12 / Wire v2 / Handoff v1 无需版本变更，语义已记录。**B1-A Readiness = READY WITH CONDITIONS；B1-A～E = NOT STARTED**。未执行项：真实 Sidekick activation/continuation/handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项。报告：`docs/reference/m8-b1-preflight-mapping-a.md`；ADR：`docs/decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md`。

38. **B1-A 生产实现事实（2026-12-05，COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS）**：ADR-0037 已在生产 worktree 落地：Lead 的 native `model/selection`/`AgentModel.current()` 是唯一当前权威；legacy `route_overrides.lead` 只作历史/初始化证据，rebind/restart/recovery 不再回写；Fusion 只在真正新 Fusion Session 且无既有原生选择时通过 `agent.model.select()` 做一次初始化，并记录 `fusion-deployment-default-initialization` / `pre-existing-native-selection` / `native-automatic-default` / `initialization-failed` provenance。`/fusion route lead` 与 `route-reset lead` 在任何写入前 retired refusal；joint reset 只重置 Sidekick；`routing.lead` 对 live Agent 派生、对 cold Session 为 null。rc.5 的 `model/selection` 没有 writer 字段，不能细分用户 UI 与 owner RPC；cold Session 不能为投影创建 Agent。真实 packed Host run `2026-12-05T04-13-01-411Z` = 82/0；coverage run `2b3ad488…` changed-code 四项精确 100% 且 historical regression PASS。权威入口：`docs/reference/m8-b1-a-verification-report.md`；B1-B 仍 NOT STARTED / NOT AUTHORIZED。
39. **B1-A-Closeout durable initialization facts (2026-12-05, COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS)**：BA-R01～03 均 CLOSED / VERIFIED。首次初始化使用两阶段 durable boundary：`route.initialization-intent` 与 Lead shell/binding 原子提交；effective Lead evidence、frozen Sidekick route 与 `route.initialization-completed` 在第二个 transaction 原子提交。intent-only = interrupted initialization，恢复必须重用 persisted intent；completion = 初始化结束，不得重复执行；无二者 = true legacy/absent。completion boundary 重新读取最终有效 native Lead route，并把它作为无 explicit Sidekick default 时的继承输入；native selection 始终获胜。malformed/pending fail-closed，tool execution 不是初始化路径。关键恢复窗口已用真实 SQLite/native JSONL 持久化 image 验证，但完整 abrupt-process-crash、多 Session、多 Lead、并发恢复矩阵仍属 B1-B。Canonical entry：`docs/reference/m8-b1-a-closeout-report.md`。

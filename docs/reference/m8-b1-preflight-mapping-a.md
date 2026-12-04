# M8-B1-PRE Mapping A 专项报告 — Native Lead Authority + Fusion Sidekick Authority

**状态**：COMPLETED — ARCHITECTURE ACCEPTED（Mapping A 已由维护者选定；隔离 PoC 通过；正式实现 NOT STARTED）
**日期**：2026-12-04
**DSH 精确版本**：0.2.2-rc.5
**仓库基线**：HEAD d95eeeb7cafad116b347c3b7c18b31c626252df6（工作树含未提交的 PRE/AUTH/MSF/MSF-14/Mapping A 文档）
**权威证据运行**：evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/
**实验装置**：.work/m8-b1-preflight/mapping-a/（gitignored；含 patched Dist、patch Diff、client probe、runner/driver）
**维护者决策**：Mapping A Architecture = **ACCEPTED BY MAINTAINER（DEC-A1～A7，ADR-0037）**；GD-B = ACCEPTED；Composer Fork = SUPERSEDED；MSF-B = VERIFIED FALLBACK（见 §17、ADR-0037）

---

## 1. 总体结论

Mapping A 在 rc.5 上**技术上可行**：原生 Model Selector 与原生 Composer 可以完整保留；Lead 的 Provider/Model/Effort 可以由原生 Session Model Selection 唯一承担；Fusion 可以停止把 Lead 路由快照当作配置权威，只在重新绑定/重启时读取原生状态而不回写；Sidekick 仍由 Fusion Host 独立配置；原生 conversation.input.model.options 可以只追加 Sidekick Model/Effort/Reset，普通 Session 与原生模型行不变。

但 Mapping A **不是无合同代价的实现细节**。它必然改变 M7-IRF 的“Lead 创建时冻结配置”、UI-C04 的“两层 Lead/Sidekick 菜单 + Reset”、AGENTS 不变量 39/40 的“route_overrides 权威”以及 ADR-0036 §2.5 的“Session Routing 以 Fusion Host 为权威”。原生 /model 与 owner RPC 的写入副作用（原生全局默认）无法在 rc.5 内消除，只能由维护者接受 GD-B。因此本轮结论为：

- MA-G1 = **PASS WITH CONDITIONS**（技术门禁通过；产品/合同门禁已由 DEC-A1～A7 裁决）。
- Mapping A = **FEASIBLE WITH LIMITATIONS**（隔离 PoC 验证核心机制；正式实现 NOT STARTED）。
- 维护者最终裁决：**Mapping A = ACCEPTED（目标架构）**；**GD-B = ACCEPTED**；Composer Fork = **SUPERSEDED**；MSF-B = **VERIFIED FALLBACK**；Virtual Fusion Model = **REJECTED**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）。
- 推荐架构 = **Mapping A（条件式优先）**；回退 **MSF-B**。
- 不改变 ADR-0036 已接受正文；是否需要新 ADR/ADR 补充由维护者决定。

### 1.1 判定总表

| 维度 | 判定 |
| --- | --- |
| Mapping A Investigation | **COMPLETED — FEASIBLE WITH LIMITATIONS** |
| MA-G1 Host Authority Feasibility | **PASS WITH CONDITIONS** |
| Native Lead Authority | **VERIFIED WITH LIMITATIONS**（隔离 PoC；正式实现未做） |
| Fusion Sidekick Authority | **VERIFIED WITH LIMITATIONS**（route 命令/UI 行独立；真实 Sidekick activation 未执行） |
| Lead Derived Projection | **VERIFIED WITH LIMITATIONS**（live Agent 时可派生；Agent 不在驻留时为 unknown） |
| Lead Initialization | **VERIFIED WITH LIMITATIONS**（新 Session 首次绑定由 Fusion 默认初始化；用户 Hero 选择保留） |
| Native Global Default Isolation | **NOT ACHIEVED**（GD-A 无合法接缝；只能 GD-B） |
| Native /model Integration | **VERIFIED WITH LIMITATIONS**（原生写 Session State；同时写原生全局默认） |
| Owner RPC Integration | **VERIFIED WITH LIMITATIONS**（合法 Lead 写者；同样写全局默认） |
| Batch Freeze Compatibility | **CONTRACT CHANGE REQUIRED**（Lead 不再按 Batch 冻结；Sidekick 快照合同保留） |
| Session Recovery Compatibility | **VERIFIED WITH LIMITATIONS**（页面 reload + 真实 Host restart 均保留原生选择；多 Session/并发未测） |
| Historical Evidence Fidelity | **VERIFIED WITH LIMITATIONS**（Activation/Handoff/统计仍按真实请求；Lead 当前配置不再作为历史冻结值） |
| Original Native Selector | **VERIFIED**（真实运行，未替换、未遮蔽） |
| Third-party Compatibility | **VERIFIED WITH LIMITATIONS**（普通 Session 原生 options 行保留；Agent Team 专项未单独断言） |
| Native Input Runtime | **VERIFIED**（未接管、未 Fork） |
| ARCH-01 | **NOT APPLICABLE TO MAPPING A（原 ADR-0036 下仍 OPEN）** |
| ARCH-02 | **AVOIDED BY MAPPING A（原 ADR-0036 下仍 OPEN）** |
| ARCH-03 | **ORIGINAL CONTRACT NOT SATISFIED；候选合同下 Session 层双权威消除、全局默认残余仍在** |
| MSF-B | **RETAINED AS VERIFIED CANDIDATE** |
| Virtual Fusion Model | **REJECTED CANDIDATE** |
| Formal Implementation | **NOT STARTED** |

---

## 2. 维护者需求复述与本轮边界

### 2.1 需求复述（用自己的话）

不再尝试接管、Fork 或替换 DSH 原生 Composer/Model Selector，也不注册虚拟模型；改为按角色重新划分配置权威：

1. Lead 的 Provider/Model/Effort 只由原生 Session Model Selection 决定；原生 /model 与 owner RPC 从“绕过者/残余写者”变为 Lead 的合法写者。
2. Sidekick 的 Provider/Model/Effort 仍只由 Fusion Host 的 route_overrides.sidekick 决定；UI 仅通过原生 options Slot 追加 Sidekick 行。
3. Fusion 的 Lead 路由快照降级为派生显示或历史证据；不得在 rebind/restart 时覆盖原生选择，不得作为第二配置权威。
4. 验证 Hero/Fusion Deployment Default 的合法初始化时机、原生全局默认副作用、Batch/Recovery/历史证据影响，并与 MSF-B 做净收益比较。
5. 允许结论为“不可行”或“净收益为负”；不得为继续 PoC 扩大为完整 Host 重构。

### 2.2 本轮实际执行边界

- 只读源码/安装产物审计；真实 DSH rc.5 Web Host + 真实 Chromium + Scripted Provider；隔离 DSH_HOME。
- 在 gitignored 装置内对**当前已构建 Fusion 产物**制作最小 Mapping A Dist Patch，并保留完整 Diff；未修改 packages/*/src。
- 未修改依赖、锁文件、DSH pin、SQLite Schema v12、Projection Wire v2、Handoff Contract v1、Coverage 基线/Bootstrap Exception。
- 未发送真实付费 Provider 请求；未 commit/push/tag/release/publish。
- 未重新开展 Composer Chain、全局 Model Selector Fork、虚拟 Adapter、/model 替换调查；仅引用既有结论。

---

## 3. 方法与证据等级

- **源码级**：当前生产代码（packages/host/src、packages/contracts/src、packages/client/src）与 rc.5 安装源码（node_modules/.pnpm 下的 dsh-agent、dsh-api-session-controller、dsh-agent-default-model、dsh-session、dsh-session-projection、dsh-session-projection-cache、dsh-client-ui-model-selection 等）。
- **运行级（原始 Fusion Host）**：本轮真实 Host 上的原生 selector / /model / owner RPC 行为基线。
- **运行级（临时 Mapping A 实现）**：在已构建 Fusion 产物副本上打 6 处最小 Dist Patch，安装到隔离 DSH_HOME，真实运行；该结果只证明“候选机制可运行”，不证明生产实现已完成。
- **仅源码推导**：Batch/Continuation/Handoff 的完整路径、并发竞态、卸载残留等未执行项，均在 §15/§20 明确标注。
- 判定纪律：VERIFIED / VERIFIED WITH LIMITATIONS / NOT VERIFIED / NOT RUN / CONTRACT CHANGE REQUIRED / BLOCKED；未执行项不标 PASS。

---

## 4. MA-01 — 现有 Fusion 路由权威盘点

### 4.1 结论：route_overrides 只有一个生产写者，原生模型只有三个写点

生产代码中 route_overrides 的唯一写入函数是 coordinator.freezeSessionRoutes（coordinator.ts:1024-1042，经 fusion-store.ts:2344-2355 upsertRouteOverride）；测试专用的 setRouteOverride 不是生产路径。原生模型写入只有三处：service.ts:1627（/fusion route 应用到 live Agent）、service.ts:3852（创建/恢复时应用 Lead/Sidekick 路由）、service.ts:4164（resumeActivation 的 Sidekick resume）。

Lead 路由快照的“当前权威”读取点只有两处：

1. service.ts:3821-3840 ensureExistingSessionRouting：把 sessionRouteOf(lead) 作为第一证据并在 :3839 继续 applyRouteToAgent；这是 rebind/restart 覆盖原生选择的真正根因。
2. service.ts:2725-2741 projectedRoute：先返回 sessionRouteOf(lead)，再回退到 liveAgent.model.current()/binding.route；它决定客户端看到的 routing.lead。

历史证据读取点：coordinator.ts:337-375 observeLeadSession 只记录 binding.route 与 mismatch audit，不写 route_overrides。其他 Lead 读取（/fusion route 的 previous、reset 的继承 base）属于命令/派生路径。

### 4.2 Rebind 覆盖链（当前行为）

agent/created（service.ts:3098）→ bindAgent（:3639）→ fresh = collaboration===null（:3646）→ 非 fresh 时 ensureExistingSessionRouting（:3653）→ sessionRouteOf(lead) 优先（:3825）→ applyRouteToAgent（:3839）→ agent.model.select（:3852）→ 原生追加 model/selection（rc.5 dsh-agent/src/model-selection.ts:112-115）。因此用户通过原生 /model 或 owner RPC 改过的模型，会在下一次 Agent 创建/恢复时被 Fusion 旧快照覆盖，且 observeLeadSession 只看到覆盖后的值，mismatch audit 不会触发。该行为在真实运行中由本轮 PoC 的负向 Oracle 复现/反证（见 §11）。

### 4.3 联合事务、Batch 耦合与合同影响

- 联合 Lead+Sidekick 写事务只有三处：创建（service.ts:3656-3665）、Reset（:1406）、legacy materialization（:3838）；它们都是 route 自身的 SQLite 事务，不与 Batch/Activation/Handoff/Acceptance 合并。
- 没有任何 acceptance/evidence 代码读取 Lead route；BatchRecord/BatchRevisionRecord 不含 route 字段；Activation 的 route 是 Sidekick route（delegation 时解析，coordinator.ts:985-996、2451-2480）。
- 路由冻结与 Batch 生命周期**没有必然耦合**；Batch 只读取 Sidekick route（prepareHandoff、currentResumeRoute）。
- 但 M7-IRF/AGENTS 不变量 39/40 与 G7-03 仍把“Lead 创建时冻结、两层菜单、Reset 复制默认”作为产品合同；这是 Mapping A 必须修改的合同，不是实现细节。

### 4.4 需要修改的代码位置（正式实现建议）

1. bindAgent：Lead 分支不再 apply 旧快照，observation 使用原生 route。
2. ensureExistingSessionRouting：删除 Lead evidence 的 apply；仅保留 Sidekick materialization。
3. freezeNewSessionRouting：Lead 默认只在首次创建时通过 agent.model.select 初始化一次；不写 Lead 配置权威。
4. /fusion route：拒绝 lead；保留 sidekick。
5. /fusion route-reset：限制 sidekick；Lead 不再可 Reset。
6. projectedRoute：Lead 先读 liveAgent.model.current()，无 live Agent 时返回 null/unknown（不把历史行当当前配置）。
7. coordinator.observeLeadSession：允许更新 binding 的历史 route（派生证据），但不产生 authority。
8. 客户端 control.tsx/menu.ts：删除 Lead 两层菜单项；只保留原生 selector 与 Sidekick options 行。
9. docs/invariants：更新 AGENTS 39/40、M7-IRF、UI-C04、技术设计 §B.2；新增 ADR/ADR 补充。

本轮 Dist Patch 只覆盖 1/2/4/5/6 + 一个 model/selection→projection 派生监听，共 6 处（见 §11.2）。

---

## 5. MA-02 — rc.5 原生 Lead Selection 权威语义

### 5.1 关键事实

- AgentModel.select（dsh-agent/src/model-selection.ts:112-115）是同步、无校验的公开写入口：仅当完整 selection 与 pending ?? lastUsed 不同才追加 model/selection；不写任何全局默认。调用者负责可用性/能力校验。
- AgentModel.current()（:105-110）= pending ?? lastUsed；无记录时回退到 live AgentOptions（runtime-types.ts:27-41）。下一次 step 的 preparation 读取一次并冻结（dsh-agent-loop/src/agent.ts:289-323），因此选择变更只影响后续 step，不会改正在进行的请求。
- modelSelection projection（model-selection.ts:72-90）：Host state 是 lastUsed/pending；wire view 是 lastUsed/next = pending ?? lastUsed。没有 current 字段；current 只是 AgentModel.current() 方法。
- model/selection 事件只带 provider/model/reasoningEffort，没有 source/reason/writer（dsh-agent/src/types.ts 与 session event）；无法区分用户 /model、session.selectModel、Fusion 写入、ACP/SDK/headless。
- 公开观察/读取接缝：ctx.on('session/event')（Fusion 已使用）、ctx.sessionProjections.snapshot(session,['modelSelection'])、ctx.sessionProjectionCache.cachedSnapshot(header,['modelSelection'])、ctx.sessionQuery.observeSession(id)、live Agent 的 agent.model.current()。
- 历史 model/selection 不会在 resume 时重新派发；bind 时必须主动读 agent.model.current()/projection，不能只订阅 session/event。
- session.selectModel（dsh-api-session-controller/src/commands.ts:161-195）链：resolveAgent → requireModel → resolveCallConfig → agent.model.select → fire-and-forget agentDefaultModel.saveSelection。全局默认写是这条 RPC 的副作用，不是 AgentModel 的。
- 合法默认中性写入口是 agent.model.select；ACP/SDK/headless 有先例；Fusion 当前已使用。

### 5.2 读取策略结论

推荐 A+B：Fusion 每次需要 Lead 路由时优先读取原生 live Agent；Projection 只发布派生结果；不保留具有独立写权的 Fusion Lead 配置。C（带原生版本身份的派生快照）可选，但只能用于显示/证据，且必须能识别 stale、不得反向覆盖、Host restart 后必须从原生权威重新收敛。本轮未实现 C 的持久派生表；route_overrides.lead 只保留为历史/初始化标记。

---

## 6. MA-03 — Lead 快照降级为派生/历史证据

可行。SQLite 表结构、Projection Wire v2、Handoff Contract v1 均不需要版本变更：

- route_overrides.lead 可继续存在（旧 Session 已发布数据不能删除），但生产读取路径不再把它当配置权威；ensureExistingSessionRouting 不再 apply；projectedRoute 优先 live 原生选择，无 live 时返回 null（unknown），而不是把旧行冒充当前配置。
- Projection Wire v2 的 FusionRoutingView 已允许 lead 为 null（contracts/src/projection.ts:69-75、270-277、389-434）；保持 schemaVersion=2 即可，语义变化写入文档/ADR，而不是新 Wire 版本。
- 旧 Lead 行保留为历史证据；首次创建时写入的 Lead 行可同时充当“已初始化”标记，避免 rebind 再次应用默认。
- 受限：Agent 不在驻留时只能显示 unknown；不实现持久派生缓存就无法在冷 Session 显示“上次原生选择”。这是产品/实现选择，不是 Authority 阻塞。

---

## 7. MA-04 — Hero 与 Deployment Default 初始化

候选规则与验证：

1. Fusion Deployment Default（plugins.bundle.config 的 defaults.lead/sidekick）在**新 Fusion Session 首次被 Host 观察**时解析一次；Lead 默认通过 agent.model.select 写入原生 Session 状态（不写原生全局默认）；Sidekick 默认写入 route_overrides.sidekick。
2. 用户随后在 Hero/Composer 原生选择器中的显式选择是原生状态；后续任何 bind/rebind/restart 都不得覆盖。
3. 已存在 Session 不因运行中修改 Deployment Default 而重置。
4. 普通 Session 不读取 Fusion Deployment Default。
5. 不通过“不断检查并重设原生状态”实现初始化。

真实运行验证（临时 Mapping A 实现）：新建 Fusion Session 后，原生 trigger 立即显示 Deployment Default 的 Mock Sidekick（且原生全局默认仍是 Mock Lead）；用户随后在 Hero 原生选择 Mock Lead，首个真实请求捕获为 mock/mock-lead；页面 reload 与 Host restart 后仍为 mock-lead。证明初始化时机可区分、用户选择可保留。

限制：首次初始化写入未保留“Fusion 初始值”的独立审计行（可增加 provenance/audit）；legacy Session 的迁移策略未运行（源码推导：不重新初始化，保留现有原生选择）。

---

## 8. MA-05 — Native Global Default 副作用

- **GD-A（零写入）不可实现**：rc.5 的 session.selectModel 在命令处理里无条件 fire-and-forget saveSelection；/model 与 owner RPC 都走这条链；无 pre-write hook，Fusion 无法在 rc.5 内阻止。
- **GD-B 是唯一可行取舍**：接受“原生 Lead Selection 的全局默认副作用属于 DSH 原生行为，不属于 Fusion 配置权威”；Fusion Deployment Defaults 仍只经 plugins.bundle.config；Sidekick route 命令、Fusion 初始化路径、options 行均不写原生全局默认。
- 真实归因（本轮 timeline）：Standard Session 原生选择 Mock Sidekick → patch 变为 mock-sidekick；恢复 Mock Lead → patch 回 mock-lead；Fusion 初始化（Fusion 默认 mock-sidekick）**没有**写全局默认；owner RPC 选择 Mock Sidekick → patch 再次变 mock-sidekick；最后恢复 mock-lead。最终全局默认为 mock-lead，验证 Fusion 自身路径零写入、原生路径写入如实存在。
- 未执行：原生 Effort-only 写入、登录初始化、settings 通用写入的独立归因；源码已知它们共享 saveSelection 或 volatile 配置路径，不能假定隔离。

---

## 9. MA-06 — 命令、SQLite、Projection 兼容

- /fusion route lead：Mapping A 下应禁用（本轮临时实现返回业务错误；原生状态不变）。/fusion route sidekick：保留，真实运行验证成功且不触碰 Lead。
- /fusion route-reset：Lead 半应禁用；Sidekick Reset 仍可复制 Deployment Default。本轮真实运行验证 Sidekick Reset 生效，Lead 不变。
- route_overrides.lead：保留字段与旧行；语义降级为历史/初始化标记；不迁移、不删除、不改 Schema v12。
- Projection：routing.lead 由 live 原生选择派生；无 live Agent 时为 null。Wire v2 不变；语义变化需 ADR/验收口径更新。
- Handoff Contract v1：无字段变化；Activation route 仍是 Sidekick route，handoff 两阶段合同不变。
- 风险：旧 Lead override 可能被旧版本/外部工具误读为权威；需要文档/版本迁移说明，或在未来版本增加 provenance 字段（不改 v2 也可先文档冻结语义）。

---

## 10. MA-07 — Batch、Runtime 与历史证据

- 未发现 Batch/Activation/Handoff/Acceptance 读取 Lead route；Batch 的 route 只与 Sidekick 相关。
- Lead 的原生选择按 rc.5 语义在下一次 step 生效，不改在途请求；这与“不打断用户任务”不冲突。
- 但 M3/M7 的“per-role routes … never switched mid-batch”与 UI-C04 的“Session Route Snapshot/Reset”不能原样保留给 Lead；必须改为“Sidekick 激活快照与历史证据冻结；Lead 当前配置由原生选择决定，实际请求证据来自 request header/lastUsed”。
- 历史证据：activation.route、handoff、tool evidence、statistics 的 lastUsed 不受影响；Fusion 不得用当前 Lead 选择改写历史 activation 或 evidence。
- 未执行：真实 Sidekick activation、同批 resume、continuation、handoff、跨 Batch 的真实运行；因此“Lead 中途原生变化对 Batch 合同的实际影响”归类为 **CONTRACT CHANGE REQUIRED + 运行未验证**，不得写成已验证兼容。

---

## 11. MA-08 — 隔离 Mapping A Host PoC

### 11.1 装置

- 真实 DSH 0.2.2-rc.5 Web Host、真实 Chromium、隔离 DSH_HOME、Scripted Provider（provider=mock，零真实付费请求）。
- Fusion 产物：当前 packages/bundle 构建产物的副本（不修改源代码），打 6 处 Dist Patch；patch 完整 Diff 在证据 apparatus/fusion-mapping-a.patch。
- Client probe：isolated package dsh-fusion-m8b1-mapping-a-probe，向 conversation.input.model.options 注册 Fusion-only 的 Sidekick Model/Effort/Reset 行，并提供 window.__MA__ 诊断；通过真实 dsh plugin add 安装，运行结束后真实 plugin remove。
- 临时 Patch 只存在于 gitignored 装置；不进入生产仓库、不进入发布产物。

### 11.2 Dist Patch 内容（6 处）

1. ensureExistingSessionRouting：Lead 只读原生 route，不 apply 历史快照；Sidekick materialization 保留。
2. projectedRoute：Lead 优先 liveAgent.model.current()，无 live 时返回 null；Sidekick 逻辑不变。
3. /fusion route：role=lead 返回业务错误（Direction A）。
4. /fusion route-reset：lead 拒绝；无参数时只重置 Sidekick。
5. route-reset 文案：明确只重置 Sidekick。
6. session/event 监听：model/selection 后 queueMicrotask 发布派生 projection（避免 append 重入）。

### 11.3 真实运行结果

权威运行：evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/（**82 checks / 0 failures**；driver mapping 37 + mapping-restart 5 + mapping-after-remove 5，runner 35；capture 4 次请求 = 3 次主请求 + 1 次 title，全部 mock）。

已验证：

1. 原生 Model Selector 在 Standard/Fusion 均完整保留；未替换、未遮蔽。
2. Standard Session 原生选择写 Session State；Fusion 初始化不写原生全局默认；原生最终仍为 mock-lead。
3. 新 Fusion Session 首次绑定使用 Deployment Default Mock Sidekick（原生状态），trigger 立即可见。
4. 用户 Hero 原生选择 Mock Lead；首个真实请求捕获 provider=mock、model=mock-lead。
5. Fusion projection routing.lead = mock-lead（派生）；routing.sidekick = mock-sidekick（Fusion 配置）。
6. Sidekick Model 行把 Sidekick 从 mock-sidekick → mock-lead → mock-sidekick；Lead 原生选择始终 mock-lead。
7. Sidekick Effort 行写 high；Lead 不变。
8. 普通 Session 不渲染 Sidekick 行；原生模型行保留。
9. /fusion route lead 返回业务错误且不改原生状态；/fusion route sidekick 成功且不改 Lead。
10. owner RPC 写原生 Session State（合法 Lead 写者），Sidekick 不变。
11. 页面 reload 后原生选择 mock-lead 保留；Host restart 后再次验证保留。
12. 旧 route_overrides.lead = mock-sidekick（stale）与原生 mock-lead 共存；reload 后首个真实请求仍为 mock-lead；Host restart 后第三个请求仍为 mock-lead。这是本轮最关键的负向 Oracle。
13. Sidekick Reset 行在 reload 后恢复 mock-sidekick/medium；Lead 不变。
14. Probe plugin 真实 remove 后 window.__MA__/__AUTH__ 消失，原生 menu 无 Sidekick 行，原生 trigger 与模型行恢复。
15. 运行清理：browser/host CleanupOutcome = VERIFIED_CLEAN；零真实付费请求。

运行工件：patched Fusion tarball SHA-256 4ce775d40b255fb3c68bc56ae81937d75f8e2481cde7f016fbcce75be57639dd（476,542 B / 114 members）；client probe SHA-256 bfd6d28b84580cb0525ad5ffd8e3aa2d3bb187628bd743a06b14f9f56f1d5cb5（17,103 B）；连接器 SHA-256 c3cf24211cb769dc6fa8f79e99003ef67c14aead61c415c3a4d24a43f3e7713c。

限制：

- 全部运行基于临时 Dist Patch；正式生产 Host 代码未改、未构建、未测试。
- 未执行真实 Sidekick activation/同批 resume/continuation/handoff；Sidekick 独立性只验证到“命令与 UI 行写入 + 不触碰 Lead”，未验证实际 Sidekick 请求使用该路由。
- 未执行并发（选择与请求/激活同时）、多 Lead、多 Session 隔离、迟到 projection、卸载残留、Host 重启前有 pending selection 等 Oracle。
- Host restart 只验证一个 Session 与单个 pending/current 场景；不代表所有恢复路径。
- projectRoute 在无 live Agent 时返回 unknown；未实现冷 Session 派生缓存。

---

## 12. MA-09 — 原生 Selector + Sidekick Slot 组合

- 原生 Composer/输入运行时未接管：真实运行中原生 editor、权限、发送、附件、草稿路径不变（本轮只读/发送验证）。
- conversation.input.model.options 的 5 个 Sidekick 行在 Fusion 根菜单可见；原生 Model/Effort 行、原生第三方贡献（如 Agent Team 行）仍在原生菜单渲染；普通 Session 不出现 Sidekick 行。
- 未占用 .label 单槽；未修改原生 ModelSelect/ModelDirectory；未复制模型目录（行内容为固定测试路由，正式实现应复用 ModelDirectory 或受控 catalog）。
- Probe 卸载后原生菜单完整恢复；无 FOUC/残留行。
- Agent Team 兼容：原生 Agent Team 的 model.options 贡献未被替换或删除；本轮未对 Agent Team 的真实开关行为做专项断言，列为限制。

---

## 13. MA-10 — 架构比较

| 维度 | Mapping A | MSF-B | MSF-F 旧方案 |
| --- | --- | --- | --- |
| 原生 Composer | 完整保留 | 完整保留 | 完整保留 |
| 原生 Model Selector | **完整保留（原始组件）** | 全局派生替换；普通 Session NATIVE-DERIVED | 完整保留（options 追加） |
| 普通 Session 组件身份 | 真正原生 | NATIVE-DERIVED | 真正原生 |
| 第三方 Slot 兼容 | 完整保留 | .label/.options 贡献回归 | 完整保留（但无角色行） |
| Lead 配置权威 | 原生 Session Selection | Fusion route_overrides | 双写者 |
| Sidekick 配置权威 | Fusion Host | Fusion Host | Fusion Host |
| /model | 原生行为，合法 Lead 写者 | 原生 /model 残留写者 | 原生 /model 残留写者 |
| Owner RPC | 合法 Lead 写者 | 残留写者 | 残留写者 |
| Native Global Default | GD-B（原生副作用） | 仍存在 | 仍存在 |
| Fusion Deployment Defaults | 仅初始化，不动态覆盖 | 创建时冻结，Session 菜单显示 | 创建时冻结 |
| Batch Freeze | Lead 不冻结；Sidekick 快照保留 | Lead/Sidekick 冻结 | Lead/Sidekick 冻结 |
| Session Recovery | 原生选择优先；旧快照不回写 | 快照恢复 | 快照恢复 |
| Historical Evidence | 实际请求 header/lastUsed；activation/Handoff 不变 | 同 | 同 |
| SQLite 合同影响 | 语义变化；Schema v12 不变 | 语义保持 | 语义保持 |
| Projection 合同影响 | routing.lead 派生/null；Wire v2 不变 | routing 保持 | routing 保持 |
| Host 改造规模 | 中：routing/bind/projection/命令 | 小：Host 不变 | 小：Host 不变 |
| UI 派生源码规模 | 0（仅 options 行） | 约 1,071 行/3 文件 | 中（二级面板） |
| Coverage 实施成本 | 低-中：Host 路径新增/修改测试 | 中：Fork 源码 100% 覆盖 | 中 |
| 长期维护成本 | 低 UI 维护；中 Host 合同维护 | 高：跟随原生 selector 上游 | 中：双写者合同债务 |

结论：Mapping A 在**原生兼容性、第三人贡献、UI 代码量、普通 Session 身份**上明显优于 MSF-B；代价是 Host routing 语义与 M7 产品合同重构，以及 GD-B。若维护者接受“角色级配置权威 + 原生全局默认副作用”，Mapping A 是更低维护成本的长期架构；否则 MSF-B 是已验证的回退。二者都不需要上游修改。

---

## 14. 对维护者 10 个问题的直接回答

1. **Mapping A 是否在 rc.5 上实际可行？** 是，机制级真实运行可行；生产实现未做，需 Host routing/合同修改。
2. **原生 Model/Effort 能否直接作为 Lead 唯一配置入口？** 能；原生选择经 agent.model.select 写 Session state，下一 step 生效。
3. **/model 与 owner RPC 能否成为合法 Lead 写者，而非绕过者？** 能；二者都写 Session state。但它们同时写原生全局默认，这是 rc.5 原生行为，Fusion 无法阻止。
4. **Sidekick 配置能否继续由 Fusion 独立维持？** 能；/fusion route sidekick 与 options 行只写 route_overrides.sidekick，不触碰 Lead；真实 Sidekick activation 未执行，故为 VERIFIED WITH LIMITATIONS。
5. **是否完全保留原生 Selector 与第三方 Contribution？** 原生 Selector 完整保留；普通 Session 与原生 options 贡献保留；Agent Team 专项未单独断言，列为限制。
6. **Fusion Deployment Default 能否在正确时机应用？** 能：新 Fusion Session 首次绑定通过 agent.model.select 初始化 Lead；用户 Hero 选择保留；旧 Session 不会被动态覆盖；普通 Session 不受影响。
7. **Native Global Default 副作用有多大？** /model、Composer 原生选择、owner RPC 都 fire-and-forget 写 agentDefaultModel；GD-A 不可实现；只能接受 GD-B 或放弃 Mapping A。
8. **恢复时会不会覆盖用户原生选择？** 候选实现不会：ensureExistingSessionRouting 不再 apply Lead 旧快照；页面 reload 与真实 Host restart 均保留 native mock-lead，且 stale route_overrides.lead 仍为 mock-sidekick。
9. **是否破坏 Batch Freeze、Continuation、Recovery 或历史证据？** Lead 的 per-batch 冻结语义必须修改；Sidekick 快照、Handoff、Activation 历史证据可保留；未执行真实 Batch/Continuation 运行，故为合同变更 + 未验证。
10. **是否真正比 MSF-B 更易维护？** UI/原生兼容性明显更好、代码量更小；但 Host 合同与 M7 UI 产品语义变更更大。若接受新合同，是；否则 MSF-B 更稳妥。

---

## 15. 退出验收 MAE-01～16

| ID | Verdict | Evidence | Limitations | Remaining Action |
| --- | --- | --- | --- | --- |
| MAE-01 | PASS | §4 read/write matrix | — | 正式实现前复核 |
| MAE-02 | PASS | §5 rc.5 citations | — | — |
| MAE-03 | PASS WITH LIMITATIONS | §6 | 无冷 Session 派生缓存 | 可选实现派生缓存 |
| MAE-04 | VERIFIED WITH LIMITATIONS | §7 + PoC | legacy Session 未运行 | 迁移/兼容策略 |
| MAE-05 | PASS | §8 + timeline | Effort/settings 路径未单测 | 独立归因补充 |
| MAE-06 | PASS WITH LIMITATIONS | §9 + PoC | 旧 override 误读风险 | 文档/迁移说明 |
| MAE-07 | PASS WITH LIMITATIONS | §4/§9/§10 | 语义变化需 ADR | ADR/验收口径 |
| MAE-08 | CONTRACT CHANGE REQUIRED | §10 | 真实 Batch/Continuation 未运行 | 合同修订 + 运行验证 |
| MAE-09 | PASS | §11.3 | 临时 Dist Patch | 生产实现 |
| MAE-10 | PASS WITH LIMITATIONS | §11.3 | 真实 Sidekick activation 未执行 | 后续 PoC |
| MAE-11 | PASS | §11.3 restart oracle | 单 Session 场景 | 多 Session/边界 |
| MAE-12 | NOT RUN | — | 并发/多 Lead 未测 | 后续 PoC |
| MAE-13 | PASS | §12 + PoC | Agent Team 专项未断言 | 兼容性回归 |
| MAE-14 | PASS | §13 | 成本为工程估算 | 维护者评估 |
| MAE-15 | PASS | §17 | 决策未批准 | 维护者 |
| MAE-16 | PASS | §19/gates | — | — |

---

## 16. MA-G1 — Host Authority Feasibility Gate

1. 是否可以合法读取原生 Lead 配置权威？**是**（agent.model.current / singleton projections / cache）。
2. 是否可以使 Fusion Lead 路由不再成为独立写入权威？**是**（拒绝 lead command；停止 apply；projection 派生）。
3. 是否可以停止旧 Fusion 快照在 rebind 时覆盖 Native Selection？**是**（PoC: reload + Host restart 均保留 mock-lead）。
4. 是否存在可接受的默认值初始化机制？**是，有条件**：首次 agent/created 用 agent.model.select 初始化；用户后续选择不被覆盖；legacy 语义需定义。
5. 是否可以保持 Sidekick 独立路由事务？**是**（源码 + /fusion route sidekick 运行）。
6. 是否能够保持 Batch、Handoff、Continuation 和证据合同？**部分**：Activation/Handoff/证据可保留；Lead per-batch freeze 与 M7 UI 合同必须修改；真实 Batch/Continuation 未运行。
7. 是否可以在不修改上游的情况下实现？**是**。
8. 是否需要改变 SQLite / Projection / Handoff 版本？**否**：Schema v12/Wire v2/Handoff v1 不变；语义变化需 ADR/验收更新。
9. Native Global Default 副作用是否是唯一需要维护者接受的主要产品取舍？**否**：还包括 Lead per-batch freeze、两层菜单/Reset 移除、Session 创建配置语义、Projection 语义；GD-B 只是最显眼的一项。

**MA-G1 = PASS WITH CONDITIONS。**

---

## 17. 维护者决策（2026-12-04 已裁决）

> 以下 MD-A1～A7 为调查阶段提出的候选决策；维护者已于 2026-12-04 通过 **DEC-A1～DEC-A7 / ADR-0037** 正式裁决。保留原始问题文本作为决策历史。

### MD-A1 — Lead Authority → **DEC-A1 / DEC-A5 已接受**
DSH Native Model Selection 为 Lead 唯一 Session 配置权威（Fusion 只做派生/证据）。

### MD-A2 — Native Global Default → **DEC-A2 已接受（GD-B）**
接受原生 Lead Selection 的 agentDefaultModel.saveSelection 副作用（GD-B），并明确其不属于 Fusion 配置权威；GD-A 不再作为可行目标。

### MD-A3 — Fusion Deployment Default Initialization → **DEC-A3 已接受**
批准“新 Fusion Session 首次绑定初始化、已有 Session 不重写、普通 Session 不读取”的 Hero/Session 初始化合同。

### MD-A4 — Lead Route Command → **DEC-A4 已接受（L-A 方向）**
禁用或明确弃用 /fusion route lead 与 route-reset lead；Sidekick 命令与 Reset 保留；盘点联合 Reset 与历史别名。

### MD-A5 — Persistence & Projection → **DEC-A5 已接受**
route_overrides.lead 为历史/初始化证据；routing.lead 从原生权威派生；Schema v12 / Wire v2 / Handoff v1 版本不变，语义需正式验证。

### MD-A6 — Batch / Recovery Contract → **DEC-A6 已接受**
Sidekick 快照冻结；Lead 当前配置由原生选择决定；历史证据来自实际请求；真实 Activation/Continuation/Handoff/并发/多 Lead 转入 B1-B 硬门禁。

### MD-A7 — Architecture Rebaseline → **DEC-A7 已接受**
Mapping A 成为 M8-B1 正式目标架构；Composer Fork = SUPERSEDED；MSF-B = VERIFIED FALLBACK；MSF-F = 历史候选；Virtual Fusion Model = REJECTED。ADR-0036 历史正文保留，通过 supersession record 说明关系。

---

## 18. 最终状态

~~~text
M8-A                            = CLOSED
M8-B1-PRE                       = COMPLETED
Preflight Verdict               = PASS WITH LIMITATIONS
Architecture Decision           = ACCEPTED
Selected Architecture           = MAPPING A

Native Lead Authority           = POC VERIFIED WITH LIMITATIONS
Fusion Sidekick Authority       = POC VERIFIED WITH LIMITATIONS
Original Native Selector        = RETAINED
Original Native Composer        = RETAINED

GD-A                            = NOT SUPPORTED
GD-B                            = ACCEPTED BY MAINTAINER

ARCH-01                         = NOT APPLICABLE TO SELECTED ARCHITECTURE
ARCH-02                         = AVOIDED BY SELECTED ARCHITECTURE
ARCH-03 Original Contract       = SUPERSEDED BY APPROVED ROLE AUTHORITY CONTRACT
ARCH-03 Production Remediation  = NOT IMPLEMENTED

Composer Fork                   = SUPERSEDED
MSF-B                           = VERIFIED FALLBACK
Virtual Fusion Model            = REJECTED

Batch / Continuation / Handoff  = FORMAL VERIFICATION PENDING
Third-party Compatibility       = FORMAL VERIFICATION PENDING
B1-A Readiness                  = READY WITH CONDITIONS

B1-A～E Implementation          = NOT STARTED
M8-B2～G                        = NOT STARTED
G8                              = NOT RUN
Project Version                 = v0.0.0
~~~

---

## 19. 证据与复现

- 运行：evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/（run.json、checks、observations、capture.jsonl、fusion-state*.json、patch-timeline.json、screenshots、apparatus/、host.log、host-restart.log）。
- 装置：.work/m8-b1-preflight/mapping-a/（patch-fusion.mjs、fusion-mapping-a.patch、patch-meta.json、probe-src/、probe-bundle/、build-probe.mjs、build-driver.mjs、run.mjs、drive.mjs）。
- 运行命令：node .work/m8-b1-preflight/mapping-a/run.mjs（需真实 Chrome；隔离 DSH_HOME；Scripted Provider；零付费请求）。
- 复现要点：安装 patched tarball + probe tarball；profile seed agent-default-model=mock/mock-lead；overlay defaults.lead/sidekick=mock/mock-sidekick；driver phases mapping → mapping-restart → mapping-after-remove。

---

## 20. 限制与未验证

1. 临时 Dist Patch 不等同正式实现；未改 packages/*/src、未构建生产包、未跑测试套件。
2. 未执行真实 Sidekick activation/continuation/handoff；Sidekick 独立性仅到命令与 UI 行。
3. 未执行并发/多 Lead/多 Session/迟到 projection/卸载残留/pending selection 边界。
4. Host restart 只验证一个 Session；未验证多 Session 与历史 Session 迁移。
5. Agent Team 与其它第三方 options 贡献仅按“原生行仍存在”观察，未做专项行为断言。
6. 未实现冷 Session 的持久派生缓存；routing.lead 在 Agent 不驻留时为 null。
7. 未做正式 Coverage/测试更新；正式实现需新增 Host 路径测试与 B1-A/B 合同更新。
8. 未发送真实 Provider 请求；Scripted Provider 只验证路由与请求配置，不验证真实模型质量/计量差异。
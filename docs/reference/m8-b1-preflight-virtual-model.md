# M8-B1-PRE 补充调查 — Virtual Fusion Model & Native Slot Composition（MSF-14）

> 状态：**COMPLETED — NEGATIVE GATE（VM-G1 FAILED）**
> 范围：M8-B1-PRE 的候选架构调查；不进入 B1-A～E、不实现正式产品功能、不修改生产源码/依赖/基线、不 commit/push/tag/release。
> 维护者候选：Virtual Fusion Model + Native Model Selector + Role Configuration Slot Insert。
> 权威前置：MSF round 报告 m8-b1-preflight-model-selector-fork.md、AUTH round 报告 m8-b1-preflight-authority-investigation.md。
>
> **2026-12-04 最终裁决**：维护者选择 **Mapping A** 作为 M8-B1 目标架构（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）；**Virtual Fusion Model = REJECTED**，**VM-G1 FAILED** 与全部负面发现保留，VM-05～09 仍为 NOT RUN — BLOCKED BY VM-G1。

## 1. 总体结论

### 1.1 判定总表

| 维度 | 判定 | 关键依据 |
| --- | --- | --- |
| **MSF-14 round** | **COMPLETED — NEGATIVE GATE** | VM-G1 硬门禁失败；保留完整负面结论；仅执行低成本虚拟模型注册 smoke test |
| Virtual Model Registration | **VERIFIED WITH LIMITATIONS** | 公开 ctx.llm.registerAdapter() 可注册 fusion/fusion；真实 Host 中 native Composer + /model 均出现 |
| Native Slot Composition | **NOT RUN — BLOCKED BY VM-G1** | 静态与既有 SP-01/MSF-10b 证据表明 .options 只能追加；不能过滤/替换原生 Model/Effort 行 |
| Session Catalog Filtering | **NOT SUPPORTED** | 无 per-Session catalog / resolver filter / provider scope / catalog projection |
| Native Model Row Disable | **NOT SUPPORTED** | ModelCatalogModel 无 disabled 字段；模型行仅 busy 时 disabled |
| Native /model Filtering | **NOT SUPPORTED** | /model popup 与 Composer seat 共用同一全局 catalog；无 available/options 装饰接缝 |
| Virtual Model Execution | **VERIFIED WITH LIMITATIONS** | Scripted Adapter 可执行并收到 sessionId；未实现真实 Provider 委托 |
| Native Metadata Fidelity | **NOT VERIFIED / STRUCTURALLY LIMITED** | resolveModel/resolveCallConfig 无 Session ID；只能返回固定 metadata |
| Global Default Isolation | **NOT ACHIEVED** | 真实运行：选择 Fusion 后部署默认 patch 从 mock/mock-lead 变为 fusion/fusion，新 Standard Session 继承 Fusion |
| Strict Configuration Authority | **NOT ACHIEVED** | 原生 /model、owner RPC、settings/login 仍是残余写者；虚拟模型新增一条原生写路径 |
| Original Native Selector | **RETAINED / VERIFIED** | 未 Fork；Standard/Fusion 原生 Composer、Selector、输入运行时均保持原生 |
| VM-G1 | **FAILED — NO LEGAL SESSION-AWARE FILTERING SEAM** | 10 项候选接缝均无公开、稳定、Session-aware 合同 |
| Recommended Architecture | **MSF-B（保留）**，次选 MSF-F | 虚拟模型路线不满足过滤/隔离要求，不推荐替换 MSF-B |
| MSF-B | **RETAINED AS VERIFIED CANDIDATE** | 既有 55/55 真实 PoC 有效 |
| ADR-0036 Impact | **决策不变；建议补充 ADR/实施记录关闭虚拟模型路线** | 本轮不自行改写 Accepted 决策 |
| Formal Implementation | **NOT STARTED** | 不进入正式 Virtual Adapter 实施或 Model Selector Fork |

### 1.2 一句话结论

**rc.5 没有合法的 Session-aware 模型目录过滤接缝。** 虚拟 fusion/fusion 模型可以通过公开 ctx.llm.registerAdapter() 注册并在原生 Composer / /model 中显示、选择、执行，但它对**所有 Session 全局可见、真实模型在所有 Session 仍可选**，且选择会写入 Session Native State 与部署默认，导致全局默认污染。目标架构的“Fusion Mode 只显示/允许虚拟模型，普通 Mode 不显示虚拟模型，/model 遵循同一过滤”**不可实现**（不依赖上游/不 Fork 原生 Selector 的前提下）。

## 2. 范围与方法

### 2.1 范围（用自己的话复述）

维护者希望**不再 Fork 原生 Model Selector**，改为注册虚拟 Fusion 模型、保留原生 Composer/Selector，并通过原生 conversation.input.model.options 插入 Lead/Sidekick 配置；Fusion 只允许虚拟模型，普通 Mode 隐藏虚拟模型，/model 遵循相同 Session-aware 可用性。本轮先验证 **VM-G1（Session-aware Model Catalog Gate）**；若失败，则保留负面结论，只做注册 smoke test，不进入完整虚拟 Adapter / 角色路由重构。

### 2.2 方法

1. **只读源码审计**：DSH 精确 dsh-v0.2.2-rc.5（commit 9c2670d3bce5275e0d1610272958121af87787bb），逐文件核查 LLM registry、Model Catalog、ModelDirectory、ModelSelect、/model、session.selectModel、ConfigEditor。
2. **候选接缝穷举**：VM-02 的 10 项候选逐一区分“技术可写 / 公开可访问 / 有扩展合同 / 能稳定控制两个入口”。
3. **真实 Host smoke test**：隔离 DSH_HOME + 真实 DSH Web Host + 真实 Chromium + Scripted mock Provider + 隔离虚拟 Adapter；注册 fusion/fusion，观察 Standard/Fusion 两态、/model、全局默认、owner RPC、执行 capture。
4. **负面证据优先**：不把可写 SnapshotStore、私有字段、全局注册切换、请求期报错冒充过滤；不把 PoC 成功升级为产品可行。

### 2.3 证据等级

- VERIFIED：真实 Host + Chromium 观测 + 逐行源码；
- VERIFIED WITH LIMITATIONS：运行成立但覆盖范围有限（见 §17）；
- NOT SUPPORTED：源码与运行共同证明不存在公开合同；
- NOT RUN — BLOCKED BY VM-G1：门禁失败后未执行的完整工作包。

## 3. VM-01 — 原生 Catalog / Directory 所有权

| # | 事实 | 源码 |
| --- | --- | --- |
| 1 | Host Model Catalog 是 **Host-generation 级共享目录**；buildModelCatalog(ctx, defaultSelection) 不接收 Session ID | packages/api/session-controller/src/catalog.ts:15-73 |
| 2 | session/modelCatalog Remote 无参数，每次重新读取全局 llm.listProviders()/listModels() | packages/api/session-controller/src/index.ts:343-346 |
| 3 | Client ModelCatalogDirectory 是插件级单例，只拉取上述全局 catalog | packages/client/ui-model-selection/src/client/catalog.ts:15-107 |
| 4 | ModelDirectoryResolver（ctx.modelDirectories）按 Session 创建 ModelDirectory，但共享同一个 catalog | service.ts:37-82 |
| 5 | ModelDirectory 的 groups/failures 直接来自共享 catalog；Session 只影响 current/pending | directory.ts:44-195 |
| 6 | /model popupSelect 与 conversation.input.model seat 共用同一个 per-Session ModelDirectory | index.ts:110-196 |
| 7 | ModelCatalogModel 无 disabled/availability 字段 | packages/api/session-controller/src/types.ts:111-140 |
| 8 | 原生模型行只按 busy disable | ModelSelect.tsx:595 |
| 9 | /model 与 Composer 使用同一 optionsOf/selectionOf 数据 | index.ts:45-108 |

**结论**：Catalog 所有权在 Host generation / 原生 client plugin；Session 只是“目录的消费者”，不是“目录的提供者”。任何按 Session 过滤都必须改变共享 catalog 或原生两个入口的读取路径，而两者都没有公开扩展合同。

## 4. VM-02 — Session-level Catalog Filtering 十项候选

| # | 候选 | 判定 | 说明 |
| --- | --- | --- | --- |
| 1 | Session-specific ModelDirectoryResolver | **NOT SUPPORTED** | 单例 Service；directoryFor(sessionId) 无 filter/factory 参数；替换服务值违反所有权 |
| 2 | 原生 Service 装饰或注入 | **NOT AVAILABLE** | Cordis 服务值只允许提供者 fiber reflect.set；无 decorate/middleware |
| 3 | Cordis Session Scope 的 Service 替换 | **NOT AVAILABLE** | 原生 session scope 用 ctx.extend 创建，不 ctx.isolate；原生插件在 root context 捕获 resolver |
| 4 | 公开 ModelDirectory Facade | **NOT A SEAM** | 类公开导出，但原生 seat 使用 resolver 内部实例；并行 directory 不会被读取 |
| 5 | Session Store Projection / Derived Store | **NOT A SEAM** | 只读 modelSelection projection；groups 不经过投影 |
| 6 | Native Model Catalog Filtering API | **NOT SUPPORTED** | 无 Session 参数、无 allowed/disabled/availability 字段、无过滤器注册 |
| 7 | Provider Availability Scope | **NOT SUPPORTED** | provider 列表/凭证/settings 全部全局 |
| 8 | Agent Preset 与模型目录 | **NOT A SEAM** | Preset 不拥有 model catalog/availability |
| 9 | 原生按 Session 过滤模型先例 | **NO RELEVANT PRECEDENT** | subagent/model-selection-policy 只被 list_subagent_models 工具消费，不被 Selector 消费 |
| 10 | /model 与 Composer 共用可装饰 Directory | **SHARED BUT NOT DECORATABLE** | 同一实例，但无可装饰 API |

### 4.1 明确排除的伪接缝

- 直接写 ModelCatalogDirectory.store / ModelDirectory.store：会被下一次 syncInputs() 覆盖，属于私有实例/竞态改写，不是合同；
- 订阅后持续重写 groups：规则明确禁止，且无法稳定控制两个入口；
- 跟随当前前台 Session 全局 register/unregister Provider：规则明确禁止，多 Session 并发不可隔离；
- Adapter 执行期报错：发生在 Native State + Global Default 写入之后，不是写前拒绝；
- DOM/CSS 隐藏、替换原生 client plugin、私有 registry：均禁止。

## 5. VM-03 — Hidden / Disabled / Rejected

| 能力 | 判定 | 依据 |
| --- | --- | --- |
| HIDDEN | **NOT SUPPORTED** | 虚拟 Provider 注册即进入 Host catalog，所有 Session 可见；无 per-Session catalog |
| DISABLED | **NOT SUPPORTED** | 无行级 disabled/availability 字段；只有 busy 全局禁选 |
| REJECTED（写前） | **NOT SUPPORTED** | selectModel 写前仅全局 availability + 静态 call-config；无 Session-aware pre-write hook；请求期报错发生在写入/默认持久化之后 |

真实运行进一步确认：Standard 与 Fusion 的模型 pane 都显示 Mock Lead / Mock Sidekick / Fusion，三行均 disabled=false；Standard 选择 Fusion 后 Session state 与部署默认均已写入，随后虚拟 Adapter 才执行请求。因此不存在“仅 Fusion 可选、普通 Session 不可见/不可选/写前拒绝”的任何一态。

## 6. VM-04 — 虚拟 Provider 注册 smoke test

### 6.1 装置与运行身份

- 运行：evidence/m8-b1-preflight/virtual-model/2026-12-04T12-15-46-879Z/；**48 checks / 0 failures**（driver 23 + runner 25；30 observations）。
- DSH：0.2.2-rc.5；Node 24.18.0；真实 Chrome；隔离 DSH_HOME；Fusion tarball SHA-256 9535513c…（与 M8-A reference 一致）；client bundle SHA-256 c3cf2421…。
- Provider：tests/fixtures/scripted-llm（mock）+ 隔离 virtual-model-adapter.mjs（fusion，scripted，无网络）；**零真实付费 Provider 请求**。
- Cleanup：browser / host 均 **VERIFIED_CLEAN**。
- 虚拟 Adapter 身份：.work/m8-b1-preflight/virtual-model/virtual-model-adapter.mjs，仅通过 --patch 行加载，不进入产品目录/依赖。

### 6.2 注册与可见性（真实观测）

| 观测 | 结果 |
| --- | --- |
| ctx.llm.registerAdapter(['fusion'], adapter) | 成功；registrationHandle=true |
| Host provider 列表 | deepseek-official / deepseek-account / mock / fusion |
| listModels('fusion') | [{provider:'fusion',id:'fusion',name:'Fusion'}] |
| 重复注册 | LlmError code DUPLICATE_ADAPTER，无重复条目 |
| resolveCallConfig 默认/显式 effort | 默认 materialize medium；显式 high 保留 |
| 原生 Standard Model Pane | Mock Lead / Mock Sidekick / Fusion；Fusion disabled=false |
| 原生 Standard /model | 同样包含 Fusion（popup rows 三行） |
| Fusion Lead Model Pane | 同样三行；Fusion 与真实模型均 disabled=false |
| Fusion /model | 同样三行；无 Session 过滤 |
| 虚拟 Adapter capture | 2 条：会话请求 provider=fusion, model=fusion, sessionId=<lead>；session-title auxiliary；无真实 provider 请求 |

### 6.3 可见范围

虚拟模型出现在**所有**读取 Host Model Catalog 的入口/消费方：Composer Model Pane、/model、部署默认的 catalog 默认解析、设置页面同源 catalog、Subagent 模型发现（llm.listProviders/listModels 全局）、任何其他消费 session/modelCatalog 的原生界面。**不能**因为“注册成功”或“在 Fusion 中出现”就宣称只对 Fusion 可见。

## 7. VM-05 — Native Slot Composition

**判定：NOT RUN — BLOCKED BY VM-G1（静态 + 既有证据）**。

- 既有 SP-01 与 MSF-10b 已证明 conversation.input.model.options 是合法追加式插槽：可渲染 Lead/Sidekick 行，可 Session-aware 条件显示，可调用 /fusion route；
- 但 .options 只能**追加**到原生 root menu，不能替换/过滤原生 Model/Effort 行，也不能改变原生 Model Pane 的 catalog；
- 本轮未建立完整 Lead/Sidekick 角色行实验，因为即使能追加，也无法满足“Fusion 只允许虚拟模型 / 真实模型禁用 / 普通 Session 隐藏虚拟模型”的核心合同；按 VM-G1 停止条件不扩大工程。

## 8. VM-06～09 — 执行、身份、元数据与委托（未执行）

| 工作包 | 判定 | 关键静态结论 |
| --- | --- | --- |
| VM-06 Virtual Route vs Actual Role Route | **NOT RUN — BLOCKED BY VM-G1** | 现有 Fusion Route 与 Native Model State 是两条写入链；虚拟模型需要额外双层配置合同，未验证 |
| VM-07 Trusted Session / Role Identity | **PARTIAL / VERIFIED WITH LIMITATIONS** | stream(options) 收到可信 sessionId（运行 capture 已验证）；但 resolveModel/resolveCallConfig 无 Session/Role，写入前无法按 Role 解析元数据 |
| VM-08 Model Metadata & Native Execution | **NOT VERIFIED / STRUCTURALLY LIMITED** | 虚拟 Adapter 只能返回固定 context/effort/maxTokens；无法按 Lead/Sidekick 真实模型动态提供元数据 |
| VM-09 Native Provider Delegation | **NOT RUN — BLOCKED BY VM-G1** | 公开接口没有语义等价委托；重新进入 llm.stream 会重复 waterfall/middleware/usage 并丢失真实 provider 证据；本轮未实现，不能判定可行 |

> 结论：即使忽略 VM-G1，虚拟 Adapter 的“透明委托真实 Provider”也不是一个已证明可行的公开合同；不能以固定元数据或请求期错误掩盖元数据/执行证据失真。

## 9. VM-10 — Native Model Selection Authority

真实运行（隔离 profile，agent-default-model 可由 ConfigEditor 持久化）的 patch timeline：

    mock/mock-lead
    → fusion/fusion        （Standard 选择 Fusion）
    → mock/mock-lead       （恢复）
    → mock/mock-sidekick   （Fusion 选择真实 Mock Sidekick）
    → fusion/fusion        （Fusion 选择虚拟 Fusion）
    → mock/mock-sidekick   （owner RPC / 收尾）

- session.selectModel 在写入前只做全局 requireModel + 静态 resolveCallConfig；选择 Fusion 后：
  - 当前 Session 的 modelSelection 变为 fusion/fusion（真实观测）；
  - 部署默认 patch 变为 fusion/fusion（真实观测）；
  - 新建 Standard Session 的 native trigger 显示 Fusion（真实观测）；
  - 无 Session-aware 写前拒绝；无“全局默认隔离”。
- agentDefaultModel.saveSelection 无 catalog/route 校验；插件移除后持久化的 fusion/fusion 会留下不可用默认（源码推导；卸载未运行）。

## 10. VM-11 — Mode Isolation 矩阵

| 场景 | 观测 | 判定 |
| --- | --- | --- |
| Standard Session：原生 Selector | 原生 trigger/menu/输入均保持；虚拟 Fusion 行可见 | 原生保留 **VERIFIED**；HIDDEN **NOT SUPPORTED** |
| Standard Session：选择 Fusion | 写入 Native State + 部署默认；虚拟 Adapter 执行请求 | 无写前拒绝；全局默认污染 |
| Standard /model | popup 显示 Fusion + 真实模型 | 无过滤 |
| 新建 Standard Session | 默认显示 Fusion（继承部署默认） | 全局默认污染 |
| Fusion Session：原生 Selector | 原生 Composer/Selector 保留；Fusion + 真实模型均可见 | 原生保留 **VERIFIED** |
| Fusion：选择真实模型 | 成功写入 mock-sidekick | 真实模型 **未被禁用** |
| Fusion：选择 Fusion | 成功写入 fusion/fusion | 虚拟模型可选 |
| Fusion /model | 显示 Fusion + 真实模型 | 无 Session 过滤 |
| Owner RPC | 仍可写 mock-sidekick | 残余写者不变 |
| 插件卸载 / Host restart | **NOT RUN** | 受 VM-G1 与 smoke test 范围限制 |

> 注意：本轮 Fusion Session 的 native model 默认仍是部署默认 mock-lead，其 Fusion route 也是独立配置；未验证把 native model 固定为 virtual 后的实际请求路径。

## 11. VM-12 — ARCH-03 与配置权威

| 权威维度 | 判定 |
| --- | --- |
| Native Model Selection Authority | **存在且可被虚拟模型选择触发** |
| Fusion Role Configuration Authority | **未改变**（仍是 /fusion route） |
| Fusion-owned UI Authority | **未扩展**（虚拟模型没有 Fusion 专属 UI；标准 Selector 仍由原生拥有） |
| /model Write Authority | **未降低**（仍是第二写者） |
| Owner RPC Authority | **未降低**（仍可直接写 Native State） |
| Global Default Isolation | **NOT ACHIEVED** |
| Effective Request Route | **虚拟模型路径可执行，但与真实 Role Route 无等价委托** |
| Strict Configuration Authority | **NOT ACHIEVED**（ARCH-03 继续 OPEN） |

**虚拟模型注册本身不是 ARCH-03 的解决方案；它新增了一条原生模型选择路径，反而扩大了原生写者面。**

## 12. 最终架构比较（A～E）

| 维度 | A MSF-B | B 目标 Virtual+Native Selector+Slot | C Virtual+Session Directory Facade | D Virtual+Slot，接受过滤限制 | E MSF-F |
| --- | --- | --- | --- | --- | --- |
| 普通 Session 真正原生 | 否（NATIVE-DERIVED） | **是** | 是 | 是 | 是 |
| 原生子 Slot 兼容 | 否（回归） | 是 | 是 | 是 | 是 |
| Agent Team 兼容 | 否（回归） | 是 | 是 | 是 | 是 |
| 原生输入 Runtime | 单一/未变 | 单一/未变 | 单一/未变 | 单一/未变 | 单一/未变 |
| Session 模型过滤 | 无（组件内分派） | **不可实现（VM-G1）** | 不可实现（无 Facade 合同） | 不可实现 | 无 |
| 原生 /model | 保留，未过滤 | 保留，未过滤 | 保留，未过滤 | 保留，未过滤 | 保留，未过滤 |
| Owner RPC | 残余写者 | 残余写者 | 残余写者 | 残余写者 | 残余写者 |
| Global Default 隔离 | 未解决 | **未达成（已证污染）** | 未达成 | 未达成 | 未解决 |
| 实际模型元数据 | 原生真实 | 虚拟固定 metadata | 虚拟固定 metadata | 虚拟固定 metadata | 原生真实 |
| 请求证据真实性 | 原生 provider | 虚拟 provider 覆盖 | 虚拟 provider 覆盖 | 虚拟 provider 覆盖 | 原生 provider |
| Fork LOC | ≈1,071 + 适配 | 0（但 Host Adapter/路由层新增） | 0（但需 upstream/facade） | 0 | 0 |
| Host 新增代码 | 少量 | 高（虚拟执行/路由/元数据） | 高 | 中 | 极低 |
| Coverage 成本 | 高（Fork + 派生） | 中（Host adapter） | 中 | 低 | 低 |
| 长期维护成本 | 中 | **高（模型执行层 + 全局污染）** | 高 | 中 | 低 |
| 是否满足目标架构 | 部分（无 Session 过滤） | **否（VM-G1）** | 否 | 否 | 否（仅局部扩展） |

**特别回答**：虚拟模型方案确实减少了 UI Fork，但没有减少 Host 模型执行层的复杂度；它把问题从“UI 所有权”转移为“全局模型目录 + 执行委托 + 默认污染”，且核心过滤/隔离合同仍不可实现。**不能只比较 UI 代码行数。**

## 13. VME-01～16 退出验收

| ID | 验收事项 | Verdict | 证据 / 限制 |
| --- | --- | --- | --- |
| VME-01 | 原生 Catalog 与 Session Directory 所有权明确 | **VERIFIED** | 源码 §3；buildModelCatalog 无 Session；目录共享 |
| VME-02 | 合法 Session-aware 过滤接缝核实 | **VERIFIED（负面）** | 10 项候选均无公开合同；VM-G1 FAILED |
| VME-03 | Hidden / Disabled / Rejected 分别判定 | **VERIFIED（均 NOT SUPPORTED）** | 源码 + 运行（全局可见、行 enabled、写入后执行） |
| VME-04 | Fusion 虚拟模型注册接缝有真实证据 | **VERIFIED WITH LIMITATIONS** | 48 checks；provider/model 注册、catalog 可见、duplicate 拒绝、capture |
| VME-05 | Model Selector 和 /model 目录行为明确 | **VERIFIED** | 两入口共用 catalog；Standard/Fusion 均显示全部模型 |
| VME-06 | Lead/Sidekick Slot Insert 可行性明确 | **NOT RUN — BLOCKED BY VM-G1** | 静态：.options 可追加（SP-01/MSF-10b），不能满足过滤/禁用 |
| VME-07 | 普通 Session 与原生插件兼容性明确 | **VERIFIED WITH LIMITATIONS** | 原生 Selector/Agent Team 子槽未被 Fork；但虚拟模型全局泄漏到普通目录 |
| VME-08 | 虚拟模型真实执行合同明确 | **VERIFIED WITH LIMITATIONS** | scripted Adapter 执行；无真实 Provider 委托 |
| VME-09 | 可信 Session/Role Identity 传播明确 | **PARTIAL** | stream 有 sessionId；resolveModel/resolveCallConfig 无 Session/Role |
| VME-10 | 模型元数据及 Context/Effort 限制明确 | **VERIFIED WITH LIMITATIONS** | 固定 metadata；不能按 Lead/Sidekick 动态变化 |
| VME-11 | Provider Delegation 与计量合同明确 | **NOT RUN — BLOCKED BY VM-G1** | 无公开语义等价委托；未实现 |
| VME-12 | Global Default 写入及卸载影响明确 | **VERIFIED WITH LIMITATIONS（污染已证；卸载未跑）** | patch timeline + 新 Standard Session；卸载源码推导 |
| VME-13 | 原生 /model 和 owner RPC 权威边界明确 | **VERIFIED** | /model 未过滤；owner RPC 仍写 native state |
| VME-14 | 与 MSF-B 完整工程成本比较 | **VERIFIED** | §12 比较表 |
| VME-15 | 推荐方案及维护者决策明确 | **COMPLETED** | §14/§15；D1～D12 |
| VME-16 | 无越权、无生产实现、无基线修改、零真实付费请求 | **VERIFIED** | 仅文档 + gitignored 装置；capture 全部 fusion/mock；门禁见 §17 |

## 14. 对维护者 10 个问题的直接回答

1. **能否真正保留原生 Model Selector？** 能。只注册虚拟 Provider、不 Fork 时，原生 Composer/Selector/输入运行时保持原样（本轮真实运行确认）。
2. **能否只在 Fusion Mode 显示/允许选择 Fusion 模型？** 不能。虚拟 Provider 进入 Host-generation catalog，Standard Session 同样可见（真实运行）。
3. **能否在 Fusion Mode 禁止选择其他模型？** 不能。Fusion Model Pane 中真实模型行 disabled=false，可成功写入 Native State（真实运行）。
4. **原生 /model 能否遵循相同过滤规则？** 不能。Standard/Fusion 的 /model 均显示 Fusion + 真实模型；无 Session 过滤。
5. **Lead/Sidekick 能否完全通过现有 options Slot 追加？** 技术追加可行（SP-01/MSF-10b），但 Slot 只能追加 root menu 行，不能替换/过滤原生 Model/Effort 行，不能满足目标；本轮未开展完整 role composition。
6. **虚拟模型能否透明委托真实 Provider？** 未验证且不能假定。无 Session 的 metadata 解析 + 无公开委托 API；重新进入 llm.stream 会造成重复 waterfall/usage/证据损失。本轮未实现。
7. **是否引入全局默认污染？** 是。选择 Fusion 后部署默认 patch 变为 fusion/fusion，新建 Standard Session 默认显示 Fusion（真实运行）。
8. **是否破坏模型元数据/执行/持久化证据？** 会。虚拟模型只能给固定 context/effort/maxTokens；请求证据 provider 会变成虚拟 provider，真实模型路由证据需另行保留；未验证等价性。
9. **是否比 MSF-B 更优雅、更易维护？** UI 层面更轻，但引入全局目录污染、无 Mode 隔离、Host 执行层潜在复杂度；不满足核心过滤目标，因此不推荐。
10. **是否推荐改变当前候选架构？** 不推荐。保留 MSF-B；次选 MSF-F。虚拟模型路线在 rc.5 不成立。

## 15. 最终状态

    Virtual Model Registration       = VERIFIED WITH LIMITATIONS
    Native Slot Composition          = NOT RUN — BLOCKED BY VM-G1
    Session Catalog Filtering        = NOT SUPPORTED
    Native Model Row Disable         = NOT SUPPORTED
    Native /model Filtering          = NOT SUPPORTED
    Virtual Model Execution          = VERIFIED WITH LIMITATIONS（scripted only）
    Native Metadata Fidelity         = NOT VERIFIED / STRUCTURALLY LIMITED
    Global Default Isolation         = NOT ACHIEVED
    Strict Configuration Authority   = NOT ACHIEVED
    Original Native Selector         = RETAINED / VERIFIED

    VM-G1                            = FAILED
    Recommended Architecture         = MSF-B（retain）；fallback MSF-F
    MSF-B                            = RETAINED AS VERIFIED CANDIDATE
    ADR-0036 Impact                  = 决策不变；建议补充 ADR/实施记录关闭虚拟模型路线
    Formal Implementation            = NOT STARTED

## 16. 维护者决策（D9～D12）

| ID | 决策 | 选项 | 推荐 |
| --- | --- | --- | --- |
| D9 | Virtual Fusion Model 路线 | 正式关闭 / 仅在“接受全局可见 + 无 Mode 隔离 + 默认污染”下保留为实验 | **正式关闭（VM-G1 FAILED）** |
| D10 | 是否推动上游提供 per-Session catalog/filter/disabled 合同 | 是 / 否 | 若未来重启虚拟路线则需要；否则否 |
| D11 | MSF-B 是否进入 B1-A 条件式准备 | 是 / 否 | 是（保留既有 D1～D8 条件） |
| D12 | 是否将 MSF-14 负面结论写入 ADR/技术设计 | 补充 ADR / 仅报告 / 不变 | 补充 ADR 或 ADR-0036 修订记录 |

## 17. 证据与复现

- **最终运行**：evidence/m8-b1-preflight/virtual-model/2026-12-04T12-15-46-879Z/
  - run.json：48 checks / 0 failures；driver 23/23；30 observations；
  - virtual/checks-virtual.json：完整检查与 DOM 观测；
  - virtual/*.png：5 张截图（Standard 选择 Fusion、执行回复、恢复、Fusion 选择 Fusion、owner RPC）；
  - virtual-host-diagnostic.json：provider/model、resolve、duplicate、call-config；
  - virtual-capture.jsonl：2 条 fusion 请求（含 sessionId）；
  - patch-timeline.json：全局默认写入时间线；
  - apparatus/：runner/driver/adapter/source-audit 副本。
- **装置**：.work/m8-b1-preflight/virtual-model/（run.mjs、drive.mjs、virtual-model-adapter.mjs、source-audit.md）。
- **命令**：env -u CI npm_config_verify_deps_before_run=false node .work/m8-b1-preflight/virtual-model/run.mjs。
- **隔离**：临时 DSH_HOME、独立 Chrome profile、Scripted mock + virtual adapter；无真实付费 Provider 请求；browser/host CleanupOutcome = VERIFIED_CLEAN。

## 18. 限制与未执行项

- 完整 VM-05（Lead/Sidekick slot 配置）、VM-06（Fusion route 双层合同）、VM-07（Role identity 全链路）、VM-08（真实元数据）、VM-09（Provider delegation）、VM-11（卸载/restart/多 Lead 并发）未执行，统一标记 NOT RUN — BLOCKED BY VM-G1；不得伪造完整 PASS。
- 虚拟执行只验证 scripted Adapter，不证明真实 Provider 委托、usage/retry/abort/middleware/权限等价性；
- 全局默认污染在隔离 profile 中通过 ConfigEditor 持久化验证；不同部署若无可编辑 profile 行，行为可能不同，但源码中 saveSelection 的写入链与无校验事实不变；
- 插件卸载后残留默认未运行验证，源码推导为“持久化 fusion/fusion + catalog 无该 provider”；
- 不覆盖此前 B1-PRE / AUTH / MSF / SP-01 证据；本轮未改动 DSH 上游、生产源码、依赖、SQLite v12、Projection Wire v2、Handoff Contract v1、Coverage Baseline / Bootstrap Exception。

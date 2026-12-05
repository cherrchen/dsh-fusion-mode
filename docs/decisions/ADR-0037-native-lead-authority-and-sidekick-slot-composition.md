# ADR-0037 — Native Lead Model Authority and Fusion Sidekick Slot Composition

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **Accepted（目标架构）**；POC = **VERIFIED WITH LIMITATIONS**；B1-A 正式实现 = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS** |
| 日期 | 2026-12-04（维护者最终裁决 DEC-A1～DEC-A7） |
| 决策者 | 项目维护者 |
| 补充 | [ADR-0034](./ADR-0034-m7-native-first-client-ui.md)、[ADR-0035](./ADR-0035-m7-foundation-client-architecture.md)、[ADR-0036](./ADR-0036-fusion-composer-selective-native-fork.md) |
| 取代 | **部分取代 ADR-0036 的 Composer Fork 实施路线**；ADR-0036 的历史决策正文、原生优先原则与负面发现全部保留 |
| 相关文档 | [M8 技术设计](../architecture/m8-technical-design.md)、[M8 Native UI Conformance](../requirements/m8-native-ui-conformance.md)、[Mapping A 专项报告](../reference/m8-b1-preflight-mapping-a.md)、[B1-PRE 主报告](../reference/m8-b1-preflight-report.md)、[MSF round 报告](../reference/m8-b1-preflight-model-selector-fork.md)、[MSF-14 报告](../reference/m8-b1-preflight-virtual-model.md) |

## 1. Context

M8-B1-PRE 依次调查了五类架构方向，均以 DSH 精确 0.2.2-rc.5 为基线，且不依赖上游修改：

1. **Composer Chain Fork**（ADR-0036）：条件接管 conversation.composer，在插件内维护 Fusion Lead 派生 Composer。真实 PoC 证明 chain 可条件接管，但 ARCH-02 双输入壳（overlay 保留隐藏原生 bar）与 ARCH-01 子槽所有权无法在 rc.5 内闭合；完整解需上游 R4+R5，或约 10.2–10.9k 行的自包含 Fork。
2. **Selective Native Model Selector Fork**（MSF round）：只 Fork 模型席位。rc.5 的 conversation.input.model 是 single 槽，无 Session 谓词、无 entry 委托/hoc/renderer，子槽声明不可转移；唯一可运行路线是全局派生 + Session 分派（MSF-B），代价是普通 Session 变为 NATIVE-DERIVED 且 .label/.options 第三方贡献回归。
3. **MSF-10b**：原生 /model 是 client contribution，popupSelect shell/controller 归 ui-commands，rc.5 无法按 Session 替换、隐藏或禁用；只能新增 Fusion 专属命令，原生 /model 与 owner RPC 仍是残余写者。
4. **Virtual Fusion Model**（MSF-14）：公开 ctx.llm.registerAdapter() 可注册虚拟 provider，但 rc.5 无 Session-aware catalog 过滤/disable 接缝；虚拟模型全局可见，选择会写 Session State 与原生全局默认。VM-G1 FAILED，路线 REJECTED。
5. **Mapping A**：不接管任何原生 UI/模型系统，按角色重新划分配置权威——原生 Session Model Selection 承担 Lead，Fusion Host 承担 Sidekick；UI 只通过原生 conversation.input.model.options 追加 Sidekick 行。隔离 PoC 在真实 Host + Chromium 上验证了核心机制，包括页面 reload 与真实 Host restart。

Mapping A 的完整调查与证据见 [Mapping A 专项报告](../reference/m8-b1-preflight-mapping-a.md)；它是本 ADR 的证据权威。ADR-0036 的 Composer Fork 路线不再作为正式实施路线，但其历史决策、SP-01 负面发现、ARCH-01/02/03 事实与 AUTH round 结论全部保留，不得删除或改写为已解决。

## 2. Candidates Considered

| 候选 | 技术结论 | 主要代价 | 最终处理 |
| --- | --- | --- | --- |
| Composer Chain Fork（ADR-0036） | Chain 可条件接管；完整解需上游或大规模自包含 Fork | 双输入壳、子槽所有权、≈10k 行 Fork、Coverage 成本 | **SUPERSEDED（停止作为正式路线）** |
| MSF-B（全局派生 + Session 分派） | 可运行；55/55 checks | 普通 Session NATIVE-DERIVED；.label/.options 贡献回归 | **VERIFIED FALLBACK** |
| MSF-F（options 追加 + 自有面板） | 面板可行；无法满足唯一入口/单一权威 | 双写者、菜单层级不完整 | **HISTORICAL LOW-INTRUSION CANDIDATE** |
| Virtual Fusion Model | VM-G1 FAILED | 全局可见、无法按 Session 过滤、全局默认污染 | **REJECTED** |
| Mapping A（本 ADR） | 隔离 PoC 82/0；核心机制成立 | 需调整 M7/M8 配置权威与 UI-C04 合同；GD-B；Lead 不再 per-batch 冻结 | **ACCEPTED（目标架构）** |
| 上游扩展 R4+R5+CA-E | 技术上更优，但需上游修改 | 不可作为本插件开发前置条件 | **NOT A CURRENT PREREQUISITE** |

## 3. Decision

### DEC-A1 — 接受 Mapping A 作为 M8-B1 目标架构

正式接受 **Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**：

- 完整保留 DSH 原生 Composer；
- 完整保留原生 Model Selector；
- 原生 Model / Effort 是 Lead 的模型配置入口；
- 通过原生 conversation.input.model.options 插入 Sidekick Model / Effort / Reset；
- Fusion 不再提供重复的 Lead 模型选择器；
- 不 Fork 原生 Composer，不 Fork 原生 Model Selector；
- 不引入虚拟 Fusion Provider / Model；
- 不依赖 DSH 上游修改；
- 普通 Session 必须继续使用真正的原生组件；
- 原生第三方 Slot Contribution 不得因 Fusion 安装而被全局遮蔽。

### DEC-A2 — 接受 GD-B

接受用户通过原生 Lead 模型入口产生的原生全局默认写入副作用：原生 Model/Effort、原生 /model、原生 owner RPC。这些属于 DSH Native Lead Authority。

同时冻结以下边界：

- Fusion Deployment Defaults 仍只由 plugins.bundle.config 管理；
- Fusion 默认初始化不得写原生全局默认；
- Sidekick Model / Effort、Sidekick Reset 不得写原生全局默认；
- Fusion Session 恢复、后台派生、同步和内部控制操作不得写原生全局默认；
- 禁止事后恢复原生全局默认来伪装隔离；
- GD-B 是维护者批准的产品合同调整，不得描述为 GD-A 已实现。

### DEC-A3 — Lead 初始化

- 新 Fusion Session 可以由 Fusion Deployment Default 初始化 Lead；
- 用户在 Hero 或首次发送前的明确原生选择优先；
- 已建立 Session 的原生选择优先于 Fusion Deployment Default；
- 重新绑定与 Host restart 不得重复初始化已有 Session；
- 修改部署默认不自动改写已有 Session；
- 普通 Session 不受 Fusion 默认初始化影响。
- 完整边界与并发语义在 B1-A/B1-B 正式实施阶段继续验证。

### DEC-A4 — 路由命令

取消独立 Fusion Lead 配置写入权威：

- 禁用或明确弃用 /fusion route lead；
- 禁用或明确弃用 route-reset lead；
- 保留 Sidekick 路由配置与 Reset 命令；
- 盘点联合 Reset、历史命令别名及其他可能隐式修改 Lead 的路径；
- 不得保留任何可独立持久化并反向覆盖原生 Lead 选择的旧写入路径。

本 ADR 只冻结设计合同；命令实现变更属于 B1-A。

### DEC-A5 — Persistence & Projection

- 原生 Session Model Selection 是 Lead 唯一 Session 配置权威；
- route_overrides.lead 不再承担当前 Lead 配置权威；
- routing.lead 从原生权威派生；
- 历史 Lead override 不得在 rebind、restart、recovery 或 continuation 时重新获得写入权威；
- 原生状态不可用时，不得用旧配置快照冒充当前有效配置；
- 既有历史执行证据保持可读且不可被当前选择反向修改。

优先保持 SQLite Schema v12、Projection Wire v2 与 Handoff Contract v1；字段语义兼容性仍需 B1-A/B1-B 正式验证。若后续证明必须升级版本，应提交维护者裁决，不得通过无记录的语义重解释绕过兼容性合同。

### DEC-A6 — Batch & Recovery

- Lead 不再具有独立 Fusion per-batch 配置冻结权威；
- Lead 模型变化遵循 DSH 原生 Session Selection 的下一 step / request 语义；
- 必须继续区分 Current configured selection、Pending/next selection、Active request route、Last used route、Sidekick frozen route、Historical execution evidence；
- Sidekick Activation、Continuation、Handoff、路由冻结及历史证据合同保持；
- 当前未执行的真实 Sidekick Activation、Continuation、Handoff、并发与多 Lead 验证，全部转入 B1-B 正式实施硬门禁，不得标记为已通过。

### DEC-A7 — Architecture Rebaseline

Mapping A 成为正式批准的 M8-B1 目标架构：

- Composer Fork：停止作为正式实施路线；
- MSF-B：保留为已验证的有限可行备选；
- MSF-F：保留历史低侵入候选记录；
- Virtual Fusion Model：REJECTED，VM-G1 FAILED；
- 上游扩展方案：不纳入当前开发前置条件。

不得将其他候选的负面发现删除或改写为已解决。

## 4. Role-based Configuration Authority

| 对象 | 唯一权威 | 说明 |
| --- | --- | --- |
| Lead Session Provider / Model / Effort | DSH Native Session Model Selection | 原生 Model 行、原生 /model、owner RPC 都是合法写者 |
| Sidekick Session Provider / Model / Effort | Fusion Host route_overrides.sidekick | 通过 /fusion route sidekick 与 Sidekick options 行写入 |
| Fusion Deployment Defaults | plugins.bundle.config | 只影响新 Fusion Session 初始化 |
| Fusion Routing Projection | 从各角色权威派生 | routing.lead 派生；routing.sidekick 仍为 Fusion 配置 |
| Lead 实际请求模型 | 原生 request header / lastUsed | 不来自配置猜测 |
| Sidekick 实际请求模型 | 原生 request header / lastUsed | 不来自配置猜测 |
| 历史批次路由证据 | Activation / Batch 快照与真实执行记录 | 不被当前选择反向修改 |

原生配置与当前在途请求可以因合法生命周期语义而不同，这不构成双配置权威。Lead 的“当前配置”只在原生下一 step 语义下生效；Sidekick 的冻结路由与历史证据仍由 Fusion 负责。

## 5. GD-B Acceptance Scope

GD-B 只接受“用户通过 DSH 原生 Lead 模型入口触发的原生全局默认写入”，不扩展到 Fusion 自有路径。Fusion 默认初始化（agent.model.select）不写原生全局默认；Sidekick 命令与 options 行不写；Fusion 后台派生与恢复不写。

隔离 PoC 的时间线证据：mock-lead → mock-sidekick（Standard 原生选择）→ mock-lead（恢复）→ **Fusion 初始化窗口无变化** → mock-sidekick（owner RPC）→ mock-lead（恢复）→ 最终 mock-lead。该时间线只证明 Fusion 自有路径零写入，不宣称原生入口零副作用。

## 6. Deployment Default Initialization

新 Fusion Session 首次被 Host 观察时，Fusion 解析 Deployment Default，并通过 agent.model.select 将 Lead 默认写入原生 Session 状态一次；Sidekick 默认写入 route_overrides.sidekick。用户 Hero 明确选择或首次发送前的原生选择优先。已有 Session 的重新绑定、Host restart、Recovery 不重复初始化。修改 Deployment Default 不自动改写已有 Session。普通 Session 不读取 Fusion Deployment Default。

B1-A 必须补充初始化来源的审计/provenance，使“Fusion 初始化值”与“用户原生选择”在后续诊断中可区分；不得通过不断检查并重设原生状态实现。

## 7. Lead Route Command Handling

B1-A 采用并验证以下方向：

- /fusion route lead 与 route-reset lead 禁用或明确弃用；
- /fusion route sidekick 与 route-reset sidekick 保留；
- 联合 Reset 只重置 Sidekick，Lead 不参与；
- 历史命令别名、帮助文本、控制动作列表同步更新；
- 任何仍可写 Lead 的旧路径必须被移除或降级为只读/历史证据，且不得在 rebind/restart 时重新获得权威。

## 8. SQLite / Projection Semantics

- route_overrides.lead 保留字段与旧行；语义降级为历史/初始化证据；不删除、不迁移、不改 Schema v12；
- routing.lead 由原生权威派生；Agent 不在驻留时显示 unknown（null），不得回退为旧快照冒充当前配置；
- Projection Wire v2 版本不变；如需新增 provenance 字段，按兼容追加处理，不得无版本重新解释历史证据；
- Handoff Contract v1 不变；Activation.route 仍是 Sidekick 路由快照；
- 旧 Lead override 的误读风险由文档、迁移说明与 B1-A 兼容测试处理。

## 9. Lead Dynamic Configuration and Sidekick Freeze

Lead 模型变化遵循 rc.5 原生语义：在下一 step preparation 生效，不改变在途请求；不因 Fusion Batch 而阻断。Sidekick 的路由冻结、Activation、同批 resume、Continuation、Handoff 与历史证据合同保持不变。B1-B 必须真实验证：Lead/Sidekick 实际请求、Activation、Batch、Continuation、Handoff、Recovery、Host restart、多 Lead 与并发隔离；在这些通过之前，相关状态为 FORMAL VERIFICATION PENDING。

## 10. Native Slots and Third-party Compatibility

- 原生 conversation.input.model 及其 .label/.options 子槽不被遮蔽、不被重声明；
- Fusion 只在 conversation.input.model.options 追加 Sidekick Model / Effort / Reset 行；
- 普通 Session 不渲染 Fusion 行；
- 原生第三方贡献（Agent Team 等）保持可渲染；
- 不复制第二份模型目录；正式实现应复用原生 ModelDirectory / catalog；
- 卸载后原生菜单必须恢复；真实 Agent Team 等插件兼容性列 B1-C 正式验证。

## 11. Hero / Recovery / Continuation Remaining Acceptance

隔离 PoC 已验证：新 Fusion Session 初始化、Hero 用户选择保留、页面 reload、真实 Host restart、旧快照不覆盖原生选择、Sidekick 行独立、probe 卸载恢复。以下仍为 B1-A/B1-B/B1-C 的正式验收：

- 真实 Sidekick Activation / 同批 resume / Continuation / Handoff；
- 并发、迟到 Projection、多 Lead、多 Session 恢复；
- pending selection、Host restart 前未发送输入、legacy Session 迁移；
- 冷 Session routing.lead 的展示与 unknown 语义；
- 原生 /model 与 owner RPC 的 GD-B 行为矩阵；
- 真实第三方插件（Agent Team 等）兼容性；
- 卸载、升级、回滚与 packed install 场景。

## 12. Relation to ADR-0036, M7 Contracts and UI-C04

- 本 ADR **部分取代 ADR-0036 的 Composer Fork 实施路线**：Composer Fork 不再作为正式实施路线；ADR-0036 的原始 Context/Decision/Finding 与 2026-12-03 决策历史保留，状态标注为 Superseded in part。
- ADR-0036 的原生优先原则、禁止全局遮蔽/DOM Patch/CSS 隐藏/Monkey Patch、第三方兼容要求、许可证与来源治理原则继续有效。
- M7 的两层 Lead/Sidekick 模型菜单、Lead 创建时冻结、Lead route command 与 Reset 语义是 **M7 当时经维护者验收的历史合同**；本 ADR 记录其为 M8 经维护者批准的后续架构演进，不篡改 M7 历史验收结果。
- UI-C04 的“唯一模型入口 + 单一权威”继续作为方向，但验收口径调整为：原生模型入口是 Lead 唯一入口；Fusion 只提供 Sidekick 配置；GD-B 下原生全局默认写入属于 DSH Native Lead Authority 的已知副作用，不是 Fusion 第二默认来源。
- M7 已接受的 Send / Global Stop / Pause / Resume 布局合同、Global Plan、Approval、Recovery、Statistics、Sidekick 工作台等义务不因本 ADR 删除；B1-D 仍需解决原生控制按钮的剩余扩展限制。

## 13. Implementation Boundary

本 ADR 只批准目标架构与设计合同，不批准正式产品实现。B1-A～E 的重新分解：

- **B1-A — Native Lead Authority & Persistence**：Host 路由权威、初始化、旧 override 兼容、命令语义、Projection 派生；
- **B1-B — Routing Lifecycle & Execution Evidence**：真实 Lead/Sidekick 请求、Activation、Batch、Continuation、Handoff、Recovery、Host restart、多 Lead/并发隔离；
- **B1-C — Native Model Selector Slot Composition**：原生 Model/Effort 保留，options Slot 实现 Sidekick Model/Effort/Reset，真实第三方插件兼容；
- **B1-D — Native Collaboration Controls**：原生 Composer 内 Pause/Resume、Global Stop、Native Send、Steering；不得假定 Mapping A 已解决控制按钮接缝；
- **B1-E — Integration, Compatibility & Regression**：真实 Host+Chromium、packed plugin、卸载恢复、普通 Session 零影响、第三方兼容、主题/Locale/可访问性、Coverage 验收。

B1-A Readiness = **READY WITH CONDITIONS**；本次不做任何 B1-A～E 实现。

## 14. Evidence and Unverified Items

权威 PoC：evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/（82 checks / 0 failures；driver mapping 37 + mapping-restart 5 + mapping-after-remove 5，runner 35；3 次主请求全部 mock/mock-lead；真实 Host restart；CleanupOutcome VERIFIED_CLEAN；零真实付费请求）。

关键证据摘要与 SHA-256 见 [Evidence Index §15](../reference/m8-evidence-index.md)。该证据目录为 gitignored 本机证据，不随本 ADR 提交；移交与复验方式记录在 Evidence Index。以下仍是 NOT VERIFIED / FORMAL VERIFICATION PENDING，不得标记为通过：真实 Sidekick Activation/Continuation/Handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项行为、冷 Session 派生缓存、pending selection 边界、GD-B 全行为矩阵、legacy Session 迁移、生产构建与 Coverage。

## 15. Consequences

正面：

- 原生 Composer 与 Model Selector 完整保留；普通 Session 真正原生；
- 无 Composer/Model Selector Fork；无虚拟 Provider；无上游依赖；
- UI 派生代码量显著低于 MSF-B；第三方 .label/.options 贡献不被全局遮蔽；
- Lead 配置权归还 DSH 原生语义，Fusion 只负责 Sidekick 与派生投影；
- 为 B1-D 原生控制按钮扩展保留最小侵入面。

代价与风险：

- 必须修改 M7/M8 的 Lead 配置权威、创建时冻结、两层菜单/Reset、Projection 语义与验收口径；
- 接受 GD-B（原生全局默认副作用），无法宣称 GD-A；
- Lead 不再 per-batch 冻结；Batch/Recovery/Continuation 的正式验证转移到 B1-B；
- route_overrides.lead 存在历史误读风险，需要迁移说明与兼容测试；
- B1-D 的控制按钮接缝仍未解决。

## 16. Status

**Architecture Decision = ACCEPTED。** B1-A 正式实现 = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；B1-B～E = **NOT STARTED**；M8-B2～G = **NOT STARTED**；G8 = **NOT RUN**；Project Version = v0.0.0。

# ADR-0036 — Fusion Composer：选择性原生 Fork

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **Accepted（历史目标架构；实施路线已被 ADR-0037 部分取代，见 §11）**；完整可行性 = PENDING M8-B1 Preflight；实现 = NOT STARTED |
| 日期 | 2026-12-03（维护者 MD-02 决策） |
| 决策者 | 项目维护者 |
| 补充 | [ADR-0034](./ADR-0034-m7-native-first-client-ui.md)、[ADR-0035](./ADR-0035-m7-foundation-client-architecture.md) |
| 取代 | 无 ADR 被取代（本 ADR 作出时）；M8-B1「以原生模型选择器 options 追加为主」的技术路线被本 ADR 取代为历史候选；**2026-12-04 起本 ADR 的 Composer Fork 实施路线被 [ADR-0037](./ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) 部分取代，历史正文与原生优先原则保留** |
| 相关文档 | [M8 技术设计](../architecture/m8-technical-design.md)、[M8 Native UI Conformance](../requirements/m8-native-ui-conformance.md)、[SP-01 隔离 PoC](../reference/m8-sp01-native-model-selector-poc.md)、[M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md) |

## 1. Context

M8-A 的 SP-01 调查证明了 rc.5 原生模型选择器的真实边界：

1. `conversation.input.model.options` 是合法、公开、上游自用的**追加式**扩展点，但它不能替换原生 Model / Effort 行，也不能改变原生行的写入语义。
2. `conversation.input.model` 是 `single` 槽；整槽遮蔽会让 `.label` / `.options` 子槽一并失去渲染权，破坏其他插件扩展，并且对所有 Session 全局生效。SP-01-B 因此不是可接受的实现路径。
3. 原生 Model 行与 Fusion Lead 行形成**双配置写者**：原生行写 `agent.model.select` + `agentDefaultModel.saveSelection`，Fusion 行写 SQLite `route_overrides` + 同一原生 Session 状态。PoC 实测原生实时选择不会跟随 Fusion 路由快照。该负面发现必须保留，不得宣称已经修复。
4. 追加式条目只能在原生菜单里增加「自有内容的行」，无法为 Fusion Lead 提供独立的 Model Selector、Send / Global Stop / Pause / Resume 等 Composer 级组装。

同时，M7 已验证 `conversation.composer` 是真实的 `chain` Slot：Fusion Sidekick 的 `ReadOnlyComposer` 已通过 `select` 按 Session 条件接管，证明该接缝具备逐 Session 选择能力，且不需要全局遮蔽。

维护者因此决定：M8-B1 不再以「原生模型选择器 options 追加」为主路线，改为**对 DSH 原生 Composer 做选择性原生 Fork，并在插件内部维护 Fusion Lead 专属派生 Composer**。本 ADR 记录该目标架构、边界与尚未验证的问题；它不是 M8-B1 已实现或已验证的声明。

## 2. Decision

### 2.1 目标架构

**Fusion Composer — Selective Native Fork**：

- 以 DSH 精确 `0.2.2-rc.5` 为派生基线；
- 对原生 Composer 及其**最小完整相关依赖闭包**做选择性 Fork；
- 在插件内部维护一个 **Fusion Lead 专属**派生 Composer；
- 在派生 Composer 内重新组装 Fusion 所需组件；
- 与 Fusion 无关的原生实现保持原样；
- 不建立第二套模型目录、权限系统、文件上传系统或消息执行系统。

### 2.2 接管机制

优先使用已存在的公开 `conversation.composer` Chain Slot：

| Session | Composer |
| --- | --- |
| Standard / PTC / Minimal 等普通 Session | **真正的原生 Composer**（零替换、零遮蔽、零行为变化） |
| Fusion Lead Session | Fusion 派生 Composer |
| Fusion Sidekick Session | 既有只读 Composer |

- 具体 `select` 条件、`priority`、Hero 初次创建 Fusion Session 及生命周期合同留待 **M8-B1 Preflight** 验证后冻结。
- 原生 Approval、Ask User Question、Plan Review 等待决交互必须保持合法可达性及既有优先关系。
- **禁止**：全局遮蔽普通 Session、DOM 注入、CSS 隐藏、Monkey Patch、修改用户安装的 DSH，或任何绕过原生 Slot 合同的接管方式。

### 2.3 Fork 原则

在**许可证与源码再分发资格确认之后**：

1. 优先复用公开原生组件、Hooks、Services 与 Context；
2. 对不可公开导入但确有必要的实现，纳入**合法的最小 Fork 依赖闭包**，不得扩大到无关模块；
3. 保持非 Fusion 相关原生逻辑、行为、结构及样式；
4. 只对 Fusion 需要的组件做定向替换与重新组装；
5. 不进行无关重构、格式化、抽象或功能重新设计；
6. 保留上游版本、源码来源、许可证、文件身份与可审计修改记录；
7. 不建立第二套模型目录、权限系统、文件上传系统或消息执行系统。

源码复制、派生及再分发是否合法，必须在 M8-B1 Preflight 中核实；**不得假定许可证已经允许**，也不得在确认前复制原生源码或提交派生文件。

### 2.4 定向修改范围

后续 M8-B1 允许设计/实现的主要方向：

- Fusion Lead / Sidekick 独立 Model Selector；
- 独立 Send 与 Global Stop；
- Pause / Resume；
- 既有 Steering 合同的接入；
- Fusion Projection 与可信控制命令接入；
- 必要的原生组件布局重组。

其他原生能力默认保持原有行为，包括编辑器、附件、文件引用、命令补全、草稿、键盘、IME、权限、Git 分支及原生发送语义。Global Plan、Statistics、Approval、Recovery 仍按 M8-B2 既有阶段职责处理，不因 Composer Fork 提前实施。

### 2.5 配置权威

维持 M7 冻结合同：

- Deployment Defaults 只通过原生 `plugins.bundle.config` 修改；
- Session Routing 以 Fusion Host 与 `route_overrides` 为权威；
- Lead / Sidekick 路由独立；
- Native Agent Model State 是合法路由的执行状态；
- Model Directory 复用 DSH 原生目录；
- Fusion 模型选择不得通过原生 `agentDefaultModel.saveSelection` 意外写入原生全局默认。

SP-01 的 **Configuration Authority = NOT SINGLE AUTHORITY** 负面发现继续保留；本 ADR 批准的是配置权威**方向**，不是已完成的实现，也不宣称双写者问题已修复。

## 3. Status and evidence boundary

| 维度 | 状态 |
| --- | --- |
| Composer Chain Capability | **VERIFIED**（现有 `conversation.composer` 条件接管先例） |
| Selective Composer Fork Target Architecture | **APPROVED**（本 ADR） |
| Full Composer Fork Feasibility | **PENDING M8-B1 PREFLIGHT** |
| Native Dependency Closure | **NOT YET VERIFIED** |
| Native Behavioral Parity | **NOT YET VERIFIED** |
| Final Composer Integration | **NOT IMPLEMENTED** |
| Configuration Authority Resolution | **TARGET APPROVED / IMPLEMENTATION PENDING** |

原 SP-01 的隔离 PoC 75/75 与负面发现是真实历史，不改写、不撤销。SP-01-A（options 追加）保留为历史候选与能力证据；SP-01-B（整体替换二级面板）仍为「rc.5 无法合法实现」。本 ADR 不把上述 PoC 结果冒充为 Composer Fork 的验证。

## 4. Alternatives Considered

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| A. 原生模型选择器 options 追加 + Fusion 自有二级面板（原 SP-01-A / 原 M8-B1 主路线） | 保留为历史候选，不再是主路线 | 可运行，但无法替换原生行、无法提供 Composer 级独立 Send/Stop/Pause/Resume，且无法消除双配置权威 |
| B. 全局 Single Slot 遮蔽 `conversation.input.model` | **拒绝** | 子槽 `.label` / `.options` 排他声明；会破坏其他插件与全部 Session；不可按 Session 条件化 |
| C. 全局遮蔽 Composer 或对普通 Session 统一替换 | **拒绝** | 违反普通 Session 零影响要求；放大回归与上游同步风险 |
| D. 从零重写 Composer | **拒绝** | 复制原生编辑器、附件、文件引用、命令补全、草稿、键盘/IME、权限、发送语义，行为等价与维护成本不可接受 |
| E. 接受双配置权威 | **拒绝** | 与 M7 冻结的部署默认合同及 UI-C04 单一权威方向冲突 |
| F. DOM 注入 / CSS 隐藏 / Monkey Patch | **拒绝** | 绕过原生 Slot 合同，不可审查、不可卸载、破坏原生行为 |
| G. 选择性原生 Fork + `conversation.composer` Chain Slot 条件接管 | **选择** | 复用原生 Composer 的真实实现与公开接缝；普通 Session 零影响；Fusion 只在 Lead Session 组装；可保留原生待决交互 |

## 5. Consequences

### 5.1 Positive

- Fusion Lead 获得 Composer 级组装能力，不再受 options 追加点限制。
- 普通 Session 走真正的原生 Composer，不需要全局替换或视觉伪装。
- 可复用原生 Composer 的编辑器、附件、键盘/IME、权限等行为，降低从零重写的语义风险。
- 接管点仍是公开 Chain Slot，卸载后原生 Composer 自动恢复。

### 5.2 Negative / risks

- **许可证与再分发资格**尚未核实；未确认前不得复制原生源码。
- **依赖闭包**尚未验证；Fork 可能牵扯未导出的内部模块、样式、Hooks、Services 与 Context。
- **行为等价性**尚未验证；编辑器、草稿、附件、命令补全、键盘/IME、发送语义容易出现细微偏差。
- **上游同步与安全修复**成本上升；rc.5 之后的修复必须人工评估并合并。
- **Coverage Scope** 需要新的合同：Fork 源码是派生代码还是独立模块、如何计入 Product/Engineering 域、如何避免用「派生自原生」作为覆盖率豁免。
- 原生待决交互（Approval / Ask User Question / Plan Review）的优先级必须逐项验证，不能因 Composer 接管而丢失。
- Hero 初次创建 Fusion Session 的接管顺序、Session 切换与卸载恢复仍需真实 Host 验证。

### 5.3 Obligations

- 在 M8-B1 Preflight 完成前：不复制源码、不编写正式产品代码、不宣称可行性已通过。
- 每次 P3/P4 级替换必须记录真实原因、原生源码引用与修改清单。
- 保留上游来源、许可证、文件身份与可审计修改记录。
- 普通 Session 零影响是硬门槛；不得用全局替换换取实现便利。
- 原生行为等价性必须有真实浏览器证据，不以 DOM 存在或单测全绿代替。

## 6. M8-B1 Preflight（必须核实）

1. Fork 的最小完整源码依赖闭包。
2. 源码许可及派生再分发资格。
3. 原生组件、服务、Context 与私有依赖边界。
4. 子 Slot 的声明、所有权和第三方插件兼容性。
5. Hero 初次创建 Fusion Session。
6. 原生待决交互的选择优先级。
7. 草稿、附件、编辑器、发送、权限及键盘行为等价性。
8. 原生与 Fusion 配置权威隔离。
9. 插件卸载后原生 Composer 恢复。
10. Fork 源码的 Coverage Scope 与新增代码覆盖合同。
11. 上游同步与安全修复维护机制。

Preflight 结论必须区分：`VERIFIED` / `NOT VERIFIED` / `BLOCKED`，不得把「源码存在」写成「可合法复用」，也不得把「目标架构已批准」写成「实现可行」。

## 7. Related Documents

- [M8 技术设计 §B.2](../architecture/m8-technical-design.md#b2-m8-b1--native-composer-fork--fusion-composition)
- [M8 Native UI Conformance UI-C04](../requirements/m8-native-ui-conformance.md#ui-c04--native-composer-conformance)
- [SP-01 原生模型选择器隔离 PoC 与判定](../reference/m8-sp01-native-model-selector-poc.md)
- [M7 UI/UX 设计规范 §4.1](../requirements/m7-client-ui-design.md#41-composer-与整体控制)
- [ADR-0034 — M7 原生优先双角色 UI](./ADR-0034-m7-native-first-client-ui.md)
- [ADR-0035 — M7 Foundation 客户端架构](./ADR-0035-m7-foundation-client-architecture.md)

---

## 8. Revision 2026-12-04 — M8-B1 Preflight 验证结果（只记录结果，不改写本 ADR 决策）

M8-B1-PRE 已完成并交付 [m8-b1-preflight-report.md](../reference/m8-b1-preflight-report.md)。**本 ADR 的目标架构（Selective Native Fork）未被推翻**；以下记录 §3 证据边界与 §6 前置问题的验证结果，供后续 B1-A 授权决策使用。

| 本 ADR 中的维度 | B1-PRE 后状态 |
| --- | --- |
| Composer Chain Capability | **VERIFIED**（真实 Host + Chromium 条件接管；但接管时机由 owner 渲染驱动、select 纯度合同与现状冲突） |
| Selective Composer Fork Target Architecture | **APPROVED（不变）** |
| Full Composer Fork Feasibility | **PASS WITH LIMITATIONS**（B1-A Readiness = READY WITH CONDITIONS） |
| Native Dependency Closure | **VERIFIED WITH LIMITATIONS**：A 30 文件/4,961 行、B-core ≈9,081 行；公开组件复用 NEGATIVE；端到端 Fork 构建 NOT VERIFIED |
| Native Behavioral Parity | **NOT VERIFIED**（B1-B 验证项） |
| Configuration Authority Resolution | **TARGET APPROVED / IMPLEMENTATION PENDING**：Fusion 当前不写原生全局默认（源码）；`/model` 与 owner RPC 残留使"单一权威"不能仅靠 Composer Fork 闭合 |
| Source License | **PERMITTED WITH OBLIGATIONS**（MIT；LIC-01～09） |

**B1-PRE 发现的三项架构裁决项（需维护者决定，本 ADR 不自行裁决）**：
1. **子槽所有权**：chain entry 不能渲染/重声明原生 `conversation.composer.bar` 子槽；原生与第三方 composer 扩展在派生 Composer 内默认不可见。
2. **输入权威**：`overlay: true` 使原生输入壳在接管后仍挂载；chain 拿不到私有输入面，自包含 Fork 形成双输入权威。
3. **配置权威残留**：`/model` 命令与 owner Remote RPC 仍可写 Session 模型与原生全局默认；rc.5 无 per-session 命令抑制接缝。

B1-A 的进入条件（三项裁决 + 许可义务 + 构建依赖/coverage 变更批准 + Hero/Pending 合同冻结）见 [B1-PRE 报告 §1.2](../reference/m8-b1-preflight-report.md#12-b1-a-条件进入实施前必须满足)。本 ADR 仍为目标架构权威；B1-PRE 报告为可行性证据权威。


## 9. Revision 2026-12-04 — AUTH 补充调查（只记录结果，不改写本 ADR 决策）

补充专项：ARCH-02 输入权威与 ARCH-03 配置权威（[专项报告](../reference/m8-b1-preflight-authority-investigation.md)）。本 ADR 的 §2 目标架构、§2.3 Fork 原则、§2.4 定向修改范围与 §2.5 配置权威方向**均不改变**；以下为补充事实：

| 维度 | 结果 |
| --- | --- |
| ARCH-02 完整解 | **BLOCKED BY ARCHITECTURE**：公开接缝无法卸载 fallback 或取得 editor/keyboard；需上游 R4（chain fallbackRetention）+ R5（公开 ComposerKeyboard/editor） |
| ARCH-02 rc.5 回退 | **R1（自包含派生 Composer）+ R2（conversation.blocks 令隐藏壳 inert）= VERIFIED WITH LIMITATIONS**；隐藏 editor 不可用户聚焦，但 document paste/drop 可命中隐藏 bar（已观察），R2 可关闭（PoC 对照） |
| Native Runtime Reuse | **PARTIAL**：公开 InputState/InputActions/SessionInput 可驱动原生提交面；editor/keymap/trigger/paste 不公开 |
| ARCH-03 完整解 | **BLOCKED BY UPSTREAM**：全部 selection 写经 AgentModel.select()、全部全局默认写经 saveSelection()，无写前 hook；/model 是 client contribution（不可按 Session 替换/移除）；owner RPC 无写前授权；需 CA-E（agent/model-select bail） |
| 配置权威 | **NOT SINGLE AUTHORITY 保留并强化**；Fusion /fusion route 自身不写全局默认（源码 0 命中 + timeline） |
| Fork 规模 | R1+R2 ≈10.2–10.9k 行；R4+R5 ≈1.5–2.5k 行；R3（降级视图）≈5–6k 行但不满足行为等价 |
| 建议 | **补充 ADR** 冻结接管层级/运行时所有权/配置写前授权，或由维护者选择 rc.5-only 回退并限定 UI-C04 口径 |

**本 ADR 不自行修改上述决策；本轮不 commit。**

## 10. MSF round 再评估记录（2026-12-04）

> 仅记录后续调查事实，**不改变**本 ADR 的任何已接受决策。权威报告：[m8-b1-preflight-model-selector-fork.md](../reference/m8-b1-preflight-model-selector-fork.md)。

| 项 | 结果 |
| --- | --- |
| Model Selector 按 Session 接管/委托 | **NOT SUPPORTED / NOT AVAILABLE（rc.5）**：single slot 全局 priority；无 entry 委托/hoc/renderer；子槽声明与渲染权不可转移 |
| 全局派生 + Session 分派（MSF-B） | **SUPPORTED — VERIFIED WITH LIMITATIONS**：真实 Host+Chromium PoC 55 checks/0 failures；Fork 闭包 ≈1,071 行/3 文件 |
| 普通 Session | **NATIVE-DERIVED（全局）**；`.label`/`.options` 第三方子槽贡献回归（需维护者接受） |
| 原生输入运行时 / ARCH-02 | **单一/未变**；ARCH-02 = **AVOIDED BY SCOPE REDUCTION**（未修复原 chain overlay 结构） |
| ARCH-03 | **NOT SINGLE AUTHORITY 不变**：Fusion 命令路径可隔离，原生 `/model` 与 owner RPC 仍是残余写者 |
| 建议 | 若维护者接受 MSF-B，需补充 ADR/实施合同冻结「接管层级下移 + 普通 Session NATIVE-DERIVED + 子槽回归」；若保留本 ADR 的 Composer 目标，则 MSF-B 仅作为 rc.5 过渡路线。**不自行改写本 ADR。** |

## 11. Supersession Record（2026-12-04，维护者最终裁决）

> 本节只记录 ADR 关系，不改写本 ADR 的任何历史正文、决策或负面发现。

维护者在完成 M8-B1-PRE Mapping A 调查后，正式接受 **Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector** 作为 M8-B1 目标架构（[ADR-0037](./ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)，DEC-A1～DEC-A7）。

- **被取代的部分**：本 ADR 的 **Composer Fork 实施路线**（以选择性原生 Fork 派生 Fusion Lead Composer 作为正式方案）自 2026-12-04 起停止作为正式实施路线。
- **继续有效的部分**：原生优先（P1/P2）原则；禁止全局遮蔽、DOM Patch、CSS 隐藏、Monkey Patch；保留普通 Session 真正原生；第三方 Slot 兼容要求；美国许可证/来源/文件身份治理；所有历史 PoC、ARCH-01/02/03 事实与负面发现。
- **历史定位**：本 ADR 仍是 2026-12-03 至 2026-12-04 期间的目标架构权威；M7 冻结合同与 UI-C04 的当时验收记录不被改写。Mapping A 的配置权威调整记录为 M8 经维护者批准的后续架构演进。
- **证据**：ADR-0037 §14 与 [Mapping A 专项报告](../reference/m8-b1-preflight-mapping-a.md)。

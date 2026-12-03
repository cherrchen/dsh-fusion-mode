# ADR-0036 — Fusion Composer：选择性原生 Fork

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **Accepted（目标架构）**；完整可行性 = PENDING M8-B1 Preflight；实现 = NOT STARTED |
| 日期 | 2026-12-03（维护者 MD-02 决策） |
| 决策者 | 项目维护者 |
| 补充 | [ADR-0034](./ADR-0034-m7-native-first-client-ui.md)、[ADR-0035](./ADR-0035-m7-foundation-client-architecture.md) |
| 取代 | 无 ADR 被取代；M8-B1「以原生模型选择器 options 追加为主」的技术路线被本 ADR 取代为历史候选 |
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

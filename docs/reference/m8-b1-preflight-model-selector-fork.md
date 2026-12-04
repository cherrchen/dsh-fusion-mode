# M8-B1-PRE 补充调查 — Selective Native Model Selector Fork 再评估（MSF round）

<div align="right">

**阶段**：M8-B1-PRE / MSF round（Model Selector 定向再评估 + 真实选择性 Fork PoC；不是 B1-A～E 实施）
**审查基线**：`d95eeeb7cafad116b347c3b7c18b31c626252df6`（工作树仅含未提交 Preflight 文档）
**DSH 基线**：精确 `0.2.2-rc.5`（上游 tag `dsh-v0.2.2-rc.5` = `9c2670d3bce5275e0d1610272958121af87787bb`）
**日期**：2026-12-04
**状态**：**COMPLETED — 总体裁决见 §1**（正式实施 = NOT STARTED；不改变任何 Accepted 决策）

> **2026-12-04 最终裁决**：维护者选择 **Mapping A** 作为 M8-B1 目标架构（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）。**MSF-B = VERIFIED FALLBACK**；普通 Session NATIVE-DERIVED 与 `.label`/`.options` 贡献回归等负面发现全部保留；Composer Fork = SUPERSEDED。本报告不宣称 MSF-B 已实施。

</div>

> 本报告是 MSF round 的唯一综合交付入口。MSF-10 的`/model` 定向补充结论另见 [authority investigation](./m8-b1-preflight-authority-investigation.md) §12（本报告 §12 只做摘要与衔接）。所有真实运行证据位于 gitignored `evidence/m8-b1-preflight/model-selector-fork/`，可重建装置在 gitignored `.work/m8-b1-preflight/model-selector-fork/`。本报告不构成实施授权。

## 1. 总体结论

### 1.1 判定总表

| 维度 | 判定 | 关键依据 |
| --- | --- | --- |
| **MSF round（Model Selector 再评估）** | **PASS WITH LIMITATIONS** | MSF-01～13 全部有结论；真实选择性 Fork PoC 通过；普通 Session 被全局替换（NATIVE-DERIVED）、第三方子槽贡献丢失需维护者接受；无生产代码/依赖/基线变更 |
| Native Model Selector 架构 | **SOURCE-VERIFIED（rc.5）** | 逐文件/逐行：注册、组件、Directory、菜单、键盘、焦点、CSS anchor、错误/加载/锁定状态 |
| 最小完整依赖闭包 | **VERIFIED WITH LIMITATIONS** | Closure A = 3 文件 / 1,071 行（ModelSelect 669 + CSS 390 + provider-order 12）+ 适配层；公开复用 react/react-dom/primitives/ModelDirectory/locale；`clsx` 需 shim 或新增依赖 |
| 公开组件与 Service 复用边界 | **PARTIAL（负面事实）** | 可复用：ModelDirectory/Resolver、目录 store、model locale 命名空间、UI primitives、React 平台单例；**不可复用**：ModelSelect 组件、trigger/menu 结构、`.label`/`.options` 子槽渲染权 |
| 必须 Fork 的私有依赖 | **1,071 行 / 3 文件**（不含 Fusion 差异与适配） | 组件内私有：两级菜单、focus/keyboard、portal、CSS Modules、badge/locale 文案由父插件注入 |
| 原生 Entry 注册/卸载生命周期 | **SOURCE-VERIFIED + 运行验证** | 注册即时生效；dispose 立即恢复被遮蔽的原生 entry；子槽声明不可被非 owner 重声明/委托 |
| 按 Session 条件接管（MSF-A） | **NOT SUPPORTED（rc.5）** | single slot 的 election 是全局 priority，无 session predicate；官方 tree 无先例 |
| 合法委托原生 Entry（MSF-C） | **NOT AVAILABLE（rc.5）** | 无 component hoc/factory/renderer、无 registry entry 提取/渲染 API、无 host render 委托 |
| 全局 Fork + Session 内分派（MSF-B） | **SUPPORTED — VERIFIED WITH LIMITATIONS** | 真实 PoC：priority -1 全局遮蔽；普通分支为逐字节派生的 NATIVE-DERIVED；Fusion 分支角色化选择 + `/fusion route` |
| 原生 label / options 子槽所有权 | **NOT RECOVERABLE（结构性 NEGATIVE）** | 非 owner 不能重声明同名子槽、不能渲染他人子槽；遮蔽后原生子槽挂载但零渲染 |
| 第三方 Contribution 兼容性 | **REGRESSION（需维护者接受）** | 真实 PoC：派生 selector 的 root menu 仅 2 行（Model/Effort），Agent Team 的 `.options` 行消失；dispose 后原生恢复该行 |
| 普通 Session 真实组件身份 | **NATIVE-DERIVED（全局）** | 真实运行中 `data-msf-fork="derived"` 在 Standard/PTC/Minimal 全部 Session 挂载；原生 trigger 零渲染 |
| 普通 Session 行为差分 | **VERIFIED WITH LIMITATIONS** | trigger/root/model/effort/选择写入与原生一致；第三方子槽贡献缺失；主题/locale/IME/mobile 未覆盖 |
| Fusion 定向差异 | **VERIFIED（隔离 PoC）** | Lead/Sidekick Model/Effort 独立读取；选择写 `/fusion route`；Reset 恢复部署默认解析 |
| 原生 ModelDirectory 复用 | **VERIFIED** | 派生组件与原生 seat 共享同一 per-Session directory store 与 catalog；未创建第二套目录 |
| Hero/切换/Reload/Unload 合同 | **VERIFIED WITH LIMITATIONS** | Session 切换模式正确翻转；dispose/remount 双向恢复；reload/卸载重载未覆盖（限制登记） |
| 原生 Composer / Input Runtime | **UNCHANGED / SINGLE（AVOIDED ARCH-02）** | 派生 seat 只替换模型按钮；composer input/card/attachment/submit 计数与行为不变；ARCH-02 = **AVOIDED BY SCOPE REDUCTION** |
| ARCH-01 | **REDUCED TO MODEL CHILD SLOTS / OPEN（维护者裁决）** | 子槽所有权问题从整个 Composer 收缩为 `.label`/`.options` 两个模型子槽；全局影响仍在 |
| ARCH-02 | **AVOIDED BY SCOPE REDUCTION（未修复）** | 原生链 overlay 结构问题未解决；本路线不触及 Composer 运行时 |
| ARCH-03 | **NOT SINGLE AUTHORITY（不变）** | Fusion 命令写入路径可隔离；原生 `/model` 与 owner RPC 仍是残余写者 |
| Recommended Architecture | **MSF-B（全局派生 + Session 分派）**，次选 MSF-F（保留原生） | 见 §15 |
| Upstream Change Required | **NO（对本路线）** | 但子槽委托/按 Session 接管若必须满足则仍属上游缺口 |
| ADR-0036 Impact | **目标架构仍为 Selective Native Fork，但接管层级由 Composer 下移为 Model Selector；需维护者补充 ADR/冻结实施合同** | 不自行改写 Accepted 决策 |
| Formal Fork Readiness | **READY WITH CONDITIONS** | 条件：接受 NATIVE-DERIVED 全局身份 + 第三方子槽回归 + UI-C04 口径 + 构建依赖授权 |
| B1-A Readiness（Model Selector 路线） | **READY WITH CONDITIONS** | 见 §15.4 |
| B1-A～E 实施 | **NOT STARTED** | — |
| MSF-10（`/model` 命令专项） | **COMPLETED — PASS WITH LIMITATIONS**（补充） | authority report §12；本报告 §12 |
| M8-B2～G / G8 / Project Version | **NOT STARTED / NOT RUN / v0.0.0** | — |

### 1.2 本轮一句话结论

在 rc.5 上**不存在**「按 Session 只替换模型选择器」的公开接缝；唯一可运行的合法路线是 **全局遮蔽 `conversation.input.model` + 派生 selector + Session 内分派（MSF-B）**。它把 Fork 规模从「完整 Composer ≈10.2–10.9k 行 / 双输入运行时」降到「Model Selector ≈1.1k 行 + 适配/Fusion 差异」并**规避** ARCH-02；代价是**普通 Session 也使用 NATIVE-DERIVED 组件**、原生 `.label`/`.options` 子槽贡献在所有 Session 丢失（Agent Team 行是已证实例）、以及原生 `/model`/owner RPC 残余写者不变。**这些是架构取舍，不是实现细节，必须由维护者裁决。**

## 2. 范围、方法与证据等级

### 2.1 范围（用自己的话复述）

维护者已决定**不把 DSH 上游修改作为正式开发前置条件**，因此把接管范围从「完整 Composer Fork」收缩到**模型选择器席位**：保留真正原生 Composer / 输入运行时 / Editor / 附件 / 提交 / 键盘 / 权限，只评估：
1. 原生 Model Selector 的最小派生闭包与合法复用边界；
2. 是否存在按 Session 合法接管/委托原 Model Selector 的机制（若没有，是否只能全局派生 + Session 分派）；
3. 子槽 `.label`/`.options` 与第三方贡献能否保留；
4. 普通 Session 的真实组件身份与行为等价性；
5. 该收缩是否真正规避 ARCH-02、把 ARCH-01 缩小到什么范围；
6. 在新架构下 ARCH-03 的残余写入权威如何表述与登记。

本轮**不**设计最终视觉、不实现正式产品功能、不进入 B1-A～E、不依赖上游改动。

### 2.2 方法

1. **源码审计（SOURCE-VERIFIED）**：安装树精确 `0.2.2-rc.5`；逐文件读取 `ui-model-selection`、`ui-conversation`、`ui-slots`、`ui-renderer`、`ui-primitives`、`ui-commands`、`api-session-controller`、`agent` 与 profile bundle/模块表。
2. **隔离派生 PoC（真实运行）**：在 gitignored 装置内复制/适配原生 ModelSelect（记录 Patch Manifest），用 lightningcss 编译 CSS Module、TypeScript 编译为单 client module，经真实 `dsh plugin add` 安装到隔离 `DSH_HOME`；真实 Host + 真实 Chromium（M7 Managed Browser）+ Scripted Provider。
3. **替代性验证**：在同一 Host 内通过 dispose/remount 对比 **NATIVE-DERIVED** 与 **ORIGINAL NATIVE**；不把只读源码结论当成运行结论。
4. **证据纪律**：原始失败保留；修正 Oracle 后重跑；零真实付费 Provider 请求；隔离 Home 清理并记录 CleanupOutcome。

### 2.3 证据等级

- `VERIFIED`：有真实 Host/Chromium 运行证据或逐行源码 + 运行交叉验证；
- `SOURCE-VERIFIED`：只有逐行源码证据；
- `VERIFIED WITH LIMITATIONS`：运行证据成立但覆盖范围有限（见 §18）；
- `NOT VERIFIED` / `NOT AVAILABLE`：没有证据或已证明不存在接缝。

## 3. MSF-01 — 原生 Model Selector 架构审计（rc.5）

### 3.1 文件与规模

包 `@deepseek-ai/dsh-client-ui-model-selection@0.2.2-rc.5`，client 源 9 个 TS/TSX 文件 / 1,583 行，另有 `ModelSelect.module.css` 390 行（合计 1,973 行）：

| 文件 | 行数 | 职责 | 运行时导出 |
| --- | ---: | --- | --- |
| `client/ModelSelect.tsx` | 669 | seat 组件：trigger + 根菜单（Model/Effort）+ model pane（provider 分组/搜索/highlight）+ effort pane + Toast/错误/加载 | **不导出** |
| `client/ModelSelect.module.css` | 390 | CSS Modules（trigger/menu/cell/option/search/anchor 等） | 不导出 |
| `client/provider-order.ts` | 12 | provider 排序（deepseek-account 优先） | 不导出 |
| `client/directory.ts` | 200 | `ModelDirectory`：目录 store、load/select、pending/retry | `ModelDirectory` |
| `client/service.ts` | 92 | `ModelDirectoryResolver`：per-Session directory 缓存 | `ModelDirectoryResolver` |
| `client/catalog.ts` | 107 | catalog 读取/规范化 | 不导出 |
| `client/locales.ts` | 228 | 9 语言文案（model NS） | `ModelKey` |
| `client/slots.ts` | 79 | `ModelSelectInjected`、`ModelLabelOwner` 等注入/子槽类型 | 类型 |
| `client/index.ts` | 196 | 插件 apply：注册 `/model` contribution + `conversation.input.model` seat + locale | 类型 + 两个 Service |

### 3.2 组件 / Service / Slot / Runtime 关系

```
ui-conversation InputBar
  └─ renderSlot('conversation.input.model', { locked })            ← single / session，owner = InputControlOwnerProps
        └─ model-selection seat entry (inject: sessionId → ModelSelectInjected)
              ├─ directory  : ctx.modelDirectories.directoryFor(sessionId).store   ← per-Session store（共享）
              ├─ load/select: ModelDirectory.load()/select() → remote.session.selectModel
              ├─ resolveText: locale.resolveText
              ├─ t          : locale seat（注册 locale: 'model'，由原生插件注册的 model NS）
              └─ children   : conversation.input.model.label（single/session, owner=ModelLabelOwner）
                              conversation.input.model.options（list/session, owner={locked,dismiss,reportFailure}）
```

- **纯展示**：trigger 文案、cell 行、model/effort 行、badge、icon、check、chevron；theme/locale 全走平台 token 与 locale。
- **Session 级 UI 状态**：open/pane/query/highlightedIndex/selectionFocus/toast（组件本地 state）；pending 来自 directory store。
- **目录与数据源**：per-Session `ModelDirectory`（net catalog `session/modelCatalog` + `modelSelection` projection + routable/failures），由 Host-generation catalog 驱动。
- **配置写入动作**：model 行/effort 行 → `select(selection)` → `ModelDirectory.select` → `remote.session.selectModel` → Host `AgentModel.select()` + `agentDefaultModel.saveSelection()`（§4.1/authority report §4）。
- **子槽所有权**：seat entry 声明并渲染两个子槽；第三方（如 Agent Team）只能向 `.options` 注册 contribution；渲染权归声明者。

### 3.3 行为面（原生基线来源）

- Trigger：模型名 + Effort caption、provider badge/label、`aria-label`（loading/select/aria/ariaEffort 四态）、`aria-haspopup=menu`、`aria-expanded`、`aria-busy`（pending）、locked 时 disabled。
- Root Menu：Model 行（当前模型 + chevron）、Effort 行（仅模型声明 reasoning 时）、第三方 `.options` 行；锁定时行禁用；错误/加载/失败按 load-action 状态。
- Model Pane：provider 分组（sticky heading）、`>4` 模型时搜索、`rankByName` 排序、当前选择 check/aria-checked、pending spinner、失败组 warning + Retry、空态。
- Effort Pane：模型声明的 efforts + provider default；当前值 check；无 reasoning 不显示 effort 行。
- 交互：鼠标、↑/↓ 高亮、Enter/Tab accept、Escape/Shift+Tab 先回根再关闭、外部 pointerdown 关闭、focus 在 pane 间转移、Escape 回 trigger 焦点、窄窗口/主题由 token/CSS 决定、portal 到 body + CSS anchor 定位。
- 生命周期：Session 切换时 entry 重新 inject（per-Session directory store）；reload 重建；seat dispose 恢复 fallback（原生 entry）。

## 4. MSF-02 — 最小完整依赖闭包

### 4.1 分类（rc.5 实际文件级）

| 分类 | 项 | 证据 / 规模 |
| --- | --- | --- |
| **R1 公开可复用组件/primitive** | `MenuSurface`、`MenuGroup`、`observeStickyMenuGroups`、`Input`、`Toast`、`Tag`、`StateDot`、`rankByName`、`isMobileDevice`、6 个 icon、`MenuSurface`/`MenuGroup` 样式 | `dsh-client-ui-primitives` 平台模块；ModelSelect 运行期直接 `require` 它 |
| **R1 公开数据组件/服务** | `ModelDirectory`（store/load/select）、`ModelDirectoryResolver`、`ctx.modelDirectories`、per-Session `modelSelection`/`session/modelCatalog`/`fusion` projection | `model-selection/index.ts:33-37`、`service.ts`、`directory.ts`；PoC 直接复用，未建第二套目录 |
| **R2 locale 复用** | `model` locale NS（9 语言、trigger/menu/pane 文案） | 原生插件已注册；派生注册声明 `locale: 'model'` 即可，无需复制 `locales.ts`（228 行） |
| **F1 必须 Fork 的直接源码** | `ModelSelect.tsx` 669 + `ModelSelect.module.css` 390 + `provider-order.ts` 12 = **1,071 行 / 3 文件** | 逐字节复制 + Patch Manifest（§11.2）；主组件私有 trigger/menu/pane/keyboard/focus/portal/CSS |
| **F2 必须 Fork 的间接依赖** | **无**（组件运行期只依赖平台模块 + `clsx` + 本地 CSS/provider-order） | import 清单：react、react-dom、ui-primitives、clsx、css、provider-order；type-only 全部来自公开类型入口 |
| **A1 适配层** | `clsx` shim（14 行，或新增 1 个运行时依赖）；注册/注入适配（`ModelSelectInjected` 构造、locale 声明、priority -1、dispose/remount）；子槽 Patch（2 处 renderSlot 调用） | PoC 实测：shim + 注册封装 + Patch 均可编译运行 |
| **X1 无需纳入** | `locales.ts` 228、`index.ts` 196、`service.ts` 92、`directory.ts` 200、`catalog.ts` 107、`slots.ts` 79 | 全部公开/类型复用；共 902 行未复制 |

### 4.2 四种闭包口径

| 闭包 | 定义 | 文件数 | LOC（源） | 可行性 |
| --- | --- | ---: | ---: | --- |
| **Closure A** | 只 Fork ModelSelect 主组件 + CSS + provider-order，复用全部公开依赖 | 3 | **1,071** | **VERIFIED（PoC 已构建运行）** |
| **Closure B** | Closure A + 不依赖原生插件 locale/registration：自带 `locales.ts` + 自身注册/依赖注入 | 3 + 2 | ≈1,495 | 可行但无必要（原生插件仍安装，locale 可复用） |
| **Closure C** | 为保留普通 Session 的**完整**原生模型菜单（含第三方 `.label`/`.options` 贡献）所需闭包 | — | — | **NOT ACHIEVABLE**：子槽声明/渲染权不可委托，不是「多 Fork 几个文件」能解决 |
| **Closure D** | 额外兼容所有既有第三方扩展（如 Agent Team options）的闭包 | — | — | **NOT ACHIEVABLE**（需替换原生 contribution registry / 上游 per-session seat，见 §5/§8） |

### 4.3 构建、打包与 Coverage 影响

- **构建**：不需要 Lexical / 编辑器 / Composer runtime / 第二 React；需要 CSS Module 编译（PoC 用 lightningcss）或保留现有 CSS Modules 管线；React/react-dom/ui-primitives/cordis/client-store 必须是平台单例（PoC 通过 module-table `require` 验证）。
- **Packed bundle**：PoC 产物 80 KB 未压缩（含全部派生代码与样式，未 minify）；正式插件预计增加约 40–60 KB minified（取决于 Fusion 分支）；无新增 peer/平台单例。
- **依赖**：Closure A 运行期不需要新增 npm 运行时依赖（`clsx` 可用 14 行 shim 或作为普通 dependency 内联）；构建期需要 CSS Modules 编译器（若沿用 Composer Fork 的管线则不增加新类别）。
- **Coverage**：派生源码归属 **Product**（`packages/client/src/model-selector/**` 自动落入既有 Product scope）；**不得**因 vendor/native 标记豁免；新增可执行代码需满足 Changed-code 四项；不改 Accepted/Candidate/Baseline/Bootstrap；是否需要在 scope manifest 里声明 CSS 资源需以实际覆盖配置为准（PoC 只改 gitignored 装置，不触发正式 Coverage）。

## 5. MSF-03 — 原生 Entry 注册、销毁与合法替换

### 5.1 SlotCore 合同（rc.5）

| 事实 | 源码证据 |
| --- | --- |
| `register(options, component)` 每个 cell 一个 entry；`single` 的 priority 是**全局 cell 遮蔽秩**（升序、默认 0、最低者渲染） | `ui-slots/src/index.ts:799-810` |
| 同一 key + 同 priority 第二次注册**抛错**；不同 priority 是 shadow（不是 replace） | `ui-slots/src/index.ts:1200-1306` |
| `.label`/`.options` 子槽由 seat entry 在 `children` 中声明；他人声明同名子槽抛「already declared (by …)」 | `ui-slots/src/index.ts:1098, 1318` |
| 子槽渲染权归声明者（`renderSlot` 只允许 owner 渲染自己的 children） | `ui-slots` contract + PoC 行为（派生 entry 无 renderSlot 能力） |
| `dispose` 移除 entry；被遮蔽 entry 仍在 registry，最低 live entry 变化后立即恢复渲染 | PoC：`dispose` → 原生 seat 恢复 + Agent Team 行恢复；`mount` → 派生重新渲染 |
| `slots.inject(key, cb)` 在 slot 被声明后安装，声明销毁时自动 dispose | `model-selection/index.ts:170-195` 原生用法；PoC 同 |
| 无 replace/delegate/hoc/renderer 公开 API；无 entry 提取/外部渲染 API | `ui-slots/src/index.ts` 导出清单；PoC 合同探针（仅 register/decorate/dismiss/popupFor 在命令侧，slot 侧无额外） |
| 官方 Single Slot 接管先例全部是**全局 priority shadow**：LiveShare 模型/权限 viewer seat（-10）、Subagent composer chain（-10）、CUA composer chain（-1）、Fusion hero preset chip（-1） | 能力矩阵 §3.2；`client-ui-subagent/src/client/index.ts:112`；`cua/src/client/mount.ts:40` |

### 5.2 结论

- **不存在**按 Session 选择原生 entry 的公开机制（single slot 的 election 只看 priority，与 Session 无关）。
- **不存在**把「原生 entry 的渲染」委托给派生组件的公开机制（无 hoc/factory/renderer，也无法提取另一个 entry 的 component 进行包装）。
- 因此 MSF-A（按 Session 合法接管）与 MSF-C（包装/委托原生 Entry）在 rc.5 **不可行**；MSF-D（插件级重新装配）需要替换/禁用原生 client plugin，属于修改安装树，禁止。
- 唯一合法的是：**全局派生 entry（priority 更低）+ 组件内按 Session 分派**（MSF-B），并且必须接受普通 Session 的 NATIVE-DERIVED 身份与子槽所有权回归。
## 6. MSF-04 — 候选架构 A～F 与排除依据

| 候选 | 结构 | 可行性 | 真实证据 / 排除原因 |
| --- | --- | --- | --- |
| **MSF-A** 按 Session 合法接管整个 Model Selector | ordinary → 原 ModelSelect；Fusion → 派生 | **NOT SUPPORTED** | `conversation.input.model` 是 `single/session`，election 只看全局 priority（`ui-slots:799-810,1200-1306`）；无 session predicate；官方先例全是全局 shadow。不重复 SP-01 已排除的假设 |
| **MSF-B** 全局派生 + Session 内分派 | 一个 priority -1 派生 seat；组件内按 Fusion projection 分派 ordinary/Fusion 分支 | **SUPPORTED — VERIFIED WITH LIMITATIONS（推荐）** | 本轮 PoC：全局遮蔽生效；ordinary 分支为逐字节派生（NATIVE-DERIVED）；Fusion 分支角色化；dispose 后原生恢复（§9） |
| **MSF-C** 原生 Entry 合法委托 + Fusion override | wrapper 包装原生 Entry | **NOT AVAILABLE** | 无 entry 提取/外部渲染 API；无 hoc/factory/renderer；子槽渲染权绑定声明者；派生组件不能 render 他人的 children（§5） |
| **MSF-D** 插件级重新装配/替换 Model Selector UI Contribution | 替换原生 client plugin 的注册 | **NOT AVAILABLE（禁）** | 原生 client plugin 随安装树提供；替换/禁用插件需修改安装产物或私有 registry；依赖顺序不能撤销已注册 contribution |
| **MSF-E** Fusion 自有扩展接缝 | 完整派生组件内建 Fusion extension contract（新子槽 key） | **可行但仅限 Fusion 自有扩展** | 派生组件可以新增自己的子槽/扩展键；但**不能**替代原生 `.label`/`.options` 对第三方贡献的兼容；需维护者明确批准兼容性差异 |
| **MSF-F** 保留原生 Selector + 局部扩展（SP-01-A 对照） | 保留原生 seat，只用 `.options` 追加 Fusion 入口 | **技术可行（历史路线）** | 不满足 UI-C04「唯一模型入口 + 单一 UI 权威」；双配置写者问题保留；仅作为低侵入基线，不自动恢复旧路线 |

**结论**：MSF-A/C/D 被公开合同排除；MSF-E 只能解决 Fusion 自有扩展、不能解决第三方兼容；MSF-B 是唯一同时满足「rc.5 可运行 + 不依赖上游 + Fusion 专属界面 + 不新增输入运行时」的候选；MSF-F 是功能最弱但兼容性最高的对照。

## 7. MSF-05 — 子 Slot 所有权矩阵与第三方贡献

### 7.1 所有权矩阵

| 项目 | `conversation.input.model` | `conversation.input.model.label` | `conversation.input.model.options` |
| --- | --- | --- | --- |
| Slot kind | single | single | list |
| Scope | session | session | session |
| Native owner | `model-selection` seat entry | seat entry | seat entry |
| Declaration lifecycle | 原生插件 apply 时注册；插件卸载时 dispose | 随 seat entry 声明/释放 | 随 seat entry 声明/释放 |
| Registered contributors | 原生 seat（默认 priority 0）；可选 LiveShare viewer seat（-10）；本 PoC 派生 seat（-1） | 原生 seat 的 fallback + 三方 label contribution（可注册） | **Agent Team**（`dsh-client-ui-agent-team` 的 `mode.label` = `启用智能体团队协作`）等三方 contributions |
| Render authority | 最低 priority live entry | 仅声明者（seat entry）可 `renderSlot` | 仅声明者（seat entry）可 `renderSlot` |
| Shadowed entry behavior | 被遮蔽 entry 仍注册但零渲染；dispose 遮蔽者后立即恢复 | 跟着 seat entry 一起不渲染 | 跟着 seat entry 一起不渲染 |
| Legal delegation | 无 | 无 | 无 |
| Legal re-declaration | — | **否**（同 key 重声明抛 already declared） | **否**（同 key 重声明抛 already declared） |
| Unload recovery | dispose → 原生 seat 恢复（运行验证） | 恢复（随原生 seat） | **恢复（Agent Team 行重新出现，运行验证）** |

### 7.2 第三方贡献盘点（rc.5 安装树）

| 提供者 | 贡献 | 是否适用于普通 Session | 是否适用于 Fusion Session（派生后） | 依赖 owner props | 读写模型配置 | 与 Fusion 多 Agent 语义冲突 | 全局 Fork 影响 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `dsh-client-ui-agent-team` | `.options` 的 `mode.label`（启用智能体团队协作）行 | 是 | **不可见（派生 seat 不拥有 .options）** | `{locked, dismiss, reportFailure}` | 可能经原生设置/命令 | Agent Team 与 Fusion 双 agent 语义需产品裁决，但当前连行都不可见 | **REGRESSION（已运行证明）** |
| 原生 `.label` fallback | 模型名/badge 渲染（seat 自身 fallback） | 是 | 是（派生组件复制了 fallback 逻辑） | `ModelLabelOwner` | 否 | 否 | 保留 |
| 第三方 label contributors（可注册，非安装树默认） | 自定义模型标签 | 是 | **不可见** | `ModelLabelOwner` | 视实现 | 视实现 | REGRESSION |
| 原生 `/model` popup command | 独立 popupSelect UI（共享 ModelDirectory） | 是 | 是（不受 seat 影响） | — | 写 native selection + global default | 是（第二写者） | **不受 Fork 影响，仍是残余写者**（见 authority report §12） |
| LiveShare viewer seat（可选，未安装） | 全局 shadow seat | 若安装则全局 | 不适用 | — | viewer 只读 | — | 若安装在同 profile 会与本派生 seat 竞争 priority；未验证 |

### 7.3 普通 Session 兼容性（真实运行 + 源码）

| Session / 场景 | 派生 Fork 后状态 | 证据 |
| --- | --- | --- |
| Standard | **NATIVE-DERIVED**；trigger 同文案/同 aria/同 menu 结构；选择写 native state | §9 PoC：`data-msf-mode=ordinary`、原生 trigger 零渲染、model/effort 选择投影更新 |
| PTC / Minimal preset | 同为报错型派生 ordinary 分支（未单独切换证明，源码同一 seat 路径） | **NOT VERIFIED（限制）**：本轮只覆盖 Standard + Fusion 两态；preset 不改变 seat 渲染路径 |
| 原生 Subagent | `available=false`（原生同）；派生组件返回 null；不受影响 | 源码：`sessions.subagentAddress` 相同注入；运行未单独打开 subagent |
| 原生 Agent Team | **REGRESSION**：`.options` 行在派生 seat 下不可见；dispose 后可见 | §9 PoC：派生 root menu 仅 2 行；dispose 后原生 root menu 出现 `启用智能体团队协作` |
| 第三方 label 插件 | **REGRESSION**：所有 Session 不可见 | 结构 + 子槽所有权矩阵；无安装树实例 |

**必须由维护者裁决**：普通 Session 在全局范围内使用 NATIVE-DERIVED 组件（不再是真的原生 Entry），且 **Agent Team 模型菜单扩展行在所有 Session 丢失**。不能以「外观几乎一致」「Fusion 不需要 Agent Team」自行接受。

## 8. MSF-06 — 原生 Model Selector 行为基线

本轮不重新建立整个 Composer 行为矩阵，只采集 Model Selector 直接相关基线：

| 维度 | 基线（rc.5 + 真实运行） | 证据等级 |
| --- | --- | --- |
| Trigger | 模型名 + Effort；aria-label 四态（loading/select/aria/ariaEffort）；»aria-haspopup=menu»；pending 时 aria-busy + StateDot；locked 时 disabled | 源码 + §9 ORIGINAL NATIVE 运行 |
| Root Menu | Model 行（当前模型 + chevron）、Effort 行（仅 reasoning 模型）、第三方 options 行；Escape/外部点击关闭 | 源码 + §9 |
| Model Pane | provider 分组 + sticky heading；`>4` 搜索；「rankByName」；当前 check；pending spinner；失败 retry；空态 | 源码 + 运行观察 |
| Effort Pane | provider default + 模型声明 efforts；当前 check | 源码 + 运行观察 |
| 交互 | 鼠标、↑/↓、Enter/Tab、Escape/Shift+Tab、focus 回 trigger、portal/CSS anchor、窄窗口/主题/locale、reload | 源码 + 运行（键盘/焦点/菜单）；主题/locale/窄窗 **NOT VERIFIED（限制）** |
| 生命周期 | Session 切换重新注入；reload 重建；seat dispose 恢复 fallback | §9 dispose/remount + Session 切换 |
| 写路径 | selection → `AgentModel.select` + `saveSelection`；请求前固定 | authority report §4；MSF-10 §12 |

**观察限制**：本轮基线以「派生 Fork 运行中 dispose 后的 ORIGINAL NATIVE」为对照，不是独立干净 Host 的首次基线；因此只声称与派生分支的 differ 对照成立，不声称覆盖全部主题/语言/窗口形态。

## 9. MSF-07 — Selective Fork Proof of Concept（真实运行）

### 9.1 装置与运行身份

| 项 | 值 |
| --- | --- |
| Host | 真实 DSH Web Host（精确 `0.2.2-rc.5`；隔离 `DSH_HOME`、profile `web`、临时 workspace） |
| Browser | 真实 Chrome（M7 Managed Browser / RunContext / Lease）；1440×1000 |
| Provider | Scripted Provider（`tests/fixtures/scripted-llm`）；**全部 `mock`，零真实付费请求** |
| Fusion artifact | 当前构建 pack；SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`（476,306 B / 114 members；与 M8-A 参考件一致） |
| Probe artifact | `dsh-fusion-m8b1-msf07-probe`：SHA-256 `d0cbebcfac4bfe2a3824aa91b72c06d8c88df59be361eb8ce099dcdbc8707bc0`（37,867 B）；真实 `pnpm pack` + `dsh plugin add` |
| 主证据 run | `evidence/m8-b1-preflight/model-selector-fork/fork/2026-12-04T11-15-15-799Z/` |
| 结果 | **55/55 checks，0 failures**（driver 35 checks + runner 20 checks；36 observations）；CleanupOutcome = **VERIFIED_CLEAN**（browser + host） |
| PoC 源码 | native 3 文件 1,071 行（逐字节 rc.5 + 2 处 patch）+ `FusionModelSelect.tsx` 331 行 + `index.tsx` 313 行 + clsx shim 14 行；client bundle 82,062 B（未 minify） |

### 9.2 组件身份与全局分派

| 检查 | 观测 | 结论 |
| --- | --- | --- |
| 派生 seat 挂载 | `forkRoots=1、ordinaryRoots=1、nativeModelTriggers=0、derivedTriggers=1` | 全局派生生效；原生 seat 被遮蔽 |
| 普通 Session 身份 | `data-msf-mode="ordinary"`，触发按钮 aria=`选择模型，当前 Mock Lead，推理等级 Medium` | **NATIVE-DERIVED**（原生 Entry 不是渲染者） |
| 迁移到 Fusion Session | `data-msf-mode="fusion"`，`ordinaryRoots=0、fusionRoots=1、fusionTrigger=1` | Session 条件分派正确 |
| 切回 Standard | 再次 `ordinaryRoots=1、fusionRoots=0` | 模式随 Session 翻转 |
| dispose/remount | dispose 后 `forkRoots=0、nativeModelTriggers=1`；mount 后 `forkRoots=1、nativeModelTriggers=0` | 注册生命周期双向可逆 |

### 9.3 普通（NATIVE-DERIVED）分支行为差分

| 项目 | 观测 | 分类 |
| --- | --- | --- |
| Root menu 结构 | `["模型\nMock Lead","推理等级\nMedium"]`（恰好 2 行） | **MUST-MATCH** |
| Model pane | 复用原生目录：`["Mock Lead","Mock Sidekick"]` | **MUST-MATCH** |
| Model 选择写入 | 选择 Mock Sidekick → session `modelSelection.next={mock, mock-sidekick}` | **MUST-MATCH** |
| Effort 选择写入 | 选择 High → `next={mock, mock-sidekick, high}` | **MUST-MATCH** |
| Escape/焦点 | Escape 关闭并把焦点还给 trigger（`active=true`） | **MUST-MATCH** |
| 第三方 `.options` contribution | 派生 root menu **不含** `MSF07 options probe`；dispose 后原生 root menu 出现 `["模型","推理等级","MSF07 options probe"]` | **APPROVAL-REQUIRED（回归）** |
| 原生 `.label`/`.options` 子槽 | 派生 entry 不拥有子槽，第三方贡献在所有 Session 零渲染 | **APPROVAL-REQUIRED（结构性）** |
| Global Default | 派生 ordinary 选择只确证 native `modelSelection` 更新；`agent-default-model` 行在后续 owner-RPC probe 后才出现（mock-lead），**不能**归因给派生选择 | **NOT VERIFIED（限制）**；原生写路径以 MSF-10b run 为准 |

### 9.4 Fusion 分支（PoC 级）

| 项目 | 观测 | 结论 |
| --- | --- | --- |
| Root menu | `["Lead model","Lead effort","Sidekick model","Sidekick effort","Reset to Fusion defaults"]` | 角色化组织成立 |
| Lead model 选择 | `/fusion route lead mock mock-sidekick` → `routing.lead={mock-sidekick,medium}`；native `next` 同步 | Fusion 路由写成立 |
| Sidekick model 选择 | `routing.sidekick=mock-sidekick` | 独立角色配置成立 |
| Lead effort 选择 | Effort pane `["Low","Medium","High"]` → `routing.lead.reasoningEffort=high` | 独立 Effort 成立 |
| Reset | `/fusion route-reset` success；UI Reset 行恢复到同一 deployment-default 解析（`lead/sidekick=mock-sidekick/high`，与直接命令参考一致） | Reset 合同成立 |
| 全局默认 | Fusion 命令时间点之后未出现 `agent-default-model` 行（首个写入在更晚的 owner-RPC probe）；`fork.global-default.fusion-route-no-write` PASS | Fusion 路径不写全局默认（运行 + 时间线） |
| 原生目录复用 | 两个分支均读同一 per-Session store；Fusion 分支未创建第二目录 | **VERIFIED** |

### 9.5 MSF-08 非干扰（同一 run）

| 检查 | 观测 |
| --- | --- |
| 输入运行时数量 | `composerInputs=1、composerCards=1、textareas=0`（前后一致） |
| 原生附件摄入 | 文件粘贴 → 原生 `attachmentIds` 从 0→1 |
| 原生提交 | 真实键盘 Enter → 请求 `MSF07-ORD-1` 使用 `mock-sidekick(high)`；提交后 draft/attachments 清空 |
| ARCH-02 | **AVOIDED BY SCOPE REDUCTION**（无第二运行时；不声称修复 overlay 结构） |

### 9.6 原生基线（ORIGINAL NATIVE，dispose 后）

| 项目 | 观测 |
| --- | --- |
| Trigger | aria=`选择模型，当前 Mock Sidekick，推理等级 High`（随普通 Session 选择更新） |
| Root menu | `模型 / 推理等级 / MSF07 options probe`（原生 seat 渲染第三方 `.options`） |
| Model pane | 原生目录列表打开正常 |
| Escape 焦点 | 关闭并回焦 trigger（`active=true`） |
| 身份 | 原生 trigger 重新出现；派生 root=0 |

### 9.7 差分结论

- **MUST-MATCH（通过）**：普通 Session 的 trigger 文案/aria、root Model/Effort 行、model pane 目录、模型/Effort 选择写入、Escape 焦点。
- **FUSION-DIFFERENCE（明确）**：角色化 root menu、Fusion 路由写入、Reset。
- **APPROVAL-REQUIRED（未通过产品验收）**：普通 Session 全局 NATIVE-DERIVED 身份；`.label`/`.options` 第三方贡献在所有 Session 丢失（已用 test contribution 正反证明）。
- **REGRESSION（不可接受）**：在已覆盖路径中除上述 APPROVAL-REQUIRED 项外未发现其他回归；但不得把 APPROVAL-REQUIRED 当作已接受。

### 9.8 构建与 packed install

- PoC 由 `build.mjs` 完成：TypeScript transpile（TSX→CJS closure factory）+ lightningcss CSS Modules + 本地 module registry；平台模块（react/react-dom/ui-primitives）通过 module-table `require` 单例。
- 真实 `pnpm pack` → `dsh plugin add` 成功；profile `bundles` 含 probe；host composition 无 `client-modules:`/`did not activate` 错误。
- 这不是正式构建管线；正式 CSS Modules/声明/打包影响见 §13/§18。
## 10. MSF-08 — Composer 非干扰验证

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 原生 Composer 仍为原生 Entry | **PASS** | `conversation.composer` 链未被触碰；派生只注册 `conversation.input.model` |
| 单一 Input Runtime | **PASS** | `data-composer-input`=1、`data-composer-card`=1、无第二 textarea/editor；派生组件不创建编辑器 |
| Draft / Submit / Attachment | **PASS** | 真实键盘输入进入原生草稿；文件粘贴使原生 `attachmentIds` 增长；Enter 提交产生真实请求并清空草稿/附件 |
| Permission Selector / Send / Keyboard | **未改变** | 派生只接管 model seat；原生权限 seat、Send 按钮、keyboard/焦点路径仍在原生 Composer |
| ARCH-02 状态 | **AVOIDED BY SCOPE REDUCTION** | 不新增输入运行时，也不声称修复原生 chain overlay 结构问题 |

## 11. MSF-09 — Fusion 定向差异与 Patch Manifest

### 11.1 Patch Manifest（PoC 实际修改）

| Patch | 内容 | 修改理由 | 影响面 |
| --- | --- | --- | --- |
| **MSF-P01** | 按 Session 分派：`ForkModelSelect` 读取 `useProjection('fusion')`，present=true → Fusion 分支，否则 ordinary 分支 | 单 slot 全局遮蔽下唯一的 Session 分派点 | 仅派生 entry |
| **MSF-P02** | Fusion 根菜单改为 Lead model / Lead effort / Sidekick model / Sidekick effort / Reset 五行 | 角色化组织（不改 ordinary 分支） | 仅 Fusion 分支 |
| **MSF-P03** | Fusion 角色当前值来自 `fusion.routing`（投影）而非 session `modelSelection` | 保持路由配置权威 | 仅 Fusion 分支 |
| **MSF-P04** | Fusion 选择写 `/fusion route <role> <provider> <model> [effort]`（公开 `remote.commands.execute`） | 不写原生全局默认；与 Host 路由事务一致 | 仅 Fusion 分支 |
| **MSF-P05** | Reset 行写 `/fusion route-reset` | 恢复部署默认解析；与 M7 合同一致 | 仅 Fusion 分支 |
| **MSF-P06** | 从派生 native 组件移除两处 `renderSlot`（`.label`/`.options`） | 派生 entry 不拥有子槽，调用会违反 Slot 合同 | **ordinary 分支也受影响**：第三方子槽贡献不可见 |
| **MSF-P07** | 注册 `locale: 'model'` 复用原生 locale NS | 不复制 `locales.ts`；保留原生文案/语言 | 无源码修改 |
| **MSF-P08** | priority -1 注册 + `ModelSelectInjected` 适配（directory/load/select/resolveText + 新增 executeRoute/sessionId） | 全局遮蔽与公共注入面复用 | 注册层 |

> PoC 传输适配（不是产品 patch）：`clsx` 14 行 shim、TypeScript→单 client module、lightningcss CSS Modules 编译、诊断面 `window.__MSF07_FORK__`。产品实现应换成正式构建管线与正式适配层。

### 11.2 设计边界（按维护者指令）

- 保留原生 Trigger 结构、Model Pane（provider 分组/搜索/rank）、Effort Pane 的**能力**；Fusion 分支只组织角色与写路径，不重设计视觉。
- 不重实现 Model Directory / Provider Catalog / reasoning effort 能力判断（复用 directory + model.reasoning）。
- 普通 Session 分支在去掉两处子槽渲染后，其余源码逐字节保持原生（PoC build 用 copy + 两处 patch 校验）。
- 不建立第二套 Design System；CSS 复用原生 module 的结构。
- 正式视觉/信息架构留待 B1 工程设计；本轮 PoC 的英文角色行不是最终 UI。

## 12. MSF-10 — ARCH-03 残余配置权威（摘要）

**详细结论见 authority report §1.4/§12**（MSF-10b 补充，真实运行 51/51）。要点：

| 合同层次 | 状态 |
| --- | --- |
| Fusion-owned UI Authority | **VERIFIED（仅限 Fusion 专属入口）**：Fusion 分支只写 `/fusion route`，不写原生全局默认 |
| Native Session Model State | 守住：Lead 选择经 Host 路由事务同步 native execution state |
| Native `/model` Integration | **NOT SUPPORTED**：原生 `/model` 不可按 Session 替换/隐藏，仍是残余写者 |
| Owner RPC Integration | **NOT SUPPORTED**：owner `session.selectModel` 无写前授权，仍可写 native state + global default |
| Global Default Isolation | **NOT VERIFIED / 部分**：Fusion 路径不写；原生路径写（MSF-10b 运行） |
| Final Request Configuration | 请求前固定；「native selection 与 Fusion routing 分离」已由运行证明 |
| Strict Single Configuration Authority | **NOT ACHIEVED** |

对本轮 Model Selector Fork 的直接影响：Fusion 分支可以做到「自有入口内部一致」，但**不能**通过 UI 替换解决 ARCH-03；B1-C 验收必须继续采用「产品 UI 单入口 + 残余写者登记」口径，除非维护者决定推进上游 CA-E。

## 13. MSF-11 — Fork 工程、许可证、构建与 Coverage 合同

### 13.1 目录与上游治理（建议）

```
packages/client/src/model-selector/
├── native/                    # 逐字节 rc.5 源码（3 文件，1,071 行）
│   ├── ModelSelect.tsx
│   ├── ModelSelect.module.css
│   └── provider-order.ts
├── patches/                   # 可审计 patch（MSF-P06 等）
├── adapters/inject.ts        # ModelSelectInjected 适配 + priority -1 注册
├── ModelSelectorDispatcher.tsx
├── FusionModelSelect.tsx      # Fusion 分支（角色化 + /fusion route）
├── UPSTREAM.md                # 上游 tag/commit、逐文件 sha256、patch 清单、更新流程
└── __tests__/                 # 差分/子槽/生命周期/路由测试
```

- 上游身份：按 LIC/PRE-01 的 334 包 MIT + tag `9c2670d3…`；派生文件记录 upstream path / sha256 / tag；MIT 义务（版权与许可文本保留）；不复制品牌/字体资源（本组件只依赖平台 icon，不复制 icon 资源）。
- 更新流程：DSH 升级 → 重新导出上游文件 → 与 vendored 文件 diff → 重放 patch → 跑差分/子槽/Fusion 测试 → 更新 UPSTREAM.md；patch 应保持最小（PoC 只有 P06 两处 + 自有分支）。
- 规模对比 Composer：上游耦合 3 文件 vs 30+ 文件；维护面小一个数量级。

### 13.2 构建与依赖

- 无 Lexical/Editor/Composer runtime/第二 React；React/react-dom/ui-primitives/cordis 必须走平台单例（PoC 已验证 module-table require）。
- CSS Modules：正式实现需要既有 CSS Modules 管线（Composer Fork 已要求）或一个构建期 CSS Modules 编译器；PoC 用 lightningcss 证明可行。
- `clsx`：可用 14 行兼容 shim 或作为普通 dependency 内联（本 PR 不新增依赖；由维护者授权选择）。
- 打包影响：PoC 产物 80 KB 未压缩；正式预计 +40–60 KB minified；无新增 peer。
- 不修改正式 `package.json`/`pnpm-lock.yaml`/构建管线（本轮只改 gitignored 装置）。

### 13.3 Coverage

- 派生源码 = **Product**（不是 vendor 豁免）；不得新增 Coverage Ignore；Changed-code 四项适用于新增/修改可执行代码。
- Accepted/Candidate/Baseline/Bootstrap/Scope Manifest 不变；M8-A Bootstrap Exception 不适用于 M8-B。
- 若正式落地 CSS Modules 资产，应按实际覆盖配置补 `nonSourceContent`/`*.d.ts` 谓词（与 Composer Fork 同一类问题，但范围更小）；本轮不提交这些变更。
- M8-E 两域 100% 目标不变。

## 14. MSF-12 — Model Selector Fork vs Composer Fork（一致闭包口径）

| 维度 | Composer Fork（ADR-0036，AUTH round） | Model Selector Fork（MSF-B） |
| --- | --- | --- |
| 接管层级 | `conversation.composer` chain（整个 bar） | `conversation.input.model` single seat |
| Session 条件接管 | Fusion 条件 election（entry select） | **无**；全局 priority -1 + 组件内分派 |
| 普通 Session 真原生组件 | **是**（chain fallback，普通 Session 零接管） | **否（NATIVE-DERIVED 全局）** |
| 普通 Session 行为等价性 | 真正原生（零替换） | 派生复制；高频交互路径等价，第三方子槽贡献丢失 |
| 原生输入 Runtime | 隐藏原生 + 派生第二壳（双运行时） | **单一原生运行时（未触碰）** |
| 双输入权威风险 | 高（paste/draft/focus 已观察） | **无**（AVOIDED BY SCOPE REDUCTION） |
| 原生子 Slot 所有权 | 全部 composer 子槽丢失 | 仅 `.label`/`.options` 丢失 |
| 第三方插件兼容性 | 接管 Session 内全部 composer 扩展不可见 | 「.options/.label 贡献在所有 Session 丢失」；其他 composer 扩展不受影响 |
| 原生 Permission / Send / Steering | 需在派生 Composer 内重建/集成（B1-D 风险） | **原生完全保留** |
| Strict Configuration Authority | NOT（`/model`/owner RPC 残余） | NOT（相同残余；Fusion 分支可隔离自有入口） |
| Fork 文件数 | ≈30 文件（A 30）+ 更多 shell | **3 文件（1,071 行）+ 适配/Fusion 分支** |
| Fork LOC（最小完整功能头寸） | ≈10.2–10.9k（R1+R2） | **≈1.1k native + 0.4–0.6k 适配/Fusion ⇒ ≈1.5–1.7k** |
| 公开原生复用比例 | 公开组件复用小；大量私有闭包 | 高：目录/服务/locale/UI primitives/React 平台单例全部复用；私有 ≈1.1k 行 |
| 私有依赖数量 | 多（lexical 系/CSS Modules/bytes 等） | 极少（CSS Modules + clsx） |
| 构建复杂度 | 高（Lexical/CSS Modules/声明） | 低–中（TSX + CSS Modules） |
| Coverage 成本 | 高（~10k 派生 + shell） | 低（~1.5k） |
| 许可证义务 | MIT + NOTICE + 品牌/字体等 LIC-01～09 | MIT + NOTICE（无字体/品牌资源复制） |
| 上游升级维护成本 | 高（大闭包 diff） | 低（3 文件 diff） |
| 实际 PoC 证据 | 条件接管/双运行时/paste 负证据（AUTH） | **本轮：全局派生/普通派生/Fusion 分支/子槽回归/输入非干扰/dispose 恢复** |
| 正式实施前置条件 | 上游 R4/R5 或 rc.5-only 接受双运行时 | **接受 NATIVE-DERIVED 全局身份 + 子槽回归 + 构建授权** |

**关键回答**：
1. 能否显著缩小 Fork？**能**：≈10.2–10.9k → ≈1.5–1.7k（约 6–7 倍）。
2. 是否真正规避 ARCH-02？**是（规避而非修复）**：无第二输入运行时，原生 Composer/Editor/附件/提交全部保留。
3. ARCH-01 影响缩小多少？从「全部 composer 子槽」缩到「两个 model 子槽」，但**仍然存在**且影响全局。
4. 普通 Session 全局影响能否消除？**不能**：单 slot 无 session predicate；普通 Session 变成 NATIVE-DERIVED。
5. 影响哪些能力？模型菜单的第三方 `.label`/`.options` 贡献（已证 Agent Team 行）；原生模型菜单其余功能保留。
6. 第三方贡献能否保留？**不能**（在这些子槽上）；Fusion 自有扩展可在派生组件内新建。
7. ARCH-03 是否仍存在？**是**，且不因 UI 替换改变。
8. 是否有实际工程优势？**有**：规模/构建/维护/输入运行时优势明显；代价是普通 Session 身份与模型子槽兼容性。不能仅因代码量小就自动判优——这是需要维护者裁决的取舍。

## 15. MSF-13 — 架构决策包

### 15.1 候选方案比较

| 方案 | 可行 | 真实证据 | 公开 API | Slot 所有权 | 普通 Session | 三方兼容 | Fork 规模 | 维护 | 配置权威 | 改变已批准合同 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MSF-A | 否 | 排除（single slot 无 session predicate） | — | — | — | — | — | — | — | — |
| **MSF-B** | **是** | **本轮 PoC** | register/priority -1、ModelDirectory、locale、projection、remote.commands | 自有；原生子槽丢失 | NATIVE-DERIVED | .label/.options 回归 | ≈1.5–1.7k | 低 | Fusion 入口一致；严格仍否 | 是（普通 Session 身份/子槽） |
| MSF-C | 否 | 排除（无委托 API） | — | — | — | — | — | — | — | — |
| MSF-D | 否（禁） | 排除（需改安装） | — | — | — | — | — | — | — | — |
| MSF-E | 部分 | 可在派生组件内建扩展 | 自有 slot keys | 仅 Fusion 自有 | 同 MSF-B | 仍不兼容 | +小 | 中 | 同 MSF-B | 是 |
| MSF-F | 是（历史） | SP-01 已有 | `.options` 追加 | 原生 | 真原生 | 保留 | 极小 | 低 | 双入口/双写者 | 否（但 UI-C04 不满足） |

### 15.2 推荐

- **首选：MSF-B（全局派生 + Session 分派）**，条件：维护者接受 NATIVE-DERIVED 普通 Session 身份、接受 `.label`/`.options` 第三方回归（或明确要求后续上游补齐）、接受构建依赖授权。
- **次选：MSF-F（保留原生 + 局部扩展）**，若维护者认为「普通 Session 真原生 + 第三方兼容」高于「单一模型入口」；该方案不满足 UI-C04 的单一 UI 权威目标，需要重新裁决验收口径。
- **已排除：MSF-A/MSF-C/MSF-D**（公开合同不存在，理由见 §6）。
- **明确报告：NO FULLY CONFORMING SOLUTION ON RC.5**——同时满足「普通 Session 真原生 + 第三方子槽兼容 + 严格单一配置权威 + 单一模型入口」的方案在 rc.5 不存在；MSF-B 是最小代价的可行取舍，MSF-F 是兼容性最高但产品目标最弱。

### 15.3 ADR-0036 影响

- **不自行改写 ADR-0036 的已接受决策正文**。当前事实：ADR-0036 批准的是 `Composer` Selective Native Fork；MSF round 的再评估表明「Model Selector 级 Fork」是 rc.5 唯一可行的小范围路线，但两者不是同一接管层级。
- 建议维护者选择：**(a)** 保留 ADR-0036 作为长期目标（若上游 R4/R5 可期），同时用补充 ADR/实施合同冻结 MSF-B 作为 rc.5 的过渡路线；或 **(b)** 以新 ADR 取代其实施路线，明确「普通 Session 零替换」合同让位于「模型选择器单一入口」；或 **(c)** 维持原目标不变、不实施 MSF-B。
- 无论选择哪一项，**UI-C04 的配置权威口径**都必须保留 ARCH-03 残余写者结论（不得写成 Strict Single Authority）。

### 15.4 建议后续 Roadmap（若批准 MSF-B）

```
M8-B1 — Selective Native Model Selector Fork
├── B1-A：原生 Model Selector 派生与装配（Closure A + 适配层 + 构建/Coverage 合同）
├── B1-B：普通 Session 行为等价性（差分矩阵、NATIVE-DERIVED 身份、子槽回归登记）
├── B1-C：Fusion Role Model Selection（Lead/Sidekick Model/Effort、/fusion route、Reset；仍按「Fusion-owned UI Authority + 残余写者」验收）
├── B1-D：原生 Composer 内协作控件集成（继续使用既有 Composer Slot 扩展；不重开完整 Composer 重构；Send/Stop/Pause 独立可达合同不变）
└── B1-E：插件兼容、生命周期、构建/打包与 Coverage 验收
```

前置条件：维护者接受 §15.2 的取舍；冻结子槽回归与 NATIVE-DERIVED 合同；构建依赖授权；正式全套差分/生命周期/卸载测试纳入 B1-B/E。

### 15.5 维护者决策清单（有限、明确）

| ID | 决策 | 可选项 | 推荐 | 影响 |
| --- | --- | --- | --- | --- |
| D1 | 接管路线 | MSF-B / MSF-F / 维持 Composer 目标 | **MSF-B** | ADR/UI-C04/B1 分解 |
| D2 | 普通 Session 身份 | 接受 NATIVE-DERIVED 全局 / 不接受 | 接受（MSF-B 的唯一形态） | 普通 Session 合同 |
| D3 | 第三方子槽回归 | 接受登记 / 要求上游 / 放弃 MSF-B | 接受登记（若选 B） | UI-C04/B1-B |
| D4 | 构建依赖 | CSS Modules 管线 + clsx shim/dep 授权 | 授权 | B1-A |
| D5 | Coverage | 派生源码按 Product；CSS 谓词补充 | 按产品代码 | B1-A/E |
| D6 | Fusion 自有扩展合同 | 允许派生组件新 slot keys / 不允许 | 允许（B1-C） | B1-C |
| D7 | B1-C 验收口径 | Fusion-owned UI Authority + 残余写者 / 严格单一权威 | 前者（rc.5） | B1-C/UI-C04 |
| D8 | ADR 处理 | 补充 ADR / 新 ADR 取代实施路线 / 不变 | 补充 ADR | 架构记录 |
## 16. 退出验收 MSFE-01～22

| ID | 验收事项 | Verdict | Evidence | Limitations | Remaining Action | 阻塞正式 Fork | 需维护者决策 |
| --- | --- | --- | --- | --- | --- | --- | --- |
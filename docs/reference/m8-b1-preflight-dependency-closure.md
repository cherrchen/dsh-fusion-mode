# M8-B1-PRE-02 — 原生 Composer 依赖闭包审计

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **PRE-02 完成**；依赖闭包 = **VERIFIED（静态，rc.5 源码）**；公开类型可达 = **VERIFIED**；公开组件复用 = **VERIFIED NEGATIVE**；Fork 端到端构建 = **NOT VERIFIED**；许可证 = **PERMITTED WITH OBLIGATIONS**（PRE-01：MIT 允许复制/派生/再分发，须落实版权与许可文本保留等义务；见 [许可证矩阵](./m8-b1-preflight-license-matrix.md)） |
| 日期 | 2026-12-04 |
| 工作包 | M8-B1-PRE-02（[M8 技术设计 §B.2](../architecture/m8-technical-design.md#b2-m8-b1--native-composer-fork--fusion-composition)） |
| 上游基线 | DSH **0.2.2-rc.5**，tag `dsh-v0.2.2-rc.5` = commit `9c2670d3bce5275e0d1610272958121af87787bb` |
| 权威决策 | [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)（目标架构 APPROVED；可行性=本文档） |
| 验收要求 | [UI-C04](../requirements/m8-native-ui-conformance.md#ui-c04--native-composer-conformance)、[ADR-0036 §6](../decisions/ADR-0036-fusion-composer-selective-native-fork.md#6-m8-b1-preflight必须核实) 第 1/3/4 项 |
| 证据目录 | `evidence/m8-b1-preflight/pre02/pre02-20261204T1130/` |
| 逐文件清单 | `closure-manifest.json`（本目录，86 TS/TSX + 10 CSS 逐文件分类）；本文只给目录级/包级汇总 |

> 本文回答「B1-A 要复制哪些文件、哪些整合原生公开组件、闭包有多大、构建是否可行」。它**不**宣称行为等价（PRE-05）、不宣称子 Slot 所有权方案已冻结（PRE-04）、不宣称许可合法（PRE-01）、不宣称构建已跑通（本轮只做了类型与打包策略实验）。

## 1. 范围、方法与源码身份

### 1.1 口径

- **目标包**：`@deepseek-ai/dsh-client-ui-conversation@0.2.2-rc.5`（原生 Conversation 装配、shell、composer、queue、view 导航）。
- **闭包起点**：生产注册的真实入口 `src/client/apply.ts`（605 行）；Composer 组件起点 `src/client/skeleton/InputBar.tsx`（604 行，注册为 `conversation.composer.bar` 的渲染器）。
- **闭包类型**：区分 **运行时值闭包**（`import` 非 type-only）与 **类型闭包**（含 `import type`）。本文的 (A) 为运行时闭包，类型闭包见 `static-analysis-v2.json`。
- **统计口径**：TS/TSX 行数 = `wc -l` 口径（文件末行换行不重复计），CSS 单独统计；资源 = locale JSON / 图标 / 字体 / 图片（本包无图片/字体资源，图标来自 `dsh-client-ui-primitives`）。
- **源码来源**：读安装产物 `.pnpm/@deepseek-ai+dsh-client-ui-conversation@0.2.2-rc.5_.../node_modules/@deepseek-ai/dsh-client-ui-conversation`，并与上游 tag 逐文件哈希对账（抽样 2/2 全等；见 §1.2）。不读 `lib/client.js` 的压缩内容作为源码依据。

### 1.2 源码身份（VERIFIED）

| 项 | 值 |
| :--- | :--- |
| 上游 tag commit | `9c2670d3bce5275e0d1610272958121af87787bb` |
| 安装包版本 | `0.2.2-rc.5`（`package.json`） |
| 哈希抽样 | `src/client/apply.ts` = `e7e605c7…f6540`（安装 = tag）；`src/client/skeleton/InputBar.tsx` = `6832d81a…52a7`（安装 = tag） |
| 源码随包发布 | `package.json.files` 含 `"src"`；`exports["`./src/*`"] = "./src/*"`（TS/TSX 原样可被解析） |
| 构建产物 | `lib/client.js` 704,183 B（浏览器 closure factory，`window.__ModuleLoader__.load(...)`）；`lib/client.js.map` 89 sources（其中 ui-conversation 自身源码 74 个，另 15 个为 workspace 内联库） |

结论：**可以用安装产物作为 rc.5 源码事实基础**；上游 tag 与安装产物一致（本轮抽样 2 个文件，PRE-01 会做全量对账）。

## 2. 生产注册链的结构事实（决定闭包边界）

### 2.1 Chain 与 bar 的装配

```text
apply.ts:158  apply(ctx, config)
apply.ts:344  slots.registerFactory({ name:'conversation.content', children:{
apply.ts:350      'conversation.composer':     { kind:'chain',  scope:'session' },
apply.ts:351      'conversation.composer.bar': { kind:'single', scope:'session-maybe' },
apply.ts:352      'conversation.input.dock':   { kind:'list',   scope:'session' },
...                (hero.* / conversation.session 等)} }, ConversationContent)
apply.ts:584  slots.inject('main', function* () { ... yield registerComposerBar() ... })   // :595
apply.ts:465  registerComposerBar = () => slots.register({
apply.ts:466      name:'conversation.composer.bar', locale:NS,
apply.ts:469      children:{ 'conversation.input.attachments'(single, session-maybe),
                          'conversation.input.overlay'(list, session),
                          'conversation.input.permission'(single, session),
                          'conversation.input.left'(list, session),
                          'conversation.input.plan'(single, session),
                          'conversation.input.right'(list, session),
                          'conversation.input.model'(single, session),
                          'conversation.input.activity'(single, session),
                          'conversation.composer.dock'(list, session) },
apply.ts:479      inject: sessionId => ComposerBarInjected,   // :479-581，约 103 行
apply.ts:582  }, InputBar)
ConversationContent.tsx:147  renderSlot('conversation.composer.bar', { variant, occurrence, ...})
ConversationContent.tsx:174  renderSlotChain('conversation.composer',
                               { sessionId, session, pendingInteraction },
                               { fallback: composerBar, fallbackOnly: sessionId === undefined, overlay: true })
```

事实：

1. `conversation.composer` 是 **chain**；owner props 只有 `sessionId / session / pendingInteraction`（`contract/slots.ts:651-659`），选中 entry 额外获得 `matched`（selector 返回值）。
2. 原生 Composer 本体是 **`conversation.composer.bar` single slot**，其渲染器是 `InputBar`，其 **9 个子槽由该次注册声明**（`apply.ts:469-477`），子槽由 `InputBar` 内部 `renderSlot(...)` 渲染（`InputBar.tsx:468,471,529,530,534,540,541,543,598`）。
3. `ComposerBarInjected`（keyboard / addFiles / removeAttachment / resolveDraftAttachments / retryFileUpload / toggleCommandMenu / stop / retry / hooks{stopShortcut,busyEnter,fileUploads,notices,lexicon,menuLauncher}）是 **bar 注册的 inject face**（`apply.ts:479-581`），由 `InputHub` 与 `ConversationController` 的内部实例填充；**不是公开 API**。
4. `overlay: true` 的语义（`dsh-client-ui-slots/src/index.ts:273-287`）：chain 选中时 fallback（原生 `composerBar`）**保持挂载但被隐藏**，草稿/DOM 状态得以保留。这不是"复用"，只是"保留状态"。
5. chain 选择必须纯函数、按 priority 升序、同 priority 按注册顺序（`ui-slots/src/index.ts:305-316`）。

### 2.2 子槽所有权（对闭包的决定性约束）

| 事实 | 源码 |
| :--- | :--- |
| 子槽在 **注册声明它的 entry** 处声明；重复声明抛 `slot "<key>" is already declared` | `ui-slots/src/index.ts:1095-1100`（factory）、`:1123-1133`（注册时写入 declaredBy/parent） |
| `renderSlot` 授权按 entry 自己的 `children` 声明绑定，越权抛 `SlotOwnershipError` | `ui-slots/src/renderer.ts:278-286`（`StaleAuthorizationError` / `SlotOwnershipError`） |
| chain entry 可渲染的 key = 它自己注册时声明、且未被他人声明的子槽 | 同上 + `ui-slots/src/index.ts:401-434`（`PropsRenderSlots`） |

**推论（结构性，VERIFIED NEGATIVE）**：Fusion 在 `conversation.composer` 注册的 chain entry **不能渲染原生 `conversation.composer.bar`，也不能渲染 `conversation.input.*` / `conversation.composer.dock` 这些由原生 bar 注册声明的子槽**；它也不能重新声明同名子槽（already declared）。因此：

- 派生 Composer 若要保留原生子控件，必须**复制渲染器源码、改用自有的新 slot key，并重建其 inject face**；或**重新实现**；
- 任何第三方/原生插件对原生子槽的贡献（`conversation.input.model.options` 等）在派生 Composer 内**默认不可见**（详见 PRE-04 所有权矩阵）。

完整贡献者清单（rc.5 安装树静态扫描，`subslot-registrations.json`）：

| 子槽 | 上游贡献者（包） |
| :--- | :--- |
| `conversation.composer`（chain） | ui-approval、ui-subagent、ui-user-questions、dsh-cua、ui-conversation（native fallback）、**Fusion ReadOnlyComposer** |
| `conversation.composer.bar` | ui-conversation（native InputBar） |
| `conversation.input.attachments` | ui-attachment |
| `conversation.input.overlay` | ui-commands（command popup）、ui-input-trigger（@// menu）、ui-message-feedback（feedback dialog） |
| `conversation.input.permission` | ui-permission-presets（PermissionSelect）；experimental-liveshare（viewer seat） |
| `conversation.input.plan` | ui-plan（PlanChip） |
| `conversation.input.model` | ui-model-selection（ModelSelect）；experimental-liveshare（viewer seat） |
| `conversation.input.model.label` / `.options` | ui-model-selection（声明 + 渲染）；ui-agent-team（`.options` 追加条目） |
| `conversation.input.activity` | experimental voice-input |
| `conversation.composer.dock` | ui-chat（ActivityPill/UsagePill，id activity/usage） |
| `conversation.input.dock` | ui-conversation（TodoPanel id todo、QueueDock）、ui-goal、experimental-forge |
| `conversation.hero.agentPreset` / `conversation.hero.options` | ui-agent-preset；experimental-forge |

## 3. 最小完整依赖闭包（(A) 纯 InputBar 运行时闭包）

### 3.1 直接事实

- 原生 Composer 本体 **`InputBar.tsx` 只有 604 行**，但它引用 16 个编辑器文件、输入壳部件、ContextMeter、CSS Modules 与 `service.ts` 的帮助函数。
- **(A) 纯 InputBar 运行时闭包 = 30 个文件 / 4,961 行**：
  - 26 个 TS/TSX / 4,205 行
  - 4 个 CSS Modules / 756 行（`InputBar.module.css` 472、`ContextMeter.module.css` 221、`composer-editor.module.css` 31、`ReferenceChip.module.css` 32）
- 分组：

| 组 | 文件 | 行数 | 说明 |
| :--- | ---: | ---: | :--- |
| `skeleton/`（InputBar, ContextMeter, control-row-layout） | 3 | 816 | 本体 + dock 内计量器 + 行内布局观察 |
| `input/editor/`（Lexical 编辑器/键位/投影/chip 节点/decorator/粘贴） | 16 | 2,336 | 编辑器与 DOM 面，原生未公开 |
| `input/` 非 editor（decorations, file-intake, submission-policy） | 3 | 289 | 装饰/文件摄入/提交策略 |
| `context-occupancy.ts`, `image-labels.ts` | 2 | 84 | 小帮助函数 |
| `service.ts`（**仅需 `isImageMediaType`**） | 1 | 648 | **A1 薄适配点**（见 §3.2） |
| `submission-settings.ts` | 1 | 32 | busy-enter 设置常量/类型 |
| **合计** | **26** | **4,205** | +4 CSS/756 = **30 / 4,961** |

- 闭包内的跨包 **运行时值 import** 只有 13 个 specifier：`react`、`react-dom`、`@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-util-crypto`、`@deepseek-ai/schemastery`、`lexical`、`@lexical/{utils,text,plain-text,history}`、`clsx`。**没有 React Context**（闭包内 `createContext` = 0）；只有 2 个模块级常量表（`TRAILING_PUNCTUATION`、`PASSIVE_KEYS`），无跨包单例状态。
- 运行时闭包内 **无循环依赖**（Tarjan 扫描 = 0；全包类型图有 3 个类型环，见 `static-analysis.json`）。

### 3.2 A1 薄适配：不要复制 `service.ts`

`InputBar.tsx:39` 只从 `../service.ts`（648 行，含 `ConversationController` 类）导入 `isImageMediaType`。`service.ts` 本身是**公开模块**（`ConversationController`/`IConversation`/\`UnsupportedImageMediaTypeError` 由 `/client` 入口导出，`src/client/index.ts:38-39`），但 `isImageMediaType` 未公开导出。B1-A 应做**薄适配**（把 3 行媒体类型判断放进 Fork 内或适配器），而不是复制 648 行服务实现：

- **A（原样闭包）** = 30 / 4,961；
- **A（seam 适配后）** = 29 / 4,313（去掉 `service.ts`，保留其余）。

### 3.3 与"整包复制"的对比

| 口径 | 文件 | 行数 | 说明 |
| :--- | ---: | ---: | :--- |
| 整包 client 源码 | 86 TS/TSX + 10 CSS | 17,721 + 2,089 = **19,810** | 含 Chat 渲染/注册表/Hero/Header/Queue/locales |
| `apply.ts` 运行时闭包 | 71 | 15,547 | 整个 Conversation 插件的装配闭包（不含 CSS） |
| **(A) 纯 InputBar 运行时闭包** | **26 + 4** | **4,961** | 本任务的最小 Composer 闭包 |
| 自包含输入权威变体（A + 输入壳） | 33 + 4 | 5,974 + 756 = **6,730** | 再加上 `F1-shell` 8 个文件/1,813（hub 331、facade 883、machine 228、draft 127、stores 74、prompt 88、submission-analytics 38、blocks 44）；与 A 并集为 33/5,974 |
| locales.ts | 1 | 3,191 | **不必复制**：原生插件运行时已注册 `conversation` locale 命名空间，链 entry 声明 `locale: 'conversation'` 即可复用（R2） |

### 3.4 逐文件分类（R1/R2/F1/F2/A1/X1/B1/U1）

完整逐文件清单见证据 `closure-manifest.json`。目录级汇总（86 TS/TSX + 10 CSS）：

| 分类 | 文件 | 行数 | 判定 |
| :--- | ---: | ---: | :--- |
| **F1** 必须纳入 Fork 的直接源码（原生未公开） | 25 | 3,557 | InputBar + editor + 输入壳闭包内文件 + 小帮助 |
| **F1-asset** CSS Modules | 4 | 756 | 随源带来，构建期需 CSS Modules 转换 |
| **F1-shell** 仅自包含输入权威变体需要 | 8 | 1,813 | hub/facade/machine/draft/stores/prompt/submission-analytics/blocks |
| **F1-dock** 原生 input.dock 贡献（可延后 B2） | 2 | 534 | TodoPanel 119+123CSS、QueueDock 415+248CSS（不含共享 locales） |
| **A1** 薄适配（`service.ts` 的 `isImageMediaType`） | 1 | 648 | 建议 seam 提取，不整体复制 |
| **R2** 公开类型/服务/命名空间可复用 | 16 | 5,810 | `contract/*` 公开类型（`/client` 入口导出）、`service.ts` 公开服务类、`locales.ts` 命名空间 |
| **X1** 不属于 Composer Fork | 40 | 6,692 | Conversation 装配/注册表/Chat/Hero/Header/Session/Queue 等 |
| **R1** 可直接 import 的公开组件 | **0** | 0 | 原生 Composer 及其子槽控件**全部未公开导出**（见 §5.3） |
| **F2** 跨包间接依赖 | 见 §4 | — | 子槽渲染器（permission/attachments/commands/input-trigger/model/plan/pills/goal/dock） |
| **B1** 阻塞 | 2 项 | — | 许可证义务落地（PRE-01：PERMITTED WITH OBLIGATIONS，非许可阻塞；LIC-01～09 随 B1-A 落地）；子槽所有权/第三方贡献方案（PRE-04） |
| **U1** 证据不足 | 1 项 | — | 自包含输入权威与原生 `ConversationController` 单例的共存方式（未做运行实验，属 B1-A 设计风险） |

> 注：`X1 + F1 + F1-shell + F1-dock + A1 + F1-asset + R2 = 96` 个条目（86 TS/TSX + 10 CSS），分类互斥。

## 4. 两类数字：(A) 纯 InputBar 闭包 vs (B) 保留原生可见能力的最小完整闭包

> 口径说明：(A) 是"派生 Composer 只替换 bar 本体"的直接源码成本；(B) 是"在 Fusion Lead 中保留原生 Composer 全部**可见**能力"所需的闭包 = (A) + 必需子槽渲染器/控件 + 适配层。**不含**下拉面板内部数据的宿主侧成本（模型目录/权限目录仍由原生 Host 服务提供）。

### 4.1 (A) 纯 InputBar 运行时闭包

**30 个文件 / 4,961 行**（26 TS/TSX / 4,205 + 4 CSS / 756），见 §3.1。seam 适配后 29 / 4,313。

### 4.2 (B) 子槽渲染器与控件（逐项 file/LOC/CSS）

| 子槽 / 控件 | 归属包 | TS 文件 | TS 行 | CSS 文件 | CSS 行 | 合计 | 处置 | 可推迟 |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| permission 选择器 | ui-permission-presets | 3 | 571 | 1 | 102 | **673** | 复制控件 + 重建 inject | 否（原生语义必须保持） |
| 附件 rail / 拖拽 / 上传态 | ui-attachment | 9 | 942 | 5 | 584 | **1,526** | 复制控件 + 重建 inject | 否 |
| plan 模式控制 | ui-plan | 1 | 70 | 1 | 82 | **152** | 复制控件 + 重建 inject | 否（Plan mode 控件非 Global Plan） |
| command popup 视图 | ui-commands | 1（`PopupSelectView.tsx` 214） | 214 | 1 | 143 | **357** | 视图必须复制；`PopupSelectController/CommandDirectory` 公开可复用 | 否 |
| @// 触发菜单视图 | ui-input-trigger | 1（`MenuView.tsx` 222） | 222 | 1 | 285 | **507** | 视图必须复制；`InputTriggerService/Controller` 公开可复用 | 否 |
| 原生 input.dock：TodoPanel | ui-conversation | 2（含共享 locales 3,191） | 119（有效） | 1 | 123 | **242** | 复制 + 新 key 注册 | 可延后 B2（Global Plan） |
| 原生 input.dock：QueueDock | ui-conversation | 2（含共享 locales） | 415（有效） | 1 | 248 | **663** | 复制 + 新 key 注册 | 否（队列可见性） |
| model 选择器（若不复用 Fusion 自有选择器） | ui-model-selection | 2 | 681 | 1 | 390 | **1,071** | 视觉必须复制/改 key；`ModelDirectory` 公开可复用；B1-C 计划由 Fusion 自有选择器替代 | 否（B1-C 替代） |
| composer.dock 统计 pill 子集 | ui-chat | 5 | 644 | 2 | 212 | **856** | 仅 pill 子集相关（非 95 files/15,813 全包）；可复制视图 | **是（B2 Statistics）** |
| goal bar | ui-goal | 1 | 205 | 1 | 132 | **337** | **R1 公开组件**，可直接 import；需 A1 适配 `GoalBarActions` | 可选 |
| feedback dialog overlay | ui-message-feedback | 7 | 1,086 | 2 | 154 | **1,240** | 非 Composer 必需（消息反馈） | 可选 |

> CSS 行数为该控件渲染器闭包内全部 CSS Modules 行数；TS 行数为该包内运行时闭包行数（不重复计入共享 `locales.ts` 的有效行）。

### 4.3 (B) 合计

| 组合 | 组成 | 行数 |
| :--- | :--- | ---: |
| **B-core（视图最小复制）** | A 4,961 + permission 673 + attachments 1,526 + plan 152 + commands 视图 357 + input-trigger 视图 507 + TodoPanel 242 + QueueDock 663 | **9,081** |
| B-core + model（不复用 Fusion 选择器） | + 1,071 | **10,152** |
| B-core + 输入壳（无法取得原生 injected face 时） | + 1,813 | **10,894**（含 model = **11,965**） |
| B-full（整控件复制，非视图最小化） | commands 1,849、input-trigger 1,736 替代 357/507（+2,721） | **11,802**（含 model = 12,873；含输入壳 = 14,686） |
| B-full + B2 统计 pill | + 856 | 12,658 / 13,729 / 15,542 |
| B-full + goal bar（R1） | + 337 | +337 至对应组合 |

适配层（未计入上表，必须单列）：`apply.ts:479-581` 的 `ComposerBarInjected` 装配约 **103 行**逻辑需要重写；每个被复制控件在其包内还有一段注册 `inject`（permission/attachments/model/plan/commands/input-trigger 各约 10–40 行），也必须重建。**这些装配不能从原生 Slot 取得**（§2.2）。

### 4.4 仅复用公开 standard props 可避免 fork 的部分（(b) 口径）

链 entry 在 `session` scope 注册时，slot 框架会注入 standard kit：`useConversation`、`useInput`、`inputActions`（`ui-slots/src/index.ts:245-262, 395-402`；`contract/slots.ts:395-411`），session-scope 还可获得 `useSession/useSessionStatus/useAccess/useProjection`（ui-session 声明合并）与 `useWorkspaces`。其中 **`InputActions`/`InputState` 是公开合同**（`contract/input.ts:258-326`）：可 `insertText/insertQuote/setDraft/persistDraft/addAttachments/removeAttachment/pruneAttachments/submit`，可读 `draft/attachmentIds/draftRev/phase/claim/occurrences/queue`。

可避免 Fork 的部分：

- 编辑器之外的一切"提交面"：发送/队列/附件 id 管理/草稿持久化可用公开 props 完成；
- 状态展示（running/pendingInteraction/permission 只读）可用公开 hooks；
- **无法**用公开 props 获得：Lexical 编辑器的 chip 文档模型（命令/引用 chip）、键位/IME 仲裁、拖拽/粘贴→`@path` 引用转换、command popup / @ 菜单 popup 的视图、原生 `ComposerBarInjected` face。

因此 (b) 的价值是：**可以完全不复制 (A) 的 4,961 行**，但只能自研一个"纯文本 + 发送 + 附件 id"的 Composer（P4），必然丢失编辑器 chip/命令/IME/附件拖拽等原生行为，**不满足 ADR-0036 的行为等价方向**（ADR 方案 D 已拒绝"从零重写"）。故 (b) 只作为降级回退，不作为 B1-A 主路径；其新增代码量本轮 **NOT MEASURED**（属 B1-A 设计工作）。

## 5. 子槽所有权对"复用 vs 复制"的回答

### 5.1 结论

- **是，必须复制后改 slot key（或重实现）**。派生 Composer 无法通过 `renderSlot` 渲染原生 `conversation.input.*` / `conversation.composer.dock` / `conversation.input.dock`：授权按声明 entry 绑定，且同名子槽已被原生 bar 声明（`already declared`）。复制后必须：
  1. 用 Fusion 自有新 slot key 声明子槽（否则重复声明报错）；
  2. 重建该控件的 `inject` face（来自原包注册，非公开）；
  3. 若控件自身还渲染子槽（典型：`ModelSelect` 渲染 `model.label` / `model.options`），必须级联改成新 key —— 这会切断 `ui-agent-team` 等第三方对 `conversation.input.model.options` 的追加（PRE-04 需给出兼容方案或维护者裁决）。
- 第三方贡献（model.options、overlay 等）在派生 Composer 内**默认丢失**，这是"选择性 Fork"的结构性代价，不能靠"链 entry 接管"自动继承。

### 5.2 可减少闭包的公开 API（非组件）

| 公开 API | 包 / 入口 | 作用 |
| :--- | :--- | :--- |
| `ModelDirectory` / `ModelDirectoryResolver` | ui-model-selection/client | 原生模型目录数据源（B1-C 单一目录要求），避免复制数据层 |
| `PopupSelectController`、`filterOptions`、`CommandDirectory`、`CommandUiRuntime` | ui-commands/client | 命令目录与 popup 选择逻辑；只需复制 214 行视图 |
| `InputTriggerService` / `InputTriggerController` | ui-input-trigger/client | 触发器状态/仲裁；只需复制 222 行视图 |
| `GoalBar` / `GoalDock`（**组件**） | ui-goal/client | 唯一可直接 import 的 composer 邻接公开组件（纯展示，无子槽） |
| `ComposerAttachment`/`DraftFileUploads` 等类型 | ui-conversation/client | 附件视图的数据类型 |

### 5.3 直接可 import 的公开组件（R1）

- `GoalBar` / `GoalDock`（ui-goal/client，公开组件导出；无 `renderSlot`，需要 `GoalBarActions` 适配 → A1）。
- 其余必需控件（permission / attachments / commands popup / @// menu / model / plan）**没有公开组件导出**；公开的只是 service/controller/type。`FeedbackUi` 是接口而非组件。
- 结论：**"整合原生公开组件"对 Composer 主体不成立**——原生只公开了服务/类型/命名空间；Composer 组件面只能 Fork 或 P4 复刻。

## 6. 构建可行性

### 6.1 公开入口类型可达性 —— **VERIFIED PASS**

实验（`.work/m8-b1-preflight/pre02/run-20261204T1130/compile`）：外部 TS 程序（strict、NodeNext、`exactOptionalPropertyTypes`）导入：
```ts
import type { ComposerChainProps, ComposerBarProps, ComposerBarInjected, InputActions, InputState,
  ComposerBarOwnerProps, ConversationContentProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { Config } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { ModelDirectory } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { SlotMap } from '@deepseek-ai/dsh-client-ui-slots'
```
`tsc --noEmit` **exit 0**，无诊断。→ 类型层可安全依赖 rc.5 公开合同（R2）；B1-A 的链 entry 与 Fusion Composer 的 props 类型可建立在公开入口上。

### 6.2 公开运行时组件 —— **VERIFIED NEGATIVE**

- `src/client/index.ts:23-119` 的 22 组导出中 **没有** `InputBar`、`DraftEditor`、`ContextMeter`、`ModelSelect`、`PermissionSelect`、`PlanChip`、`PopupSelectView`、`MenuView` 等组件；只有 `apply`、`Config`、`inject`、`UiConversation`、`ConversationController`、注册表/assembler 与服务类型。
- 浏览器产物 `lib/client.js` 是 **loader closure factory**（`window.__ModuleLoader__.load({id, factory})`），不是可 import 的模块。打包实验：把 `@deepseek-ai/dsh-client-ui-conversation/client` 强制 inline 时，rolldown 报
  `[MISSING_EXPORT] "Config" is not exported by .../lib/client.js`（`evidence/.../bundle-probe/bundle-probe-error.log`）；把它放到 `neverBundle` 时输出正常保留 `require("@deepseek-ai/dsh-client-ui-conversation/client")`（314 B）。
- 运行时模块表（tag rc.5 `packages/client/web/src/platform.ts`）：`PLATFORM_MODULES` 共 **11** 个 specifier（react、react/jsx-runtime、react-dom、react-dom/client、cordis、zod、@tanstack/react-virtual、dsh-client-store、dsh-client-ui-slots、dsh-client-ui-primitives、dsh-client-ui-dockkit）；`PRELOADED_CLIENT_EXTERNALS` 为空；rc.5 各 client-ui 包无 `dsh.client.external` 声明（安装树扫描）。Fusion 当前 `packages/bundle/tsdown.config.ts` 的 `CLIENT_EXTERNALS` 只有 8 个（react 系列 4 + cordis + store + primitives + slots）。→ **外部插件 bundle 能 require 的原生模块只有模块表项；其余必须内联源码。**

### 6.3 `./src/*` 导出：可解析但**不可直接消费** —— **VERIFIED NEGATIVE（当前安装树）**

- `exports["./src/*"] = "./src/*"`  + `files` 含 `src`，所以 **路径可解析**（真实 TS/TSX 源码随 npm 包发布）。
- 用同一 TS 配置直接 import `@deepseek-ai/.../src/client/skeleton/InputBar.tsx`：`tsc` **exit 2，176 行诊断**：
  - `TS2307` ×44：`lexical` ×28、`clsx` ×8、`@lexical/utils` ×5、`@lexical/text|plain-text|history` 各 1 —— **这些是上游 devDependencies，生产安装树不安装**；
  - `TS4112/TS2339/TS7006/…` 级联（Lexical 基类缺失）；
  - `TS2717` ×3：同一声明合并出现两个模块身份（`src` 程序与 `lib/types` 程序同时入图）。
- 即使补齐依赖，消费方还需要：`jsx: react-jsx`、`allowImportingTsExtensions`、DOM lib、CSS Modules 声明、`rewriteRelativeImportExtensions` 等与上游一致的编译面。
- **含义**：`./src/*` 是"合法的源码来源"（PRE-01 许可结论约束其复制/派生），**不是**"可直接在插件里 import 的上游入口"。B1-A 必须把派生源码 **vendor 进本仓库**（受审计、纳入 coverage 域），并补齐构建期依赖（lexical/@lexical/*、clsx）与样式管线。

### 6.4 CSS Modules、资源与 React/Context 单例

| 项 | 事实 | 对 B1-A 的含义 |
| :--- | :--- | :--- |
| CSS Modules | 原生构建用 lightningcss 编译 `*.module.css`（`cssModules: { pattern: '[hash]_[local]' }`），注入 `<style data-plugin-css=...>` 并导出 class map；`x.css?inline` 导出文本 | Fusion tsdown 现无 CSS 管线（`packages/bundle/tsdown.config.ts` 只有 JS 打包）。必须新增等价插件或手工内联；**NOT IMPLEMENTED / NOT VERIFIED** |
| 资源 | 本包无 `src/client/assets/`、无图片/字体；图标来自 ui-primitives；locale JSON 为 6 行 stub（8 个文件共 47 行）；真实文案在 `locales.ts`（3,191 行，可 R2 复用命名空间） | 资源迁移成本≈0；locale 文案不必复制 |
| React 单例 | `react/react-dom/jsx-runtime` 是模块表外部项（`PLATFORM_MODULES`），Fusion 已 external | Fork 不产生第二份 React；组件可被原生树渲染 |
| Context 身份 | Composer 闭包内 `createContext` = **0**；状态经 props/服务传入 | Fork 不会分裂 React Context；但**`ComposerBarInjected` face 与输入壳实例仍是原生内部对象**，是真正的 identity seam |
| Editor 单例 | Lexical 编辑器实例由 `InputHub`/facade 持有；`DraftEditor` 只做绑定 | Fork 编辑器必须同时 Fork 输入壳（1,813 行）或设计新的公开 seam；**U1/未验证** |
| Packed install | `@deepseek-ai/dsh-client-ui-conversation@0.2.2-rc.5` 已是 bundle 的 optional peerDependency，且为 packages/client devDependency | 运行时无新增 peer；新增 lexical/clsx 只需构建期 devDependency（被内联进浏览器 bundle，与原生构建方式一致） |

### 6.5 构建可行性判定

| 维度 | 判定 |
| :--- | :--- |
| 公开类型入口可依赖 | **VERIFIED** |
| 公开组件入口可复用 | **VERIFIED NEGATIVE** |
| 原生浏览器产物可当模块 import | **VERIFIED NEGATIVE** |
| `./src/*` 可直接消费 | **VERIFIED NEGATIVE**（需 vendor + 构建期依赖 + CSS 管线） |
| Fork 源码可编译（含 CSS/资源） | **NOT VERIFIED**（本轮未实现 CSS 管线，也未把源码放入仓库构建；属 B1-A 工程） |
| Fork bundle 不复制第二份 React/Cordis | **设计上可行**（模块表 external）；**未运行验证** |

## 7. 对 B1-A 的直接结论

### 7.1 必须 Fork（F1/F1-asset）

| 集合 | 文件 | 行数 |
| :--- | ---: | ---: |
| Composer 本体 + 编辑器 + 输入壳闭包（A，含 service A1 seam） | 25 + 1(A1) + 4 CSS | 3,557 + 648(A1 可 seam 化) + 756 |
| 若自包含输入权威 | +8 | +1,813 |
| 必需子槽控件（视图最小复制，B-core） | 见 §4.2 | 约 4,120（不含 A） |
| 原生 dock（Todo/Queue） | 2 | 534（不含共享 locales） |

**B1-A 最小可审计 Fork 规模（推荐口径）**：A（seam 化 29 / 4,313）+ B-core 子控件（4,120）+ 适配层（约 103 行 + 各控件 inject 重建）≈ **9,000 量级行数**；若无法取得原生 `ComposerBarInjected`，再加输入壳 1,813。**这不是"复制 InputBar 604 行"**——真正的成本在编辑器与子槽控件。

### 7.2 可整合原生（R2/R1/A1）

- 公开类型/合同（ComposerChainProps/ComposerBarProps/InputActions/InputState/SlotMap/ConversationContentProps 等）；
- 公开服务/上下文：`ctx.conversation`（IConversation）、`ctx.uiConversation`（UiConversation）、`ctx.uiSession` 标准 hooks、`ctx.locale` 命名空间、`ctx.slots`；
- 公开数据/逻辑：`ModelDirectory`、`PopupSelectController`/`CommandDirectory`、`InputTriggerService/Controller`；
- 公开组件：`GoalBar/GoalDock`（唯一可直接 import 的 composer 邻接组件）；
- locale：复用原生 `conversation` 命名空间（省 3,191 行）。

### 7.3 不可复用（结构性）

- 原生 `conversation.composer.bar` single slot 及其 9 个已声明子槽——chain entry 不能渲染、不能重复声明（§2.2）；
- 原生 `ComposerBarInjected` face（`apply.ts:479-581`）与 `InputHub`/`ConversationController` 内部实例；
- 原生浏览器产物 `lib/client.js`（loader factory，非模块）；
- 第三方对原生子槽的贡献（在派生 Composer 内默认不可见）。

### 7.4 阻塞项（B1）

| 阻塞 | 归属 | 对 B1-A 的影响 |
| :--- | :--- | :--- |
| 源码许可与派生/再分发资格 | **PRE-01** | 未确认前不得复制任何源码（ADR-0036 §2.3/§6.1） |
| 子槽所有权与第三方兼容/维护者裁决 | **PRE-04** | 决定 B-core 是"复制改 key"还是另有公开 seam；决定 model.options 等第三方贡献是否可保留 |
| 原生行为等价性 | PRE-05 | Fork 的验收前提 |
| 配置权威/双写者 | PRE-06 | B1-C 验收前提 |

**对 B1-A 的阻塞结论**：PRE-02 **不新增**独立阻塞；但它证明 B1-A 的规模至少是"编辑器+子槽控件"级别的派生（约 9,000 行量级），且**其合法性取决于 PRE-01、其子槽方案取决于 PRE-04**。在两者出结论前，B1-A 不得复制源码、不得宣称可行。

## 8. 限制与未验证

1. **静态分析为主**：闭包由源码 import 图计算，未做运行时观测；未验证链 entry 实际接管后的渲染行为（PRE-03）。
2. **子槽结论来自源码与类型规则**（已引用行号），最终以 PRE-04 的真实 Host/Chromium 实验为准；本轮未运行浏览器。
3. **未实现 Fork 构建**：CSS Modules 管线、lexical 依赖、tsdown 外部化配置未落地，故端到端构建 = NOT VERIFIED。
4. **控件闭包行数为该包运行时闭包上界**（含共享模块）；`model.options` 级联、`feedback` overlay、voice activity 等是否必需由 B1-A/B2 设计决定。
5. **输入壳与原生单例的共存方式（U1）**：无法从源码证明一个并行 `InputHub` 能与原生 `ConversationController` 安全共存；若采用"自包含输入权威"，必须先在 B1-A 做隔离 PoC。
6. 本轮未做任何真实 Provider 请求、未启动 Host/Chrome（PRE-02 为静态审计任务）；无 CleanupOutcome 需要记录。
7. 许可证问题一律引用 PRE-01（[许可证矩阵](./m8-b1-preflight-license-matrix.md)：B1PE-02 = **PERMITTED WITH OBLIGATIONS**，MIT 义务清单 LIC-01～09），本文不独立判定许可合法性。

## 9. 证据与复现

| 文件 | 内容 |
| :--- | :--- |
| `evidence/m8-b1-preflight/pre02/pre02-20261204T1130/closure-manifest.json` | 逐文件分类（86 TS/TSX + 10 CSS）、闭包计数、源码身份哈希 |
| `.../static-analysis.json`、`static-analysis-v2.json` | 原始 import 图（含 type-only 区分）、可达性、类型环 |
| `.../subslot-registrations.json` | rc.5 安装树所有 composer 子槽注册者（含行号） |
| `.../public-exports.json` | 各包 exports/公开符号/是否公开组件 |
| `.../subslot-renderer-closures.json`、`child-slots-full.json`、`child-renderer-closures-2.json` | 子槽渲染器闭包 file/LOC/CSS |
| `.../stats.json`、`css-lines.json` | 闭包与 CSS 汇总 |
| `.../compile-experiment/` | 公开类型实验（exit 0）；`./src/*` 实验（exit 2，176 行日志）与 tsconfig/源码 |
| `.../bundle-probe/` | 外部化实验：external 输出与 inline 失败日志 |
| `.../commands.log` | 全部命令与退出码 |
| `.../scripts/` | 可复现分析脚本（只读） |

复现：在仓库根执行 `node evidence/m8-b1-preflight/pre02/pre02-20261204T1130/scripts/analyze2.mjs` 等（脚本内含路径常量；只读安装树）。


## 10. 补充调查更新（2026-12-04 AUTH round）— Fork 边界与维护成本重估

> 权威：[m8-b1-preflight-authority-investigation.md](./m8-b1-preflight-authority-investigation.md) §5.2、§6。本节不改变本文 §1～§9 的历史审计数字，只补充“按解决路线”的闭包取舍。

| 路线 | Fork 内容 | 估算规模 | 运行时实例 | 构建影响 | 维护成本 |
| --- | --- | ---: | ---: | --- | --- |
| R1（自包含派生 Composer，当前设想） | A 4,313（seam 版）+ F1-shell 1,813 + B-core ≈4,120 + adapters | **≈10.2k–10.9k 行** | 2（原生隐藏 + Fusion） | CSS Modules + lexical 系 devDeps + 内联 | 高 |
| R1+R2（rc.5 可行回退） | 同 R1 + `conversation.blocks` 生命周期 + paste/drop 负向 Oracle | 同 R1（+200–300 行适配/测试） | 2（隐藏壳用户不可输入） | 同 R1 | 高 |
| R3（仅公开 InputActions 的降级视图） | 自绘 editor + 同步层 | ≈5k–6k 行 | 2（互相同步） | 中 | 高（语义不等价，不推荐） |
| **R4+R5（上游首选）** | Fusion View/布局/控件 + 适配；editor/输入机/附件/持久化全部复用 | **≈1.5k–2.5k 行** | **1** | 小（无 lexical 内联、无 CSS Modules 管线变更） | 低 |

**结论**：PRE-02 的 B-core ≈9,081 行估算仍成立且偏保守（未计 self-contained input shell）。真正能把闭包降到 2k 行以内的是上游 R4+R5，而不是在 rc.5 内继续裁剪。R4/R5 的许可证影响不变（仍然是 MIT + 上游新公开 API 的兼容性审查）；若上游版本变化，Fork 规模与清单需按本文 §1～§9 的同一方法重算。

## 11. MSF round 补充（2026-12-04）— Model Selector 最小完整闭包

> 权威：[m8-b1-preflight-model-selector-fork.md](./m8-b1-preflight-model-selector-fork.md) §4/§13。本节只记录与本文闭包方法一致的增量数字，不改变 §1～§10 的历史审计。

| 闭包 | 文件 | 源行数 | 复用/适配 |
| --- | ---: | ---: | --- |
| **Closure A（推荐）** | `ModelSelect.tsx`、`ModelSelect.module.css`、`provider-order.ts` | **1,071** | 公开复用：ModelDirectory/Resolver、per-Session store、`model` locale NS、UI primitives、React/react-dom 平台单例；`clsx` 用 14 行 shim 或内联依赖；注册/注入适配层约 150–300 行 |
| Closure B（不依赖原生 locale/registration） | Closure A + `locales.ts`(228) + 自身 registration/index(196) | ≈1,495 | 不必要（原生插件仍安装） |
| Closure C（普通 Session 完整原生菜单含第三方子槽） | — | — | **NOT ACHIEVABLE**（子槽声明/渲染权不可委托，不是文件数问题） |
| Closure D（兼容所有第三方扩展） | — | — | **NOT ACHIEVABLE**（需替换原生 contribution registry/上游 per-session seat） |

**与 Composer 闭包的差异**：Composer R1+R2 ≈10.2–10.9k 行（30+ 文件、Lexical/Editor/CSS Modules 管线）；Model Selector Closure A = 3 文件/1,071 行 + 适配/Fusion 分支（约 0.4–0.6k），不需要 Lexical/第二 React/Composer runtime。公开复用比例显著更高，但代价是普通 Session 全局 NATIVE-DERIVED 与 `.label`/`.options` 子槽回归（§7）。

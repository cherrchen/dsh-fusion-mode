# M8 原生 UI 能力矩阵与视觉基线（Native UI Capability Matrix）

本文件是 M8-B（Native UI Conformance）的能力权威。能力基线**只**取自实际安装的 DSH `0.2.2-rc.5`，不取自上游 `main`。

- 安装树实测：`node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*`
- rc.5 发布的包**同时包含** `lib/types/`（.d.ts）、`lib/*.js`（构建产物）与 `src/`（原始 TypeScript 源码），因此本文件的结论可以在精确源码上复核。
- 原始清单：`evidence/m8-a/native-ui/inventory.json`、`slots.json`、`factories.json`

## 1. 证据等级与真实能力状态

沿用仓库既有 E0～E3 分层，并对每个能力区分以下状态：

| 状态 | 含义 |
| --- | --- |
| 源码存在 | 在 rc.5 安装树的 `src/` 中确实实现 |
| 公开导出 | 出现在包 `exports` 指向的入口 `.d.ts` 中 |
| 类型可调用 | 类型签名允许调用 |
| 运行时装配 | 真实插件组合中确实 mounted |
| 可直接复用 | 有合法 Slot / Factory / Renderer / Props / 公开组件入口可直接使用，无需视觉或结构复刻 |
| 产品合同可满足 | 能支撑 Fusion 的业务合同 |

**这些状态不等价。** 本轮对关键接缝逐项标注实际达到的状态。最容易混淆的是三条：**源码存在**（有实现）、**公开导出**（在包入口声明）、**可直接复用**（有合法扩展点）。源码存在不等于公开导出，公开导出不等于可直接复用。

### 1.1 关键组件与接缝的真实维度

| 能力 | 源码存在 | 公开导出 | 可直接复用 | 合法入口 / 说明 |
| --- | --- | --- | --- | --- |
| 原生 `TodoPanel` | 是 | **否** | **否**（无内容替换接口） | `conversation.input.dock` 的 `id: 'todo'` 条目；P3 按源码复刻 |
| `ActivityPill` / `UsagePill` | 是 | 否（组件） | 部分：`conversation.composer.dock` 可新增条目；同 id 可整体 shadow，不能按 Session 回退到原生项 | B3 用独立条目，不覆盖原生组件 |
| `ModelSelect` | 是 | **否** | 否 | 角色子面板 P3 按源码复刻 |
| `ModelDirectory` / `ModelDirectoryResolver` | 是 | **是** | 是 | 与 `/model` 弹窗共用同一目录 |
| `conversation.input.model.options` | 是 | 是（slot 类型） | 是（list 追加；上游 Agent Team 已在用） | P2 |
| `conversation.approval.card` | 是 | 是（SlotFactory） | 是（"caller owns authorization and persistence"） | P1/P2 |
| `conversation.approval.detail` | 是 | 是（slot） | 是 | 审批详情子槽 |
| `conversation.chat.turnTail` | 是 | 是（list） | 是 | 类型安全的加法式入口 |
| `conversation.chat.node` | 是 | 是（keyed） | 是 | B3 通过公开 `ChatNodeDataMap` 扩展 `ChatNodeKind`，用于独立 Handoff 节点 |
| `conversation.chat.user.before` | 是 | 是（chain） | 仅行前装饰 | 不携带持久消息 ID，也不能折叠原生气泡 |
| 原生 Subagent 面板 | 是 | **否** | 否 | 右栏 tab 机制可复用（P2），面板内部视觉 P3 |
| File Change Summary 卡片 | **否** | 否 | 否 | rc.5 无对应物 → `Unavoidable Upstream Limitation` |
| `ContextMeter` / 每 Turn 用量 | 是 | — | 否（硬编码） | 不扩展 |

## 2. rc.5 原生 UI 规模

- 安装树中共 **64 个** `@deepseek-ai/dsh-client-ui-*` 包（0.2.2-rc.5；连同 `dsh-client-*` 基础包共 73 个），其中 **55 个** 是 web profile roster 中的 `ui-*` 行。
- 全部 client-ui 包声明合并出 **116 个 SlotMap 键**。
- 另有若干 `SlotFactoryMap` 可复用定义（`conversation.content`、`conversation.approval.card` 等）。

### 2.1 与 Fusion 直接相关的 Slot

| Slot | kind | scope | 声明包 | 用途 |
| --- | --- | --- | --- | --- |
| `conversation.input.model` | **single** | session | `dsh-client-ui-conversation` | Composer 模型选择器座位（原生 ModelSelect 填充） |
| `conversation.input.model.options` | **list** | session | `dsh-client-ui-model-selection` | 原生模型菜单**根面板**追加项（在 Model / Effort 行之后） |
| `conversation.input.model.label` | single（inline） | session | `dsh-client-ui-model-selection` | 非交互模型标签徽章 |
| `conversation.input.permission` | single | session | `dsh-client-ui-conversation` | 原生权限选择器 |
| `conversation.input.right` | **list** | session | `dsh-client-ui-conversation` | 工具行右侧扩展（B1 历史 Fusion 控件位置；R3 控制 fallback 不使用） |
| `conversation.input.left` | list | session | `dsh-client-ui-conversation` | 工具行左侧扩展 |
| `conversation.input.activity` | single | session | `dsh-client-ui-conversation` | 模型选择器之后的紧凑动作区 |
| `conversation.input.dock` | list | session | `dsh-client-ui-conversation` | Composer 上方停靠区；**原生 TodoPanel 就是这里的 `id: 'todo'` 条目**（`skeleton/TodoPanel.tsx`，读 `todos` 投影） |
| `conversation.composer.dock` | list | session | `dsh-client-ui-conversation` | Composer 下方停靠区；原生 `ActivityPill`/`UsagePill` 为 `id: 'activity'|'usage'` 条目，**可按 id 替换或新增单个 pill** |
| `conversation.input.plan` | single | session | `dsh-client-ui-conversation` | **Plan Mode** 控制（不是 Todo 面板） |
| `conversation.approval.detail` | single | session | `dsh-client-ui-approval` | 审批关联工具详情 |
| `conversation.chat.node` | keyed | session | `dsh-client-ui-chat` | 原生 Chat Node（按 key 分派） |
| `conversation.chat.turnTail` | list | session | `dsh-client-ui-chat` | 每个 Turn 尾部（Action Card 使用） |
| `sidebar.right.pane.tab` | keyed | session | `dsh-client-ui-sidebar-right` | 右栏标签页 |
| `plugins.bundle.config` | keyed | root | `dsh-client-ui-plugin-manager` | 原生插件设置页 |

### 2.2 关键 SlotFactory

| Factory | scope | children | 语义 |
| --- | --- | --- | --- |
| `conversation.content` | session-maybe | 含 `conversation.session` / `conversation.composer` / `conversation.input.dock` 等 | 可复用的会话内容宿主 |
| `conversation.approval.card` | session | `conversation.approval.detail` | **"Shared decision card; the caller owns authorization and persistence."** |

## 3. Slot 语义（实测，非推断）

### 3.1 优先级与遮蔽

`SlotCore.register()` 与 `SlotCore.entriesOfSlot()`（`dsh-client-ui-slots/src/index.ts`）的实际语义：

- 每个 entry 有 `priority`，默认 0，**升序**排列，**最低者渲染**。
- 同一 cell（single 槽整体就是一个 cell）上注册**相同 priority** 的第二个 entry 会**抛错**，错误信息提示用不同 priority 遮蔽。
- 因此：想在 `single` 槽上接管原生 entry，**必须使用负数 priority**（例如 `-1`）。
- 被遮蔽的 entry **仍留在 ledger 上**；我们的 entry 被 dispose 后，原生 entry（priority 0）自动恢复渲染。
- `scope: 'session'` 的槽不提供「仅某些 Session 生效」的注册级谓词；条件渲染只能在组件内部按 `sessionId` 判断。

**结论**：`single` 槽的全局遮蔽在技术上合法且可回滚，但它对**所有 Session** 生效，包括 Standard / PTC / Minimal。除非为它们复刻原生选择器，否则会污染普通模式。

**遮蔽的额外陷阱（重要）**：子槽声明是**排他的**，且只有声明它的 entry 才能渲染它。原生模型席位声明了 `conversation.input.model.label` 与 `conversation.input.model.options` 两个子槽；一旦用另一 entry 遮蔽 `conversation.input.model`，这两个子槽随之失去渲染权——包括上游 Agent Team 已经挂在上面的模型菜单开关。在原生 entry 仍挂载时也不能重新声明同名子槽。这使 SP-01-B 从"可行但产品不可接受"变为**同时破坏其他插件的既有扩展**，因此被明确否决。

### 3.2 树内已有的接管先例

| 先例 | 位置 | 语义 |
| --- | --- | --- |
| liveshare 以 `priority: -10` 遮蔽 `conversation.input.model` | `viewer-model.tsx:199-213`、`viewer-seat.tsx:25` | 证明上游自己也在用 single 槽接管 |
| Fusion 以 `priority: -1` 遮蔽 `conversation.hero.agentPreset` | `packages/client/src/index.ts:246-263` | 现有 Fusion 用法 |
| Subagent 只读 composer | `conversation.composer` chain entry `priority: -10` | 原生 Sidekick 工作台模式 |

### 3.3 原生模型菜单的实际结构

`dsh-client-ui-model-selection/src/client/ModelSelect.tsx`（669 行，`ModelSelect`）：

- 触发按钮（`css.trigger`）+ 两层菜单：`pane = 'root' | 'model' | 'effort'`。
- **根面板**依次渲染：`Model` 行（钻入 model pane）、`Effort` 行（钻入 effort pane，仅当模型声明了 reasoning）、然后

  ```tsx
  renderSlot('conversation.input.model.options', {
    locked: locked || busy,
    dismiss: () => { close(); triggerRef.current?.focus() },
    reportFailure: (message) => { setToast(...) },
  })
  ```

- `model` pane：Provider 分组目录 + 搜索（条目 > 4 时出现），选择走 `select(ModelSelection)`。
- `effort` pane：该模型声明的 reasoning effort 列表。
- 目录数据来自 `ModelDirectory`（`dsh-client-ui-model-selection` **公开导出** `ModelDirectory` 与 `ModelDirectoryResolver`），与 `/model` 弹窗共用同一个 per-session store。
- **`ModelSelect` 组件本身未从包入口导出**（`client/index.d.ts` 只导出 `ModelDirectory`、`ModelDirectoryResolver` 与类型）。
- **触发按钮与弹层内容位于同一个未导出组件内**：弹层经 `createPortal(<MenuSurface>…)` 渲染，二者没有 Slot / Factory 级分离，因此不存在「只替换弹层、保留原生触发入口」的合法接缝（SP-01-B 判定，见 §4.1 与 [SP-01 隔离 PoC 报告](./m8-sp01-native-model-selector-poc.md)）。

### 3.4 既有先例：`conversation.input.model.options` 已被第三方插件使用

`dsh-client-ui-agent-team/src/client/mount.ts:57` 注册了：

```ts
scope.slots.inject('conversation.input.model.options', () => scope.slots.register({
  name: 'conversation.input.model.options',
  id: 'agent-team',
  locale: NS,
  inject: (sessionId) => ({ selectTeamMode: ..., requestDisableConfirmation: ... }),
}, TeamModeToggle))
```

这证明：**往原生模型菜单根面板追加 Fusion 选项是上游自己就在使用的合法扩展方式**，且 `inject` 能拿到 `sessionId`，可以在组件内按 Session 判断是否渲染。

## 4. SPIKE 结果

### 4.1 SP-01 — Native Model Selector Replacement（历史调查；M8-B1 路线已由 ADR-0036 取代）

> **MSF round 再评估（2026-12-04）**：按 Session 只替换原生 Model Selector 在 rc.5 不可行（single slot 无 session predicate；无 entry 委托；子槽不可转移）。可行路线为全局派生 + Session 分派（普通 Session = NATIVE-DERIVED，`.label`/`.options` 三方贡献回归），详见 [m8-b1-preflight-model-selector-fork.md](./m8-b1-preflight-model-selector-fork.md)。

> **状态说明**：本节保留 SP-01 的真实能力证据、PoC 结果与负面发现。M8-B1 的现行目标是 **Mapping A — Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）；Composer Selective Native Fork（ADR-0036）的实施路线已被取代。下文「候选生产方案」与菜单布局是历史候选，不是当前批准架构；Composer Chain Capability = VERIFIED，Mapping A 目标架构 = ACCEPTED，B1-A/B/C/D/E = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS。

**Hypothesis**：Fusion 可以在不新增独立「模型」按钮、不改原生权限选择器的前提下，通过 `conversation.input.model.options` 把 Lead / Sidekick 的独立模型配置接入原生模型选择器入口。

**Native Capability（实测）**：

| 能力 | 状态 |
| --- | --- |
| `conversation.input.model.options` 存在且为 `list` / `session` | 源码存在 + 公开类型 + 运行时装配（agent-team 已在用） |
| 选项条目获得 `{ locked, dismiss, reportFailure }` | 类型可调用（`slots.d.ts` 的 owner 声明） |
| `dismiss()` 关闭原生菜单并把焦点还给触发按钮 | 源码存在（`ModelSelect.tsx` 内联实现） |
| 可复用原生模型目录 | `ModelDirectory` 公开导出 |
| 可复用原生 `ModelSelect` 组件 | **否**（未从包入口导出） |
| 触发按钮与弹层可分割替换 | **否**（同一未导出组件；无 popup 槽 / Factory / 公开组件接缝） |
| `conversation.input.model` 可按 Session 条件接管 | **否**（single 槽注册无 Session 谓词；全局遮蔽会污染 Standard/PTC） |
| 插件 dispose 后原生恢复 | 是（ledger 保留原生 entry） |

**方案评估**：

| 方案 | 可行性 | 结论 |
| --- | --- | --- |
| SP-01-A 扩展原生 Model Selector 菜单 | **可行** | 根面板追加 Fusion 条目；条目内用 `dismiss()` 关闭原生菜单后打开 Fusion 自有面板；目录复用 `ModelDirectory`；选择经 Host 路由命令生效 |
| SP-01-B 合法 single Slot 内替换选择器内容 | **rc.5 无法合法实现（需上游扩展）** | 触发按钮与弹层在同一未导出组件内；单槽遮蔽会丢失 `.label` / `.options` 子槽并破坏其他插件扩展；需要[报告 §7](./m8-sp01-native-model-selector-poc.md#7-sp-01-d上游精确位置与最小扩展合同) 的上游弹层扩展合同 |
| SP-01-C 同一入口最小视觉复刻 | 与 A 组合使用 | 角色子面板（Lead / Sidekick → Provider / 搜索 / 模型 / Effort）按原生菜单视觉复刻 |
| SP-01-D 保留额外 Fusion「模型」按钮 | **不接受** | 维护者已明确拒绝 |

**历史候选生产方案（SP-01-A + SP-01-C；Final Menu Architecture 已由 MD-02 的 Composer Selective Native Fork 取代）**。

```
Native Model Selector (原生入口，唯一)
├── Model        → 原生 model pane（当前 Session = Lead 的模型）
├── Effort       → 原生 effort pane
├── [Fusion] Lead model…      ← conversation.input.model.options 追加
├── [Fusion] Sidekick model…  ← conversation.input.model.options 追加
└── [Fusion] Reset session configuration
```

- 两个 Fusion 条目**只在 Fusion Session 渲染**（用 `inject` 的 `sessionId` 判断），普通 Session 的根菜单保持不变。
- 点击 `dismiss()` 后打开 Fusion 自有面板，面板内按原生两层结构复刻 Provider 分组、搜索、模型、Effort。
- 目录来自 `ModelDirectory`（唯一模型目录），不复制第二份。
- 选择通过既有 Host 路由命令生效（Session Route Snapshot、per-session override、Reset 复制部署默认）。
- 删除现有独立「模型」文字按钮（`conversation.input.right` 中的 Fusion 控件）。
- 原生 `conversation.input.permission` 完全不动。
- Pause/Resume → Global Stop → Native Send 的位置保持不变。

**单入口 Oracle（M8-B1 必须证明）**：

1. Fusion Session 的 Composer 只有**一个**模型入口（原生选择器触发按钮）；
2. 页面中不存在 Fusion 自有的「模型」文字按钮；
3. 原生权限选择器仍显示真实权限配置，且语义未变；
4. Standard / PTC / Minimal Session 的根菜单没有 Fusion 条目、行为与 rc.5 原生一致；
5. 卸载插件后原生选择器完全恢复；
6. 选择任一角色模型后**不产生** Provider 请求，只在下一个合法请求生效；
7. 不存在第二套模型权威（部署默认仍在 `plugins.bundle.config`）。

**SP-01 判定（四个维度必须分开，不得合并为单一 PASS）**

| 维度 | 判定 | 依据 |
| --- | --- | --- |
| **Native Capability** | **VERIFIED** | `conversation.input.model.options` 是真实、公开、且上游 Agent Team 自用的 list/session 扩展接缝；条目获得 `{ locked, dismiss, reportFailure }`；`dismiss()` 关闭原生菜单并回焦触发按钮；`ModelDirectory` 公开可复用；single 槽的负 priority 遮蔽与 dispose 恢复语义在 `SlotCore` 源码中确认；真实 Chromium 中已观察到该接缝被第三方条目占用（`native/nui-03a-model-menu-root.png`、`fusion/fusion-04-native-model-menu.png`） |
| **Fusion Integration PoC** | **VERIFIED（隔离 PoC）** | 真实 DSH `0.2.2-rc.5` Web Host + 真实 Chromium + 隔离 `DSH_HOME`/Profile + 脚本化 Provider：Fusion 条目注册进原生菜单、普通 Session 零渲染、Lead/Sidekick 独立路由生效、原生标签随 Fusion 路由更新、键盘/关闭/焦点与权限选择器语义不变、其他插件扩展未破坏、live unload 与 reload 后原生菜单完全恢复、零真实 Provider 请求；**75/75** 检查通过、CleanupOutcome `VERIFIED_CLEAN`、Fusion 参考 Artifact `9535513c…` 逐字节一致。这是**隔离 PoC** 的 VERIFIED，不是 M8-B1 正式产品实现；证据见 [SP-01 隔离 PoC 报告](./m8-sp01-native-model-selector-poc.md) §2.3/§9 |
| **Configuration Authority** | **NOT SINGLE AUTHORITY（负面发现）** | 原生 `Model` 行与 Fusion Lead 行是**两个写者**：二者最终都写原生 `agent.model.select`，但持久权威不同（原生 `model/selection` + 原生全局默认模型 vs Fusion `route_overrides` + 投影快照）。PoC 实测「原生实时模型已变、Fusion 路由快照未跟随」，Fusion 路由动作可在 Host 重启 / Session 恢复时重新覆盖。映射方式 A/B/C/D 与原生 `agentDefaultModel` 全局写入冲突必须由维护者裁决（[SP-01 报告](./m8-sp01-native-model-selector-poc.md) §6.3）；D（保持双写者）违反 UI-C04，不得作为产品结论 |
| **Final Menu Architecture** | **SUPERSEDED BY MD-02，后由 ADR-0037 Mapping A 取代**（历史状态：PENDING MAINTAINER APPROVAL） | 维护者先以 MD-02 调整为 **Fusion Composer — Selective Native Fork**（ADR-0036），随后于 2026-12-04 最终选择 **Mapping A — Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)）。原生 Composer 与 Model Selector 均保留；Lead 配置回归原生 Session Selection；Fusion 仅追加 Sidekick options 行。历史候选与负面发现保留；B1-A/B/C/D/E = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS |

**SP-01-B（整体替换二级面板）判定**：**rc.5 无法合法实现，需要上游扩展。** 触发按钮与弹层内容位于同一个未导出的 `ModelSelect` 组件内（弹层经 `createPortal` 渲染），没有 popup 级 Slot / Factory / Renderer / 公开组件接缝；若以单槽遮蔽替换，会令 `.label` / `.options` 子槽失去渲染权并破坏其他插件（如 Agent Team）的既有扩展。要合法替换弹层或按 Session 条件接管，需要上游新增弹层内容扩展契约（[SP-01 报告](./m8-sp01-native-model-selector-poc.md) §7 的最小扩展合同）；本仓库不修改上游，因此 SP-01-B 不进入候选实现。

**已执行的补证（FC-06，2026-12-03）**：隔离 PoC 已真实执行并产出可复核证据（见上表与 [SP-01 隔离 PoC 报告](./m8-sp01-native-model-selector-poc.md)）。它补足了此前「Fusion Integration PoC = PARTIALLY VERIFIED」的缺口，但**不改变**四维度分开判定的口径，也不实施 M8-B1 正式产品代码。后续 ADR-0037 已将 M8-B1 路线确定为 Mapping A，Composer Fork 实施路线被取代；SP-01 的 Configuration Authority 负面发现与 PoC 历史保留，具体配置权威隔离与原生 `agentDefaultModel` 写入处置列入 B1-PRE 第 8 项，未验证前不得宣称冲突已解决。

**不得**把四个维度合并成单一 VERIFIED：Fusion Integration PoC 的 VERIFIED 仅指隔离 PoC，不代表最终菜单架构获批；Configuration Authority 是负面发现，不是通过项。

### 4.2 SP-02 — Approval & Recovery 原生呈现

**实测能力**：

- `conversation.approval.card` 是 **SlotFactory**：`scope: 'session'`、`props: ApprovalCardInput`、`locale: 'approval'`、children `conversation.approval.detail`。
- 其文档注释明确写着 **"the caller owns authorization and persistence"** —— 这正是 Fusion 需要的语义：卡片只负责呈现与交互，授权与持久化仍由 Fusion Host 决定。
- 因此 **P1/P2 可复用**：Fusion 的 held approval 可以用原生卡片工厂渲染，同时保持 Fusion 自己的可信决议、observation token、一次授权、无重放。

**约束**：不得伪造 `PendingApproval` 或原生 Session 身份；若原生卡片与不适用机制耦合（例如自动提供 Always Allow），应复刻视觉外壳（P3）而不复用错误语义。

**SP-02 判定：VERIFIED（能力层面）** —— 接缝存在且语义正确；完整产品实现留 M8-B2。

### 4.3 SP-03 — Plan 与 Statistics 原生集成

**实测能力（更正）**：

- rc.5 **有**原生 `TodoPanel`：它**不是**独立包，而是 `dsh-client-ui-conversation` 内部的 `conversation.input.dock`（list）条目，`id: 'todo'`，读取 `todos` 投影（`skeleton/TodoPanel.tsx:65/106/112`，`apply.ts:603`）。
- `dsh-client-ui-plan` 是 **Plan Mode（计划评审）**，注册 `conversation.input.plan`、`conversation.plan-review.actions`、`conversation.chat.turnTail` 与右栏标签；它与 `TodoPanel` 不是同一事物，且**自身不声明任何新 Slot**。
- 因此 Global Plan 有两条合法路径：**(a)** 在 `conversation.input.dock` 注册 Fusion 自己的条目（与原生 `todo` 条目并列），视觉按 `TodoPanel` 精确复刻（P3，依据真实原生源码）；**(b)** 复用原生 `todo` 条目的 slot id 替换其内容——**不可行**，因为 `id` 是 cell 键，同 priority 重复注册会抛错，且原生条目不暴露内容替换接口。推荐 (a)。
- Statistics：**没有** `StatsPills` 之类的独立 Slot，但原生 `ActivityPill` / `UsagePill` 是 `conversation.composer.dock` 的 list 条目（`id: 'activity'` / `'usage'`），源码注释明确写着"replace or add a single pill by id"。因此 Fusion **可以**用同一 id 替换单个 pill，或新增自己的 pill。
- `ContextMeter`（`contextPressure`）与每 Turn 用量是硬编码的，不可 slot 扩展。
- **维度标注（2026-12-03）**：`TodoPanel` = 源码存在 + 运行时装配，**未公开导出、无内容替换接口 → 不可直接复用**；`ActivityPill` / `UsagePill` = 源码存在 + 运行时装配，**组件未导出**，按 id 的 `conversation.composer.dock` 条目是 P2 扩展点；`ContextMeter` = 存在但硬编码，不可扩展。P3 的复刻依据是"存在但不可直接复用"，**不是**"上游没有组件"。
- 结论：Fusion 统计应通过 `conversation.composer.dock` 的 pill 机制呈现聚合入口，**不得**把原生单 Session 统计语义改成跨 Session 汇总；必须区分「Lead 单 Session / Fusion 整体 / 分角色 / 全部历史 Sidekick / 不可相加指标 / Unknown」。

**SP-03 判定：VERIFIED** —— 原生 TodoPanel 与原生 pill 机制均存在且可直接依据源码复刻/扩展，P3 理由成立且比先前判断更乐观。

### 4.4 SP-04 — Sidekick Workbench 与内部委派消息

**实测能力**：

- `dsh-client-ui-subagent` 注册 `sidebar.chat`、`sidebar.chat.conversation`、`conversation.session`、`conversation.composer`、`conversation.session.header.actions`、`conversation.session.header.lineage`、`sidebar.right.pane.tab`。
- `dsh-client-ui-sidebar-right` 提供 `sidebar.right.pane.tab`（keyed）——Fusion 当前正是用它实现右栏工作台。
- 内部委派消息：`conversation.chat.node`（keyed）与 `conversation.chat.user.before`（chain）可用于按可信身份替换渲染，但**必须**基于真实 Fusion event identity，不得依赖普通字符串前缀猜测。

**SP-04 判定：VERIFIED WITH LIMITATIONS** —— 面板与 Chat Renderer 均有合法接缝；「内部委派默认折叠」需要在 `conversation.chat.node` 上以可信身份分派，具体身份来源须在 M8-B3 用真实事件证明。

> **R2 当前裁决（2026-12-06）**：以上折叠身份要求保留为历史调查，**已被 DEC-B3-04 取代为 ACCEPTED AS NATIVE PRESENTATION**。默认折叠 = NOT PROVIDED；不重开上游，不使用启发式，R1-ID/R1-RENDER 的 PARTIAL 证据不升级为 PASS。

### 4.5 SP-05 — Handoff 与运行控制原生样式

**实测能力**：

- `dsh-client-ui-action-cards` **不声明任何 Slot/Factory**：它是 `ctx.actionCards` 注册服务（按 action 注册 `Body`，重复注册抛错）+ 两个 slot 条目（`conversation.chat.turnTail`、`tool.call.toolview` 的 `propose_action`）。且它只被可选 profile 组合，**不在 web 主 roster**。
- **rc.5 不存在 "File Change Summary" 卡片**：全部 64 个 client-ui 包中 `FileChange|ChangeSummary|filesChanged` 零匹配。因此"参考原生 File Change Summary"这一要求在上游没有对应物——Handoff 卡片只能按原生通用 Action Card / `turnTail` 的视觉惯例复刻，并在差异矩阵中标注为 `Unavoidable Upstream Limitation`。
- `conversation.chat.node` 的 key 是**封闭的** `ChatNodeKind` 联合；新增节点类型需要 `ChatNodeDataMap` 声明合并 + renderer，否则只能类型逃逸。Fusion 当前正是以 `as never` 注册（`handoffs.tsx:174-178`），属于 M8 必须消除的脆弱点。类型安全的加法式入口是 `conversation.chat.turnTail`（list）。
- 运行控制（Pause / Resume / Stop）位置保持 `[Pause / Resume] [Global Stop] [Native Send]`，使用原生图标替代 Unicode 文字符号。**此布局为 DEC-B1-01 历史要求，已由 DEC-B3-05/10 取代；R3 当前控制目标见 §11。**

**SP-05 判定：VERIFIED WITH LIMITATIONS（能力层面）** —— 接缝与视觉参考都存在；具体图标与交互复刻留 M8-B3。旧控制布局不是当前验收要求。

### 4.6 B1-C / B1-D 生产实现（2026-12-05 历史；控制布局的 R3 替代见 §11）

**B1-C 原生 Model Selector 组合 = IMPLEMENTED / VERIFIED WITH LIMITATIONS。**

- 生产代码 `packages/client/src/model-options.tsx` 通过公开 `conversation.input.model.options`（list/session；owner `{locked,dismiss,reportFailure}`）注册 Sidekick Model / Sidekick Effort / Sidekick Reset 三行；仅可信 Fusion Lead 渲染；普通 Session 零 Fusion 行。
- 二级菜单：行点击调用 native `dismiss()`（native 同步恢复 trigger focus），由持久 overlay host 使用公开 `Menu` primitive（portal + `anchorRef` 指向 native trigger、`side="top"`）呈现；模型/Effort 数据来自 native Host catalog Remote，Provider 分组/名称/Effort/失败状态均为原生目录的只读呈现，未复制第二套注册表。
- 原生 `conversation.input.model` / `.label` 未接管；旧独立 `FusionModelMenu` 已移除；Host 继续拥有 provider/model/effort 校验与 durable Sidekick authority。
- 真实证据：packed Host + Chromium run `2026-12-05T07-50-11-301Z` 中三行渲染、二级菜单选择模型/Effort、Reset 生效且 Lead 不变；Agent Team 原生 switch 行保持。
- 限制：Client 无 CSS 管线（inline style + primitive CSS），行样式为 P2/P3 组合；深色/英文视觉待维护者复核。

**B1-D 原生协作控制 = IMPLEMENTED / VERIFIED WITH LIMITATIONS。**

- 生产代码 `controls.tsx` 使用 native `Button` + `IconPauseOutlineRegular` / `IconPlayOutlineRegular` / `IconStopFillRegular` + `Tooltip`，保留 trusted `/fusion` 命令、readiness/legalActions 门禁与 `data-fusion-action` 证据锚点；旧 Unicode 字形移除。
- 原生 Composer / SubmitMachine / Draft / Attachment / 键盘未改；Fusion 无第二套输入 runtime；Sidekick 无独立用户输入。
- 位置实测（rc.5 公开接缝）：`[Pause/Resume][Global Stop] [native Model seat] [native Stop/Send]` —— Global Stop 在 Native Send 左侧但**不严格相邻**；该限制来自 `conversation.input.right` 与原生 Send 之间的原生 Model/Effort entry，未用 DOM/CSS/Composer Fork 规避。
- 真实证据：trusted CDP click Pause→Resume→Pause、Global Stop domain 隔离；M6 Pause→Resume 43/43。
- 未导出 `IconButton`：使用公开 `Button size="sm"` 组合，属 P1（组件）+ P3（最终视觉微调）。

## 5. UI-C 能力矩阵（B1/B2 历史状态；R3 当前合同与 pending 项见 §11）

| ID | 要求 | 当前 Fusion 实现 | 原生参考 | 包 / 版本 | 导出状态 | 合法入口 | 复用优先级 | 证据 | 可行性 | 真实限制 | M8-B 动作 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UI-C01 | 原生组件、Slot、主题与视觉基准 | `dsh-client-ui-primitives` 部分使用 | `dsh-client-ui-primitives` / `-theme` | 0.2.2-rc.5 | 公开 | 直接 import | P1 | E0 | VERIFIED | 主题 token 可用但布局仍为 Fusion 自有 | 建立原生基准截图与差异矩阵 |
| UI-C02 | Approval 与 Recovery | Fusion 自有卡片 | `conversation.approval.card` Factory | 0.2.2-rc.5 | Factory 公开 | SlotFactory | P1→P2 | E0 | VERIFIED | 原生卡片不承担授权 | M8-B2 用原生工厂渲染 held approval |
| UI-C03 | Global Plan 与 Statistics | `fusion-global-plan` 原生风格只读折叠条 + R3 目标单一 Fusion 胶囊（Lead 原生 pills 保留） | **原生 `TodoPanel`**（`conversation.input.dock` 的 `id:'todo'` 条目）+ 原生 `ActivityPill`/`UsagePill`（`composer.dock` 的 `id:'activity'/'usage'`） | 0.2.2-rc.5 | TodoPanel 存在但未导出、不可直接复用；pill 组件未导出，按 id 条目可扩展（P2） | `conversation.input.dock` / `conversation.composer.dock` | P3（视觉）+ P2（pill 按 id） | E3（真实 packed Host + Chromium；119 entries / 27 surfaces / 78 measurement rows） | **B2 = COMPLETED WITH DEFERRED REMEDIATION；R3 = FALLBACK_C APPROVED / IMPLEMENTATION IN PROGRESS**：Global Plan = PASS WITH APPROVED EVIDENCE BOUNDARY；Statistics 当前目标 = 单 Fusion 胶囊 + Overview/Lead/Sidekick 互斥页面 | TodoPanel 未导出且无替换接口；ContextMeter 硬编码；Primary A 无合法 scoped native fallback | **M8B2-D-F01 = CLOSED（2026-12-07）**；DEC-B3-11 FALLBACK_C 经维护者最终视觉签收；见 §11/§12 |
| UI-C04 | Native Composer Conformance（Mapping A） | 原生 Composer + 原生 Model Selector + Sidekick options 行；R3 目标合法 dock 中唯一明确 Fusion Global Stop | 原生 Composer/ModelSelect/ModelDirectory + `conversation.input.model.options`；控制 fallback 用 `conversation.input.dock` | 0.2.2-rc.5 | 原生组件完整保留；options slot 与 ModelDirectory 公开；ModelSelect 未导出但无需替换 | 直接使用原生入口 + options slot / input.dock | P1 + P2 | E3（真实 packed Host + Chromium） | **B1-C = COMPLETED；B1-D = COMPLETED WITH DEFERRED REMEDIATION；R3 = FALLBACK_EXPLICIT_FUSION_STOP APPROVED / IMPLEMENTATION IN PROGRESS**：原生 Composer/Selector 保留；Sidekick 行经 options slot；旧独立菜单移除；历史 packed run `2026-12-05T07-50-11-301Z` 70/0；M6 pause 43/43、M7 simple 23/23 | GD-B 原生全局默认副作用按 ADR-0037 接受；**M8B1-D-F01 旧严格相邻义务 = SUPERSEDED BY DEC-B3-05**（185 px / 176.4375 px 与 R2-A/B/C 保留）；删除常规 Pause/Resume 控件，内部机制保留；Fusion Global Stop 不冒充 Native Cancel；sentinel 不 shipped；**维护者最终视觉签收 = ACCEPTED（2026-12-07）** | DEC-B3-10 替代路径经真实 Chromium 证据签收；Finding = CLOSED；见 §11/§12 |
| UI-C05 | Sidekick Workbench | 右栏 pane（已接受 A2 布局）；R3 接受原生 root width transient | `dsh-client-ui-subagent` + `sidebar.right.pane.tab` | 0.2.2-rc.5 | 右栏 tab slot 公开；原生 Subagent 面板组件未导出 | keyed slot | P1/P2 | E0 | VERIFIED | 原生面板未导出为可复用组件，面板内部视觉 P3；R1-ID/R1-RENDER 仅 PARTIAL | R2：内部委派 ACCEPTED AS NATIVE PRESENTATION / folding NOT PROVIDED / 无启发式；原生活动；DEC-B3-12 resize parity ACCEPTED，无第二宽度权威；R3/FR-Closeout 同候选生命周期与视觉 = ACCEPTED（2026-12-07） |
| UI-C06 | 七类 Handoff | 自有卡片（有自定义痕迹），且以 `as never` 注册 `conversation.chat.node` | `conversation.chat.node`（keyed，封闭 union）/ `conversation.chat.turnTail`（list） | 0.2.2-rc.5 | chat slot 公开；**rc.5 无 File Change Summary 卡片** | keyed / list slot | P3 | E0 | VERIFIED (P3) | **rc.5 无 File Change Summary 卡片 → Unavoidable Upstream Limitation** | M8-B3 改用类型安全入口并复刻通用卡片视觉 |
| UI-C07 | 主题、布局、国际化、视觉验收 | 部分；DEC-B3-12 resize parity 已接受 | 原生 locale + theme | 0.2.2-rc.5 | 公开 | locale 命名空间 | P1 | E0 | VERIFIED | 需真实截图验收；resize 接受不免除其他义务 | 维护者最终视觉签收 = ACCEPTED（2026-12-07）；G8 = NOT RUN、G8-03 = NOT PASSED |

## 6. 视觉基线（A-03）状态

**状态：DELIVERED（PASS WITH RECORDED GAPS）。** 权威文档：[M8 原生视觉基线与视觉差异矩阵](./m8-native-ui-visual-baseline.md)。

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 真实 DSH Web Host | 是（`--profile web`，隔离 `DSH_HOME`） | `evidence/m8-a/native-ui/native/` |
| 真实 Chrome | 是（158.0.8127.91，CDP，隔离 Profile） | 同上 |
| 脚本化 Provider（无付费请求） | 是 | 同上 |
| 原生参考截图 | **24 张编目**（16 `native` + 8 `native-en`；zh-CN light/dark + en-US） | `manifest.json` |
| Fusion 对照截图 | **19 张编目**（6 `fusion` + 13 `fusion-m7`；packed Artifact `9535513c…`，含 13 张 M7 packed E3 场景，71/71 checks） | 同上 |
| 视觉差异矩阵 | **D-01～D-11** | 视觉基线文档 §4 |
| 资源清理 | 全部 `VERIFIED_CLEAN` | 运行日志 |

**截图口径（2026-12-03 证据身份治理）**：`manifest.json` 编目 **43** 条、`missing: []`；磁盘原始 PNG 共 **51** 张 = 43 条编目 + **8 张未编目探索帧**（`native/discovery-01-shell`、`native/nui-06-todo`、`native/walk-01..04`、`fusion/fwalk-01`、`fusion/fwalk-02`）。43 是编目数，51 是磁盘文件数，两者都不是"45"；45 只出现在历史证据索引的混合口径相加中（见[证据索引 §8](./m8-evidence-index.md)）。

**A-03 的核心结论（用真实截图冻结）**：

1. Fusion 会话内 **原生模型菜单只有** `模型 / 推理等级 / 启用智能体团队协作`（`fusion-04`），Fusion 的角色菜单在**自有入口**（`fusion-05`）——所需能力已实现，位置错误。
2. 工具行**同时存在** `模型`（`data-fusion-action="model"`）与原生模型选择器（`fusion-02`、`fusion-06`）。
3. 权限选择器显示的 `Fusion Probe` 是**原生权限预设**（`fusion-03`），不是模式或模型选择器。
4. Fusion 状态条与原生统计 pill **重复呈现**同一事实（`fusion-06`、`fusion-m7/05`）。
5. Held Approval 展示原始 JSON 参数（`fusion-m7/05`），原生卡片是单行摘要 + 两个按钮（`native/nui-04`）。
6. 原生 `TodoPanel` 折叠条与计数结构已捕获（`native/nui-06-todo-panel`），可作为 Global Plan 的复刻依据。

未捕获：Fusion 暂停/Recovery、Sidekick 历史、插件设置页、原生 Team Board（NUI-08）、原生 Plugin Settings（NUI-10）——已逐条列明，未以任何方式伪造。

## 7. 原生语义纠正（M7→M8 历史冻结；控制布局的当前替代见 §11）

维护者对 M7 交付后的纠正，作为 M8-B 的历史硬约束；第 3、4 项的旧控制布局已于 2026-12-07 被 DEC-B3-10 取代，当前要求见 §11：

1. 截图中 `Fusion Probe` 是**原生权限选择器**显示的当前测试权限配置——它不是 Fusion Mode 选择器，也不是 Fusion 模型选择器；**不得改变其语义**。
2. 独立「模型」文字按钮是 Fusion 自有入口，**M8-B 必须删除**；其右侧的原生图标才是 DSH 原生模型选择器。
3. 历史布局要求为 `[Pause / Resume] [Global Stop] [Native Send]`；**该严格相邻义务已由 DEC-B3-05 取代，R3 当前控制目标由 DEC-B3-10 规定**：合法 dock 中唯一明确 Fusion Global Stop、删除常规 Pause/Resume 控件、内部机制保留、sentinel 不 shipped，不冒充 Native Cancel。替代路径实际域级效果与 R3 同候选视觉验证仍 NOT YET VERIFIED。
4. Pause 与 Resume 共享同一位置，可用性完全由 Host 权威状态决定。
5. 唯一模型入口是强制产品合同（G8-03 必要条件）。
6. 部署默认、UI 偏好与 About 仍在 `plugins.bundle.config`，**不得**重新放入模型菜单。

## 8. 结论

| 项 | 判定 |
| --- | --- |
| A-02 精确能力矩阵 | **PASS**（116 个 Slot、FactoryMap、导出面、优先级语义、model 接缝全部在安装树上核实） |
| A-03 原生视觉基线 | **PASS WITH RECORDED GAPS**（43 条编目截图 + 8 张探索帧 + D-01～D-11 差异矩阵；5 项场景未捕获，已列明） |
| A-04 SP-01 | **Native Capability = VERIFIED；Fusion Integration PoC = VERIFIED（隔离 PoC，75/75、`VERIFIED_CLEAN`、零真实 Provider 请求）；Configuration Authority = NOT SINGLE AUTHORITY（负面发现保留）；Final Menu Architecture = SUPERSEDED BY MD-02**（Composer Selective Native Fork；目标 APPROVED，可行性 PENDING B1-PRE，实现 NOT STARTED）；四维度不合并，权威报告见 [SP-01 隔离 PoC](./m8-sp01-native-model-selector-poc.md) 与 [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) |
| A-04 SP-01-B | **rc.5 无法合法实现**（触发按钮与弹层在同一未导出组件；单槽遮蔽破坏 `.label` / `.options` 子槽与其他插件扩展）；需上游弹层扩展合同（SP-01 报告 §7） |
| A-04 SP-02～05 | **VERIFIED WITH LIMITATIONS**（能力核实完成，产品实现留 M8-B） |

M8-A Foundation Closure（FC-01～09 + FC-Final）已完成最终独立验证并获维护者最终签收：**MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；External Validation = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**。FC-06 的 SP-01 隔离 PoC 是本表四维度的历史证据来源；MD-02 已将 Final Menu Architecture 路线调整为 **Composer Selective Native Fork**（[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)）。汇总见[Foundation Closure 报告](./m8-a-foundation-closure-report.md)与[最终独立验证报告](./m8-a-final-independent-validation-report.md)。

### 8.1 本轮对能力判断的更正

初版判断"rc.5 无原生 Todo 组件、无 Stats 扩展点"经更深核实后**被推翻**：

- 原生 `TodoPanel` 存在于 `dsh-client-ui-conversation`（`conversation.input.dock` 的 `id: 'todo'` 条目），但**未导出、无内容替换接口 → 不可直接复用**；
- 原生统计 pill 是 `conversation.composer.dock` 的 `id` 条目，组件未导出，但源码注释明确支持按 id 替换/新增单个 pill（P2 扩展点）。

这两项更正使 UI-C03 从"上游无对应组件，只能复刻"变为"**有真实原生参考可依**"；P2/P3 的理由是"存在但不可直接复用"，不是"上游没有组件"。同时新增两项约束：单槽遮蔽会丢失子槽声明；`conversation.chat.node` 的 key 是封闭 union。

槽清单完整性已交叉验证：从 `src` 独立提取的 116 个键与 rc.5 随包发布的 `dsh-cordis-client-runner/src/client/slot-catalog.ts` **键、kind、scope 全部一致（0 diffs）**。

（2026-12-03 证据身份治理补记：本文件历史计数与截图口径保留不覆盖；43/45/51 的对账与 M8-A 证据身份维度见[证据索引 §8](./m8-evidence-index.md)。）

## 9. M8-B2 implementation evidence update（2026-12-06 历史；R3 当前状态见 §11）

M8-B2 Approval / Recovery / Plan / Statistics 已在真实 packed Host + Chromium 中完成实施验证并获维护者阶段性签收（B2-A/B = PASS；B2-C = PASS WITH APPROVED EVIDENCE BOUNDARY；B2-D = COMPLETED WITH DEFERRED REMEDIATION；B2-E = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS）；canonical evidence = [m8-b2-verification-report](./m8-b2-verification-report.md)。本矩阵中的能力维度仍有效：`conversation.approval.card` 是公开 Factory 接缝；`TodoPanel` 源码存在但不可直接复用，Fusion 只做 P3 视觉复刻；统计使用 `conversation.composer.dock` pill 机制而不是覆盖 native pills。长期保留的事实：ordered PTC 单 lane 会序列化审批暴露，不能用单 Sidekick/单 lane 证明两审批卡同时堆叠（DEC-B2-05）；Fusion projection 只在合法边界发布，未跨边界的瞬时 blocked 不显示不是缺陷，而持续到合法边界的 blocked 已由 E2 Oracle 证明可见（DEC-B2-04）。Statistics Information Layout 仍为 **DEFERRED / NOT FULLY CONFORMANT**，由 [M8B2-D-F01](./m8b2-d-f01-statistics-information-architecture.md) 在 M8-B3 强制整改。

## 10. R2 能力与裁决更新（2026-12-06 历史；当前替代见 §11）

[ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) 与 [B3 active plan §R2](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r2-治理裁决与验收总账2026-12-06) 是 DEC-B3-04～09 的当前权威：

- UI-C05：内部委派 **ACCEPTED AS NATIVE PRESENTATION**；默认折叠 **NOT PROVIDED**；R1-ID/R1-RENDER PARTIAL 历史保留；无启发式、无上游重开。协作活动采用原生 collaboration activity 惯例，不另建重复活动区。
- UI-C04：旧 Global Stop / Native Send 严格相邻义务 **SUPERSEDED BY DEC-B3-05**；移除 Fusion 自定义 Pause/Resume/Global Stop UI，使用原生 primary action；内部 Pause/Resume 保留。**原生 Global Stop / 替代整改 NOT YET VERIFIED / OPEN**。
- Lead Stop = Global Stop；Stop 永久撤回执行代际，保留 UserTask/Batch/Sidekick 逻辑身份、Lead、Plan 与历史；显式新输入后由 Lead 选择 Continue A（同 UserTask A ID、新代际；旧 Batch 不自动复活）或 New B，Host 唯一权威且无关键词/时间/inbox 机械选择。独立排队发生不得静默删除/重排；无法无损保留时提供最小决策包。
- ADR-0038 仅部分取代 ADR-0027 的身份终止与永久域 Latch 语义；generation withdrawal、Stop 优先、真实收敛、unknown effect、幂等与恢复不重放继续有效。

## 11. R3 当前能力与裁决更新（2026-12-07）

[ADR-0038](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) DEC-B3-10～12 与 [B3 active plan §R3](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md#m8-b3-r3-实施总账2026-12-07) 是当前权威。§4～§10 的 R1/R2/B1/B2 记录保留为历史；下列合同取代其当前整改方向，不代表这些历史测量或失败已被抹除。

- **UI-C04 / DEC-B3-10**：Native Stop Primary 的有限源码门禁未通过；采用 **FALLBACK_EXPLICIT_FUSION_STOP**。保留原生 Composer，删除常规 Pause/Resume 用户控件，在合法 `conversation.input.dock` Fusion Status 区域保留唯一、明确标识的 Fusion Global Stop；不要求与 Native Send 严格相邻，不冒充 Native Cancel，**Native Activity Sentinel = NOT SHIPPED**。唯一 Host `/fusion stop` authority 与 DEC-B3-07～09 安全合同保持。内部 Pause/Resume 命令与 durable 状态不因 UI 删除而删除。R3 同候选 Runtime/视觉验证与维护者签收 = PENDING。
- **UI-C03 / DEC-B3-11**：Primary A 所需的按 Session 原生 Activity/Usage 替换及普通 Session fallback 在 rc.5 无合法公开装配，采用 **FALLBACK_C**，不实现方案 B。Lead 保留原生 ActivityPill / UsagePill / ContextMeter，仅增加 `Fusion - N个Sidekick` / `Fusion - N Sidekicks` 单胶囊；Dialog 使用 Overview（默认）/ Lead / Sidekick 互斥页面，Overview 仅显示两角色的轮、步、实际模型与 Token；所选 Sidekick 保持单 Session P3 Footer。旧统计聚合与完整性合同保持；M8B2-D-F01 保持 OPEN，维护者签收 PENDING。
- **UI-C05 / DEC-B3-12**：接受原生右栏 root width 的 transient 行为；Files/Fusion 同类测量一致时不建立独立 Layout Manager、DOM resize persistence、私有 Native Layout Store 或第二套宽度权威。A2、Files/Preview 共存、历史浏览与资源隔离义务保持；R3 同候选复验 PENDING。Native Subagent resize 的阻塞不是 Fusion 缺陷，也不宣称其已验收。

**当前总状态（2026-12-07 最终）：DEC-B3-10～12 = APPROVED / IMPLEMENTED；M8-B3 / M8-B = COMPLETED；Final M8-B UI Acceptance = ACCEPTED；M8B1-D-F01 / M8B2-D-F01 = CLOSED；M8-C Readiness = READY；G8 = NOT RUN、G8-03 = NOT PASSED。**

## 12. FR-Closeout 最终 UI 复验（2026-12-07，当前权威）

[closeout ledger](./m8-b3-fr-closeout-ledger.md) COE-01～32 与 [closeout report](./m8-b3-fr-closeout-report.md) §D 是本轮 UI 收口的当前权威；§1～§11 的历史测量与失败保留，但其“当前状态”描述以本节为准。

| 面 | 合同 | 实现 | 原生参考 | 证据 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Hero 模式选择器 | 必须与 shipped rc.5 原生 AgentPresetSeat 的结构/交互/视觉层级一致；保留原生 Menu、agentPresets Remote 与 blank-Session 选择语义 | 精确视觉映射：16px 模式图标 + 13/20/500 标签 + 14px chevron；28px 高、0 8px、radius-sm、透明底、hover/`[aria-expanded]` 原生 token、标签省略号；菜单名称 13/20 + 描述 12/16；anchor min-width 54 | `packages/client/ui-agent-preset/src/client/AgentPresetSeat.tsx` + `AgentPresetSeat.module.css` | visual `B-00` / `B-00b` / `B-00c`；unit `m8-b3-fr-hero-seat` | **ACCEPTED**（native visual mapping，维护者最终视觉签收 2026-12-07） |
| Sidekick 交接报告块 | 只点名 handoff 状态，禁止“交给 Lead 审核/由 Lead 独立决定”语义；保留 durable identity/kind/phase | 单条原生 `DisclosureRow`（24px，图标 14 + 标题 13/24 + 圆点 + 状态 13/20；摘要折叠保留）；标题“协作智能体已完成 / Sidekick completed”、状态“已交付 / delivered”；无 acceptance 节点 | `conversation.chat.node` 的原生 DisclosureRow 语言（CommandStatusRow/ToolRow 同类） | visual `B-03b`；unit 全七类 | **ACCEPTED**（native disclosure row，维护者最终视觉签收 2026-12-07） |
| Fusion Status Dock | 原生 compact dock 行而非裸文本；不新增 Pause/Resume；保留唯一显式 Fusion Global Stop | 原生 Todo/Queue 行语言：16px 图标 + “融合”13/24/500 + 状态 13/20/400 + ghost Stop；body 6/12、gap 8、header gap 10；无 StateDot | `TodoPanel.module.css` / `QueueDock.module.css` | visual `A-02`/`A-07`/`A-08`/`B-02`/`B-03` | **ACCEPTED**（native dock row，维护者最终视觉签收 2026-12-07） |

**视觉总账**：真实 packed Host + Chromium，当前候选 `2656ad2c…`，**109/109 checks ACCEPTED、24 张 CURRENT 截图**；索引 `evidence/m8-b3/fr-closeout-review/index.html`。**Final M8-B UI Acceptance = ACCEPTED（维护者，2026-12-07）；G8 = NOT RUN、G8-03 = NOT PASSED。**

# M8-A FC-06 / SP-01 原生模型选择器隔离 PoC 与判定

本文件是 M8-A Foundation Closure 工作包 **FC-06** 的交付：SP-01（Native Model Selector Replacement）的可复核源码调查、真实环境隔离 PoC，以及按维度分开的判定。

它补足 [M8 原生 UI 能力矩阵](./m8-native-ui-capability-matrix.md) §4.1 中 **Fusion Integration PoC = PARTIALLY VERIFIED** 的缺口，但不改变该矩阵的结论口径：**Native Capability、Fusion Integration PoC、Configuration Authority、Final Menu Architecture 四个维度分别判定**，不得合并成单一 PASS。

## 1. 结论

| 维度 | 判定 | 依据 |
| --- | --- | --- |
| **Native Capability** | **VERIFIED** | `conversation.input.model.options` 是 rc.5 真实、公开、上游 Agent Team 自用的 `list/session` 扩展接缝；条目获得 `{locked, dismiss, reportFailure}`；`dismiss()` 关闭原生菜单并回焦触发按钮；`ModelDirectory` 公开可复用；单槽 priority 遮蔽与 dispose 恢复语义在 `SlotCore` 源码与真实运行中确认 |
| **Fusion Integration PoC** | **VERIFIED（隔离 PoC）** | 真实 DSH `0.2.2-rc.5` Web Host + 真实 Chromium 中，Fusion 条目注册进原生菜单、普通 Session 零渲染、Lead/Sidekick 独立路由生效、原生标签随 Fusion 路由更新、键盘/关闭/焦点与权限选择器语义不变、其他插件扩展未破坏、live unload 与 reload 后原生菜单完全恢复、零真实 Provider 请求；75/75 检查通过，CleanupOutcome `VERIFIED_CLEAN` |
| **Configuration Authority** | **NOT SINGLE AUTHORITY（负面发现）** | 原生 Model 行与 Fusion Lead 行是两个写者：二者最终都写原生 `agent.model.select`，但持久权威不同（原生 `model/selection` + 原生默认模型 vs. Fusion `route_overrides` + 投影快照）。PoC 实测「原生实时模型已变、Fusion 路由快照未跟随」 |
| **Final Menu Architecture** | **SUPERSEDED BY MD-02**（历史状态：PENDING MAINTAINER APPROVAL） | 维护者已将 M8-B1 路线调整为 **Fusion Composer — Selective Native Fork**，原「原生 Model / Effort 行与 Fusion Lead / Sidekick 行并列」成为历史候选（见 §13）。本 PoC 只证明该历史布局**技术可运行**，不证明其**产品可接受** |

M8-B1 不得把本 PoC 当作正式产品实现；本报告的四维度历史判定与 Configuration Authority 负面发现继续有效，后续架构决策见 §13。

## 2. 方法与证据等级

### 2.1 基线

| 项 | 值 |
| --- | --- |
| DSH | 精确 `0.2.2-rc.5`（安装树 `node_modules/@deepseek-ai/dsh`，实测 `0.2.2-rc.5`） |
| Node | `v24.18.0` |
| Fusion Artifact | M8-A 参考 tarball `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` / 476,306 B / 114 members，经真实 `dsh plugin add` 安装 |
| PoC bundle | `dsh-fusion-sp01-poc`，经 `pnpm pack` + 真实 `dsh plugin add` 安装（SHA-256 记录在证据目录） |
| Host | 真实 DSH Web Host（`dsh --profile web --no-open`），每个组合独立 `DSH_HOME` |
| 浏览器 | 真实 Chrome，复用 M7 Managed Browser / RunContext / Lease（`scripts/e2e/browser.mjs`） |
| Provider | 脚本化 Provider fixture（`tests/fixtures/scripted-llm`），**零真实付费请求** |

### 2.2 PoC 装置

可独立运行的装置在 `scripts/poc/sp01/`：

- `run.mjs`：Runner。按组合准备隔离 `DSH_HOME`，安装参考 Fusion tarball 与 PoC bundle，启动真实 Host 与父 Runner 持有的 Managed Chrome，串行执行 standard / fusion 两个组合，最后移除 PoC bundle 观察 live unload，写证据并清理。
- `drive.mjs`：浏览器驱动。仅通过 CDP 观察与操作真实 DOM；按 `standard` / `fusion` / `after-remove` 写检查、截图与观测。
- `poc-bundle/`：可安装的 PoC bundle。`cordis.patch.yml` 在 bare package name 上挂一条 no-op Host row（web client-module scan 只从 bare-name row 读取 `dsh.client`），`lib/client.js` 是手写的 `window.__ModuleLoader__` client 模块：注册 `conversation.input.model.options` 三条条目（Lead / Sidekick / Reset）与一个 `shell.overlay` 二级面板；选择通过生产 `/fusion route` 可信命令提交，面板目录来自原生 `ModelDirectory` 服务。

PoC 不修改 `packages/` 生产源码、`package.json`、`pnpm-lock.yaml`、SQLite Schema、Projection Wire 或 Handoff 合同；不向任何正式 profile 安装。

### 2.3 运行结果

最终一轮真实运行：`evidence/m8-a/sp01/2026-12-03T10-13-09-628Z`。

- 两个组合共 **75/75** 检查通过（standard 8、fusion 29、after-remove 7、Runner 31）。
- 两个浏览器与两个 Host 的 CleanupOutcome 均为 `VERIFIED_CLEAN`；隔离 `DSH_HOME` 全部删除。
- 三个阶段的 `capturedRequests` 全为 `0`（`capture.jsonl` 为空）。
- Fusion Artifact 与 M8-A 参考件 SHA-256 完全一致。

说明：标准组合的权限选择器检查需要正确的触发按钮定位——rc.5 composer 的权限席位由 `PermissionSelect` 渲染，可访问名为「访问模式，当前：…」，按钮本身没有 `aria-haspopup`。此前两轮中间运行的失败属于 PoC 驱动定位缺陷，不是产品缺陷；修复后重跑得到上述 75/75 结果。

## 3. rc.5 原生模型菜单的真实结构

下文路径缩写：`…/model-selection/` = 安装树中 `@deepseek-ai/dsh-client-ui-model-selection@0.2.2-rc.5_*/node_modules/@deepseek-ai/dsh-client-ui-model-selection/`；`…/conversation/` = `@deepseek-ai/dsh-client-ui-conversation@0.2.2-rc.5_*/node_modules/@deepseek-ai/dsh-client-ui-conversation/`；`…/slots/` = `@deepseek-ai/dsh-client-ui-slots@0.2.2-rc.5_*/node_modules/@deepseek-ai/dsh-client-ui-slots/`；`…/renderer/` = `@deepseek-ai/dsh-client-ui-renderer@0.2.2-rc.5_*/node_modules/@deepseek-ai/dsh-client-ui-renderer/`。

### 3.1 组件与层级

`conversation.input.model` 是 `single` / `session` 槽，由 `…/conversation/src/client/contract/slots.ts:362` 声明，Composer 工具行在 `…/conversation/src/client/skeleton/InputBar.tsx:541` 渲染，`conversation.composer.bar` 的 children 表在 `…/conversation/src/client/apply.ts:475` 声明该槽。

该槽的唯一生产填充者是 model-selection 的 `ModelSelect`：

- 注册：`…/model-selection/src/client/index.ts:172-194`；children 表 `175-178` 声明 `conversation.input.model.label`（single/inline）与 `conversation.input.model.options`（list）。
- 触发按钮：`…/model-selection/src/client/ModelSelect.tsx:444-474`（`button.css.trigger`，`aria-haspopup="menu"`、`aria-expanded`、`aria-controls`）。
- 弹层：同一组件内 `open && createPortal(...)`（`ModelSelect.tsx:479-657`），portal 到 body；`MenuSurface` 负责材质，定位由 `ModelSelect.module.css:92-130` 的 CSS anchor positioning（`position-anchor`、`anchor(right)`、`bottom: calc(anchor(top) + 8px)`）完成。
- 三个面板：`pane: 'root' | 'model' | 'effort'`（`ModelSelect.tsx:48`）。根面板依次渲染 Model 行（`491-497`）、Effort 行（`498-504`，仅当模型声明 reasoning）与 options 追加区（`505-512`）；model pane `516-617`；effort pane `619-654`。
- options 追加区**只在根面板渲染**：`renderSlot('conversation.input.model.options', { locked, dismiss, reportFailure })` 位于 `pane === 'root'` 分支内（`ModelSelect.tsx:489-514`）。
- 模型 label 扩展：`renderSlot('conversation.input.model.label', { provider, model, placement: 'trigger' | 'menu' | 'option', selected }, { fallback })` 在 `ModelSelect.tsx:408-425`，被 trigger、根面板当前值、model pane 行三处复用。

**触发按钮与弹层内容在同一个未导出组件内，二者没有 Slot/Factory 级分离。**

### 3.2 扩展接缝与渲染权（SlotCore 实测语义）

- 槽语义与遮蔽：`…/slots/src/index.ts:1185-1216`（register 契约）、`1274-1313`（同 cell、不同 priority 才遮蔽；同 priority 抛错）、`1427-1446`（`entriesOfSlot` 只返回每个 cell 的最低 priority 存活条目）、`1350-1358`（list/hoc 再按 `order` 排序）。
- 子槽声明是**排他**的：一个槽的 `children` 只能被一个 registration 声明；重复声明抛错（`1314-1320`）。声明者被 dispose 时，`releaseChildren` 递归塌缩子槽（`1665-1689`）——子槽上的既有注册同时失效。
- 因此：**options / label 子槽的渲染权属于声明它们的那一个 `conversation.input.model` entry**。若另一个 entry 以更低 priority 遮蔽模型席位，它自己不能重新声明同名子槽（原生 entry 仍然挂载并持有声明），也不会渲染这两个子槽——Agent Team 的 options 条目仍注册成功但**永远不渲染**。这正是 SP-01-B 被否决的结构性原因。
- 现有生产先例：Fusion 以 `priority: -1` 遮蔽 `conversation.hero.agentPreset`（`packages/client/src/index.ts:246-263`，本轮复核）；liveshare 以 `priority: -10` 遮蔽 `conversation.input.model`（本仓库 node_modules 未安装该可选插件，转引能力矩阵 §3.3 的 rc.5 源码记录，本轮未重新打开其源码）。二者都说明单槽遮蔽机制真实可用，但对**所有 Session 全局生效**。

### 3.3 注册条件与 Session 作用域

- `conversation.input.model.options` 的声明（`…/model-selection/src/client/slots.ts:20-34`）：`kind: 'list'`、`scope: 'session'`、owner props `{ locked: boolean; dismiss(): void; reportFailure(message: string): void }`，其中 `dismiss` 的文档契约为「synchronously close the menu and focus its trigger before opening another overlay」。
- 注册 API 没有 Session 谓词：`SlotSpec` 只有 `kind/scope/owner/inline` 等字段（`…/slots/src/index.ts:110-180`），`scope: 'session'` 只决定数据绑定与 `inject(sessionId)` 参数，不决定「仅某些 Session 生效」。**条件渲染只能在组件内部按 Session 判断**（能力矩阵 §3.1 的结论在 PoC 中复核）。
- 槽声明是惰性的：`slots.inject(key, callback)` 在声明存在时同步安装、塌缩时释放、再次声明时重装（`…/renderer/src/client/registry.ts:209-269`）。因此扩展方必须用 `ctx.slots.inject('conversation.input.model.options', ...)` 等待原生席位挂载。
- `inject` 的 Session 作用域参数：`inject: (sessionId) => ({...})`（Agent Team 用例 `…/dsh-client-ui-agent-team/src/client/mount.ts:57-66`；PoC 同样收到 `sessionId`）。

### 3.4 公开导出面

`…/model-selection/src/client/index.ts:33-37` 只导出 `ModelDirectory`、`ModelDirectoryState`、`ModelDirectoryResolver`、类型与 `ModelKey`；**`ModelSelect` 组件不导出**（`29` 行 import 后仅内部使用）。`ModelSelectInjected` 类型公开，但只有在拥有一个 `conversation.input.model` 注册时才有意义。

结论与能力矩阵一致：可复用的是**模型目录与 Slot 接缝**，不是选择器组件本身。

## 4. SP-01-A：追加式扩展调查

**问题**：能否在 `conversation.input.model.options` 上追加 Fusion 条目，把 Lead / Sidekick 独立配置接入原生入口，而不新增独立模型按钮、不改原生权限选择器？

### 4.1 逐项能力

| 子问题 | 实测结论 | 依据 |
| --- | --- | --- |
| 条目可见性控制 | **组件内判定**；注册层无 Session 谓词。PoC 在 Standard 组合中条目仍在 ledger 上（`active: true`）但 DOM 零渲染 | `…/slots/src/index.ts:110-180`；PoC standard checks |
| 替换原生行 | **不可**。options 只是追加 list；`order/priority` 只影响条目顺序/同 id 遮蔽，不能替换 Model / Effort 行 | `ModelSelect.tsx:489-514`；`…/slots/src/index.ts:1274-1300` |
| 注册条件 | 必须等待原生席位的 children 声明；声明塌缩会级联移除扩展注册 | `…/renderer/src/client/registry.ts:209-269`；`…/slots/src/index.ts:1665-1689` |
| Session 作用域 | `inject(sessionId)` + 运行时 standard props 可获得 Session；注册本身全局 | `…/model-selection/src/client/slots.ts:23-34`；PoC 实机 |
| 模型 label 扩展 | `conversation.input.model.label` 是 single inline 槽，可替换 trigger/menu/option 三处的非交互标签；单 cell 只能有一个贡献者 | `ModelSelect.tsx:408-425`；`…/model-selection/src/client/slots.ts:50-55` |
| 菜单内容工厂 | **不存在**。没有 popup/factory/renderer 级接缝，options 条目只能渲染自己的内容 | §3.1、§3.2 |
| 配置语义接管 | **不可**。options 条目不能改变原生 Model/Effort 行的写入语义；原生行仍直接走 `session.selectModel` | §6.1 |
| `dismiss()` 契约 | 关闭原生菜单并同步回焦触发按钮（源码 `close(); triggerRef.current?.focus()`）；PoC 观测到 dismiss 后 `document.activeElement` 是原生模型触发按钮 | `ModelSelect.tsx:505-511`；PoC `panel.dismiss-focus-observation` |
| 原生目录复用 | `ModelDirectory` / `ModelDirectoryResolver` 公开；PoC 通过 `modelDirectories.directoryFor(sessionId).load()` 拿到与原生席位同一份目录（2 个模型 / 1 个 provider） | `…/model-selection/src/client/index.ts:33-35`；PoC `panel.catalog-from-native-directory` |
| 菜单外观/主题复用 | 条目本身可沿用菜单 token；弹层可复用 `MenuSurface` 材质（PoC 面板即如此），但定位与键盘仍由 Fusion 面板负责 | `…/dsh-client-ui-primitives/src/MenuSurface.tsx`；PoC 实机 |

### 4.2 SP-01-A 判定

**技术可行，且是 rc.5 唯一合法的追加式接缝。** 限制是：Fusion 条目只能是「自有内容的自有行」，不能替换原生行、不能改原生写入语义；点击后打开的二级面板完全由 Fusion 负责。

## 5. SP-01-B：整体替换二级面板调查

**问题**：能否用一个 Fusion 组件整体替换原生模型选择器（或其二级弹层），同时保留原生定位/关闭/焦点/键盘/主题，且不影响其他插件？

### 5.1 结论

**rc.5 无法合法做到；需要上游扩展。** 具体证据：

| 子问题 | 实测结论 | 依据 |
| --- | --- | --- |
| 触发按钮与弹层是否分离 | **不分离**：同一 `ModelSelect` 组件内联实现；弹层经 `createPortal` 渲染到 body | `ModelSelect.tsx:433-474`、`479-657` |
| 可替换的 Slot / Factory / Renderer / 公开 Props | **均无**：没有 popup 槽或 Factory；`slots.install(renderer)` 是全局 boot-once（不是按槽替换）；`ModelSelect` 未导出 | `…/renderer/src/client/registry.ts` install 段；`…/model-selection/src/client/index.ts:33-37` |
| 原生定位/关闭/焦点/键盘/主题复用 | 只有保留原生组件才能自动获得；替换者必须按源码复刻 CSS anchor positioning、`MenuSurface` 材质与内联键盘逻辑 | `ModelSelect.module.css:92-130`；`ModelSelect.tsx:235-347` |
| 其他插件已注册内容 | 单槽遮蔽会令 label / options 失去渲染权：Agent Team 的「启用智能体团队协作」条目消失；且原生 entry 仍挂载时无法重新声明同名子槽 | §3.2；`…/dsh-client-ui-agent-team/src/client/mount.ts:57-66` |
| 卸载恢复 | 遮蔽 entry 的 disposer 移除后，被遮蔽的原生 entry 仍在 ledger 上自动恢复渲染（机制成立） | `…/slots/src/index.ts:1427-1446`；`packages/client/src/index.ts:246-263` 先例 |
| 是否需要上游变更 | **需要**：要合法替换弹层或按 Session 条件接管，必须有新的 Slot/Factory/公开组件 API | §7 |
| 额外后果 | 遮蔽是**全局**的：Standard / PTC / Minimal Session 会同时失去原生选择器，除非复刻原生选择器——即成为一次全局替换 | `…/slots/src/index.ts:1274-1300`；能力矩阵 §3.1 |

### 5.2 SP-01-B 判定

**技术可行但产品不可接受，且当前形态会破坏其他插件扩展。** 不进入候选实现；只有在维护者接受「上游新增弹层扩展点」时才有讨论空间（§7 的最小扩展合同）。

## 6. SP-01-C：单一配置权威兼容映射

### 6.1 配置权威链（源码追踪）

~~~text
原生 Model Selector（ModelSelect；trigger/root/model/effort pane）
  └─ ModelSelect.submit → ModelDirectory.select(selection)
       └─ ctx.remote.session.selectModel({ sessionId, provider, model, reasoningEffort })
            └─ @deepseek-ai/dsh-api-session-controller SessionController.selectModel
                 ├─ llm.resolveCallConfig(selected)            // 原生注册表校验
                 ├─ agent.model.select(selected)               // 唯一原生 Session 模型状态写入
                 │    └─ session.append('model/selection')     // 原生投影 modelSelection
                 └─ agentDefaultModel.saveSelection(selected)  // 原生全局默认模型（后台）

Fusion Lead / Sidekick 行（Fusion 自有菜单 / 本 PoC 面板）
  └─ /fusion route <role> <provider> <model> [effort]   // Host 可信命令
       └─ FusionService route action
            ├─ resolveSessionRoute()                      // llm.resolveCallConfig 校验
            ├─ coordinator.freezeSessionRoutes()          // SQLite route_overrides（schema v8）
            ├─ applyRouteToLiveAgent() → agent.model.select()  // 同一原生 Session 模型状态
            └─ publishProjection()                        // Fusion 投影 routing / stateVersion
~~~

关键源码位置：

| 环节 | 位置 |
| --- | --- |
| 原生客户端选择 | `…/model-selection/src/client/ModelSelect.tsx:365-393`（submit/choose/chooseEffort）、`directory.ts:92-129`（select → `sessions.selectModel`） |
| 原生远端命令 | `node_modules/.pnpm/@deepseek-ai+dsh-api-session-controller@0.2.2-rc.5_*/.../src/index.ts:316-318`；`src/commands.ts:166-199` |
| 原生 Session 模型状态 | `node_modules/.pnpm/@deepseek-ai+dsh-agent@0.2.2-rc.5_*/.../src/model-selection.ts:72-110`（`modelSelection` 投影）、`137-146`（`AgentModel.select` 追加 `model/selection`） |
| 原生客户端标签 | `…/model-selection/src/client/directory.ts:158-195`（`projected.next` 决定 trigger label） |
| Fusion 路由命令入口 | `packages/host/src/service.ts:1369-1391`（`/fusion route`）、`1399-1421`（`/fusion route-reset`） |
| Fusion 路由解析/应用 | `packages/host/src/service.ts:1461-1530`（`resolveSessionRoute` 近似区间）、`1606-1645`（`applyRouteToLiveAgent` → `agent.model.select`） |
| Fusion 会话冻结 | `packages/host/src/service.ts:3639-3667`（`bindAgent`）、`~3757-3830`（`freezeNewSessionRouting`） |
| Fusion 部署默认 | `packages/host/src/service.ts:1289-1294`（`deploymentDefaults`）、`packages/host/src/route-config.ts:93`（`deploymentDefaultsOf`）；schema `service.ts:~479-484` |
| Fusion 会话快照 | SQLite `route_overrides`（`packages/host/src/infrastructure/persistence/sqlite/migrations.ts:706-718`，schema v8）；读取 `fusion-store.ts:979-987` |
| Fusion 客户端菜单 | `packages/client/src/control.tsx:393-463`（`modelMenuItems`/`FusionModelMenu`）、`packages/client/src/menu.ts:39-60`（菜单 id → `/fusion route` 命令行） |

### 6.2 原生命令是否绕过 Fusion 路由权威？

**是，但是「暂时绕过、之后被收回」。** 具体语义：

1. 原生 Model 行只调用 `session.selectModel`；它**不通知 Fusion**，不写 `route_overrides`，也不更新 Fusion 投影。Fusion Host 没有任何监听 `model/selection` 的逻辑（全仓 `model/selection` / `modelSelection` 查询只在统计折叠时读 `lastUsed`，`packages/host/src/service.ts:2951-2967`）。
2. 因此原生行改变了**实时 Lead 模型**，但 Fusion 的 Session 路由快照仍是旧值。PoC 实测：`/fusion route lead mock mock-sidekick`（此前 effort=high）后 trigger 显示 `Mock Sidekick · High`；再经原生 Model 行选 `Mock Lead`，trigger 显示 `Mock Lead · Medium`，而 Fusion 投影 `routing.lead` 仍是 `mock/mock-sidekick · high`。
3. Fusion 路由动作随后可用 `agent.model.select` 再改回实时状态（PoC 实测：再次经 Fusion Lead 行选择后 trigger 恢复为 `Mock Sidekick · High`），并且 Fusion 快照在 Host 重启 / Session 恢复时会被重新应用（`bindAgent → ensureExistingSessionRouting` 用已记录的 `route_overrides` 覆盖原生选择）。因此原生选择是**临时绕过**，不是永久权威。
4. 反过来，**Fusion 路由动作会更新原生 modelSelection 投影**（因为最终也走 `agent.model.select`），所以原生标签会跟随 Fusion 路由。原生标签语义本身是「本 Session 最近一次模型选择」——它正确反映 Lead 的实时选择，但**不能区分该选择由哪个入口写入**。
5. **额外的全局默认风险**：原生 `selectModel` 还会调用 `agentDefaultModel.saveSelection`（原生全局默认模型）。这与「部署默认只在 `plugins.bundle.config`」的冻结合同（AGENTS.md 不变量 39 / UI-C04）存在潜在冲突：即使 Fusion 菜单不暴露全局默认，原生 Model 行本身仍会写原生全局默认。该行为是 rc.5 原生语义，不是本轮引入；M8-B 必须显式决定如何处理。

### 6.3 单一配置权威兼容映射（候选）

| 映射方式 | 能否单一权威 | 需要的变化 | 结论 |
| --- | --- | --- | --- |
| A. Fusion Lead 行改为调用原生 `session.selectModel`，Fusion Host 监听原生 `model/selection` 同步 `route_overrides`/投影 | 可以（原生 Session 状态成为唯一真实权威，Fusion 快照降为派生） | Host 增加原生事件监听 + 快照派生；改变 M7 冻结的「route command 是唯一写入」语义，需要 M8-B 设计与测试 | 技术上最接近单一权威；Sidekick 无原生入口，仍由 Fusion 拥有 |
| B. Fusion 行保持唯一写者，隐藏/替换原生 Model 行 | 可以，但**不可合法实现**：需要按 Session 接管或替换弹层 | 上游扩展点（§7）；否则全局遮蔽破坏其他 Session 与插件 | 当前不可行 |
| C. 保留双行，但把原生 Model 行接上 Fusion 路由（native command hook） | 理论可以 | 需要上游提供原生选择拦截/替换 API，rc.5 无 | 不可行 |
| D. 保持现状（双行双写者） | **否** | 无 | 与 UI-C04「单一配置权威」冲突，不得作为产品结论 |

本轮的 PoC 只观测并记录双写者事实，不实施任何一种映射；Final Menu Architecture 与映射方式 = **PENDING MAINTAINER APPROVAL**（历史记录）。

> **2026-12-04 最终裁决**：维护者已接受 **Mapping A** 作为 M8-B1 目标架构（[ADR-0037](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)，DEC-A1～A7）。本表的负面发现（双写者、原生 /model 与 owner RPC 残留、全局默认副作用）全部保留；GD-B = ACCEPTED BY MAINTAINER，GD-A = NOT SUPPORTED；本 PoC 不证明正式实现已完成。

### 6.4 原生标签语义（对 Lead 路由的反映）

- 原生 trigger 的 `aria-label` / `title` 来自 `modelSelection` 投影的 `next`（目录 `syncInputs`，`…/model-selection/src/client/directory.ts:158-195`），即「本 Session 当前选择」。
- 由于 Fusion `/fusion route lead` 也调用 `agent.model.select` 并追加 `model/selection`，**原生标签会正确反映 Fusion 设定的 Lead 路由**（PoC 实测）。
- 原生标签**不会**反映 Sidekick 路由（Sidekick 是另一个 Native Session，原生 Model 行不涉及）。
- 因此：若未来把原生 Model 行作为 Lead 的唯一权威，原生标签语义可以原样保留；若保留 Fusion 行，两处标签必须来自同一权威链（映射 A/B），否则就是当前的双写者。

## 7. SP-01-D：上游精确位置与最小扩展合同

### 7.1 精确上游位置

- 组件：`packages/client/ui-model-selection/src/client/ModelSelect.tsx`（rc.5 安装树 `…/model-selection/src/client/ModelSelect.tsx`，669 行）。
- 弹层：同文件 `479-657`（`createPortal(<MenuSurface>...)`），根面板 options 追加区 `505-512`。
- 包入口：`packages/client/ui-model-selection/src/client/index.ts`（rc.5 `…/model-selection/src/client/index.ts`），当前公开导出见 §3.4。
- Slot 声明：`packages/client/ui-model-selection/src/client/slots.ts`（rc.5 对应 `…/model-selection/src/client/slots.ts`）。

### 7.2 最小扩展合同（若维护者批准 M8-B 需要）

建议上游提供一个**弹层内容扩展点**，同时保持原生触发按钮、定位、材质、焦点与键盘不变：

1. **Slot/Factory**：新增 `conversation.input.model.popup`（single 或 hoc，`scope: 'session'`），由 `ModelSelect` 在 `MenuSurface` 内渲染，owner props 至少包含 `{ locked: boolean; dismiss(): void; reportFailure(message: string): void; directory: SnapshotStore<ModelDirectoryState> }`，并**提供原生内容作为 fallback/children**。扩展方在每个 Session 内自行决定渲染原生 fallback 还是 Fusion 面板；不需要注册级 Session 谓词。
2. **公开 Props/组件（可选但推荐）**：从包入口导出 `ModelSelect` 或至少其 props 类型，使扩展方能组合原生行而非复制。
3. **如果维护者选择映射 B（Fusion 成为唯一 Lead 写者）**：还需要一个 session 级的**single 槽选举谓词**（例如 `select?: (sessionId) => boolean`），或允许弹层扩展方替换「Model / Effort 行」本身；否则只能全局遮蔽并破坏其他 Session / 插件。
4. **不推荐**：仅导出 `ModelSelect` 组件（不解决替换弹层、也不解决逐 Session 条件接管）。

上游改动必须遵循 DSH 自己的插件/Slot 契约，并且只能作为 rc.5 之后的版本或 fork 补丁；本仓库不修改上游。

## 8. 候选比较

| 方案 | 技术可行性 | 原生复用 | 配置权威 | 其他插件影响 | 实施成本 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| **SP-01-A 追加 options 条目 + Fusion 自有二级面板** | **可行（PoC VERIFIED）** | 原生入口、目录、菜单材质、dismiss、键盘/关闭/焦点全部复用；二级面板 P3 复刻 | **双写者**：原生 Model 行仍可改 Lead 模型；需要 §6.3 映射裁决 | 无破坏：其他插件 options 条目照常渲染（PoC 验证 Agent Team 开关仍在） | 低-中：条目 + 面板 + 投影读取；不触碰原生组件 | 需要维护者接受「原生行 + Fusion 行并列」；单一权威未解 |
| **SP-01-B 整体替换二级面板（单槽遮蔽）** | 技术可行但当前**不可合法实现**（需上游扩展） | 需自行复刻定位/材质/键盘；被遮蔽 entry 的 children 失去渲染 | 若同时接管 Lead 写者，可单一；否则仍是双写者 | **破坏**：其他插件的 options/label 扩展消失；全局影响 Standard/PTC/Minimal | 高：上游改动 + 视觉/交互复刻 + 回归面大 | 需要维护者授权上游改动；不是本仓库可控范围 |
| **SP-01-C 单一入口最小视觉复刻（与 A 组合）** | 可行（面板层） | P3 复刻原生两层结构（provider 分组 / 搜索 / model / effort），复用原生目录与 token | 同 A（取决于映射） | 无 | 中：视觉与交互测试 | 不得建立第二套模型目录；不得复制 provider 配置 |
| **SP-01-D 保留额外 Fusion「模型」按钮** | 可运行 | —— | 同现状 | 无 | 低 | **维护者明确拒绝**；违反 UI-C04 唯一入口合同 |

## 9. PoC 校验矩阵（12 项）

| # | 校验项 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | Fusion Session 原生根菜单渲染 Fusion 条目 | **OBSERVED**：三条条目（Lead / Sidekick / Reset）与原生 Model / Effort、Agent Team 开关并列 | `fusion/checks-fusion.json` → `fusion-menu.three-entries`、`fusion-root-menu.png` |
| 2 | Lead / Sidekick 独立配置 | **OBSERVED**：Lead `mock/mock-sidekick · high`、Sidekick `mock/mock-lead · medium` 同屏并存；互不覆盖 | `panel.roles-independent`、`panel.lead-selection-applies`、`panel.sidekick-selection-applies`、`panel.effort-selection-applies` |
| 3 | 原生入口不变 | **OBSERVED**：触发按钮、Model / Effort 行、原生目录、原生标签均正常；Fusion 自己的控件仍在（PoC 不删除生产按钮） | `fusion-menu.native-rows-unchanged`、`other-plugin.fusion-surfaces-intact`、`native-label.reflects-fusion-lead-route` |
| 4 | 单一配置权威 | **NOT SATISFIED（负面发现）**：原生行改实时模型而 Fusion 快照不跟随；Fusion 行又把实时模型改回 | `config-authority.native-row-changes-lead-live-state`、`config-authority.fusion-snapshot-does-not-follow-native-row`、`config-authority.fusion-route-overrides-live-native-selection` |
| 5 | 原生模型标签语义 | **OBSERVED**：Fusion 路由设定 Lead 后原生 trigger 显示同样模型/effort；原生行选择后显示原生选择 | `native-label.reflects-fusion-lead-route`、`config-authority-*` observations |
| 6 | 普通 Session 零污染 | **OBSERVED**：Standard 组合中条目已注册但 DOM 零渲染；根菜单与原生一致 | `standard/checks-standard.json` → `standard-menu.zero-fusion-entries`、`standard-root-menu.png` |
| 7 | 权限选择器语义不变 | **OBSERVED**：两种组合都能打开原生权限菜单，菜单为「仅可查看 / 工作区内修改 / 完全权限」预设文案，无模型文案 | `standard-permission.native-menu`、`fusion-permission.native-menu`、`standard-permission-menu.png`、`fusion-permission-menu.png` |
| 8 | 其他插件扩展不被破坏 | **OBSERVED**：Agent Team 的「启用智能体团队协作」条目在两种组合的原生根菜单中均在；Fusion 自身控件完整 | `fusion-menu.agent-team-extension-present`、`standard-menu.agent-team-extension-present`、`other-plugin.fusion-surfaces-intact` |
| 9 | 菜单焦点 / 关闭 / 键盘导航 | **OBSERVED**：`ArrowDown` 焦点序列覆盖原生行与三条 Fusion 行；`Escape` 关闭菜单并把焦点还给触发按钮；点击 Fusion 行时 `dismiss()` 同步回焦后再开面板 | `keyboard.reaches-injected-entries`、`keyboard.escape-closes-menu`、`keyboard.escape-restores-trigger-focus`、`panel.dismiss-focus-observation` |
| 10 | Dispose / unload 还原 | **OBSERVED**：运行中真实 `dsh plugin remove` 后约 2.5s 内诊断面与条目消失；reload 后客户端图不再提供 PoC bundle，原生菜单恢复、Agent Team 扩展仍在 | `after-remove/checks-after-remove.json` 全部 7 项、`after-remove-live.png`、`after-remove-reload.png` |
| 11 | 零真实 Provider 请求 | **OBSERVED**：三个阶段的 `capturedRequests` 全为 0，`capture.jsonl` 为空 | 各阶段 `checks-*.json` → `capturedRequests`、`run.json` → `provider.zero-real-requests` |
| 12 | 真实资源清理 | **OBSERVED**：两个浏览器 + 两个 Host 均 `VERIFIED_CLEAN`，隔离 home 删除；`warnings=1`（Chrome 进程 argv 不可读，属 M7 harness 已知限制，不影响 CleanupOutcome） | `run.json`、`browser-run.json` |

**未能观测的事项**：M8-B 正式产品实现（本 PoC 明确不实施）；Host 重启后卸载行为；跨平台（Windows/Linux）行为；真实付费 Provider；维护者对最终菜单架构的接受。

## 10. 判定与后续

- **Native Capability = VERIFIED**：扩展接缝真实存在、公开、上游自用。
- **Fusion Integration PoC = VERIFIED（隔离运行）**：七条单入口 Oracle 中可由 PoC 证明的部分（渲染、独立选择、零污染、权限语义、无 Provider 请求、disposer 恢复）均实测通过；「唯一模型入口 / 删除自有按钮」属于 M8-B 产品动作，PoC 不能替代。
- **Configuration Authority = NOT SINGLE AUTHORITY**：双写者事实已由真实运行观测，负面发现保留；MD-02 已批准配置权威方向（Deployment Defaults 只经 `plugins.bundle.config`；Session Routing 以 Fusion Host / `route_overrides` 为权威），具体隔离实现列入 B1-PRE 第 8 项，未完成前不得宣称冲突已解决。
- **Final Menu Architecture = SUPERSEDED BY MD-02**（历史状态 PENDING MAINTAINER APPROVAL）：M8-B1 改为 Composer Selective Native Fork（§13），不得再把本 PoC 的并列布局当作当前主路线。
- M8-B1 的当前前置清单见 [ADR-0036 §6](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)：依赖闭包、许可证、组件/服务/Context 边界、子 Slot、Hero 创建、待决交互优先级、行为等价性、配置权威隔离、卸载恢复、Coverage Scope 与上游同步。

## 11. 限制与未覆盖

- 本 PoC 的面板是 P3 视觉复刻；在 M8-B1 中应以真实原生源码为准做视觉对齐与 G8-03 维护者签收。
- 未测量性能与可访问性（颜色对比、屏幕阅读器）预算；未覆盖窄视口 / 深色主题 / 英文 locale 的截图矩阵（M8-B1 的视觉验收范围）。
- 未覆盖多 Lead Session、Sidekick 运行中切换路由、Host 重启、并发多个 DSH 实例。
- 环境限制：本轮全部真实运行**未被嵌套 Sandbox 阻塞**（真实 Host、真实 Chromium、隔离 DSH_HOME 均成功）；Managed Browser 清理报告中 `warnings=1` 为「Chrome 进程 argv 不可读」，与 M7 既有 harness 限制一致，结论 `VERIFIED_CLEAN` 基于 socket/lease/profile 归属证据。
- PoC 驱动在 standard / fusion 组合中各使用独立 `DSH_HOME`：这是为了排除前一组合遗留 blank Session 对预设绑定的影响，不改变产品语义。

## 12. 证据路径

所有原始证据在 gitignored 的 `evidence/` 下；文档只记录可复核的路径与结论，不复制原始数据。

- 最终 PoC 运行：`evidence/m8-a/sp01/2026-12-03T10-13-09-628Z/`
  - `run.json`：环境、Fusion Artifact 身份（SHA-256 / bytes / members）、逐阶段检查数、failures、CleanupOutcome。
  - `fusion/checks-fusion.json`、`standard/checks-standard.json`、`after-remove/checks-after-remove.json`：逐项检查与原始观测；`driver.stdout.log` / `driver.stderr.log`。
  - 截图：`standard/standard-root-menu.png`、`standard/standard-permission-menu.png`、`fusion/fusion-root-menu.png`、`fusion/fusion-lead-panel.png`、`fusion/fusion-lead-selected.png`、`fusion/fusion-sidekick-panel.png`、`fusion/fusion-sidekick-selected.png`、`fusion/fusion-permission-menu.png`、`after-remove/after-remove-live.png`、`after-remove/after-remove-reload.png`。
  - `fusion-host.log`、`standard-host.log`、`fusion-profile-package.json`、`fusion-profile-after-remove.json`、`poc-remove.log`、`browser-run.json`、`fusion-artifact.json`、`poc-artifact.json`。
- 可重复装置：`scripts/poc/sp01/README.md`（含运行前置与限制）。
- 源码调查基线：本文件 §3–§7 的 rc.5 安装树路径；上游能力口径见 [M8 原生 UI 能力矩阵](./m8-native-ui-capability-matrix.md) §3.2 / §4.1 与 [M8 Native UI Conformance](../requirements/m8-native-ui-conformance.md) UI-C04。

## 13. 后续架构决策（2026-12-03，MD-02）

维护者已完成 M8-B1 架构裁决：**Fusion Composer — Selective Native Fork**。本节只记录该决策与本报告的关系，不改写 §1～§12 的历史事实。

- **本报告的结论继续有效**：Native Capability = VERIFIED；Fusion Integration PoC = VERIFIED（隔离 PoC，75/75）；Configuration Authority = **NOT SINGLE AUTHORITY**（负面发现保留）；SP-01-B 在 rc.5 无法合法实现。
- **技术路线调整**：原「SP-01-A `conversation.input.model.options` 追加 + Fusion 自有二级面板」不再是 M8-B1 的主路线，保留为历史候选与能力证据。M8-B1 改为对原生 Composer 做选择性 Fork，经公开 `conversation.composer` Chain Slot 仅接管 Fusion Lead；普通 Session 保留真正原生 Composer。
- **未验证边界不变**：Composer Chain Capability 已被现有 `ReadOnlyComposer` 条件接管证明；Selective Composer Fork Target Architecture = APPROVED；Full Feasibility / Dependency Closure / Behavioral Parity = PENDING M8-B1 PREFLIGHT；Implementation = NOT STARTED。
- **配置权威**：方向已批准（Deployment Defaults 只经 `plugins.bundle.config`；Session Routing 以 Fusion Host / `route_overrides` 为权威；隔离原生 `agentDefaultModel` 写入），实现仍待 M8-B1 Preflight 第 8 项验证。
- **最终菜单架构**：`Final Menu Architecture = PENDING MAINTAINER APPROVAL` 的历史状态由 MD-02 取代，不再作为当前待决项；它不代表 SP-01 的 PoC 或负面发现被撤销。

权威决策记录：[ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)；实施分解见 [M8 技术设计 §B.2](../architecture/m8-technical-design.md#b2-m8-b1--native-composer-fork--fusion-composition)。

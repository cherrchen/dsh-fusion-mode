# M8 原生视觉基线与视觉差异矩阵（Native Visual Baseline）

本文件是 **A-03** 的交付：真实 DSH 原生参考、真实 Fusion 对照、以及逐项视觉差异矩阵。

> **验收边界（2026-12-03，MD-03）**：本文件的截图与差异矩阵 = **Visual Reference Delivery ACCEPTED AS FOUNDATION**。它们用于建立后续 UI 重构的真实参考基线，**不是最终 UI 产品验收**；**Final UI Acceptance = DEFERRED TO M8-B**，在真实 UI 重构完成后由维护者进行。该决定不代表维护者已逐张查看或批准最终截图效果，也不代表任何 UI 功能失败已被接受为正常；G8-03 仍未通过。V-10 的全部已知限制、原生无插件 Plugins 页面导航限制、Team Board scripted 队列耗尽限制与 **M8A-V10-F1** 保留。

- 机器可读索引：`evidence/m8-a/native-ui/manifest.json`（**43 条编目**，0 缺失；磁盘原始 PNG 共 **51 张** = 43 条编目 + 8 张未编目探索帧）
- 采集脚本：`scripts/e2e/a03-visual-baseline.mjs`（运行器）、`scripts/e2e/drive-a03.mjs`（浏览器驱动）
- 生成索引：`evidence/m8-a/native-ui/build-manifest.mjs`

## 0. M8-B2 final matrix addendum（2026-12-06）

本文件保留 M8-A/A-03 原生视觉基线与 D-01～D-11 初始差异矩阵。M8-B2 的最终单 artifact 视觉证据不重复保存在这里，权威入口为 [m8-b2-verification-report](./m8-b2-verification-report.md) §10：final artifact `76848bfd…`、119 deduplicated entries / 151 raw records / 119 PNG、27 surfaces、78 measurement rows、56 comparison groups、0 deviations。最终矩阵仍存在限制：无 simultaneous multi-approval capture（DEC-B2-05 批准该边界）；同一 batch 内未跨合法发布边界的 blocked 不产生 live projection frame（DEC-B2-04；跨边界 blocked 已由 E2 Oracle 补证）；G8-03/最终 UI 验收未通过。**M8B2-D-F01 = OPEN / M8-B3 强制整改**，Final M8-B UI Acceptance = BLOCKED。

## 1. 基线与环境

| 项 | 值 |
| --- | --- |
| DSH | 精确 `0.2.2-rc.5` |
| 原生参考 Artifact | rc.5 随包发布的 **web profile 模板**，未安装任何插件 |
| Fusion 参考 Artifact | `dsh-fusion-preset` Tarball SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`（476,306 B / 114 members），经真实 `dsh plugin add` 装入 |
| 宿主 | 真实 Web Host（`dsh --profile web --no-open`），隔离 `DSH_HOME` |
| 浏览器 | 真实 Chrome 158.0.8127.91，headless，CDP 驱动，父 Runner 持有的隔离 Profile |
| Provider | 脚本化 Provider fixture（`tests/fixtures/scripted-llm`），**无任何真实付费请求** |
| Viewport | 1440×1000（窄视口 900×900） |
| Theme | light / dark |
| Locale | zh-CN / en-US（CDP locale override） |
| OS | macOS Darwin arm64 |

**没有使用任何自制模拟界面**：所有截图都是真实 Host 渲染的真实客户端。

### 1.1 隔离与清理

每次运行使用全新的 `$DSH_HOME`、独立的 Chrome Profile，运行结束由父 Runner 持有并回收。全部运行的清理结论为 **`VERIFIED_CLEAN`**（进程、端口、Profile、Lease 全部释放），无残留 Chrome。

> **FC-Final 补采（2026-12-03）**：最终独立验证已补采原生 Agent Team / Team Board（NUI-08 剩余部分）、原生 Plugins / Fusion 配置页（NUI-10）、Fusion Pause、Recovery 与 Sidekick 历史；原始截图与 manifest 保留在独立验证归档（见[最终验证证据附件](./m8-a-final-independent-validation-evidence-index.md) §6）。视觉参考 = **ACCEPTED AS FOUNDATION（MD-03）**；Final UI Acceptance = **DEFERRED TO M8-B**。本文件 §2 中相应的 PARTIAL / NOT CAPTURED 是历史状态，不再代表当前缺口。原生无插件 Plugins 页面在空 Session 中未离开 composer 的尝试与 Pause→Resume `M8A-V10-F1` 限制见[最终验证报告](./m8-a-final-independent-validation-report.md) §8。

## 2. 场景覆盖

### 2.1 原生参考场景（NUI-01～10）

| ID | 场景 | 状态 | 证据 |
| --- | --- | --- | --- |
| NUI-01 | 原生 Composer：空闲 / 输入 / 执行中 | **CAPTURED** | `native/nui-01a`、`01b`、`01c`（dark）、`native-en/nui-01a`、`01b` |
| NUI-02 | 原生权限选择器 | **CAPTURED** | `native/nui-02`、`native-en/nui-02` |
| NUI-03 | 原生模型选择器与 Effort | **CAPTURED** | `native/nui-03a/03b/03c`、`native-en/nui-03a/03b/03c` |
| NUI-04 | 原生 Approval | **CAPTURED** | `native/nui-04-native-approval` |
| NUI-05 | 原生 Ask User Question | **CAPTURED** | `native/nui-05-question-composer` |
| NUI-06 | 原生 TodoPanel / TodoDock | **CAPTURED** | `native/nui-06a`（执行中）、`nui-06-todo-panel`（完成后） |
| NUI-07 | 原生 StatsPills | **CAPTURED** | `native/nui-07-stats-pills`、`nui-07-stats-completed`、`native-en/nui-07` |
| NUI-08 | 原生 Agent Team / Subagent | **PARTIAL** | 原生 Agent Team 开关在截图 `native/nui-03a-model-menu-root` 的模型菜单根面板中可见（`启用智能体团队协作`）；完整的 Team Board 需要一个真实的 Team 运行，本轮未捕获 |
| NUI-09 | 原生 File Change Summary / Action Card | **PARTIAL** | 原生工具调用节点已捕获（`native/nui-09-conversation`）；**rc.5 不存在 "File Change Summary" 卡片**（64 个 client-ui 包零匹配），因此该项在上游没有对应物 |
| NUI-10 | 原生 Plugin Settings | **NOT CAPTURED** | 本轮未进入插件设置页（导航路径未在预算内打通） |

### 2.2 Fusion 对照场景

| 场景 | 状态 | 证据 |
| --- | --- | --- |
| Fusion Lead | **CAPTURED** | `fusion-m7/02-fusion-selected`、`09-final` |
| Sidekick 运行中 | **CAPTURED** | `fusion-m7/03-task-sent`、`04-sidekick-pane` |
| 等待审批 | **CAPTURED** | `fusion-m7/05-approval-pending`、`05b` |
| 安全暂停 / Recovery | **NOT CAPTURED** | 需要 pause/stop 场景脚本；本轮未运行 |
| Global Plan | **PARTIAL** | `fusion-m7/05-approval-pending` 显示 `▶ 任务 0/1 项已完成` 折叠条 |
| Statistics | **CAPTURED** | `fusion/fusion-06-running`、`fusion-m7/05` |
| 模型菜单 | **CAPTURED** | `fusion/fusion-04`（原生入口）、`fusion-05`（Fusion 自有入口） |
| Handoff | **CAPTURED** | `fusion-m7/09-final`（已交付交接卡） |
| Sidekick 历史 | **NOT CAPTURED** | 需要多批次场景 |
| Files 与 Sidekick 同时展开 | **CAPTURED** | `fusion-m7/06-sidekick-and-files` |
| Plugin Settings | **NOT CAPTURED** | 同 NUI-10 |

### 2.3 连接状态

| 场景 | 证据 |
| --- | --- |
| 传输中断 | `fusion-m7/05c-transport-lost` |
| 重连后仍待审批 | `fusion-m7/05b-after-reconnect-pending` |
| 刷新后 | `fusion-m7/10-after-refresh` |

## 3. 截图索引

完整机器可读索引见 `evidence/m8-a/native-ui/manifest.json`。下表为人类可读版本（43 项编目）。

**口径说明（2026-12-03 证据身份治理）**：`manifest.json` 的 `screenshotCount=43`、`entries=43`、`missing=[]`；编目由 16 张 `native` + 8 张 `native-en` + 6 张 `fusion` + 13 张 `fusion-m7` 组成。`evidence/m8-a/native-ui/` 下另有 **8 张未编目探索帧**：`native/discovery-01-shell`、`native/nui-06-todo`、`native/walk-01-composer`、`native/walk-02-permission`、`native/walk-03-preset`、`native/walk-04-model-root`、`fusion/fwalk-01-hero-menu`、`fusion/fwalk-02-fusion-composer`。因此：**43 = 编目数，51 = 磁盘文件数，差值 8 = 探索帧**；历史证据索引三行相加得到的 45 是混合口径算术结果，不能作为采集计数。完整对账见[证据索引 §8](./m8-evidence-index.md)。

| ID | UI 要求 | 场景 | Theme | Locale | Viewport | 路径 |
| --- | --- | --- | --- | --- | --- | --- |
| native/nui-01a-composer-idle | NUI-01 | Native composer, empty session | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-01a-composer-idle.png` |
| native/nui-01b-composer-typed | NUI-01 | Native composer with a drafted task | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-01b-composer-typed.png` |
| native/nui-01c-composer-dark | NUI-01 | Native composer, dark theme | dark | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-01c-composer-dark.png` |
| native/nui-x-narrow-composer | UI-C07 | Native composer at a narrow viewport | light | zh-CN | 900x900 | `evidence/m8-a/native-ui/native/nui-x-narrow-composer.png` |
| native/nui-02-permission-selector | NUI-02 | Native permission selector menu | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-02-permission-selector.png` |
| native/nui-03a-model-menu-root | NUI-03 | Native model selector root menu | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-03a-model-menu-root.png` |
| native/nui-03b-model-pane | NUI-03 | Native model catalog pane | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-03b-model-pane.png` |
| native/nui-03c-effort-pane | NUI-03 | Native reasoning-effort pane | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-03c-effort-pane.png` |
| native/nui-04-native-approval | NUI-04 | Native approval card | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-04-native-approval.png` |
| native/nui-05-question-composer | NUI-05 | Native ask-user question composer | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-05-question-composer.png` |
| native/nui-06a-todo-in-progress | NUI-06 | Native todo presentation during the turn | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-06a-todo-in-progress.png` |
| native/nui-06-todo-panel | NUI-06 | Native todo dock with task counts | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-06-todo-panel.png` |
| native/nui-07-stats-pills | NUI-07 | Native statistics pills during the turn | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-07-stats-pills.png` |
| native/nui-07-stats-completed | NUI-07 | Native statistics pills after the turn | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-07-stats-completed.png` |
| native/nui-09-conversation | NUI-09 | Native conversation with tool call and answer | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-09-conversation.png` |
| native/nui-09b-conversation-dark | NUI-09 | Native conversation, dark theme | dark | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/native/nui-09b-conversation-dark.png` |
| native-en/nui-01a-composer-idle | NUI-01 | Native composer, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-01a-composer-idle.png` |
| native-en/nui-01b-composer-typed | NUI-01 | Native composer with a drafted task, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-01b-composer-typed.png` |
| native-en/nui-02-permission-selector | NUI-02 | Native permission selector, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-02-permission-selector.png` |
| native-en/nui-03a-model-menu-root | NUI-03 | Native model selector root menu, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-03a-model-menu-root.png` |
| native-en/nui-03b-model-pane | NUI-03 | Native model catalog pane, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-03b-model-pane.png` |
| native-en/nui-03c-effort-pane | NUI-03 | Native reasoning-effort pane, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-03c-effort-pane.png` |
| native-en/nui-06a-todo-in-progress | NUI-06 | Native todo presentation, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-06a-todo-in-progress.png` |
| native-en/nui-07-stats-pills | NUI-07 | Native statistics pills, English locale | light | en-US | 1440x1000 | `evidence/m8-a/native-ui/native-en/nui-07-stats-pills.png` |
| fusion/fusion-01-hero-preset | UI-C04 | Agent-preset menu listing Fusion as a peer of the native presets | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion/fusion-01-hero-preset.png` |
| fusion/fusion-02-composer | UI-C04 | Fusion composer: permission selector, run controls, Fusion model button and native model selector | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion/fusion-02-composer.png` |
| fusion/fusion-03-permission-selector | UI-C04 | Native permission selector displaying the Fusion Probe test preset | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion/fusion-03-permission-selector.png` |
| fusion/fusion-04-native-model-menu | UI-C04 | Native model selector root menu inside a Fusion Session | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion/fusion-04-native-model-menu.png` |
| fusion/fusion-05-fusion-model-menu | UI-C04 | The separate Fusion model button and its own role menu | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion/fusion-05-fusion-model-menu.png` |
| fusion/fusion-06-running | UI-C03 | Fusion turn running: status strip, duplicated statistics and two model entries | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion/fusion-06-running.png` |
| fusion-m7/01-client-loaded | UI-C07 | Packed artifact loaded in the real Web Host | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/01-client-loaded.png` |
| fusion-m7/02-fusion-selected | UI-C04 | Fusion preset selected through the native Hero chip | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/02-fusion-selected.png` |
| fusion-m7/03-task-sent | UI-C05 | Delegation started from the Fusion composer | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/03-task-sent.png` |
| fusion-m7/04-sidekick-pane | UI-C05 | Sidekick workbench pane in the native right column | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/04-sidekick-pane.png` |
| fusion-m7/05-approval-pending | UI-C02 | Fusion held approval with operation facts and the sidekick panel | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/05-approval-pending.png` |
| fusion-m7/05b-after-reconnect-pending | UI-C02 | Held approval after a transport reconnect | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/05b-after-reconnect-pending.png` |
| fusion-m7/05c-transport-lost | UI-C07 | Connection-loss state of the Fusion surfaces | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/05c-transport-lost.png` |
| fusion-m7/06-sidekick-and-files | UI-C05 | Sidekick pane coexisting with the native Files pane | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/06-sidekick-and-files.png` |
| fusion-m7/07-sidekick-hidden | UI-C05 | Sidekick pane hidden, conversation alone | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/07-sidekick-hidden.png` |
| fusion-m7/08-approval-decided | UI-C02 | Held approval decided through the Fusion control strip | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/08-approval-decided.png` |
| fusion-m7/09-final | UI-C06 | Delivered handoff card and final answer | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/09-final.png` |
| fusion-m7/10-after-refresh | UI-C07 | Surfaces after a page refresh | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/10-after-refresh.png` |
| fusion-m7/10a-after-reconnect | UI-C07 | Surfaces after a transport reconnect | light | zh-CN | 1440x1000 | `evidence/m8-a/native-ui/fusion-m7/10a-after-reconnect.png` |

## 4. 视觉差异矩阵

分类口径：`Native Component Not Reused` / `Visual Hierarchy Mismatch` / `Spacing / Typography / Icon Mismatch` / `Duplicate Information` / `Incorrect Placement` / `Incorrect Native Semantics` / `Unavoidable Upstream Limitation` / `Fusion-specific Requirement`。

### D-01 模型入口重复（两个入口）

| 项 | 内容 |
| --- | --- |
| 分类 | **Duplicate Information** + **Incorrect Placement** + **Native Component Not Reused** |
| 类型 | 视觉 + 交互 + 产品语义 |
| 原生参考 | `native/nui-01a-composer-idle.png` — 工具行只有 `[+]`、`[权限选择器]`、`[原生模型选择器]`、`[发送]` |
| Fusion 现状 | `fusion/fusion-02-composer.png`、`fusion-06-running.png` — 工具行为 `[+] [Fusion Probe ▾] … [❙❙] [■] [模型] [Mock Lead Medium ▾] [↑]`，**`模型` 与原生选择器并存** |
| 实测 DOM | `button[data-fusion-action="model"]` 与 `button[aria-label^="选择模型"]` 同时存在 |
| 影响 | 违反"唯一模型入口"强制合同（UI-C04） |
| M8-B 动作 | 删除 `[data-fusion-action="model"]`；角色菜单迁入 `conversation.input.model.options` |

### D-02 角色模型菜单在错误的入口

| 项 | 内容 |
| --- | --- |
| 分类 | **Incorrect Placement** + **Incorrect Native Semantics** |
| 类型 | 产品语义 + 交互 |
| 原生参考 | `fusion/fusion-04-native-model-menu.png` — Fusion 会话内的**原生**模型菜单只有：`模型`、`推理等级`、`启用智能体团队协作` 开关；**没有任何 Fusion 角色条目** |
| Fusion 现状 | `fusion/fusion-05-fusion-model-menu.png` — Fusion 自有菜单才有 `融合 / 主导·mock/mock-lead / 主导推理强度·默认 / 协作·mock/mock-lead / 协作推理强度·默认 / 将本会话重置为部署默认值` |
| 关键结论 | **所需能力已经存在**，只是挂在非原生入口。原生根菜单的 `conversation.input.model.options` 当前仅被 Agent Team 占用，Fusion 可合法加入角色条目 |
| M8-B 动作 | 把 `主导 / 协作 / 推理强度 / 重置` 迁入 `conversation.input.model.options`；删除自有菜单 |

### D-03 权限选择器显示 "Fusion Probe"（语义澄清，非差异）

| 项 | 内容 |
| --- | --- |
| 分类 | **Fusion-specific Requirement**（维护者已明确的纠正） |
| 类型 | 产品语义 |
| 证据 | `fusion/fusion-03-permission-selector.png`、`fusion-06-running.png`、`fusion-m7/05-approval-pending.png` |
| 事实 | 该控件是**原生权限选择器**，显示的是部署配置的测试权限预设 `Fusion Probe`（`sandbox: danger-full-access` / `approval: ask`）。它**不是** Fusion 模式选择器，也**不是** Fusion 模型选择器 |
| 约束 | M8-B 不得改变其语义或把它当作模型/模式入口 |

### D-04 Fusion 状态栏多行文字与重复提示

| 项 | 内容 |
| --- | --- |
| 分类 | **Duplicate Information** + **Visual Hierarchy Mismatch** |
| 类型 | 视觉 + 信息架构 |
| 证据 | `fusion-m7/05-approval-pending.png` — `融合 ⏻ 等待你的审批  主导智能体: 空闲  协作智能体: 等待你的审批`，紧接 `隐藏协作智能体`、`待处理审批` 两行；`fusion/fusion-06-running.png` — `融合 ⏻ 主导智能体执行中  主导智能体: 执行中`（同一事实重复两次） |
| 原生参考 | 原生会话没有等价状态条；状态由会话头徽标与工具行表达 |
| M8-B 动作 | 收敛为单行、去重、与原生会话头/工具行层级对齐（UI-C02/UI-C05） |

### D-05 统计双入口

| 项 | 内容 |
| --- | --- |
| 分类 | **Duplicate Information** |
| 类型 | 信息架构 |
| 证据 | `fusion/fusion-06-running.png` — Fusion `▶ 统计: 整体 · 0 会话 · 缓存命中 0% · 7000 tok/s` 与原生 pill `1 轮 2 步 · 7000 tok/s` / `28 tok · 缓存命中 0%` 同时出现且部分重叠；`fusion-m7/05` 同样 |
| 原生参考 | `native/nui-07-stats-completed.png` — 原生只有底部 pill 一处 |
| M8-B 动作 | 用 `conversation.composer.dock` 的 pill 机制承载 Fusion 聚合（UI-C03），不另起一段文本统计 |
| M8-B2 结果 / Finding | **PARTIAL / DEFERRED**：旧大段文本统计已移除，Fusion 改用 `fusion-stats` composer-dock pill；但 Native Lead-only 与 Fusion overall 指标仍可能重复。**M8B2-D-F01 = OPEN / DEFERRED / NOT FULLY CONFORMANT**（DEC-B2-06，M8-B3 强制整改）；见 [Finding](./m8b2-d-f01-statistics-information-architecture.md) |

### D-06 Held Approval 呈开发调试面板

| 项 | 内容 |
| --- | --- |
| 分类 | **Visual Hierarchy Mismatch** + **Unavoidable Upstream Limitation** |
| 类型 | 视觉 + 产品语义 |
| 原生参考 | `native/nui-04-native-approval.png` — 「等待审批」+ 一行操作描述 + `拒绝` / `允许一次` |
| Fusion 现状 | `fusion-m7/05-approval-pending.png` — `需要审批: Sidekick requests m6_approval_probe` / `实际操作` / `Tool: m6_approval_probe` / `Arguments: {"marker":"/var/folders/…","label":"M6 approval scenario"}`（原始 JSON）/ `模型提供的理由` / `允许一次` `拒绝` |
| 判定 | 操作事实是**已接受的安全合同**（必须展示真实操作），但呈现层级是调试风格；rc.5 的原生卡片是 `conversation.approval.card` **SlotFactory**（"caller owns authorization and persistence"），可在保留 Fusion 授权合同的前提下复用其视觉 |
| M8-B 动作 | 用原生卡片工厂渲染；操作事实折叠为一行摘要，详情按原生 `conversation.approval.detail` 层级展开（UI-C02） |
| M8-B2 结果 | Approval = COMPLETED / PASS；原生 factory 呈现 + deny-only 视觉适配；见 [B2 验证报告](./m8-b2-verification-report.md) |

### D-07 Sidekick 内部委派合同以大段文本呈现

| 项 | 内容 |
| --- | --- |
| 分类 | **Visual Hierarchy Mismatch** + **Fusion-specific Requirement** |
| 类型 | 视觉 + 信息架构 |
| 证据 | `fusion-m7/05-approval-pending.png` 右栏 — 委派 Brief 直接渲染为整段文本（`Assigned tasks: - T1: …`、`Exit criteria the Lead will verify: - B1: …`、`Work autonomously inside this batch…`、`collab_task_progress`…） |
| 判定 | 这是 Fusion 特有合同，rc.5 无对应原生组件；但应结构化折叠而不是长文本 |
| M8-B 动作 | 经 `conversation.chat.node`（keyed）或 `conversation.chat.turnTail`（list）以**可信 Fusion 事件身份**渲染为可折叠卡片（UI-C05） |

### D-08 Handoff 卡片视觉自定义痕迹

| 项 | 内容 |
| --- | --- |
| 分类 | **Visual Hierarchy Mismatch** + **Unavoidable Upstream Limitation** |
| 证据 | `fusion-m7/05-approval-pending.png`（`⇥ 已委派协作智能体 已交付 / write the governed marker`）、`fusion-m7/09-final.png`（交付卡） |
| 上游限制 | **rc.5 不存在 "File Change Summary" 卡片**（64 个 client-ui 包中 `FileChange|ChangeSummary|filesChanged` 零匹配）。因此"参考原生文件变更摘要"在该版本无对应物 |
| M8-B 动作 | 按原生通用 Action Card / `turnTail` 的视觉惯例复刻；在差异矩阵中保留 `Unavoidable Upstream Limitation` 标记（UI-C06） |

### D-09 运行控制使用 Unicode 文字符号

| 项 | 内容 |
| --- | --- |
| 分类 | **Spacing / Typography / Icon Mismatch** |
| 证据 | `fusion/fusion-02-composer.png`、`fusion-06-running.png` — 暂停为 `❙❙`、停止为 `■`（文字符号） |
| 原生参考 | 原生 `IconButton` + 图标集 + Tooltip |
| M8-B 动作 | 改用原生 IconButton / 图标 / Tooltip / 主题 token（UI-C04/UI-C05） |

### D-10 Global Plan 与原生 TodoPanel 的层级差异

| 项 | 内容 |
| --- | --- |
| 分类 | **Native Component Not Reused** |
| 证据 | 原生：`native/nui-06-todo-panel.png`、`native/nui-01c-composer-dark.png` — `任务 1 已完成 · 1 进行中 · 1 待处理` 折叠条 + 展开的清单；Fusion：`▶ 任务 0/1 项已完成` |
| 判定 | rc.5 **有**原生 TodoPanel（`conversation.input.dock` 的 `id: 'todo'` 条目），Fusion 应复刻其折叠条与计数结构，而不是另造简单 HTML 折叠条 |
| M8-B 动作 | 依原生源码复刻折叠条与计数（UI-C03）；只读、默认折叠、不写原生 todo 存储 |

### D-11 Sidekick 工作台与原生右栏

| 项 | 内容 |
| --- | --- |
| 分类 | **Fusion-specific Requirement**（A2 右栏布局已接受） |
| 证据 | `fusion-m7/04-sidekick-pane.png`、`06-sidekick-and-files.png`、`07-sidekick-hidden.png` |
| 判定 | 右栏 tab 与原生 `sidebar.right.pane.tab` 机制一致，可与 Files 共存；缺的是面板头部、历史选择器、只读 composer 与原生状态层级 |
| M8-B 动作 | 对齐原生 `dsh-client-ui-subagent` 面板结构（UI-C05） |

## 5. 未采用更高优先级方案的实际原因（§13 要求）

| 组件 | 未采用 P1/P2 的原因 | 采用 |
| --- | --- | --- |
| 模型角色子面板 | `ModelSelect` 组件未从 rc.5 包入口导出；整槽遮蔽会连带丢失 `.label` / `.options` 子槽并破坏其他插件 | P2（`conversation.input.model.options`）+ P3（子面板视觉） |
| Global Plan 折叠条 | 原生 `TodoPanel` 是 `conversation.input.dock` 的内部条目，不导出，也无内容替换接口 | P3（依真实原生源码复刻） |
| Fusion 统计 | 无独立 Stats Slot；`ContextMeter` 硬编码；`ActivityPill`/`UsagePill` 是可复用 pill 机制 | P2（`conversation.composer.dock` 的 id 条目）+ P3（视觉） |
| Handoff 卡片 | 上游无 File Change Summary；`conversation.chat.node` 的 key 是封闭 union | P3 + 需要类型安全的 `turnTail`/声明合并 |
| Sidekick 面板 | 原生 subagent 面板未作为可复用组件导出 | P2（右栏 tab 机制）+ P3（面板内部视觉） |

## 6. 结论

| 项 | 判定 |
| --- | --- |
| 真实原生参考（NUI-01～07） | **CAPTURED**（含 dark 与 en-US 对照） |
| 真实原生参考（NUI-08/09/10） | **A-03：PARTIAL / NOT CAPTURED** → **FC-Final：NUI-08 与 NUI-10 已补采**（NUI-09 上游无 File Change Summary，保持不可复用说明） |
| 真实 Fusion 对照 | **CAPTURED**（含审批、Sidekick、Files、Handoff、连接状态） |
| Fusion 暂停/Recovery、历史、插件设置 | **A-03：NOT CAPTURED** → **FC-Final：已补采 Pause / Recovery / Sidekick 历史 / Fusion 配置页**（Pause→Resume 另见 M8A-V10-F1） |
| 视觉差异矩阵 | **DELIVERED**（D-01～D-11，含分类与 M8-B 动作） |
| 复用优先级理由 | **DELIVERED**（§5） |
| 截图计数 | **A-03：43 条编目 + 8 张探索帧 = 磁盘 51 张**；FC-Final 补采截图另计，见最终验证证据附件 §6 |
| 环境与清理 | **VERIFIED_CLEAN** |
| 视觉参考接受 | **ACCEPTED AS FOUNDATION（MD-03）**；Final UI Acceptance = **DEFERRED TO M8-B** |

**A-03 判定：PASS WITH RECORDED GAPS（历史）。** 核心对照已用真实截图冻结；当时未捕获项已由 FC-Final 补齐或如实保留限制。维护者已于 2026-12-03 将视觉参考定为 **ACCEPTED AS FOUNDATION**；最终 UI 验收 = **DEFERRED TO M8-B**，G8-03 仍未通过。

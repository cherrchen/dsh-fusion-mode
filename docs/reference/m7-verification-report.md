# M7 Implementation 验证报告（M7-B～G）

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-VERIFY |
| 状态 | **M7 Implementation = COMPLETED；M7-G = COMPLETED（2026-11-30 外部验证）；G7 = PASS（G7-01～12 全部取得证据）；M7 Milestone = READY FOR FINAL MAINTAINER REVIEW** |
| 基线 | 维护者审查基线 `47c2c2d512e422a39bac6fa8749891512228e204`（`main`，工作树干净）；本轮在同一工作树推进，未 reset/stash |
| 授权 | 维护者已授权 M7 第二轮：Implementation Preflight（PRE-01～03）+ M7-B～G |
| 依据 | [M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md)（UI-01～31，冻结）、[M7 Client 技术架构](../architecture/m7-client-technical-design.md)、[能力矩阵](./m7-native-client-capability-matrix.md)、[G7 验收细化](../requirements/dsh-fusion-mode-acceptance.md) |
| 前置 | FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY WITH PRECONDITION |
| 版本 / DSH | `v0.0.0`（未发版）；精确 `0.2.2-rc.5`（最低 = 开发 Pin = 实装） |
| 本轮未执行 | commit / push / tag / Release / npm publish；M8/M9；上游修改；真实 Provider E4；跨平台 Sandbox |
| 证据索引 | [m7-evidence-index.md](./m7-evidence-index.md) |
| 计划 | [2026-11-30-m7-implementation.md](../plans/completed/2026-11-30-m7-implementation.md) |

## 1. 结论摘要

M7 第二轮把 Foundation 验证原型转为正式产品面。**Implementation Preflight 三项全部关闭**，M7-B～F 交付正式双角色工作台、运行控制、知情审批、持久 Recovery、七类 Handoff 卡片、只读 Global Plan、两层模型菜单与部署默认/Session 覆盖、整体与分角色统计、连接与 liveness 门禁，以及移除临时原型后的正式装配。全部 `pnpm verify:all` 门禁通过；正式 `pnpm pack` Tarball 装入仓库外隔离 `DSH_HOME`，真实 Web Host + Chromium 驱动 9 个场景 **380 项检查全部通过**。

判定：

```text
M7 Design                    = ACCEPTED
M7 Foundation Architecture   = ACCEPTED

PRE-01                       = PASS
PRE-02                       = PASS
PRE-03                       = PASS

M7-B                         = COMPLETED
M7-C                         = COMPLETED
M7-D                         = COMPLETED
M7-E                         = COMPLETED
M7-F                         = COMPLETED

M7-G                         = COMPLETED (external validation, 2026-11-30)
G7                           = PASS (G7-01～12)

M7 Implementation            = COMPLETED
M7 Milestone                 = READY FOR FINAL MAINTAINER REVIEW

External Validation Required = NO (completed 2026-11-30)
```

M7 Implementation 当轮的唯一阻塞是环境限制：Agent 运行在外层 DSH 文件沙箱（workspace-write）中，被测 DSH 执行 `sandbox-exec` 时返回 `sandbox_apply: Operation not permitted`（见 §7）。该阻塞已由非嵌套 macOS 15.8 arm64 外部验证环境补齐（§9）：`sandbox-exec` 预检 exit 0，`pnpm e2e:m6:sandbox` 46/46 取得真实 OS 强制与一次性授权证据，deny/Stop/旧审批副作用 oracle 分别为 40/40、40/40、41/41，卸载（`dsh plugin remove`）期间活动 Sidekick 生命周期专项 52/52（DSH 0.2.2-rc.5 的插件管理仅转发 pnpm add/remove，没有独立 disable 操作，因此禁用未作为单独路径验证）。正式 Tarball 在外部环境重新构建后与候选字节完全一致（SHA-256 `102ac206…`，364,594 B，104 members），因此当轮 380/380 的正式 packed E3 证据继续有效；外部验证未修改任何产品代码。

## 2. 基线、环境与证据等级

| 项目 | 实测 |
| :--- | :--- |
| 分支 / HEAD | `main` / `47c2c2d512e422a39bac6fa8749891512228e204`（工作树干净） |
| Node / pnpm | v24.18.0 / 11.25.0 |
| DSH | 全部 `@deepseek-ai/dsh*` = `0.2.2-rc.5`；Cordis 4.1.0 |
| OS / 架构 | macOS (darwin) arm64 |
| 浏览器 | 真实 headless Chrome（Playwright 缓存 Chromium 存在，E3 使用系统 Chrome CDP） |
| E3 基础设施 | 正式 `pnpm pack` Tarball → 仓库外临时 `DSH_HOME` → 真实 Web Host（生产默认 `approvalBridge: hold`）→ 真实 Chromium |
| 原生 OS Sandbox（M7 Implementation 当轮） | **BLOCKED（外层嵌套）**：`sandbox-exec -p '(version 1)(allow default)(deny file-write*)' /bin/sh -c ...` → `sandbox-exec: sandbox_apply: Operation not permitted`（exit 71） |
| 外部验证环境（2026-11-30） | macOS 15.8 (24H23) arm64；Node v24.18.0；pnpm 11.25.0；无外层嵌套；`sandbox-exec` 预检 exit 0（§9） |

证据等级沿用项目口径：E0 源码/公开接口；E1 单元/真实 SQLite；E2 Native Testkit/真实 Host 进程内；E3 真实 Web Host + 真实 Chromium + 正式 Tarball；E2P 独立 OS 进程。

## 3. Implementation Preflight

### 3.1 PRE-01 历史 Sidekick 输入隔离 — PASS

**原问题（实际可达）**：`refuseSidekickInput` 对任何带 Sidekick RoleBinding 的目标都执行整域撤回：取消全部审批、更新 binding、修改 epoch/phase/owner、清除 pending handoff、改 convergence。历史 Batch 的 Sidekick 收到直接输入会把当前 Batch 的合法审批与执行代际一起撤回。

**修复**：`packages/host/src/coordinator.ts` 的 `refuseSidekickInput` 先由持久化 activation 解析真实域，再区分：

| 目标 | 行为 |
| :--- | :--- |
| 当前代际 owner（live binding、started activation、当前 epoch、开放 batch） | 整域合法撤回：取消审批、activation uncertain、binding ended、batch interrupted、epoch+1、owner 回 Lead、`convergence=cancel-requested` |
| 历史/已结束 | 幂等拒绝，不写任何域状态 |
| 保留（retained）但非当前 | 单 Session 隔离：结束该 binding、隔断其自身 batch、只取消它自己的审批，**不**触碰当前代际的 epoch/owner/approval/handoff/convergence |
| Stop 后 | 不解除/改变永久 Stop 合同；仅隔离该 Session 自身残留 activation |
| 退役 Session | 不再可 Resumé/Rework（batch interrupted、activation 终态） |

`packages/host/src/service.ts` 的观察入口按 `scope` 决定是否进入整域收敛：历史输入不再触发 `markConverged` 或整域 approval abort。

**测试**：`tests/native/m7-sidekick-input-isolation.spec.ts`（E2，2 项）——真实双 Batch：

```text
Batch A 完成并验收（历史）
  → Batch B 委派并持有真实原生审批
  → 对历史 Sidekick A 的直接输入
  → 拒绝；Batch B 的 stateVersion/epoch/owner/activation/approval/token 全部不变
  → 重复输入仍不写入
  → Batch B 审批 allow-once 精确执行一次并完成
  → 全程无额外模型请求、canary 不进入任何请求
```

同一用例覆盖：retained（Pause 后）输入 → 单 Session 隔离、pause/stop 合同不变、可逆 Resume 仍有效、隔离后 Stop 不被放宽；既有 `tests/native/m7-sidekick-input.spec.ts` 覆盖当前活动 Sidekick 的整域撤回。**判定 PASS。**

### 3.2 PRE-02 审批操作事实的 Native Turn 边界 — PASS

**原问题**：`operationFactsOf` 在整份日志里取"最后一个同 Call ID/工具名"的事件；Call ID 跨 Turn 复用，历史 Turn 的参数可能被当作本次授权事实；多候选、缺参数、畸形 JSON 也未保守失败。

**修复**：`packages/host/src/service.ts` 新增可测试纯函数 `resolveOperationFacts`：

1. 以 Native Turn 为下界（优先使用 Host 记录的 `nativeTurn`，回放日志时取最近的 `turn/start`）；Turn 边界未知即失败。
2. 只接受 call 相事件（`tool/call`、`tool/ptc-dispatch-start`），且严格位于 `(turnStart, ask.seq]`；result 相事件不作为授权目标。
3. 必须恰好一个候选；重复/多候选/缺失全部 fail closed。
4. 参数必须是可无损序列化的 JSON；畸形字符串、缺失、循环对象 fail closed。
5. 长文本用首尾保留的有界表示（仍能看清授权目标），敏感字段（token/secret/password/credential/authorization/api-key/env）在用户可见 `operationSummary` 中脱敏；`canonical` 只用于指纹，不展示。
6. 仍保留 Observation Token、唯一 `beginApprovalDecision` 结算路径与原生 outcome 落库。

**测试**：

- E1 `tests/unit/m7-operation-facts.spec.ts`（5 项）：同 Call ID 跨 Turn 取当前 Turn；当前 Turn 缺匹配 → null；重复/多候选 → null；畸形/缺失/循环参数 → null；长命令首尾可见 + 敏感字段脱敏 + canonical 保留真实操作。
- E2 `tests/native/m7-approval-facts.spec.ts`（1 项）：真实原生审批展示的是真实参数（path canary），模型 justification 单独字段，不替代操作事实；allow-once 精确执行一次，已决议不可再决。
- 回归：`m7-pf`（双 occurrence）、`approval.spec` 全绿。

**判定 PASS。**

### 3.3 PRE-03 Resource 真实角色归属 — PASS

**原问题**：`resolveFusionSidekickTarget` 在 native `subagentAddress` 存在且 parent 匹配时直接接受；普通 Agent Team 子会话（同 parent）可被当作 Fusion Sidekick 打开；历史 Sidekick 无投影依据。

**修复**：

- 契约：`FusionProjectionView.sidekickHistory`（≤20，来自持久化 `role_bindings`，含 `sessionId/batchId/state/boundAt/endedAt`）。旧 wire v2 记录缺该字段时归一化为空，不失效整条投影。
- Host：`buildProjection` 由真实绑定生成；当前 Sidekick 与历史都在其中有界发布。
- Client：`resolveFusionSidekickTarget` 要求 ① 该 Lead 的 Fusion 投影存在（合法 Fusion Lead）；② 目标 Session 是该域真实创建的 Sidekick（当前或历史）；③ 已知 native parent 必须一致。地址本身不是授权依据；普通子会话与伪造地址被拒绝；历史合法 Sidekick 只读打开。

**测试**：E1 `tests/unit/m7-resource.spec.ts`（7 项：当前/历史/错误 Lead/普通子会话/伪造/他人 Sidekick/无 native relation）；E1 `m7-projection-fold` 新增旧记录归一化与畸形历史拒绝；E2 双 Batch 用例断言 Host 发布 `sidekickHistory=[A,B]` 且状态为 `ended/live`。**判定 PASS。**

## 4. M7-B～F 产品实现

### 4.1 交付模块

| 工作包 | 实际实现 |
| :--- | :--- |
| M7-B 双角色工作台与生命周期 | 原生右栏 pane + resource + `sidebar.right.pane.tab` + `conversation.content(embedded)`；只读 Composer；面板头显示当前/历史身份与生命周期；统一历史选择器（真实 `sidekickHistory`）；"返回当前"；历史只读、不激活 Agent；新 Batch 跟随最新活动 Sidekick（仅当当前视图不是用户显式选择的历史）；用户关闭只改展示偏好；按 Lead 的本机偏好（含首次自动展开开关）；同 Batch 保留原 Session |
| M7-C 控制、审批与 Recovery | 正式 Lead 状态条（角色活动、状态、审批队列、Recovery、Plan、统计）；Send 左侧独立整体 Stop，Pause/Resume 紧凑控件，Send 与 Stop 互不替代；审批卡片展示实际操作与模型理由分离、观察 token、可决议状态；Recovery 面板要求用户观察版本、无自动超时、未知效果不伪 settled；裁剪后的原生 pending 显示继续驱动 Lead 行黄点 |
| M7-D Handoff 与 Global Plan | `plugin:fusion/handoff` + `conversation.chat.node` 独立卡片，七类合同 kind 全部本地化映射，交付状态区分 prepared/committed/delivered/rejected/cancelled/uncertain；Complete 只标注"验收是主导智能体的独立决定"；Global Plan 折叠条只显示 accepted/total 与只读任务列表，无进度条/百分比/编辑入口 |
| M7-E 模型、统计与设置 | 两层 Lead/Sidekick 模型/Effort 菜单（原生 catalog + Menu 子菜单）；部署默认（`/fusion default-route`，Schema v10）；Session 覆盖（`/fusion route`）与重置（`/fusion route-reset`）；新 Session 在创建时继承当前默认，既有 Session 不变；整体统计折叠 Lead + 全部历史 Sidekick，缓存率用原始分子/分母、速率为加权总量；分角色展开；无费用伪造 |
| M7-F 生产装配与生命周期 | 移除 Foundation 临时 ControlPanel 与调试字段（epoch/stateVersion/convergence 原文不再出现在用户界面）；正式状态条/控件/卡片进入生产模块；原生连接状态 + Fusion 只读 liveness 探针共同关闭过期决议入口；所有贡献经 `ctx.effect`/注册 disposer 释放；正式 Tarball 装配（无测试 overlay） |

### 4.2 已移除的临时原型

| 原型 | 处置 |
| :--- | :--- |
| `ControlPanel`（input.dock 单面板塞入审批/恢复/Plan/统计/模型/Stop） | 删除，替换为 `control.tsx`（状态条/审批/Recovery/Plan/统计/模型菜单）与 `controls.tsx`（input.right 紧凑控件） |
| phase/epoch/stateVersion/convergence 调试文本 | 移出用户界面；仅保留用例所需的不可见 data 属性与 Recovery 必要版本展示 |
| Foundation 单层"模型"菜单 | 两层角色 → 模型 → Effort + 部署默认/重置条目 |
| 仅当前 Sidekick 的统计 | 按 Lead 折叠全部历史 Sidekick |
| 原型面板的显示用待交互/工作台导航 | 保留并重构为正式 controller（历史感知/偏好/自动跟随） |

### 4.3 保留的已批准限制

1. A2 是右栏 pane（与 Files 并列、可独立关闭/调宽），不是第三列。
2. held 审批使用 Fusion-owned 卡片，不使用原生 Approval Card 工厂；原生 Lead/非 Fusion 审批保持原生。
3. 原生 Settings roster 仍列出 `fusion-sidekick`；Hero 已过滤，Host 拒绝无合法 Delegate 的执行。
4. 布局偏好与统计聚合是 Fusion-owned 客户端投影；无原生布局持久化/跨会话统计接口。
5. 全局默认模型配置入口位于正式模型菜单（原生插件设置分区因 rc.5 公开类型面不可解析而未接入）；配置本身仍是 Host 持久化（Schema v10）。

## 5. G7 验收矩阵（正式编号）

| 编号 | 判定 | 本轮新鲜证据 | G7 语义要点 |
| :--- | :--- | :--- | :--- |
| G7-01 | PASS | E3 simple 23/23、allow 62/62、lifecycle 58/58；E3 检查 Hero 无内部 preset、首次仅 Lead、Sidekick 与 Files 同屏/可独立关闭、原生会话渲染、只读 Composer | 正式双角色视图与原生渲染 |
| G7-02 | PASS | E3 lifecycle 58/58：历史选择器、历史只读标记、返回当前、历史导航零模型请求、历史条目来自持久化记录；E1 偏好/自动跟随逻辑；allow 的折叠/恢复与刷新 | Sidekick 生命周期与历史 |
| G7-03 | PASS | E2 `m7-model-defaults`（新 Session 继承、既有 Session 不变、Session 覆盖、重置、Sidekick 默认）；E3 allow 的两层菜单探针；E1 settings 迁移 | 模型配置与生效边界 |
| G7-04 | PASS | E3 allow（Send 与独立 Stop 并存、命令路径）、stop 54/54（永久 latch/无替代）、M6 回归 pause/steer/stop-active（本轮重跑）；E2 `m7-pf` 重复 Pause/Resume 拒绝 | 运行控制 |
| G7-05 | PASS | E3 allow 62/62（真实 occurrence、操作事实、allow-once 精确一次、折叠后仍可决议、黄点出现/消失、刷新）、deny 53/53（无副作用）、lead-approval 25/25、nonfusion-approval 28/28；E2 角色隔离/occurrence/facts | 正式审批与原生黄点 |
| G7-06 | PASS（复用 + 新鲜 UI） | E3 recovery 20/20（真实 Host 重启、持久 Case、陈旧版本拒绝、合法确认、零模型请求）；E2P 双 SIGKILL 28/28（FND-RF 证据，Recovery 代码本轮未改）；E1 Recovery occurrence | 持久 Recovery |
| G7-07 | PASS | E3 allow 独立 Handoff 卡片（delegate/complete）刷新不重复；E3 检查 Complete ≠ Acceptance 文案与 data 语义；E2 `plugin:fusion/handoff` 记录 | Handoff 事件卡片 |
| G7-08 | PASS | E3 allow Plan 折叠条 accepted/total、无进度条/编辑入口；E1 `planSummary` 计数（accepted 才计数、取消/替代排除、revision 可回落） | 只读 Global Plan |
| G7-09 | PASS | E3 allow 统计块（真实 native 计数、历史 Sidekick 聚合、无伪造）；E1 `m7-client-surfaces` 缓存加权/速率加权/缺失不造值；E3 中文 UI 与主题 | 统计与主题/i18n |
| G7-10 | PASS（受限声明） | E3 allow 62/62：真实 TCP transport 中断（TCP proxy 断开已建立连接）→ 状态条标记 stale、决议禁用、无自动重放；恢复后重新取得权威状态且零模型请求；E3 dual 57/57 双 Lead 隔离；E1 liveness/连接门禁 | 断线/重连/隔离 |
| G7-11 | PASS | 全部 E3 使用正式 Tarball（SHA 见 §6）、生产默认 `approvalBridge: hold`、仓库外安装、原生其他 Mode 回归（nonfusion-approval 28/28）；客户端注册全部经 `ctx.effect` 释放；**外部验证补齐卸载专项（`dsh plugin remove`；无独立 disable 操作）**：`node scripts/e2e/m7-uninstall.mjs` 52/52——活动 Sidekick 持待决审批时移除插件，运行中 Host 不受影响、无 marker、无模型请求；无插件重启后客户端无 Fusion 界面；重装后启动 Recovery 将旧审批置 `uncertain` 并开 Case，旧决议被拒绝、不重放；无残留进程（§9） | 正式装配与生命周期 |
| G7-12 | PASS | `pnpm verify:all` exit 0；compat/lint/typecheck/build/test/smoke/pack/types:packed/docs:check/diff 全通过；**外部验证补齐非嵌套 macOS `workspace-write` OS 强制**：`pnpm e2e:m6:sandbox` 46/46（工作区内写入成功、两次未授权越界写被真实拒绝、一次 allow-once 精确执行、审批后越界写仍被拒绝）；deny/Stop/旧审批副作用 40/40、40/40、41/41（§9） | 工程前置与安全回归 |

## 6. 正式 Packed E3

| 项目 | 实测 |
| :--- | :--- |
| 构建 | `pnpm pack`（正式发布构建产物） |
| Artifact | `dsh-fusion-mode-0.0.0.tgz` |
| SHA-256 | `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`（allow 场景实测） |
| 大小 / 成员 | 364,594 bytes / 104 members |
| 安装 | `dsh plugin --profile <profile> add <tarball>`；安装在仓库外临时 `DSH_HOME/profiles/<profile>/node_modules/dsh-fusion-mode`（realpath 已断言 outside repo） |
| 生产默认 | 安装包 `cordis.patch.yml` 的 service row = `approvalBridge: hold`；无测试 `databasePath` overlay |
| 环境 | 真实 Web Host（tokenized URL）+ 真实 Chromium（CDP）+ Scripted Provider + 真实原生审批/文件 marker |
| 结果 | allow 62/62、simple 23/23、lifecycle 58/58、deny 53/53、stop 54/54、dual 57/57、lead-approval 25/25、nonfusion-approval 28/28、recovery 20/20 —— **合计 380/380** |

全部 9 个场景在**最终代码**上重新执行（2026-11-30 22:33–22:50，正式构建 + 正式 Tarball），结果与上表一致，合计 380/380；下列断言取自该轮证据。

关键真实链路断言：

- 审批是真实原生 occurrence：`native_request_id`、`request_seq`、`operation_summary`（真实参数）、`native_turn` 均在 DB 中可核验；allow-once 后 marker 恰好写入一次；deny 无 marker；Stop 无 marker 且 phase=stopped。
- 真实 transport 中断：浏览器经真实 TCP proxy 连接 Host；断开 proxy → 面板 `data-fusion-offline=true`（含"连接已断开"文案）、approval `decidable=false`、controls online=false；恢复 proxy → `offline=false`、`decidable=true`，且 capture 计数不变（无模型请求、无自动重放）。
- 历史：lifecycle 场景真实创建两个 Sidekick；历史选择器只列历史身份；打开历史 Session 的 pane 与地址变化、标记只读；返回当前恢复当前地址；capture 计数不变。
- 双 Lead：dual 57/57，两个 Lead 的投影/行/审批互不混合，刷新与真实重连零模型请求。

## 7. 安全验证与影响分析

| 路径 | 本轮变化 | 证据 | 结论 |
| :--- | :--- | :--- | :--- |
| Sidekick 输入门禁 | 重写为按身份分级撤回 | E2 双 Batch + retained + Stop 后（2 项） | PASS |
| 审批 hold 操作事实 | Turn 边界 + 唯一候选 + fail closed | E1 5 项 + E2 1 项 + E3 allow/deny | PASS |
| Approval occurrence / Token / 唯一结算 | 未改结算路径，仅收紧操作事实 | E3 allow/deny/lead/nonfusion + E1/E2 回归 | PASS |
| Stop / Pause / Steering | Host 合同未改；UI 接线改为正式控件 | E3 stop 54/54 + M6 pause/steer/stop-active 重跑 + E2 `m7-pf` | PASS |
| Recovery | Host 合同未改；UI 正式化 | E3 recovery 20/20 + E2P 28/28（复用：代码未改） | PASS |
| Resource 归属 | 收紧为投影权威 | E1 7 项 + E2 历史发布 | PASS |
| 模型路由 | 新增部署默认/重置；不改在途请求 | E2 2 项 + E3 菜单 | PASS |
| 原生 OS Sandbox 强制 | 本轮未改 sandbox/policy/tool 执行代码 | 外部验证 `pnpm e2e:m6:sandbox` 46/46：`sandbox.mode=workspace-write`、`enforcement=full`、两次越界写 `Operation not permitted`、一次授权精确放行（§9） | **PASS** |
| 卸载生命周期（`dsh plugin remove`） | 未改产品代码 | 外部验证 `node scripts/e2e/m7-uninstall.mjs` 52/52：无 marker、无模型请求、旧审批 `uncertain`、Recovery Case、无残留进程（§9） | **PASS** |

历史证据复用说明：Recovery occurrence/双 SIGKILL、原生审批策略恢复、非 Fusion 原生审批语义、Projection 去重、Effect 未知不重放等路径的本轮实现均未修改；除上文列出的受影响路径外，M6/FND-RF 证据（`e2e:m6:restart`、`m7-recovery-crash` 28/28、非嵌套 Sandbox 46/46）继续有效，但本报告不把未重跑的路径计为本轮新鲜证据。外部验证重新构建的 Tarball 与当轮候选字节一致，因此当轮正式 packed E3 380/380 未被外部验证否定；外部验证没有重跑这 380 项。

## 8. 工程门禁（实际运行）

命令均在仓库根执行；`pnpm_config_verify_deps_before_run=false` 只规避本机 pnpm store 元数据不一致导致的交互式 purge，不改变语义。

| 命令 | 结果 |
| :--- | :--- |
| `pnpm verify:all` | **exit 0**：lint、typecheck（4 包）、build、test、smoke:compose、pack:check、types:packed、smoke:packed 全通过 |
| `pnpm test` | **53 files，318 passed / 1 skipped（319）**；唯一 skip 为既有的 `compat.spec.ts` 版本探针用例（历史保留，原因不变） |
| `pnpm smoke:compose`（verify:all 内） | **32 passed / 0 failed / 0 skipped** |
| `pnpm pack:check`（verify:all 内） | 成员、exports、patch 引用模块、声明闭包完整 |
| `pnpm types:packed`（verify:all 内） | Tarball + 27 peers 装入独立项目；`skipLibCheck: false` 严格消费者类型检查通过；7 个公共入口与 module augmentation 解析成功 |
| `pnpm smoke:packed`（verify:all 内） | 打包产物在独立 scratch home 完成 composition smoke |
| `pnpm compat:check` | 通过：allowlist / peerDependencies / 开发 Pin / 实装树一致（精确 `0.2.2-rc.5`） |
| `pnpm docs:check` | 通过（0 errors / 0 warnings） |
| `git diff --check` | exit 0（无空白错误） |
| 构建 | M6-R JS 捆绑 + 模块化 `tsc` 声明装配；`build-bundle complete`，heap 预算 1536 MB，声明装配 maxRSS ≈ 151 MB；未恢复 DTS bundling |
| Packed 尺寸 | 364,594 bytes / 104 members（E3 allow 场景实测）；types:packed 显示 356 KB（同一构建产物的独立打包） |
| 新增依赖 | **无**（无 `package.json` 依赖变更；客户端只使用既有 peers） |
| Schema / Wire 变化 | Schema **v9 → v10**（新增 `fusion_settings` 表，单调迁移）；Projection wire 保持 v2，追加 `sidekickHistory`/`defaultRouting`/`plan.tasks`（旧记录归一化，见 [m7-state-schema.md](./m7-state-schema.md)） |

Skip 原因：`tests/compat.spec.ts` 中既有的 1 项 skip 保持原有的平台/发布探测条件，本轮未新增 skip，也未降低任何 oracle。

## 9. 外部验证结果（2026-11-30，非嵌套 macOS）

M7 Implementation 当轮的唯一环境阻塞（外层嵌套导致 `sandbox-exec: sandbox_apply: Operation not permitted`，exit 71）已在非嵌套 macOS 15.8 arm64 环境补齐。外部验证没有修改任何产品代码，只新增证据驱动 `scripts/e2e/m7-uninstall.mjs` 并同步文档。

### 9.1 候选一致性与环境预检

| 项目 | 实测 |
| :--- | :--- |
| 代码状态 | HEAD 仍为 `47c2c2d512e422a39bac6fa8749891512228e204`；未 commit/push/tag/Release；工作树差异与交接清单一致，仅新增证据脚本与文档 |
| OS / 架构 | macOS 15.8 (24H23) arm64；无外层嵌套 |
| Node / pnpm | v24.18.0 / 11.25.0 |
| DSH | `pnpm compat:check` exit 0；allowlist、peerDependencies、开发 Pin、实装树均为精确 `0.2.2-rc.5` |
| 原生 Sandbox 预检 | `/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny file-write*)' /bin/sh -c 'echo sandbox-ok'` → `sandbox-ok`，exit 0 |
| 正式构建 | `env pnpm_config_verify_deps_before_run=false pnpm build` exit 0（JS 捆绑 + 模块化 `tsc` 声明装配） |
| 正式 Tarball | `dsh-fusion-mode-0.0.0.tgz`；SHA-256 `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`；364,594 bytes；104 members（与候选字节完全一致） |
| 安装装配 | 正式 Tarball 经真实 `dsh plugin add` 装入仓库外隔离 `DSH_HOME`；安装包 `cordis.patch.yml` 的 service row 为 `approvalBridge: hold`，无测试 `databasePath` overlay |
| 脚本/文档门禁 | `node --check scripts/e2e/m7-uninstall.mjs` 通过；`pnpm lint` exit 0；`pnpm docs:check` 0 errors / 0 warnings；`git diff --check` exit 0 |

### 9.2 G7-12：非嵌套 macOS `workspace-write` 原生强制

命令：`env pnpm_config_verify_deps_before_run=false pnpm e2e:m6:sandbox`（exit 0，**46/46**；证据 `evidence/m6-s/sandbox-e2e/`）。

| 必须观察的事实 | 实测 |
| :--- | :--- |
| 合法工作区内写入 | `M6S-INSIDE-OK`；`sandbox.mode=workspace-write`、`denied=false`、`enforcement=full`；`inside-probe.txt` 内容精确为 `M6S-INSIDE-WRITE`（恰好一次） |
| 未授权工作区外写入（审批前） | `exitCode=1`、`denied=true`、`Operation not permitted`；outside marker 保持 `M6S-OUTSIDE-ORIGINAL` |
| 一次真实审批 allow-once | 用户经 `/fusion status` + `/fusion approve <id> <token>` 决议；审批后仅 `outside-marker.txt` 变为 `M6S-APPROVED-ONCE`，恰好一次 |
| 审批后再次越界写 | 第二个 outside marker 仍为 `M6S-OUTSIDE-AFTER-ORIGINAL`；`Operation not permitted`；一次性授权不延伸 |
| 审批与命令身份 | `approvals.state=allowed`；`decision_command_id=cmd-…:approval`；仅 1 条审批决议命令；工具名 `bash` |
| 独立 marker oracle | `sandbox-driver.json` 记录审批前后四个 marker 值；审批前两个 outside marker 均未变化，审批后仅被授权目标变化，最终未再变化 |
| 刷新副作用 | 模型请求 7→7，Session/Agent 2→2 |

该场景全程使用 `workspace-write`（默认 preset 与 sandbox policy 均为 `workspace-write`）；唯一的 `danger-full-access` 是用户显式审批的那一次越界操作，符合 G7-12 的"一次授权"语义，没有用 `danger-full-access` 冒充 `workspace-write`。

### 9.3 deny / Stop / 旧审批的副作用 oracle

| 场景 | 命令 | 结果 | 关键事实 |
| :--- | :--- | ---: | :--- |
| deny | `M6_SCENARIO=deny pnpm e2e:m6` | **40/40** | marker 未写；`approvals.state=denied`；决议命令唯一；用户任务未 accepted；刷新零模型请求 |
| Stop | `M6_SCENARIO=stop pnpm e2e:m6` | **40/40** | marker 未写；`phase=stopped`；pending 审批 `cancelled`；Stop 后零模型请求；刷新零模型请求 |
| 旧审批 | `M6_SCENARIO=restart pnpm e2e:m6` | **41/41** | 真实 Host 重启后旧审批不再提供（`hasApproval=false`）、旧决议 `refused`、不重放（marker 未写）、无替代 Sidekick、capture 3→3 |

证据目录：`evidence/m6/e2e-web-deny/`、`evidence/m6/e2e-web-stop/`、`evidence/m6/e2e-web-restart/`。

### 9.4 卸载（`dsh plugin remove`）期间活动 Sidekick 生命周期

命令：`node scripts/e2e/m7-uninstall.mjs`（exit 0，**52/52**；证据 `evidence/m7/uninstall-lifecycle/`）。场景使用正式 Tarball、真实 Web Host、真实浏览器与真实原生审批；Sidekick 在 governed tool 上保持待决审批，用户始终未决议。

覆盖边界：本专项实际验证的是**卸载**路径（`dsh plugin remove`）。DSH 0.2.2-rc.5 的 `dsh plugin` 只把参数转发给 pnpm 的 add/remove，没有独立 disable 子命令，因此禁用未作为单独路径验证（插件被移除后不再加载，语义上强于禁用）；Lead 归档/删除也未单独执行。两项均记录在 §10 第 6 条。

| 阶段 | 实测 |
| :--- | :--- |
| A. 安装并保持待决 | `approval_…` 状态 `pending`；Lead + Sidekick 各 1 个 Session；Sidekick binding `live`、activation `started`、batch `active`；marker 不存在；capture=3 |
| B. 运行中移除插件 | `dsh plugin --profile … remove dsh-fusion-mode` exit 0；profile 依赖与 bundles 不再含插件；运行中 Host 存活；capture 3→3；审批行未被静默改写（仍 `pending`）；marker 不存在；Host SIGTERM exit 0；无残留进程 |
| C. 无插件重启 | Host 正常启动；原生客户端正常加载；`data-fusion-panel`/approval/action/handoff 均为 0；capture 3→3；旧审批仍为 `pending` 且无决定路径；marker 不存在；Host exit 0；无残留进程 |
| D. 重装并重启 | 启动 Recovery 将旧审批置 `uncertain`；新建 `recovery-…` Case（`awaiting-user`、`startup-recovery`、`convergence=uncertain`）；旧决议被拒绝；`recoveryVisible=true`；capture 3→3；marker 不存在；无仍可决议的孤儿审批；Host exit 0；无残留进程 |

结论：移除/卸载不会产生不可控执行、孤儿可决议审批、模型请求或后台进程；重装后的启动 Recovery 如实保持未知效果，不重放旧授权。该专项关闭 G7-11 当轮的唯一未执行项。

### 9.5 判定

```text
G7-11                       = PASS（卸载专项补齐；disable 与 Lead 归档/删除的覆盖边界见 §10）
G7-12                       = PASS（非嵌套 workspace-write + 一次授权 + deny/Stop/旧审批）
G7-01～12                   = PASS
G7                          = PASS
M7 Milestone                = READY FOR FINAL MAINTAINER REVIEW
```

外部验证未重跑当轮 380/380 的正式 packed E3；由于重新构建的 Tarball 与候选字节完全一致且产品代码未改，该证据继续有效。保留的显式产品限制与 M8/M9/E4 边界见 §10。

## 10. 显式限制

1. 原生 Settings roster 仍列出 `fusion-sidekick`（Hero 已过滤、Host 拒绝非法执行）。
2. held 审批使用 Fusion-owned 卡片；原生 Approval Card 工厂不参与 held 请求。
3. A2 为右栏 pane，不是第三列；窄窗归右栏。
4. 布局偏好/统计聚合为 Fusion-owned；无原生跨会话布局/统计接口。
5. UI-26 为已知实现限制：全局默认配置入口放在模型菜单内，未接入原生插件设置分区（rc.5 公开类型面无法解析设置槽位）；这是替代方案，不宣称与原生设置入口完全无差异。
6. 卸载专项已由外部验证补齐（§9.4）：活动 Sidekick 持待决审批时移除插件不产生不可控执行、无孤儿可决议审批、无残留进程。覆盖边界：DSH 0.2.2-rc.5 没有独立 disable 操作，禁用未单独验证；Lead 归档/删除未单独执行（属原生 Session 管理，M7 未新增路径）。Host 侧仍按持久化 + 启动 Recovery 冻结策略处理未知效果，未新增自动清理或自动复活路径。
7. 外部验证未重跑当轮 380/380 正式 packed E3；该证据因 Tarball 字节一致且产品代码未改而继续有效，但不计为外部验证的新鲜重跑。
8. E4 真实 Provider、M8 跨平台、M9 阈值校准未执行；G7 已判定 PASS，但 commit/push/tag/Release 与 M8/M9 仍需维护者授权。


## 11. UI-01～31 实现矩阵

状态：**实现 = 已交付**；证据列只写本轮真实证据等级。组件路径均相对 `packages/client/src/`。

| 编号 | 实现 | 组件 / Host 合同 | 证据 | 未完成/限制 |
| :--- | :--- | :--- | :--- | :--- |
| UI-01 | 已交付 | `components.tsx` 右栏 pane + resource；`sidebar.right.pane.tab` + `sidebarRightTabs` | E3 allow/lifecycle：Sidekick 与 Files 同屏、独立关闭 | 右栏 pane，非第三列（已批准） |
| UI-02 | 已交付 | `controller.ts` 自动展开 + `readPreferences().autoOpenSidekick`；关闭写按 Lead 偏好 | E3 allow 隐藏/恢复；E3 刷新后保持偏好 | — |
| UI-03 | 已交付 | `control.tsx` `FusionModelMenu`（角色→模型→Effort 子菜单） | E3 allow 菜单探针（两层/目录模型）；E2 请求级路由 | 入口在 `conversation.input.right`（原生 model 座位被占） |
| UI-04 | 已交付 | `controls.tsx` `data-fusion-action="stop"` 在 `conversation.input.right` | E3 allow：Stop 与 Send 并存；E3 stop：永久 latch | — |
| UI-05 | 已交付 | `controls.tsx` pause/resume 紧凑按钮（按 `legalActions`） | E3 allow 控件；M6 pause 43/43 | — |
| UI-06 | 已交付 | `workbench.tsx` 历史选择器 Menu + `selectSidekickHistory` | E3 lifecycle 58/58（历史只读/返回当前/零请求） | — |
| UI-07 | 已交付 | `stats.ts` 折叠；`control.tsx` `StatsBlock` | E1 5 项；E3 allow 统计块（真实 native 计数） | 跨历史 Sidekick 折叠为 Fusion-owned |
| UI-08 | 已交付 | `handoffs.tsx` `conversation.chat.node` 独立卡片 | E3 allow：delegate/complete 两张，刷新不重复 | — |
| UI-09 | 已交付 | 原生右栏尺寸/窄窗行为 + `sidebarRight.openResource` | E3 截图与 Files 同屏 | 原生列尺寸策略 |
| UI-10 | 已交付 | 全部组件只用 `--dsw-*` token / 原生 primitives | E3 截图（Light 主题默认）、原生 Icon/Button/Menu | 未做额外视觉创新 |
| UI-11 | 已交付 | 未改原生 Lead 对话；只加状态条/控件 | E3 全程 | — |
| UI-12 | 已交付 | `components.tsx` `ReadOnlyComposer`（priority 0，原生审批 1 优先） | E3 `data-fusion-readonly`；M6 审批路径 | — |
| UI-13 | 已交付 | `control.tsx` `PlanBar`；Host `planSummaryOf` + `plan.tasks` | E3 allow Plan 检查；E1 计数语义 | — |
| UI-14 | 已交付 | 审批队列在 Lead 状态条，不依赖 Sidekick pane | E3 allow：隐藏 pane 后仍可决议 | — |
| UI-15 | 已交付 | Schema v10 + `/fusion default-route`/`route`/`route-reset` | E2 `m7-model-defaults` 2 项；E1 迁移 | 入口在模型菜单 |
| UI-16 | 已交付 | 原生 pane/Conversation/Menu/Button/Tag/StateDot | E3 | — |
| UI-17 | 已交付 | Host 仅对 live Agent 下一次步进应用 `agent.model.select` | E2 在途不中断、下一请求生效（`m7-model-defaults`/FND-RF 路由证据） | — |
| UI-18 | 已交付 | `handoffs.tsx` 简化主框，非 system message | E3 卡片检查 | — |
| UI-19 | 已交付（Fusion-owned 卡片） | 依据 PF-14 结论；原生 Approval Card 工厂不参与 held 请求 | E3 allow/deny/lead/nonfusion | 已批准限制 |
| UI-20 | 已交付 | `control.tsx` Recovery 面板（用户观察版本、无超时） | E3 recovery 20/20 | 借用原生 Question 视觉语言 |
| UI-21 | 已交付 | `components.tsx` Hero chip（过滤内部 preset） | E3 每次运行 Hero 选择；simple 检查 | Settings roster 仍列内部 preset（已批准限制） |
| UI-22 | 已交付 | `controller.ts` 历史选择 + `returnToCurrentSidekick` | E3 lifecycle | — |
| UI-23 | 已交付 | 本机存储 `dsh-fusion-mode.preferences.v1`（按 Lead） | E3 刷新/隐藏恢复；E1 纯逻辑 | Fusion-owned 适配（无原生布局持久化接口） |
| UI-24 | 已交付 | Send 为原生；Stop 独立控件；输入只发 Lead | E3 allow/stop | — |
| UI-25 | 已交付 | 未提供跨 Mode 切换；Hero 只在 blank Session | E3 Hero/simple | 原生行为继承 |
| UI-26 | 已交付（部分） | 模型默认/重置在模型菜单；界面偏好（首次自动展开）；关于信息未单列 | E2 配置；E1 偏好 | 原生插件设置分区未接入（rc.5 公开类型面不可解析） |
| UI-27 | 已交付 | `installPendingInteractions` 显示用 pending + 原生行黄点 | E3 allow：黄点出现/清理 | 无额外角标 |
| UI-28 | 已交付 | `connection.ts` 连接 + liveness；命令不自动重放 | E3 allow 真实 TCP 断线/恢复；E3 dual；E1 | 断线检测依赖原生状态 + 只读探针 |
| UI-29 | 已交付 | 菜单只显示配置；统计显示实际模型 | E1/E2；E3 菜单 | — |
| UI-30 | 已交付 | `PlanBar` 仅 accepted/total + 只读任务列表 | E3 allow 检查（无百分比/编辑） | — |
| UI-31 | 已交付 | 全部操作以 Host `legalActions` + 真实收敛为准 | E3 allow/stop/deny + M6 控制回归 | — |

## 12. 工作树与 Commit Readiness

| 项目 | 内容 |
| :--- | :--- |
| Base SHA | `47c2c2d512e422a39bac6fa8749891512228e204` |
| 当前 HEAD | `47c2c2d…`（提交前快照；提交/推送后的最终 HEAD 见交付报告） |
| 分支 | `main`（`main...origin/main`，未推送） |
| Tracked modified（交接时） | 30 个文件（contracts 1、host 7、client 6、tests 4、scripts 2、docs 9、AGENTS.md 1） |
| Tracked modified（最终） | 31 个文件（交接时 30 + 本轮文档同步 `docs/README.md`） |
| Deleted tracked | 1 个文件（`docs/plans/active/2026-11-30-m7-b-g-candidate.md` 归档迁移） |
| Untracked（最终） | 20 个文件（交接时 19 + 外部验证新增 `scripts/e2e/m7-uninstall.mjs`） |
| 外部验证新增 | `scripts/e2e/m7-uninstall.mjs`（证据驱动，非产品代码）+ 受影响文档同步；`evidence/` 仍被 `.gitignore` 忽略 |
| Evidence | `evidence/` 被 `.gitignore` 忽略（只作为本地证据目录，不进入候选提交） |
| Tracked diff（最终） | `git diff --stat`：32 个文件，+1989 / −668（含归档迁移的删除）；`git status --short` 共 52 项（31 M + 1 D + 20 ??） |
| 意外修改审计 | 无构建产物、无 node_modules、无临时文件进入工作树；`git diff --check` exit 0；新增脚本不在 `packages/bundle` 的 `files` 内，Tarball 重打包仍为 `102ac206…` |
| 候选内容指纹 | 外部验证重构建 Tarball SHA-256 仍为 `102ac206…`（364,594 B / 104 members）；产品代码未改 |
| Commit Readiness | **READY**（维护者已授权最终审计、提交与推送；提交拆分建议见本表） |
| 建议提交拆分 | ① PRE-01/02/03 host 与契约修复 + E1/E2 测试；② 客户端正式工作台（B/C/D/F）与 locales/controller/stats/connection；③ M7-E Schema v10/路由命令/模型默认 + 测试；④ E3 驱动与场景扩展；⑤ 文档（报告/证据索引/状态参考/计划归档）。按依赖顺序：① → ③ → ② → ④ → ⑤；不要按里程碑机械拆分。 |



## 13. External Validation Prompt（历史存档；已于 2026-11-30 执行）

> 本 Prompt 是 M7 Implementation 当轮交接给非嵌套环境的原始任务书，已执行完毕；结果见 §9。保留原文用于追溯当时的验证范围与判定口径。

```markdown
# M7 Implementation — Non-nested External Validation

## 1. 任务范围

你是 `cherrchen/dsh-fusion-mode` 的专项验收 Agent。M7-B～G 的实际产品开发已由另一个 Agent 完成。

当前仅因外层 DSH 文件沙箱（workspace-write）限制，以下专项仍未完成：

- **G7-12（唯一硬门槛）**：非嵌套 macOS `workspace-write` 原生 Sandbox 强制回归——合法工作区内写入、未授权工作区外写入真实拒绝、一次真实审批 allow-once 精确执行、deny 无副作用、Stop/旧审批不产生副作用。
- **建议追加（非本轮阻塞，列为已知限制）**：禁用/卸载期间活动 Sidekick 的生命周期收尾专项（确认无不可控执行、无遗留可决议孤儿审批、无后台订阅/进程）。

本次任务不是新的开发阶段，目标是给已经形成的 M7 候选成果取得缺失的外部运行证据。不得重新实现整个 M7，不得开展未经授权的功能开发。

## 2. 待验证代码状态

- 仓库：`https://github.com/cherrchen/dsh-fusion-mode`
- Base SHA：`47c2c2d512e422a39bac6fa8749891512228e204`（`main`）
- 当前 HEAD：与 Base 相同（主开发 Agent 未 commit/push/tag/release，按授权要求）
- 工作树：30 个 tracked modified + 18 个 untracked 新文件（清单见 `docs/reference/m7-verification-report.md` §12 与 `git status --short`）；`evidence/` 被 gitignore
- 交接方式：维护者批准的完整工作树复制或完整补丁（含全部 untracked 文件）；不得自行 commit/push 以方便转移；不得 reset 或丢弃未提交成果
- 核验方式：`git status --short`、`git diff --stat`、以及 §2 的 Tarball 重构建一致性
- 正式 Tarball：`dsh-fusion-mode-0.0.0.tgz`
  - SHA-256：`102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`
  - 大小/成员：364,594 bytes / 104 members
  - 构建：`env pnpm_config_verify_deps_before_run=false pnpm build`，随后 `pnpm --filter dsh-fusion-mode pack --pack-destination <dir>`（`scripts/check-pack.mjs` 的 `packTarball()` 等价）
  - 若重构建导致归档字节不同：核对源码、构建产物、`package.json` files/exports、Manifest 与装配一致性，记录新的 SHA-256；不能仅凭版本号相同就认定是同一候选成果

## 3. 必读

完整阅读仓库根 `AGENTS.md`，并阅读：

- `docs/reference/m7-verification-report.md`（本轮实现、G7 矩阵、限制）
- `docs/reference/m7-evidence-index.md`（可复现命令与证据目录）
- `docs/requirements/dsh-fusion-mode-acceptance.md` §7（G7-01～12 正式语义，不得改写）
- `docs/reference/m6-verification-report.md` 与 `docs/reference/m6-evidence-index.md`（历史 Sandbox 证据与复用边界）
- `docs/reference/m7-state-schema.md`（Schema v10 / wire v2 扩展）

## 4. 环境预检

维护者提供的是无外层嵌套沙箱障碍的合法验证环境；被测 DSH 自身原生 Sandbox 必须保持启用。确认：

- macOS 版本与架构
- DSH 精确 `0.2.2-rc.5`（`env pnpm_config_verify_deps_before_run=false pnpm compat:check`）
- Node / pnpm 版本
- 原生 Sandbox 后端可用（`sandbox-exec` 不再返回 `Operation not permitted`）
- 合法工作区内写入成功、未授权工作区外写入被真实拒绝
- 正式 Tarball 可安装，且安装包 `cordis.patch.yml` 的生产默认 `approvalBridge: hold` 生效

不得访问真实用户敏感目录；全部验证使用隔离 `DSH_HOME`、合成测试目录与独立 marker。

## 5. 实际执行命令

环境适配：本机 pnpm store 元数据可能不一致，所有命令加 `env pnpm_config_verify_deps_before_run=false`（只禁用运行前依赖检查，不改变语义）。

1. `env pnpm_config_verify_deps_before_run=false pnpm e2e:m6:sandbox`
   - 对应 G7-12（非嵌套 macOS `workspace-write` 正负例 + 一次授权）
   - 目标：合法工作区内写入成功；未授权工作区外写入真实拒绝（`denied`）；一次真实 allow-once 精确执行；deny/Stop/旧审批不产生副作用
   - 判定：与 M6-S/FND-RF 的历史 46/46 语义一致；证据目录 `evidence/m6-s/sandbox-e2e/`
   - 必须观察：真实 OS 强制日志、恰好一次写入的独立 marker oracle；不得用 `danger-full-access` 冒充 `workspace-write`
2. （建议）禁用/卸载期间活动 Sidekick 生命周期专项
   - 在隔离 profile 中用正式 Tarball 启动真实 Web Host，委派并保持一个活动/待审批 Sidekick；执行 `dsh plugin remove dsh-fusion-mode`（或等价禁用）并重启 Host
   - 期望：无不可控执行、无遗留可决议孤儿审批、无后台进程/订阅泄漏；Host 重启后的 Recovery 行为如实呈现（未知效果保持 uncertain）
   - 证据：安装/卸载日志、数据库状态（`node:sqlite` 只读查看 `role_bindings`/`activations`/`batches`/恢复表）、Host 日志
3. 若第 1 步失败：先判断是环境失败、测试基础设施失败还是生产代码缺陷；记录实际原因与最小复现；不降低断言、不修改权限策略掩盖问题、不擅自大规模修复。真实生产缺陷报告维护者决定。

可选回归（仅当代码被改动）：`env pnpm_config_verify_deps_before_run=false pnpm verify:all`。

## 6. 缺陷处理

- 环境失败：记录命令、退出码、完整错误与最小复现
- 测试基础设施失败：单独报告，不修改产品代码
- 生产代码缺陷：报告并交由维护者决定；本次默认仅授权专项验证与证据文档同步，除维护者另行批准不修改生产实现

## 7. 验收交付

报告：代码状态、Artifact SHA-256、环境预检、实际命令、退出码、Passed/Failed、真实原生权限强制结果、独立执行次数与副作用 oracle、证据目录、对应 G7 条目、最终是否仍存在阻塞。

更新实际受影响的 `docs/reference/m7-verification-report.md` 与 `docs/reference/m7-evidence-index.md`。若全部缺失硬门槛补齐且已有其他 G7 证据仍有效，可据真实证据重新判定 G7；不得仅凭专项通过忽略主开发 Agent 报告中的其他失败或未完成项。

完成后停止。遵守 AGENTS.md；禁止 `Generated with`、`Co-Authored-By` 及未经授权的 AI 署名；不 commit/push/tag/Release/npm publish；不进入 M8/M9；等待维护者最终审查。
```

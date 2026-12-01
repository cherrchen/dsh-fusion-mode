# M7 Implementation 验证报告（M7-B～G）

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-VERIFY |
| 状态 | **M7 Implementation = COMPLETED；M7-G = COMPLETED（2026-11-30 外部验证）；G7 Implementation Verdict = PASS（G7-01～12）；2026-12-01 维护者增量审查 = REQUEST CHANGES，M7-IRF（IRF-01～08）已修复并取得新鲜证据（§14）；M7 Final Closeout（FC-01～07）已完成并取得 2026-12-01 非嵌套 macOS 外部验证（§15.9）；G7 = PASS；G7 Maintainer Acceptance = PENDING FINAL REVIEW（等待维护者最终复判）** |
| 基线 | M7-B～G 基线 `47c2c2d512e422a39bac6fa8749891512228e204`；M7-IRF 审查基线 `82e499659b069a7965796a40089ec2025564255a`（`main`）；两轮均在同一工作树推进，未 reset/stash |
| 授权 | 维护者已授权 M7 第二轮：Implementation Preflight（PRE-01～03）+ M7-B～G；随后授权 M7-IRF 增量修复（不进入 M8/M9） |
| 依据 | [M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md)（UI-01～31，冻结）、[M7 Client 技术架构](../architecture/m7-client-technical-design.md)、[能力矩阵](./m7-native-client-capability-matrix.md)、[G7 验收细化](../requirements/dsh-fusion-mode-acceptance.md) |
| 前置 | FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY WITH PRECONDITION |
| 版本 / DSH | `v0.0.0`（未发版）；精确 `0.2.2-rc.5`（最低 = 开发 Pin = 实装） |
| 本轮未执行 | tag / Release / npm publish；M8/M9；上游修改；真实 Provider E4；跨平台 Sandbox。commit / push 由维护者于 2026-12-01 单独授权并执行（见 §14.7） |
| 证据索引 | [m7-evidence-index.md](./m7-evidence-index.md) |
| 计划 | [2026-11-30-m7-implementation.md](../plans/completed/2026-11-30-m7-implementation.md)、[2026-12-01-m7-irf.md](../plans/completed/2026-12-01-m7-irf.md) |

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

### 1.1 M7-IRF（2026-12-01）增量审查修复

维护者对实际源码的增量审查判定 M7 实现需返工（**Implementation Review = REQUEST CHANGES**），并纠正 UI-26：插件全局配置必须经由 `plugins.bundle.config` 接入原生设置体系。本轮（IRF-01～08）已完成修复并取得全量新鲜证据；逐项关闭矩阵见 §14，G7 复判见 §14.4，生命周期专项见 §14.5，限制与环境影响分析见 §14.6。

```text
M7 Design / Foundation / Implementation Architecture = ACCEPTED（维护者审查）
M7 Implementation Review（修复前）                 = REQUEST CHANGES
IRF-01 .. IRF-07                                   = PASS（IRF-06 删除项 NOT APPLICABLE，上游无 Session 删除）
IRF-08                                             = PASS（受限项见 §14.6）
M7-IRF                                             = COMPLETED
G7 Implementation Verdict（历史判定）              = PASS（G7-01～12，2026-11-30 外部验证）
G7 Maintainer Acceptance                           = PENDING（等待维护者对 IRF 后候选复判）
External Validation Required                       = NO（非嵌套 OS Sandbox 已在最终候选上补跑，见 §14.3）
Commit / push                                      = DONE（维护者 2026-12-01 授权；见 §14.7）
tag / Release / npm publish                        = NOT DONE
```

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



## 14. M7-IRF 增量审查修复（2026-12-01）

### 14.1 审查结论与本轮范围

维护者对 `82e499659b069a7965796a40089ec2025564255a` 的实际源码、测试驱动、验收报告与工程合同做了增量审查，判定：M7 Design / Foundation Architecture / Implementation Architecture = ACCEPTED；PRE-01～03 = ACCEPTED WITH MINOR FOLLOW-UP；**M7 Implementation Review = REQUEST CHANGES**；G7 Implementation Verdict 为历史实施方判定，**G7 Maintainer Acceptance = NOT ACCEPTED YET**；M8 / Release Readiness = NOT READY。同时明确纠正 UI-26：插件全局配置必须通过 `plugins.bundle.config` 接入 DSH 原生插件设置体系，不得继续放在 Composer 模型菜单中。

本轮授权范围是 M7 内部的最终增量修复（不新增 Milestone、不进入 M8/M9、不 commit/push/tag/Release）。工作包与关闭矩阵见 [M7-IRF 实施计划](../plans/completed/2026-12-01-m7-irf.md)；本节记录实际修复、新鲜证据与逐项判定。

### 14.2 逐项修复

| Work Package | 审查发现 | 实际缺陷（修复前可复现） | 修复 | 主要文件 | 回归证据 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| IRF-01 | Finding 01/03/04 | `reset` / `both` 组合菜单项在缺少 model 时被解析器丢弃，Reset 永远不执行；Lead 标签读取 Sidekick 路由；Effort 只能与模型一起选择；部署默认在 SQLite 且被模型菜单暴露；Sidekick 路由与同批 Resume 读取最新全局默认；命令结果被丢弃 | 部署默认改为原生插件配置；Lead 创建时把两角色配置冻结进 `route_overrides`；`sidekickRouteFor`/`currentResumeRoute` 只读 Session 快照；Reset 复制当前默认；模型菜单重写为两层（角色 Model / 角色 Effort / 恢复默认），Model 与 Effort 可分别修改；命令结果经 `CommandFeedback` 展示；移除 `/fusion default-route` | `packages/host/src/{service,coordinator,route-config}.ts`、`packages/client/src/{control,controls,catalog,menu}.tsx`、`packages/contracts/src/projection.ts` | `tests/native/m7-model-defaults.spec.ts` 3、`tests/unit/m7-settings.spec.ts` 4、`tests/unit/m7-model-menu.spec.ts` 6、E3-RF-01 `menu` 45/45 | PASS |
| IRF-07 | UI-26 | 全局默认入口位于模型菜单；rc.5 原生设置槽位未接入 | 服务行声明 schemastery `Config`（仅 `defaults`/`ui` volatile）；客户端经 `ctx.configForms` + 原生 `remote.settings.mutate` 注册 `plugins.bundle.config` 设置页（四项默认、自动展开偏好、About）；About 版本来自构建元数据；模型菜单中移除全部全局项 | `packages/host/src/{route-config,service}.ts`、`packages/client/src/{settings,build-info}.tsx`、`packages/bundle/tsdown.config.ts` | E3-RF-02 `settings` 52/52、`tests/unit/m7-settings.spec.ts` 4、`tests/unit/m7-settings-catalog.spec.ts` 3 | PASS |
| IRF-02 | Finding 02 | Recovery 面板要求用户手工填写 StateVersion 才能确认 | 观察值 `caseId + stateVersion` 在面板首次出现时冻结；状态变化判 stale 并禁用确认、要求刷新后重新确认；连接未 READY 时禁用；Host 执行真实 CAS | `packages/client/src/{recovery.ts,control.tsx}` | E3-RF-03 `recovery` 36/36、`tests/unit/m7-recovery.spec.ts` 3、`tests/unit/m7-client-surfaces.spec.ts` | PASS |
| IRF-03 | Finding 05 | 原生 Projection 更新只 `emit()` 不重算 Snapshot；Lead 未被订阅；历史统计受导航上限截断且刷新后丢失；缺失/部分覆盖无标记；Binding 替换后可能保留旧 Face | Store 在 face/list 变化时微任务批量重算并比较内容；Lead 无条件订阅；Host 折叠**所有无 live Agent 的 Sidekick Session**（不再只折叠导航上限之外），客户端只加当前 live Sidekick、作用域不相交；coverage/partial 如实呈现；缓存率/速率按覆盖计算 | `packages/client/src/stats.ts`、`packages/host/src/service.ts`、`packages/contracts/src/projection.ts` | `tests/unit/m7-stats.spec.ts` 18、E3-RF-04 `stats` 37/37 | PASS |
| IRF-04 | Finding 06 | 多个组件共享一个 `FusionLiveness` 且各自 start/stop；`alive !== false` 把未知当可执行；无同步围栏；探针无超时/代际；`connection` 门禁实际失效 | 新增插件级 `FusionReadiness`：参考计数 + 有界单飞探针 + `connection.generation`/`connection/reset` + 每 Session `refreshProjections` 权威同步证明；READY 前所有写入口禁用且不排队/不重放；探针结果按代际栅栏 | `packages/client/src/connection.ts`、`index.ts`、`control.tsx`、`controls.tsx` | `tests/unit/m7-connection.spec.ts` 19、E3-RF-05 `connection` 71/71 | PASS |
| IRF-05 | Finding 07 | 工作台按 Session ID 判定订阅、binding 替换后旧 Store 仍驱动、结束状态未收尾、偏好多来源、dispose 未完全释放 | 按 `sessions.binding(lead)` 身份跟踪；替换时解绑/清退/重订阅；程序性收尾不写用户偏好；自动展开来自原生设置；dispose 清 timer/订阅/历史选择；决策表抽为纯函数 | `packages/client/src/controller.ts` | `tests/unit/m7-workbench.spec.ts` 31、E3-RF-01/02 生命周期断言 | PASS |
| IRF-06 | Finding 08 | 未证明运行中模块状态；未验证 Lead 归档/删除；旧审批可能失去控制入口 | 注册原生归档准入（`fusion` 活动族、stop-and-archive 走 durable Pause、归档中拒绝融合控制、投影 `sessionArchived` 与 unarchive 后有界重发）；核实 rc.5 无 Session 删除、web profile 的 `dsh plugin remove` 是 HMR live recompose 且会 dispose 插件创建的 Agent | `packages/host/src/{service,archive-admission}.ts`、`packages/contracts/src/projection.ts` | `tests/native/m7-archive.spec.ts` 3、E3-RF-07 生命周期专项（14.5） | PASS（删除项 NOT APPLICABLE，有上游依据） |
| IRF-08 | 综合 | 无 | 定点回归 + Packed E3 + 必要 Gate + 文档复判 | 见 14.3～14.6 | 见下 | PASS / 受限项见 14.6 |

### 14.3 新鲜证据（本轮实际运行）

环境：macOS 15.8 arm64；Node v24.18.0；pnpm 11.25.0；DSH 精确 `0.2.2-rc.5`；真实 headless Chrome。E3 主链证据产出时运行在 DSH 外层文件沙箱内（`workspace-write`）；2026-12-01 提交前在非嵌套环境补跑原生 OS Sandbox 专项（`sandbox-exec` 预检 exit 0），结果如下。

**非嵌套 macOS 原生 Sandbox 补证（2026-12-01，最终候选）**：`CI=true pnpm e2e:m6:sandbox` → **46/46，exit 0**，证据 `evidence/m6-s/sandbox-e2e/`。使用同一最终 Tarball SHA-256 `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`（430,898 B / 111 members）与生产默认装配：`sandbox.mode=workspace-write`、`enforcement=full`；工作区内合法写入恰好一次（`M6S-INSIDE-WRITE`）；两次未授权工作区外写入被真实拒绝（`denied=true`、`Operation not permitted`）；一次真实 allow-once 审批精确执行一次（`M6S-APPROVED-ONCE`）；审批后的后续越界写仍被拒绝；durable approval 为 `allowed` 且只记录一个决策命令身份；domain 未被 Stop、convergence 已收敛、无旧审批或 Effect 重放；刷新前后模型请求与 Session 数均不变。

**工程门禁（最终工作树）**：`CI=true pnpm verify:all` → **exit 0**（lint 0 warning、typecheck 4 包、build、test、smoke:compose 32/32、pack:check 完整、types:packed 34 peers + strict consumer、smoke:packed 通过）；`pnpm test` → **60 files / 405 passed / 1 skipped**（IRF 新增 `m7-settings-catalog`、`m7-model-menu`、`m7-recovery`、`m7-stats`、`m7-workbench`、`m7-connection`、`m7-archive`）；`compat:check`、`docs:check` 与 `git diff --check` 干净。

> 说明：E3 证据产出后，为让 `pnpm lint` 覆盖 `scripts/e2e/` 的新驱动，删除了两个 E2E 脚本中未被调用的死代码（一个未使用变量、一个已被新实现替代的旧捕获函数）；未改变任何断言或运行路径，因此不重跑 E3。

**正式 Packed E3（真实 Web Host + Chromium + 生产 Tarball）**：

| 场景 | 命令（统一前缀 `CI=true`） | 检查数 | 证据目录 |
| :--- | :--- | ---: | :--- |
| allow（含真实 TCP transport 中断/恢复、操作事实、黄点、独立 Stop、Plan、统计、模型菜单、Handoff、设置页入口） | `node scripts/e2e/m7-web.mjs` | **71/71** | `evidence/m7/e2e-web/` |
| simple（无 Sidekick、无额外请求） | `M7_SCENARIO=simple node scripts/e2e/m7-web.mjs` | **23/23** | `evidence/m7/e2e-web-simple/` |
| deny（拒绝无副作用） | `M7_SCENARIO=deny node scripts/e2e/m7-web.mjs` | **52/52** | `evidence/m7/e2e-web-deny/` |
| stop（永久 Stop、无替代 Sidekick、无 marker） | `M7_SCENARIO=stop node scripts/e2e/m7-web.mjs` | **53/53** | `evidence/m7/e2e-web-stop/` |
| dual（双 Lead 隔离 + 真实重连） | `M7_SCENARIO=dual node scripts/e2e/m7-web.mjs` | **57/57** | `evidence/m7/e2e-web-dual/` |
| lifecycle（双 Batch：历史 Sidekick + 当前审批；历史选择器/返回当前/零请求） | `M7_SCENARIO=lifecycle node scripts/e2e/m7-web.mjs` | **57/57** | `evidence/m7/e2e-web-lifecycle/` |
| lead-approval（Lead 原生审批保持） | `M7_SCENARIO=lead-approval node scripts/e2e/m7-web.mjs` | **25/25** | `evidence/m7/e2e-web-lead-approval/` |
| nonfusion-approval（非 Fusion 原生审批保持） | `M7_SCENARIO=nonfusion-approval node scripts/e2e/m7-web.mjs` | **28/28** | `evidence/m7/e2e-web-nonfusion-approval/` |
| settings（E3-RF-02：原生插件设置页保存/刷新/Host 重启/新旧 Session 隔离/自动展开） | `M7_SCENARIO=settings node scripts/e2e/m7-web.mjs` | **52/52** | `evidence/m7/e2e-web-settings/` |
| menu（E3-RF-01：两层模型菜单、Role 分离、Model/Effort 独立生效、Reset、无全局项） | `M7_SCENARIO=menu node scripts/e2e/m7-web.mjs` | **45/45** | `evidence/m7/e2e-web-menu/` |
| stats（E3-RF-04：整体/分角色、历史合并、刷新前后一致、coverage） | `M7_SCENARIO=stats node scripts/e2e/m7-web.mjs` | **37/37** | `evidence/m7/e2e-web-stats/` |
| connection（E3-RF-05：真实断线/恢复、READY 门禁、不排队、计数不变） | `M7_SCENARIO=connection node scripts/e2e/m7-web.mjs` | **71/71** | `evidence/m7/e2e-web-connection/` |
| recovery（E3-RF-03：真实 Host 重启 + 持久 Case + 观察版本确认 + 二次重启保持） | `node scripts/e2e/m7-recovery.mjs` | **36/36** | `evidence/m7/recovery-web/` |

合计 **571/571**（12 个浏览器场景）＋ recovery 36/36 = **607/607**。所有场景的 `checks.json` 记录 packed Tarball SHA-256 `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`（430,898 bytes，111 members）、隔离 `DSH_HOME`、Host PID 与逐项断言；`ui.json`/截图保留驱动观测。最终工作树重新 `pnpm pack` 得到**字节一致**的同一 SHA（430,898 B），因此证据 artifact 就是提交审查的 artifact。

> 提交后说明：为通过仓库 whitespace hook，删除了 `packages/client/src/catalog.ts` 末尾的一个空行（无语义变化），但客户端构建产物因此少 1 byte。为保证“提交树 = 证据 artifact”，在提交后的 HEAD 上重新构建并对最终 Tarball **重新执行了全部证据**：Packed E3 **607/607**、生命周期 **149/149 + 1 NOT APPLICABLE**、M6 控制回归 **280/280**、非嵌套 macOS Sandbox **46/46**，全部通过；最终 artifact 为 `46291253…`（430,898 B / 111 members）。

**M6 控制回归（同一最终候选，真实 Web Host + Chromium，顺序重跑）**：allow 38/38、deny 40/40、stop 40/40、pause 43/43、steer 38/38、stop-active 40/40、restart 41/41，合计 **280/280**，全部 exit 0（证据 `evidence/m6/e2e-web*`）。

### 14.4 G7 复判矩阵

| G7 | 覆盖 UI / AC / S | M7-IRF 复判 | 依据（本轮新鲜证据） |
| :--- | :--- | :--- | :--- |
| G7-01 | 01/09～12/16/21/25 | PASS | E3 allow 71/71、simple 23/23、lifecycle 57/57（无 Sidekick 直接输入、原生内容与工作台并存） |
| G7-02 | 02/06/22/23 | PASS | 工作台 E1 31；E3 lifecycle 57/57、settings 52/52（auto-open 关闭后新委派不自动展开）；跨 Lead 隔离与刷新恢复在 allow/dual |
| G7-03 | 03/15/17/26/29 | PASS | E3 settings 52/52（部署默认只影响新 Session，旧 Session 保持冻结值；刷新/重启持久）、menu 45/45（两层菜单、Effort 独立生效、Reset、无全局项）、E2 model-defaults 3 |
| G7-04 | 04/05/24/31 | PASS | M6 回归（pause 43、steer 38、stop-active 40、stop 40）；E3 allow/dual 的独立 Stop 与审计 |
| G7-05 | 14/19/27/31 | PASS | E3 allow 71/71、deny 52/52、stop 53/53、lead-approval 25/25、nonfusion-approval 28/28（allow-once 一次、deny 无副作用、原生审批保持） |
| G7-06 | 20/28/31 | PASS | E3 recovery 36/36（无手工版本输入、观察值冻结、确认后刷新/二次重启保持 settled、旧审批不可决）；E1 recovery 3 |
| G7-07 | 08/18 | PASS | E3 allow/lifecycle 的七类 Handoff 卡片断言；无 plain system message 替代 |
| G7-08 | 13/30 | PASS | E3 allow 的只读 Plan 折叠条（accepted 计数、无进度条、无编辑入口） |
| G7-09 | 07/10/29 | PASS | E3 stats 37/37（整体/分角色、历史合并、刷新前后一致、缓存加权、缺失不造值）；E1 stats 18 |
| G7-10 | 14/23/28/31 | PASS | E3 connection 71/71（真实 TCP 断线/恢复、READY 前禁用、无排队/重放、重连后权威版本、零新增请求）；dual 57/57 |
| G7-11 | 01～31（生命周期） | PASS（删除项 NOT APPLICABLE） | 生命周期专项 149/149 + 1 N/A：正式 Tarball 干净 Profile、归档准入、stop-and-archive、运行中 `dsh plugin remove`、无插件重启、重装恢复；rc.5 无 Session 删除（上游依据见 14.6）；归档视图 banner 不可观测为 N/A（rc.5 关闭归档视图） |
| G7-12 | 14/20/28/31（工程前置） | PASS | `verify:all` exit 0；`vitest` 60 files / 405 passed / 1 skipped；`compat:check`、`types:packed`（34 peers）、`smoke:packed`、`docs:check` 全绿；2026-12-01 在非嵌套环境以同一最终 Tarball 补跑 `e2e:m6:sandbox` 46/46（workspace-write / full enforcement / 一次 allow-once / 后续越界拒绝），见 14.3 |

### 14.5 生命周期安全专项（IRF-06）

生命周期专项由 `node scripts/e2e/m7-uninstall.mjs` 一次运行覆盖两个顺序 pass（packed Tarball、真实 Web Host + Chromium、隔离 `DSH_HOME`），**149/149 通过 + 1 NOT APPLICABLE**，最终 artifact `46291253…`：

| Pass | 检查数 | 证据目录 |
| :--- | ---: | :--- |
| 既有 pending-approval 生命周期（保持未改动） | 52/52 | `evidence/m7/uninstall-lifecycle/` |
| M7-IRF 归档生命周期（E3-RF-07） | 97/97（+1 N/A） | `evidence/m7/archive-lifecycle/` |

归档 pass 的实际观测：

1. **plain archive 被拒绝**：真实侧栏菜单 → 原生确认对话框，文本明确列出 `1 项其他工作（fusion）` 与 `1 个运行中的子智能体：sidekick`；行/面板/审批卡不变，无 stop toast，capture 3→3，原生 archive-set 时间线由 `false` 开始。
2. **stop-and-archive**：原生 durable archive set 恰好 `false→true→false` 一次（运行中直接监视原生 `storages/workspace.json`）；capture 3→3（无模型请求）、marker 不存在、审批 `cancelled`、activation `uncertain`、batch `interrupted`、Sidekick binding `retained`、域 `paused`（`pause_requested=1`、`convergence=settled`）；Sidekick 原生日志有 turn start=end 与真实 `approval/asked`；Lead 日志发布 5 条 `sessionArchived=true` 投影记录后转为 `false`。
3. **运行中 `dsh plugin remove`（Host 存活）**：CLI exit 0、插件目录移除、profile 不再列出、Host PID 仍存活、无 reload 失败诊断、capture 3→3；同一 Host 服务 reload 后 Fusion DOM 全为 0（`[data-fusion-panel]/[data-fusion-approval]/[data-fusion-controls]/[data-fusion-sidekick]`），无归档提示，已取消审批不复活。注意：默认日志级别下宿主不输出“成功热卸载”日志—已如实记录 `recordsRemoval:false`，以同进程 reload + profile + 存活 PID + 无失败诊断作为替代证据。
4. **无插件重启 / 重装重启**：无 Fusion 表面、capture 3→3、marker 不存在；重装同 identity Tarball 后启动恢复保持 `phase=paused`/`pause_requested=1`，旧审批保持 `cancelled` 不可决，不新开 Recovery case（已收敛的 paused 域，符合归档语义），旧决议被拒绝、`pendingApprovals=none`、capture 3→3、无遗留进程。
5. **NOT APPLICABLE 项**：归档视图内的 banner 不存在稳定窗口——rc.5 客户端关闭/拒绝打开归档 Session（`afterArchive.panelCount=0`），因此无法作为归档中的常驻视图；改以“归档中 durable `sessionArchived=true` 投影 + Host 拒绝”与“恢复后 2597 ms 内有界重发清除、`[data-fusion-controls] data-fusion-online=true`、`phase=paused`”取证；Host 侧归档拒绝由 E2 `tests/native/m7-archive.spec.ts` 覆盖。

### 14.6 显式限制与环境

1. **非嵌套 macOS `workspace-write` OS 强制**：已关闭。2026-12-01 在同一最终候选上执行 `sandbox-exec` 预检（exit 0）与 `pnpm e2e:m6:sandbox`（46/46）：workspace-write / full enforcement、工作区内写入成功、两次未授权越界写真实拒绝、一次 allow-once 精确执行、审批后越界写仍拒绝、无旧审批/Effect 重放（见 14.3）。此前“仅按影响分析复用 2026-11-30 证据”的限制不再适用。
2. **Session 删除**：精确 rc.5 没有删除操作（`api-session-controller` 无 delete、侧栏无删除项、`api-workspace-controller.delete` 只删 workspace 注册），G7-11 的删除要求记为 **NOT APPLICABLE**，归档要求按真实合同取证。
3. **归档视图内的 Fusion banner**：rc.5 归档后关闭/拒绝打开主视图，故“归档中仍显示 banner”不可能存在；`sessionArchived` 投影、Host 控制拒绝与恢复后有界清除已分别取证。
4. **运行中卸载的宿主日志**：默认日志级别下成功热卸载没有日志行，已用同进程 reload、profile 内容、存活 PID 与无失败诊断替代，并如实记录。
5. **真实 Provider（E4）、Windows/Linux/SSH/WSL、M8/M9**：未授权或未执行，不纳入本轮判定。
6. **环境**：单机 macOS 15.8 arm64、Node v24.18.0、pnpm 11.25.0、DSH 精确 `0.2.2-rc.5`；Agent 会话自身运行在 DSH 外层文件沙箱内，但被测子进程可正常调用原生 `sandbox-exec`（预检 exit 0），因此 2026-12-01 的原生 Sandbox 专项为真实非嵌套证据。

### 14.7 工作树与提交状态

- 分支 `main`，审查基线 `82e499659b069a7965796a40089ec2025564255a`；维护者于 2026-12-01 授权最终审计、提交与推送，M7-IRF 变更已按工程依赖拆分为原子提交并推送到 `origin/main`；**未 tag / Release / npm publish**，不重写远端历史。
- 变更范围：契约（投影字段与校验）、Host（原生配置 schema、路由冻结/Reset、统计折叠、归档准入）、Client（设置页、模型菜单、Recovery、统计、连接门禁、工作台生命周期）、构建（`__DSH_FUSION_BUILD__`、`@deepseek-ai/schemastery` 依赖与 peers）、测试（E1/E2/E3）与文档；`pnpm-lock.yaml` 因新增依赖而变化。
- 产物：`pnpm pack` Tarball SHA-256 `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`，430,898 bytes，111 members；提交后在 HEAD 重新构建得到该 SHA，并以其重跑全部证据；`types:packed` 安装 34 个 peers 并通过 strict consumer 类型检查；`smoke:packed` 组合冒烟 32/32。
- 提交前工作树审计：全部 tracked/untracked 变更可见；`evidence/` 由 `.gitignore` 排除，未提交原始证据、临时 Profile、Tarball 或缓存；`git diff --check` 干净。提交后因 whitespace hook 删除了一个无语义的文件末尾空行，构建产物逐字节变化，因此在提交后的 HEAD 上重新构建并重跑全部 E3、生命周期、M6 控制与 Sandbox 证据（全部通过）。提交后工作树干净。**Commit Readiness = READY；提交与推送已完成（等待维护者最终远端源码审查）。**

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


## 15. M7 Final Closeout（2026-12-01）

### 15.1 范围与总体判定

维护者完成 M7-IRF 远端增量源码审查后判定：M7 Design / Foundation Architecture / UI-26 / M7-IRF = ACCEPTED（IRF 带有限 follow-up），G7 Maintainer Acceptance = PENDING LIMITED CLOSEOUT，M8 Readiness = READY AFTER CLOSEOUT，Release Readiness = NOT READY。本轮授权 **M7 Final Closeout**：关闭 5 个已确认产品缺陷（FC-01～05）、完成 E2E Chrome 生命周期与资源治理（FC-07），并执行最终定点验收、工程门禁与文档（FC-06）。不新增 Milestone、不重启 Foundation、不重新设计 M7、不 commit/push/tag/Release/npm publish、不进入 M8/M9；保留既有 UI-01～31、G7-01～12 权威，不降低任何验收标准。

| 工作包 | 判定 | 主要证据 |
| :--- | :--- | :--- |
| FC-01 Sidekick Reset 下一合法请求生效 | **PASS** | E2 4 项（修复前 3 项失败）；E3 menu 45/45、settings 52/52 |
| FC-02 不可用 Lead 默认模型显式失败 | **PASS** | E2 4 项（修复前 2 项失败）；错误发生在 provider I/O 前，零替代请求/零替代 Session |
| FC-03 统计 Aggregate 作用域围栏与完整性 | **PASS** | E2 竞态 2 项 + E1 统计 29 项；E3 stats 37/37、connection 71/71（刷新一致） |
| FC-04 Connection / Binding 同步失效围栏 | **PASS** | E1 27 项（19 既有 + 8 新增）；E3 connection 71/71 |
| FC-05 活动态热卸载与归档失败安全 | **PASS** | E2 2 项 + E3 生命周期 159/159 + 1 N/A、热卸载专项 54/54 |
| FC-06 最终定点验收、工程门禁与文档 | **PASS** | 见 §15.4、§15.6、§15.9（2026-12-01 非嵌套 macOS 外部验证补齐） |
| FC-07 E2E Chrome 生命周期与资源治理 | **PASS** | 硬门槛全部 PASS；15 项进程级测试；3 轮真实 Chrome 测量；见 §15.3 |

**本轮判定：M7 Final Closeout Implementation = COMPLETED；G7 = PASS（2026-12-01 非嵌套 macOS 外部验证补齐 G7-12，§15.9）；M7 = READY FOR FINAL MAINTAINER ACCEPTANCE；Commit Readiness = READY（未 commit/push/tag）。**

### 15.2 FC-01～05 逐项关闭记录

| 工作包 | 修复前真实缺陷 / 源码位置 | 修复 | 主要文件 | 回归证据 |
| :--- | :--- | :--- | :--- | :--- |
| FC-01 | `/fusion route-reset` 只把 Lead Reset 应用到 live Agent；Sidekick 只写持久化，当前 live Sidekick 下一次请求仍用旧模型；反馈误导为"下一 Batch 生效"；`applyRouteToLiveAgent` 用 `.find()` 可能选中历史 retained 绑定（`service.ts` L1266-1283、L1465-1482） | Reset 与 `/fusion route` 统一 live-Agent 合同：Lead 与**当前驻留** Sidekick 都应用到各自下一合法模型请求；在途请求/工具/审批不中断；同 Batch Native Session 保持；不创建 Activation/Handoff/模型请求；反馈文本修正；默认不可用时 Reset 原子失败 | `packages/host/src/service.ts` | `tests/native/m7-closeout-routing.spec.ts` 4 项（在途工具中 Reset→同一 Sidekick 下一步用新模型；审批等待中 Reset 不决议不取消；单角色/双 Lead 隔离；失败处理）；修复前 3 项失败 |
| FC-02 | `freezeNewSessionRouting` 在显式配置的 Lead 默认不可用时回退 Native Agent 模型（`service.ts` L3073-3124），产生未经确认的替代模型请求 | 配置不可解析时**原样冻结**（不替换）；请求在 provider I/O 前以含 provider/model/effort 的真实错误失败；用户经模型菜单/原生设置纠正后同一 Session 可执行；未配置角色仍用合法原生解析；`applyRouteToAgent` 失败路径复查为 Session 持久化故障、不替换持久化配置 | `packages/host/src/service.ts` | 同文件 FC-02 4 项：无配置原生默认、Provider 移除、Model 移除、Effort 不支持、已有 Session 模型运行期失效 + 纠正；断言 provider 请求数为 0；修复前 2 项失败 |
| FC-03 | Host 统计折叠 await 后只检查 `collaboration !== null` 即提交 Aggregate（`service.ts` L2347-2402）：retained→live 重复计数、旧结果覆盖新结果、scope 变化混算、dispose 后发布；Client 整体 coverage 在 Lead 统计缺失时仍可标 complete（`stats.ts` L570-646） | Host：折叠开始捕获 scope signature，fold generation + in-flight 围栏，作用域迁移立即失效已提交 Aggregate，提交前复核 disposed/generation/collaboration/签名；Projection wire v2 新增向后兼容 `FusionStatsAggregate.statsComplete`（旧记录归一化 false）。Client：Lead 统计缺失时整体绝不 complete；Aggregate 只在覆盖可见 durable 身份时可信；逐计数器 `metricComplete`/精确 missing；Cache Ratio/Decode Rate 按匹配覆盖；已知零值保留 | `packages/host/src/service.ts`、`packages/contracts/src/projection.ts`、`packages/client/src/stats.ts` | `tests/native/m7-closeout-stats.spec.ts` 2 项确定性竞态（旧折叠晚于新折叠、live→retained→live、折叠期间 scope 变化、pending partial、dispose 后迟到）；`tests/unit/m7-stats.spec.ts` +11（29 项全通过）；contracts 兼容用例 2 项；E3 stats 37/37、connection 71/71 |
| FC-04 | 同步确认只绑定 Connection Generation（`connection.ts` `synchronizedIn`）：同 Generation 下 Binding 替换后旧确认继续可写、liveness 恢复直接恢复陈旧投影写资格、旧 Binding 迟到结果仍可写入、onListChanged 已同步时 early-return | 先核实 rc.5 合同：**不保证** Binding/Projection 替换伴随新 Generation（binding 为本地引用计数 Session 实例，projection store 跨 binding 存活）。同步证明改为绑定 (Connection Generation + Session Binding 对象身份 + per-Session synchronization epoch) 的可撤销凭证；binding 替换/消失/重现、read 离开 ready、liveness 失效、generation 变化、迟到结果都撤销凭证；liveness 恢复只重新同步；dispose 清空 | `packages/client/src/connection.ts` | `tests/unit/m7-connection.spec.ts` 27 项（19 既有 + 8 新增），m7-workbench 58 项；E3 connection 71/71（真实断线/恢复、READY 门禁、不排队/不重放、零新增请求） |
| FC-05 | 插件 dispose 只 `handles.clear()` + 关库（`service.ts` L613-617），无显式 held-approval 收敛；`onLeadArchiveStop`（L1138-1150）Pause 持久化失败只记诊断，而 rc.5 归档先写、stop 不回滚 ⇒ 可能留下继续执行的 Sidekick/可决议旧审批；归档撤回还会触发 runtime fallback 自动报告投递 | 新增 `fusion-mode.held-approvals` effect（最后注册→最先 dispose）显式 settle 全部 held approvals 为 cancelled（durable 保持 pending 由 recovery 置 uncertain）；归档 stop 未持久化/抛异常时运行时保守撤回（取消 Lead/Activation/Subagent、settle approvals、清 staged/nudge、抑制该域自动报告），不写 Stop latch、不伪造 settled；抽取 `settleDomainApprovals`/`withdrawDomainRuntime` 并让 `stop()` 复用 | `packages/host/src/service.ts`、`tests/native/m7-unload-safety.spec.ts` | E2 2 项（detached-signal 下 dispose 收敛；确定性注入 Pause 失败→运行时撤回）；反向对照 2 failed；E3 `m7-uninstall` 159/159 + 1 N/A（Host 存活期间新增 10 项：`approval/decided=cancelled`、ask turn 有 `turn/end` 且之后无新 `turn/start`、无新 Session/请求、DOM=0、durable pending、convergence 非 settled）；新 `m7-closeout-lifecycle.mjs` 54/54（活动长时工具在途直接热卸载） |

FC-05 的活动态 E3 证据显式区分三类事实：**副作用未发生**（marker 不存在）、**原生执行已结束**（工具结果 `ABORTED`、turn 结束、无后续 turn）、**durable 结果未知**（activation 仍 `started`、convergence 非 settled、无 recovery case 由 live unload 写入），并验证重装后 startup recovery 打开 durable case、`convergence=uncertain`、activation `uncertain`、不 replay、无替代 Sidekick。

### 15.3 FC-07 E2E Chrome 生命周期与资源治理专项

**原有泄漏原因**（本轮实测复现）：Driver 成功分支使用 `session.close(); process.exit(0)`，绕过 finally 的 Chrome 清理；失败路径只对主进程 `SIGKILL`；`CdpSession.close()` 只是关闭 DevTools WebSocket；父 Runner 只关注 Driver 退出码、不持有 Chrome；`m7-uninstall.mjs`/`archive-lifecycle.mjs` 各自维护按路径子串匹配的 `reapChrome()`；DevTools 端口写死（9343/9345/9346/9347/9446/9546），残留时会连到上一轮浏览器。

**共享设计**（`scripts/e2e/browser.mjs`，1645 行，无新增 workspace、无 Playwright/Puppeteer，保留 Node 24 原生 WebSocket + CDP）：父 Runner 通过 `createRunContext` 持有 Managed Browser（唯一 Run ID + 唯一临时 Profile + detached 进程组 + Lease 所有权记录），Driver 用 `withManagedBrowser` attach 同一边界并只持有 CDP 会话；动态端口来自 `DevToolsActivePort`；归属证明 = Profile owner marker + DevTools WebSocket 路径 + lsof 监听 pid 属于本进程组 + 主进程命令行含 `--user-data-dir`；正常退出按 Browser.close → 等待主进程真实退出 → 进程组为空 → 端点释放 → Profile/Lease 删除（WS 关闭不算证据）；异常按 Browser.close → SIGTERM → SIGKILL 有界降级并验证退出；`dispose()` 幂等且返回清理报告，清理失败计入 FAIL、不吞原始失败；父级 SIGKILL 的保证边界以 Lease + `node scripts/e2e/reap-browsers.mjs`（先证明后终止）兜底并写入文档。所有权安全：不做 `killall`/`pkill` 名称匹配，只操作已证明归属的进程组/Profile；无法证明归属只报告。仅在同一 E3 场景连续阶段内复用同一 Browser，独立场景/不同 DSH Profile/Recovery/卸载/重装保持隔离。

**修复前基线 vs 修复后**（同口径：`pgrep -fl <唯一 profile>` 归属 + `footprint -p` 逐进程求和；本机外层沙箱拒绝 `ps`/`top`，故以 footprint 为口径——进程 footprint 汇总、含共享内存重复计量，非精确物理 RSS）：

| 指标 | 修复前（旧正常退出路径，isolated 复现） | 修复后（3 轮真实测量） |
| :--- | :--- | :--- |
| Chrome 启动次数 | 1 | 每轮 1（测量场景）；E3 全量 22 次运行各自 1–3 个 |
| Browser 主进程峰值 | 1 | 1 |
| Chrome 进程数量峰值 | 10（主 + GPU + 2 Utility + 6 Renderer） | 10–12（正常使用中的完整进程树） |
| Chrome footprint 峰值 | 187,572 KB（残留态） | m1-web 568,210–584,610 KB；driver-kill 194,980–196,212 KB；runner-sigterm 375,682–384,914 KB |
| Driver 退出后残留 | 10 进程 / 端口开放 / Profile 残留 | **0** |
| Runner 退出后残留 | 10 进程（父级无兜底） | **0** |
| 连续三轮后残留 | 不适用（每轮累积） | **0 / 0 / 0** |
| 失败场景残留 | 未定义 | **0**（deliberate-failure，exit 1 预期） |
| Driver 强制退出后残留 | 未定义 | **0**（Driver SIGKILL ×3，父级回收） |
| 用户/其他进程误清理 | — | **0**（只操作已证明归属的进程组；T08/T12 覆盖拒绝误杀） |
| 测试耗时 | — | m1-web 22.5–24.0 s/轮；driver-kill 7.6–8.0 s；runner-sigterm 7.7–8.4 s；全量 E3 见 §15.4 |

**硬门槛**：Owned Chrome residual after Driver cleanup = **0**；after Runner exit = **0**；owned CDP endpoints = **0**；foreign processes terminated = **0**；normal / failure / interrupt（SIGTERM ×3 + SIGINT ×1）/ forced-exit（Driver SIGKILL ×3 + 父 SIGKILL + reaper）清理 = **PASS**；E2E business assertions = **PRESERVED**（业务断言未改动；M1/M3 各 1 条自提交 `eec9770` 起即存在的 stale console 断言已在提交前有限核查中按最小 oracle 修正并真实回归通过，见 §15.10）。确定性进程级测试 15 项（`tests/unit/e2e-browser-lifecycle.spec.ts`）覆盖正常启动退出、重复 dispose、DevTools timeout、CDP 异常、Browser.close 失败、SIGTERM/SIGKILL 降级、Driver 非正常退出父级回收、清理失败不吞原始失败、两个 Browser 隔离、不误清理、父级 SIGTERM/SIGKILL。9 个真实浏览器 Runner 入口改造后全部真实跑过（m1/m3 完整、m4/m5 入口烟测、m6 restart、m7 simple、recovery、uninstall、archive）。

Windows/Linux 进程管理差异：实现只使用 POSIX 进程组（`detached` spawn + `kill(-pgid)`）与 `pgrep`/`lsof` 归属；macOS/Linux 行为相同，Windows 未验证（M8 边界）。SIGKILL 等不可捕获异常的保证边界见 `docs/reference/m7-e2e-browser-resource-management.md` §8。

### 15.4 FC-06 最终候选、新鲜证据与工程门禁

**候选工件**（当前工作树构建，重建 byte-identical）：

| 属性 | 实际值 |
| :--- | :--- |
| Tarball SHA-256 | `54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00` |
| Size / Members | 439,745 bytes / 111 members（上一轮 430,898 B / 111 members；变化仅来自 Host/Client/Contracts 生产代码与声明，无新增 packed 测试基础设施） |
| 与 E3 证据一致性 | 全部 E3 `checks.json` 记录该 SHA；`verify:all` 重建后重新 `pnpm pack` 得到**同一 SHA** |
| 安装位置 | 每个 E3 场景安装到仓库外隔离 `DSH_HOME` 的 profile `node_modules/dsh-fusion-mode`，无 workspace symlink，生产默认 `approvalBridge: hold` 来自安装包 `cordis.patch.yml` |

**E1/E2（全量 vitest，`verify:all` 内）**：**64 files / 453 passed / 1 skipped**（上一轮 60 files / 405 passed / 1 skipped；唯一 skip 为既有 compat skip）。新增测试文件 4 个：`m7-closeout-routing`（8）、`m7-closeout-stats`（2）、`m7-unload-safety`（2）、`e2e-browser-lifecycle`（15）；既有文件新增 21 项（connection +8、stats +11、projection-fold +2）。三个缺陷工作包均做了反向对照：撤回修复后新测试按预期失败（FC-01/02：15 failed/34 passed；FC-03：15 failed；FC-05：2 failed），恢复后全绿。

**正式 Packed E3（真实 Web Host + 真实 Chromium + 生产 Tarball，串行）**：

| 场景 | 命令（统一前缀 `CI=true pnpm_config_verify_deps_before_run=false`） | 检查数 | 耗时 | 证据目录 |
| :--- | :--- | ---: | ---: | :--- |
| allow | `node scripts/e2e/m7-web.mjs` | **71/71** | 46s | `evidence/m7/e2e-web/` |
| simple | `M7_SCENARIO=simple` | **23/23** | 22s | `evidence/m7/e2e-web-simple/` |
| deny | `M7_SCENARIO=deny` | **52/52** | 38s | `evidence/m7/e2e-web-deny/` |
| stop | `M7_SCENARIO=stop` | **53/53** | 37s | `evidence/m7/e2e-web-stop/` |
| dual | `M7_SCENARIO=dual` | **57/57** | 47s | `evidence/m7/e2e-web-dual/` |
| lifecycle | `M7_SCENARIO=lifecycle` | **57/57** | 44s | `evidence/m7/e2e-web-lifecycle/` |
| lead-approval | `M7_SCENARIO=lead-approval` | **25/25** | 23s | `evidence/m7/e2e-web-lead-approval/` |
| nonfusion-approval | `M7_SCENARIO=nonfusion-approval` | **28/28** | 22s | `evidence/m7/e2e-web-nonfusion-approval/` |
| settings | `M7_SCENARIO=settings` | **52/52** | 89s | `evidence/m7/e2e-web-settings/` |
| menu | `M7_SCENARIO=menu` | **45/45** | 56s | `evidence/m7/e2e-web-menu/` |
| stats | `M7_SCENARIO=stats` | **37/37** | 42s | `evidence/m7/e2e-web-stats/` |
| connection | `M7_SCENARIO=connection` | **71/71** | 46s | `evidence/m7/e2e-web-connection/` |
| recovery | `node scripts/e2e/m7-recovery.mjs` | **36/36** | 43s | `evidence/m7/recovery-web/` |
| 生命周期（pending-approval + archive） | `node scripts/e2e/m7-uninstall.mjs` | **159/159 + 1 N/A** | 186s | `evidence/m7/uninstall-lifecycle/`、`evidence/m7/archive-lifecycle/` |
| 活动长时工具热卸载 | `FUSION_EXPECTED_SHA256=54542d06… node scripts/e2e/m7-closeout-lifecycle.mjs` | **54/54** | 76s | `evidence/fc05/lifecycle/` |

合计 **571/571**（12 个 M7 浏览器场景）+ recovery **36/36** + 生命周期 **159/159 + 1 N/A** + 热卸载专项 **54/54** = **820/820 + 1 NOT APPLICABLE**。全部 exit 0，串行执行，运行后测试拥有 Chrome 残留 **0**、DSH Host 残留 **0**，用户本机 Chrome 未被触碰。

**M6 控制回归（同一最终候选，真实 Web Host + Chromium，串行）**：

| 场景 | 检查数 | 证据目录 |
| :--- | ---: | :--- |
| allow / deny / stop / pause / steer / stop-active / restart | 38 / 40 / 40 / 43 / 38 / 40 / 41 = **280/280** | `evidence/m6/e2e-web*/` |

**工程门禁（实际运行）**：`CI=true pnpm verify:all` → **exit 0**（oxlint 0 warnings/0 errors；typecheck 4 packages；build；test 64 files / 453 passed / 1 skipped；smoke:compose 32/32；pack:check 完整；types:packed 34 peers + strict consumer；smoke:packed 通过）。`pnpm compat:check` exit 0（allowlist / peers / dev pin / installed tree 一致）；`pnpm docs:check` 0 errors 0 warnings；`git diff --check` exit 0。低内存构建合同未变（JS bundle + 模块化声明装配、串行构建、默认 1536 MB heap、单一发布包）。

### 15.5 G7 复判矩阵（本轮新鲜证据）

| G7 | 覆盖 UI / AC / S | Final Closeout 复判 | 依据（本轮新鲜证据） |
| :--- | :--- | :--- | :--- |
| G7-01 | 01/09～12/16/21/25 | PASS | E3 allow 71/71、simple 23/23、lifecycle 57/57 |
| G7-02 | 02/06/22/23 | PASS | E3 lifecycle 57/57（历史选择器/返回当前/零请求）、settings 52/52、dual 57/57 |
| G7-03 | 03/15/17/26/29 | PASS | **FC-01/02**：E3 menu 45/45、settings 52/52；E2 `m7-closeout-routing` 8 项（Reset 在途生效、不可用默认显式失败零替代请求） |
| G7-04 | 04/05/24/31 | PASS | M6 回归 280/280（pause 43、steer 38、stop-active 40、stop 40）；E3 allow/dual 独立 Stop |
| G7-05 | 14/19/27/31 | PASS | E3 allow 71/71、deny 52/52、stop 53/53、lead-approval 25/25、nonfusion-approval 28/28；**FC-05**：卸载后旧审批 `decided=cancelled`、不可决议 |
| G7-06 | 20/28/31 | PASS | E3 recovery 36/36；**FC-05**：重装后 startup recovery `uncertain`、case awaiting-user、不 replay |
| G7-07 | 08/18 | PASS | E3 allow/lifecycle 的七类 Handoff 卡片断言 |
| G7-08 | 13/30 | PASS | E3 allow 只读 Plan 折叠条 |
| G7-09 | 07/10/29 | PASS | **FC-03**：E3 stats 37/37（整体/分角色/历史合并/刷新一致/真实 coverage）；E1 统计 29 项 |
| G7-10 | 14/23/28/31 | PASS | **FC-04**：E3 connection 71/71（真实断线/恢复、READY 前禁用、无排队/重放、零新增请求）；E1 connection 27 项 |
| G7-11 | 01～31（生命周期） | PASS（删除项 NOT APPLICABLE） | 生命周期 159/159 + 1 N/A：正式 Tarball 干净 Profile、归档准入、stop-and-archive、运行中 `dsh plugin remove`（活动审批 + 活动长时工具）、无插件重启、重装恢复；rc.5 无 Session 删除（上游依据见 §14.6） |
| G7-12 | 14/20/28/31（工程前置） | **PASS** | `verify:all` exit 0、64 files/453 passed、pack/types/smoke 全绿；**2026-12-01 非嵌套 macOS 外部验证在同一最终候选上补齐 FC-05 调用链的原生 Sandbox 证据**：`pnpm e2e:m6:sandbox` 46/46（`workspace-write` / `enforcement=full`、两次越界写真实拒绝、一次 allow-once 精确执行、审批后越界写仍拒绝、单一决策命令身份、刷新零新增请求/Session、Chrome 残留 0，§15.9）；M6 allow 38/38、restart 41/41（旧审批不重放）与生命周期 159/159 + 1 N/A 复跑通过 |

### 15.6 显式限制与环境

1. **非嵌套 macOS 原生 OS Sandbox 强制（已于 2026-12-01 外部验证关闭）**：M7 Final Closeout 实施会话运行在外层 DSH `workspace-write` 文件沙箱内（嵌套），最小复现为 `sandbox-exec -p '(version 1)(allow default)' /bin/true` → `sandbox_apply: Operation not permitted`（exit 71），因此当轮无法自行取得 `pnpm e2e:m6:sandbox` 证据。2026-12-01 已在非嵌套 macOS 15.8 arm64 的**同一最终候选**上补齐：Sandbox 46/46（`workspace-write` / `enforcement=full`、两次真实拒绝、一次 allow-once、后续越界仍拒绝）、M6 38/38、生命周期 159/159 + 1 N/A、`verify:all` exit 0、Artifact 重建 byte-identical；详见 §15.9。
2. **测量口径**：本机外层沙箱拒绝 `/bin/ps`、`top`、`sandbox-exec`；进程归属用 `pgrep -fl <唯一 profile>`、进程组用 `pgrep -g`、内存用 `footprint -p` 逐进程求和。footprint 汇总包含共享内存重复计量，**不是精确物理 RSS**；本报告不据此宣称精确内存下降比例，只报告同口径的前后对比与残留差异。
3. **M1/M3 既有 stale 断言（提交前已修正）**：`m1-web`/`m3-web` 各 1 条断言期望 `[dsh-fusion-mode] client module loaded`，而产品自提交 `eec9770` 起输出 `[dsh-fusion-mode] workspace services ready`；证据收集阶段如实标注为 32P/1F、51P/1F，2026-12-01 提交前有限核查证明其仅为过时日志文本后，按维护者授权最小修正 oracle 并执行真实回归：M1 33/33、M3 52/52 全绿（见 §15.10）。M4/M5 runner 仍保留同一过时文本（其历史 E3 不在本轮授权范围，未修改）。
4. **FC-05 的 durable Pause 失败分支**：无法在真实 Host 外部注入（rc.5 归档先写、stop 不回滚），由 E2 确定性注入覆盖（同时覆盖返回 failure 与抛异常两种形态）；E3 覆盖成功路径与活动态热卸载真实行为。
5. **真实 Provider（E4）、Windows/Linux/SSH/WSL、M8/M9**：未授权或未执行，不纳入本轮判定；E2E 生命周期/资源治理仅本机 macOS 验证。
6. **环境**：macOS 15.8 arm64（Darwin 24.6.0）、Node v24.18.0、pnpm 11.25.0、DSH 精确 `0.2.2-rc.5`、Google Chrome 158.0.8127.88；用户本机 Chrome 全程未被触碰。

### 15.7 工作树与提交状态

- 分支 `main`；审查基线/Base SHA `3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa`；2026-12-01 按维护者授权以原子提交提交并推送到 `origin/main`（非 force），未 tag/Release/publish；逐项核查见 §15.10。
- 提交前工作树：tracked modified 41 个文件 + untracked 13 项（6 个新 E2E 脚本、4 个 fixture、3 个新 native 测试、1 个新 unit 测试、1 个新参考文档、1 个已归档计划）；提交后完整变更 = **57 个文件（16 新增 / 41 修改，+7,919 / −560）**；`evidence/` 仍由 `.gitignore` 排除，未提交任何证据、临时 Profile、Tarball 或缓存。
- 候选内容指纹：候选 Tarball SHA-256 `54542d06…`（439,745 B / 111 members；文档同步后再次 `pnpm pack` 仍为同一 SHA，说明非打包文档不进 Artifact）；untracked 交接包 `evidence/fc06/candidate-untracked.tgz` SHA-256 `93b673b5…`（77,249 B）。验证开始时 `git diff` 实测 SHA-256 `080dba68…`（314,981 B，41 files），与交接 patch `2f3cd306…`（271,479 B，36 files）的差异仅为 5 个文档文件；产品源码/脚本/测试与 patch 一致（`git apply --check --reverse` exit 0）。原记录的 `57220d97…` 为本 Agent 在最终文档同步前生成的交接元数据（生成后又有 docs-only 编辑），与非嵌套环境复核实测 `080dba68…`/`49782825…` 的差异仅为文档文件，判定为交接元数据漂移、不影响 Artifact。文档同步过程中的实测值（`git diff` SHA-256）：验证开始 `080dba68…`、外部验证文档更新后 `49782825…`、本记录写入前 `6320a9bd…`，差异全部为文档文件；由于本记录本身属于 diff 内容，提交时的最终值由提交者在提交前复算，**Artifact 始终为 `54542d06…`**，不受文档变化影响。`git diff --check` exit 0。
- **Commit Readiness = READY**：生产代码、测试、E2E 基础设施与文档均已就绪；唯一外部验证项（非嵌套原生 Sandbox）已于 2026-12-01 在同一候选上补齐（§15.9）。提交拆分建议见下。

建议提交拆分（按依赖顺序，不强制机械拆分）：
1. **共享 E2E Browser 资源治理**：`scripts/e2e/browser.mjs`、`reap-browsers.mjs`、`fc07-acceptance.mjs`、6 个 Driver + 9 个 Runner 改造、`tests/unit/e2e-browser-lifecycle.spec.ts`、`tests/fixtures/e2e-chrome/`、`docs/reference/m7-e2e-browser-resource-management.md`。
2. **模型配置、统计与连接定点修复**：`packages/host/src/service.ts`（FC-01/02/03）、`packages/contracts/src/projection.ts`、`packages/client/src/{connection,stats}.ts`、对应 unit/native 测试与 harness。
3. **生命周期安全修复与证据驱动**：`packages/host/src/service.ts`（FC-05 部分需与第 2 项同文件协调，可按 hunk 拆分或合并）、`tests/native/m7-unload-safety.spec.ts`、`scripts/e2e/{m7-uninstall,drive-m7-closeout,fc07-acceptance,session-log,m7-closeout-lifecycle}.mjs`、`m6-approval-probe.mjs` 可选参数。
4. **验收驱动与文档**：`docs/`（验证报告、证据索引、E2E 资源管理、技术设计、能力矩阵、兼容矩阵、State Schema、Acceptance、Roadmap、计划）、`AGENTS.md`、`.agent/note/m7-implementation{,.en}.md`。

### 15.8 External Validation Prompt（历史存档；已于 2026-12-01 执行）

以下 Prompt 为交接给非嵌套环境的原始文本，已于 2026-12-01 执行并关闭；结果见 §15.9。**External Validation Required = NO（已完成）。**

```markdown
# M7 Final Closeout — Non-nested External Validation

你是 `cherrchen/dsh-fusion-mode` 的专项验证 Agent。本轮只验证主开发 Agent 已完成的最终 M7 Closeout 候选，不新增功能或 Milestone。

**候选身份**

- Repository: https://github.com/cherrchen/dsh-fusion-mode
- Base SHA: 3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa（origin/main）
- HEAD / Branch: 3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa / main（候选为**未提交工作树**，不是远端 HEAD）
- Candidate fingerprint:
  - Tarball SHA-256: 54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00
  - Size / Members: 439,745 bytes / 111 members
  - tracked diff: git diff（271,479 bytes）SHA-256 2f3cd30660ed503ca1236138ca37cd189a3a72612b7ac0fa13243101b81f044c
  - untracked bundle: evidence/fc06/candidate-untracked.tgz SHA-256 93b673b5c73a97be9f5412c76685f116021d06254e6aa14491f0e89301accc6c
- 工作树交接方式: 在工作树根应用 `git apply evidence/fc06/candidate-tracked.patch`（含二进制/重命名），解压 `candidate-untracked.tgz`；或由维护者以同一 base SHA + 完整工作树快照交付。请先用 `git status --short`、`git diff --stat`、`pnpm pack` 复核 Tarball SHA-256 与上述一致，再开始验证。

**必读**

完整阅读 `AGENTS.md`；阅读 `docs/reference/m7-verification-report.md` §15（M7 Final Closeout）、`docs/reference/m7-evidence-index.md`、`docs/reference/m7-e2e-browser-resource-management.md` 与原始 G7 验收合同（`docs/requirements/dsh-fusion-mode-acceptance.md` §7）。

**剩余验证（唯一阻塞项）**

1. **G7-12 / FC-05 安全调用链的非嵌套 macOS `workspace-write` 原生强制**。本候选修改了审批撤销、Agent 取消、Tool Guard 生命周期、Host dispose、SQLite 关闭顺序与 Workspace Archive Admission，必须取得新鲜证据。
   - 环境预检: `sandbox-exec -p '(version 1)(allow default)' /bin/true` 必须 exit 0（主开发环境为嵌套沙箱，返回 `sandbox_apply: Operation not permitted`，exit 71）。
   - 命令: `CI=true pnpm_config_verify_deps_before_run=false pnpm e2e:m6:sandbox`
   - 必须观察: `sandbox.mode=workspace-write`、`enforcement=full`；工作区内合法写入成功；未授权工作区外写入真实拒绝（`denied=true`）；恰好一次 allow-once 审批精确执行一次；审批后的后续越界写仍被拒绝；durable approval 只记录一个决策命令身份；无旧审批/Effect 重放；刷新前后模型请求与 Session 数不变；测试结束后本阶段拥有的 Chrome 残留 = 0。
   - 对应 G7-12（及 FC-05 的安全收敛边界）。

2. **非嵌套环境复核最终候选身份**：`pnpm pack` 必须得到同一 SHA-256 与成员数（构建确定性）；`CI=true pnpm verify:all` exit 0。

3. **可选但推荐**：在非嵌套环境重跑 `CI=true pnpm_config_verify_deps_before_run=false pnpm e2e:m6`（M6 控制回归基准）与 `node scripts/e2e/m7-uninstall.mjs`，确认安全路径在真实 OS 强制下无回归。

**缺陷处理**

区分环境失败、测试基础设施失败与真实生产代码缺陷。默认不修改生产实现；不降低断言；实际缺陷报告维护者。

**交付**

记录候选身份、Artifact、实际命令、退出码、全部结果、原始证据路径、剩余阻塞及 G7 判定。更新 `docs/reference/m7-verification-report.md` 与 `docs/reference/m7-evidence-index.md`。不 commit、不 push、不 tag、不 Release、不 npm publish；不进入 M8/M9。完成后停止。

### End of External Validation Prompt
```

### 15.9 External Validation Results（2026-12-01，非嵌套 macOS）

**环境**：macOS 15.8（24H23）arm64；Node v24.18.0；pnpm 11.25.0；DSH 精确 `0.2.2-rc.5`；无外层 DSH 沙箱。`sandbox-exec` 真实应用 profile：`sandbox-exec -p '(version 1)(allow default)' /usr/bin/true` → exit 0；deny profile 对 `/tmp` 写入返回 `Operation not permitted`（exit 1），allow profile 写入成功。**预检命令差异**：本机 macOS 不存在 `/bin/true`（`ls: /bin/true: No such file or directory`），因此任务书的 `sandbox-exec -p '(version 1)(allow default)' /bin/true` 以 `execvp() ... No such file or directory`（exit 71）失败；以 `/usr/bin/true` 执行同一 profile 即 exit 0，且 deny/allow 对照证明 profile 真实生效。这是环境二进制差异，不是嵌套沙箱。

**候选身份复核**：

| 项目 | 结果 |
| :--- | :--- |
| Tarball | `pnpm pack`（`packages/bundle`；`verify:all` 重建前后各一次）→ SHA-256 `54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00`，439,745 B，111 members；两次完全一致 |
| 工作树 | HEAD `3bd3d9ce…`；`git apply --check --reverse evidence/fc06/candidate-tracked.patch` exit 0（当前树包含交接 patch 全部改动）；产品源码/脚本/测试与 patch 一致 |
| tracked diff | 验证开始时实测 `git diff` SHA-256 `080dba68…`（314,981 B，41 files）；交接 patch `2f3cd306…`（271,479 B，36 files）；逐文件比对差异仅 5 个文档文件。原记录 `57220d97…` 不可复现，判定为交接元数据漂移，不影响 Artifact；本报告更新后 diff 再次变化（仍为文档），Tarball 不变 |

**G7-12 / FC-05 原生 Sandbox（唯一阻塞项）**：命令 `CI=true pnpm_config_verify_deps_before_run=false pnpm e2e:m6:sandbox` → **exit 0，46/46**（证据 `evidence/m6-s/sandbox-e2e/`；日志 `evidence/fc06/external-2026-12-01/e2e-m6-sandbox.log`）。原始观察：

- 工作区内合法写入：`sandbox.mode=workspace-write`、`denied=false`、`enforcement=full`；marker 精确写入一次 `M6S-INSIDE-WRITE`；
- 两次未授权越界写：`workspace-write` + `denied=true` + `enforcement=full`，`Operation not permitted` ×2；两个 outside marker 在审批前后保持原值；
- 恰好一次 allow-once：审批经 `/fusion approve <id> <token>` 走原生命令路径，升级执行 `danger-full-access` 且只写一次 `M6S-APPROVED-ONCE`；之后越界写仍被拒绝，outside-after marker 保持原值；
- durable approval 只有一条 `allowed` 记录与一个 `decision_command_id`（`cmd-…-2:approval`），`commands` 只有一条 `approval-decision`；无旧审批/Effect 重放（同一候选另跑 `M6_SCENARIO=restart` 41/41：重启后旧审批不可决议、不重放、零新增模型请求）；
- 刷新前后 provider 请求 7→7、Session 2→2；测试拥有的 Chrome 残留 0（`browser-run.json`：`processGroupEmpty=true`、`endpointReleased=true`、`profileRemoved=true`、`residualPids=[]`），Host/Chrome 进程 0。

**工程门禁与推荐回归**：

| 命令 | 结果 |
| :--- | :--- |
| `CI=true pnpm verify:all` | **exit 0**；64 files / 453 passed / 1 skipped；smoke:compose 32/32；pack:check 111 members；types:packed 34 peers + strict consumer；smoke:packed 通过 |
| 重建后 `pnpm pack` | 同一 SHA `54542d06…`（439,745 B / 111 members） |
| `CI=true pnpm_config_verify_deps_before_run=false pnpm e2e:m6` | **exit 0**，38/38（`evidence/m6/e2e-web/`） |
| `CI=true pnpm_config_verify_deps_before_run=false pnpm e2e:m6:restart` | **exit 0**，41/41（重启后旧审批不可决议、不重放、零新增模型请求；`evidence/m6/e2e-web-restart/`） |
| `node scripts/e2e/m7-uninstall.mjs` | **exit 0**，159/159 + 1 NOT APPLICABLE（pending 62、archive 97；`evidence/m7/uninstall-lifecycle/`、`evidence/m7/archive-lifecycle/`） |

**判定**：G7-12 = PASS；G7 = PASS（G7-01～12）；M7 Final Closeout = COMPLETED；M7 = READY FOR FINAL MAINTAINER ACCEPTANCE；Commit Readiness = READY。外部验证未修改任何产品代码、测试或 E2E 断言，仅更新本报告、证据索引、路线图、验收状态、计划、Agent 知识笔记与 AGENTS 的验证记录。保留限制不变：真实 Provider E4 未授权；Windows/Linux/SSH/WSL 与 M8/M9 未执行；M1/M3 既有 stale console 断言已在提交前按授权修正并真实回归通过（§15.10）；rc.5 无 Session 删除，G7-11 删除项 NOT APPLICABLE。

### 15.10 提交前有限核查与最终处置（2026-12-01）

按维护者 2026-12-01 的最终审计、提交与推送授权，对候选工作树执行范围限定的提交前核查（7 项），未新增 Milestone、未扩大开发范围。

| 核查项 | 结果 |
| :--- | :--- |
| 1. FC-01～07 代码/测试/文档齐全 | PASS：产品代码（Host/Contracts/Client）、E1/E2 测试、E2E 驱动、验证报告/证据索引/E2E 资源管理文档/归档计划全部在工作树；按依赖组织为原子提交（产品修复、共享 E2E Browser 生命周期、活动态热卸载证据驱动、M7 文档同步、提交前核查与计数修正） |
| 2. Chrome 回收覆盖完整受控进程组 | PASS：cleanup 只对本次 Run 的进程组发信号（`process.kill(-pgid)`），主进程存活时先收编组内 helper；主进程退出后若组内出现未证明成员则拒绝组信号、仅清理已知 pid；退出验证以 `pgrep -g <pgid>` 为空为准，Profile 字符串只用于归属证明而非清理依据 |
| 3. Lease Reaper 进程身份验证 | PASS：`proveLeaseOwnership` 校验 lease schema/pid/port/临时根/owner marker Run ID/主进程命令行/进程组领导/DevToolsActivePort 端口一致性；owner 存活或过新 Lease 跳过；不可证明的 Lease 只报告不终止；仅当主进程已退、组为空且 Profile 已消失时做 metadata-only 清理；T08/T12 覆盖未授权监听与不可证明进程的不误杀 |
| 4. 活动态热卸载顺序 | PASS：`fusion-mode.held-approvals` effect 在构造函数最后注册，Cordis 逆向 dispose ⇒ 先于 `fusion-mode.database`（`handles.clear()` + SQLite close）；E2 detached-signal 反向对照与 E3（`approval/decided=cancelled`、turn 结束、无新请求/Session）共同证明审批撤销、Agent 取消、Guard 释放与关库顺序安全 |
| 5. 归档持久化失败后 Host 重启 | PASS：重启后无原生 Agent 存活，`sidekick-active`/`waiting-approval`/`interrupting` 一律恢复为 `uncertain`（`restarted-with-active-sidekick`、epoch 递增、owner 撤回），需要 live Sidekick 的 Batch 取消，activation/approval/effect 冻结为 uncertain，启动路径不调用 `agents.start/resume`；E3 重装重启证据：recovery case awaiting-user、convergence uncertain、无 replay、无替代 Sidekick |
| 6. M1/M3 历史 stale 断言 | 证明仅为过时日志文本（产品自 `eec9770` 起输出 `[dsh-fusion-mode] workspace services ready`，断言写于 `8f5b502`）；按维护者授权最小修正测试 oracle，真实回归 `m1-web` **33/33**、`m3-web` **52/52** 全绿。M4/M5 runner 仍保留同一过时文本（其历史 E3 不在本轮授权范围，未修改） |
| 7. 新增文件与候选身份 | PASS：本轮新增 16 个文件、修改 41 个（合计 57 个文件，+7,919/−560）：6 个 E2E 脚本、4 个 fixture、3 个 native 测试、1 个 unit 测试、E2E 资源管理文档与归档计划全部纳入提交；Artifact 仍为 `54542d06…`（439,745 B / 111 members），提交前后两次 `pnpm pack` 一致 |

**提交前测试基础设施修正（有限范围）**：压测发现真实 Chrome 启动早期退出时，`verifyDevToolsOwnership` 可能把“进程已退出（未回收僵尸进程无命令行）”误报为“端点归属失败”，导致 T03 在并行负载下偶发失败。修正为：归属验证失败时先有界等待子进程退出（已退出则报 `Chrome exited …`），并在写入 Lease 前要求端点仍在应答（`fetchVersion`），避免返回已退出的浏览器；T03 断言改为匹配退出诊断。修正只涉及测试基础设施（`scripts/e2e/browser.mjs` 与测试 oracle），不改变产品 Artifact。

**受影响门禁复跑（提交前）**：`pnpm lint` 0 warnings / 0 errors（225 文件）；`vitest run` **64 files / 453 passed / 1 skipped**（连续 2 次）；浏览器生命周期测试混合批次连续 5 次通过；真实 `M7_SCENARIO=simple` E3 **23/23**；`CI=true pnpm verify:all` **exit 0**（lint、typecheck、build、test、smoke:compose 32/32、pack:check、types:packed 34 peers、smoke:packed）；`pnpm docs:check` 0 errors / 0 warnings；`git diff --check` 干净。

**提交与推送**：Base `3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa` → `main` 按依赖组织为原子提交（FC-01～05 产品修复、共享 E2E Browser 生命周期、活动态热卸载证据驱动、M7 文档同步、提交前核查与计数修正）；pre-commit（暂存文件 oxlint + whitespace）与 pre-push（compat contract + docs check）钩子通过；推送 `origin/main`（非 force、未重写历史）。最终 HEAD、Compare URL、GitHub Actions 结果与远端一致性见交付报告。

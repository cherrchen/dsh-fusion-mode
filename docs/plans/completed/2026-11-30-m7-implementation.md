# M7 Implementation（M7-B～G）实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-30-M7-IMPLEMENTATION |
| 状态 | **已完成**（2026-11-30；M7-B～F COMPLETED，M7-G = COMPLETED（2026-11-30 外部验证），G7 = PASS；见 [验证报告 §9](../../reference/m7-verification-report.md)） |
| 依据 | [M7 UI/UX 设计规范](../../requirements/m7-client-ui-design.md)（UI-01～31，冻结）、[M7 Client 技术架构](../../architecture/m7-client-technical-design.md)、[原生 Client 能力矩阵](../../reference/m7-native-client-capability-matrix.md)、[Foundation 验证报告](../../reference/m7-foundation-verification-report.md)、[G7 验收细化](../../requirements/dsh-fusion-preset-acceptance.md) |
| 基线 | 维护者审查基线 `47c2c2d512e422a39bac6fa8749891512228e204`（分支 `main`，工作树干净） |
| 前置 | FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY WITH PRECONDITION |

## 0. 目标与范围

把 Foundation 已验证的原生接缝转成正式产品：

1. **Implementation Preflight**：PRE-01 历史 Sidekick 输入隔离（P0）、PRE-02 Approval 操作事实的 Native Turn 边界（P1）、PRE-03 Resource 真实角色归属（P1）。
2. **M7-B**：正式双角色工作台（A2 右栏 pane 与 Files 同屏）、Sidekick 生命周期、统一历史选择器、返回当前、按 Lead 的展示偏好。
3. **M7-C**：正式运行控制（Send 与整体 Stop 独立、Pause/Resume 紧凑控件）、正式 Approval 卡片（知情授权）、持久 Recovery 面板。
4. **M7-D**：Handoff 七类独立事件卡片、只读 Global Plan 折叠条。
5. **M7-E**：两层模型/Effort 菜单、全局默认 + Lead Session 覆盖、整体/分角色统计、原生插件设置分区。
6. **M7-F**：连接/重连安全、跨 Lead 隔离、禁用/卸载与资源释放、临时原型清理、主题/i18n。
7. **M7-G**：G7-01～12 正式验收与证据（真实 packed Tarball、真实 Web Host、真实 Chromium、Scripted Provider）。

不新增 Milestone，不进入 M8/M9，不 commit/push/tag/Release/publish，不改上游，不扩大 DSH 兼容范围。

## 1. 环境预检（2026-11-30）

| 验证能力 | 实际状态 | 证据 | 影响 |
| :--- | :--- | :--- | :--- |
| E1 单元 / 真实 SQLite | 可用 | 基线 `pnpm test` 47 文件 298 passed / 1 skipped | 无 |
| E2 Native Testkit + Scripted Provider | 可用 | 基线同一套件（`tests/native/*`） | 无 |
| E2P 独立 OS 进程 | 可用（spawn/kill 正常） | 环境预检 `spawn=ok`；既有 m6-crash/m7-recovery 驱动可复用 | 无 |
| E3 Browser | **可用** | 预检：回环监听、子进程、headless Chrome CDP `1+1=2` 成功 | 可执行真实浏览器验收 |
| Packed E3 | 可用（同上，正式 Tarball 安装链已在仓库） | `scripts/e2e/packed.mjs`、`scripts/lib/dsh-runtime.mjs` | 可执行正式 packed 验收 |
| 原生 macOS Sandbox 强制 | **BLOCKED（外层嵌套）** | 预检 `sandbox-exec` → `sandbox_apply: Operation not permitted` | 真实 OS 权限强制专项需外部非嵌套复验；不得用 `danger-full-access` 伪造 |

环境限制按任务书第 26/35 节处理：继续完成全部不受影响的工作，受影响的 OS 强制证据标记 PENDING EXTERNAL VALIDATION，并在最终报告附完整 External Validation Prompt。该外部验证已于 2026-11-30 完成（非嵌套 macOS `workspace-write` 46/46、卸载 52/52，G7 = PASS）。

## 2. 工作包

| 工作包 | 实际模块改动 | 前置 | 关键正反例（安全不变量） | 证据等级 | G7 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| PRE-01 历史 Sidekick 输入隔离 | `packages/host/src/coordinator.ts`（`refuseSidekickInput` 按目标身份分域）、`packages/host/src/service.ts`（观察入口只撤回当前执行身份）、`tests/native/m7-sidekick-input.spec.ts` | 无 | 历史/保留/已退役/Stop 后目标：拒绝输入且**不**改当前 Batch 的 epoch/owner/approval/handoff；当前活动目标：合法撤回；无额外模型请求；退役 Session 不可再 Resume/Rework | E2（双 Batch 真实场景） | G7-01/05 |
| PRE-02 审批操作事实 Turn 边界 | `packages/host/src/service.ts`（`operationFactsOf`：按当前 Native Turn 定位、唯一候选、畸形/不可序列化保守失败） | 无 | 同 Call ID 跨 Turn 不误配；当前 Turn 缺失匹配 → 不可决议；多候选 → fail closed；畸形参数 → fail closed；长/敏感命令脱敏但不丢授权目标；合法 occurrence 正常授权 | E1 + E2 | G7-05/12 |
| PRE-03 Resource 角色归属 | `packages/contracts/src/projection.ts`（新增有界 Sidekick 历史/归属字段）、`packages/client/src/resource.ts`（Lead 必须为 Fusion Lead 且 Sidekick 必须在该域可信投影中）、`packages/host/src/projection.ts`/service（发布权威历史） | PRE-03 字段 | 错误 Lead / 错误 Sidekick / 普通 Agent Team 子会话 / 伪造地址均拒绝；历史合法 Sidekick 可只读打开；地址本身不是授权 | E1 + E2 + E3 | G7-01/02 |
| M7-B 双角色工作台与生命周期 | `packages/client/src/components.tsx`、`controller.ts`、`locales.ts`、新增 `workbench.tsx`/`history.tsx`；Host 投影补 `sidekickHistory` | PRE-01/03 | 未创建不显示；首次创建自动展开；关闭仅展示；同批保 Session、新批切换；历史只读不抢切、返回当前；双 Lead 偏好隔离；刷新/重启恢复；无额外请求/订阅泄漏 | E1 + E3 | G7-01/02 |
| M7-C 控制、审批与 Recovery | `components.tsx` 拆分：Lead composer 控件（Send 与 Stop 独立、Pause/Resume）、`approval.tsx`、`recovery.tsx`；Host `legalActions` 复核与 `operationSummary` 展示 | PRE-02 | Send 与 Stop 独立可达；活动期纠正走 Steering；未收敛 Resume 拒绝；Stop 不可逆；错 Token/旧 occurrence 拒绝；折叠后审批可达；黄点出现/消失；Recovery 用用户观察版本、陈旧拒绝、无超时、不重放 | E1 + E2 + E3 | G7-04/05/06 |
| M7-D Handoff 与 Global Plan | `packages/client/src/handoffs.tsx`（七类映射/状态/摘要，去重）、Host `FusionHandoffEvent` 补 delivery 状态；`plan` 只读折叠条 | 无 | 七类真实映射；prepared/failed/uncertain 不伪成功；刷新不重复；Complete ≠ Accepted；Plan 默认折叠、accepted/total、无编辑/进度条；零模型请求 | E2 + E3 | G7-07/08 |
| M7-E 模型、统计与设置 | `packages/contracts` 路由/设置类型；Host `/fusion route` 扩展全局默认 + Session 覆盖/重置（最小 Schema 迁移）、`settings.section` 客户端分区；两层菜单；统计聚合 | 无 | 全局只影响新 Session；Session 独立覆盖/重置；刷新/重启保持；在途请求/工具/审批不中断；下一合法请求生效；非法模型显式失败；统计按唯一 Session 去重、缓存率加权、速率不叠加 | E2 + E3 | G7-03/09 |
| M7-F 生产装配与生命周期 | `packages/client/src/index.ts` 退役 Foundation ControlPanel 调试入口、保留正式组件；disposer/订阅审计；断线禁用陈旧决议；禁用/卸载清理 | B～E | 断线快照非实时、不提交陈旧审批/恢复；重连权威同步、不自动重放；双 Lead 隔离；禁用/卸载无孤儿执行/审批/订阅；正式 Tarball 装配；Light/Dark + 中英文 | E1 + E3 | G7-10/11 |
| M7-G 正式验收 | `scripts/e2e/drive-m7*.mjs` 扩展、新增场景、证据目录 `evidence/m7-b-g/`；验证报告与证据索引 | 全部 | G7-01～12 逐条证据；刷新/重连零模型请求；正式 Tarball 干净 Profile | E3 + E2P | G7-01～12 |

## 3. 执行顺序

1. PRE-01 → PRE-02 → PRE-03（硬门槛，各自 E1/E2 通过后才继续）。
2. 契约/投影最小扩展（供 B/C/D/E 共用）→ M7-B → M7-C → M7-D → M7-E → M7-F。
3. M7-G：扩展 E3 驱动，逐场景取得新鲜证据，汇总报告。

## 4. 安全不变量（本轮必须保持）

- Host SQLite 是业务唯一权威；原生 ApprovalService/Sandbox 是权限唯一权威；Observation Token + 唯一结算路径不变。
- Stop 永久 latch 不被 Pause/Resume/Recovery/模型工具解除；未安全收敛不得 Resume。
- Sidekick 只读、无独立 Composer/模型请求；历史浏览不激活 Agent。
- 无新增 Remote endpoint / forwarded event / HTTP 路由 / DOM patch；写通道只有 `/fusion` 可信命令。
- 跨 Lead 永久隔离（审批/Recovery/Plan/统计/偏好/历史）。
- 不伪造完成、验收、生效；未知保持 uncertain。

## 5. 退出门槛

- PRE-01～03 全部 PASS（真实测试，非仅编译）。
- M7-B～F 工作包交付：正式 UI + Host 合同 + 对应测试；无生产调试旁路。
- `pnpm verify:all` exit 0；`git diff --check`、`git status --short` 审计通过。
- G7-01～12 逐条有真实证据或明确 BLOCKED（仅限外层嵌套沙箱导致的原生 OS 强制专项）。
- 若存在仅缺外部环境证据的情形，输出完整 External Validation Prompt 与交接材料。
- 不做 commit/push/tag/Release/publish；不进入 M8/M9。

## 6. 实际结果（2026-11-30）

| 项 | 结果 |
| :--- | :--- |
| PRE-01 | PASS —— 双 Batch E2：历史 Sidekick 输入不改变当前 Batch 的 epoch/owner/activation/approval/convergence；retained 单 Session 隔离；Stop 合同不变 |
| PRE-02 | PASS —— E1 5 项 + E2 1 项：Turn 边界、唯一候选、畸形/缺失/循环参数 fail closed；真实操作 ≠ 模型理由；allow-once 一次 |
| PRE-03 | PASS —— E1 7 项 + wire 旧记录归一化 + E2 发布 `sidekickHistory`；投影成为 Resource 唯一授权依据 |
| M7-B | COMPLETED —— 正式工作台/历史选择器/返回当前/自动跟随/按 Lead 偏好；E3 lifecycle 58/58 |
| M7-C | COMPLETED —— 状态条/独立 Stop/紧凑 Pause/Resume/知情审批/Recovery；E3 allow 62、stop 54、deny 53 + M6 pause/steer/stop-active 43/38/40 |
| M7-D | COMPLETED —— 七类 Handoff 卡片（Complete ≠ Acceptance）、只读 Plan 折叠条；E3 allow 检查 |
| M7-E | COMPLETED —— 两层模型菜单、部署默认/Session 覆盖/重置（Schema v10）、整体/分角色统计；E2 2 项 + E3 |
| M7-F | COMPLETED —— 移除临时 ControlPanel、连接 + liveness 门禁、正式 packed 装配；E3 真实 TCP 断线/恢复 |
| M7-G | COMPLETED —— 产品级证据 380/380；2026-11-30 外部验证补齐非嵌套 macOS `workspace-write` 46/46 与卸载 52/52（G7 = PASS） |
| 工程门禁 | `pnpm verify:all` exit 0（53 文件 318 passed / 1 skipped）；compat/docs/diff 全通过 |
| Tarball | SHA-256 `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d`，364,594 B，104 members |

详细判定见 [M7 验证报告](../../reference/m7-verification-report.md) 与 [证据索引](../../reference/m7-evidence-index.md)。

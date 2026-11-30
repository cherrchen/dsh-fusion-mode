# M7 Foundation 实施计划（PF-09～13、原生 Client 接缝验证与最小纵向原型）

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-30-M7-FOUNDATION |
| 状态 | **已完成（FND-R closeout，2026-11-30）**：M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY FOR MAINTAINER REVIEW；G7 = NOT RUN；M7-B～G 未授权 |
| 里程碑 | [M7](../../roadmap/README.md)（M7 Foundation 阶段，不判定 G7） |
| 参考基线 | `33c0abacc82fcf8c5e000936439813e87339f45b`（`docs: sync M7 UI/UX design baseline and ADR-0034`），分支 `main`，工作树干净 |
| 产品设计 | [M7 Client UI/UX 设计规范](../../requirements/m7-client-ui-design.md)（UI-01～31，已冻结） |
| 技术决策 | [ADR-0034](../../decisions/ADR-0034-m7-native-first-client-ui.md)（DEC-053） |
| DSH 基线 | 精确 `0.2.2-rc.5`（最低支持 = 开发 Pin = 实际安装版本）；项目版本 `v0.0.0` |
| 授权范围 | PF-09～13 修复、工程门禁加固、M7-A 原生接缝验证、最小真实纵向原型、正式 Client 技术架构与第二轮计划；**不** commit/push/tag/发布，**不** 进入 M7-B～G，**不** 判定 G7，**不** 进入 M8/M9，**不** 修改上游 |

## 1. 目标

关闭远端源码审查提出的 PF-09～13（审批发生身份、审批角色隔离与唯一结算入口、Pause/Resume 真实安全收敛、Recovery 发生身份与真实 CAS、Runtime Detector 事件去重与代际隔离），加固生产装配与 `types:packed` 门禁，并在精确 `0.2.2-rc.5` 上验证原生 Client 接缝、产出最小真实纵向原型与可分阶段实施的正式 Client 技术架构。

本轮结束后必须停止，等待维护者中间技术评审；G7 保持 NOT RUN。

## 2. 非目标

- 不实现正式双角色视图、正式 Handoff 七类卡片、正式统计/设置面板（属 M7-B～G）。
- 不调整 Runtime 阈值（属 M9/OQ-025），不新增未经授权的 Remote endpoint/forwarded event/HTTP 路由。
- 不改变 UI-01～31 产品行为，不扩大 DSH 支持范围，不修改上游源码。
- 不做真实 Provider E4、不做跨平台 Sandbox（M8）。

## 3. 当前状态调查（E0，基线事实）

| 编号 | 位置 | 现状（E0） | 结论 |
| :--- | :--- | :--- | :--- |
| E0-1 | `service.ts` `holdApproval` | `nativeApprovalId = String(request.callId ?? 'request')`；`approvalId = 'approval_' + sessionId + '_' + nativeApprovalId` | 用可复用的 Call ID 充当原生审批身份；无 callId 时全部折叠为 `request`；同一 Session 内两条真实请求（尤其跨 Turn/Activation）会命中 `approvals_native_unique` 或覆盖 `held` 句柄 → PF-09 |
| E0-2 | `dsh-user-approval` rc.5 `src/index.ts` | `request()` 先 `session.append('approval/asked', { id: ApprovalRequestId(randomUUID()), ... })`（同步提交并派发 `session/event`），再 `decide()` 派发 `approval/request` 瀑布 | 存在真实、每次请求唯一、且持久化在原生 Session 日志中的发生身份；`session/event` 同步先于瀑布 → 可合法关联 |
| E0-3 | `service.ts` `decideApproval` | 直接 `held.settle(...)` 后写 durable 状态，绕过 `beginApprovalDecision` 的 CAS/域/角色/冻结校验 | 第二结算入口 → PF-10 |
| E0-4 | `service.ts` `install` | `approvalBridge` 默认 `'native'`；`packages/bundle/cordis.patch.yml` 未配置 → 生产默认不持有 Sidekick 审批 | 生产装配不满足独立 Sidekick 审批合同 → §9 |
| E0-5 | `service.ts` `pause()`/`stop()` → `convergeControl` → `trackConvergence` | `liveActivations.length === 0` 立即 `markConverged`；`alreadyPaused/alreadyStopped` 重放路径返回空数组 | 重复 Pause/Stop 可提前宣布 `settled` → PF-11 |
| E0-6 | `coordinator.resumeTx` | 只校验 `pauseRequested`，不校验 `convergence` 与在途原生状态 | 取消未收敛或 uncertain 时可 Resume → PF-11 |
| E0-7 | `service.ts` `openRecoveryCases` | `caseId = 'recovery-' + leadSessionId`（确定性） | 同一 Lead 的第二次独立故障无法产生独立 Case → PF-12 |
| E0-8 | `service.ts` `runControlCommand('recover')` | `expectedStateVersion: coordinator.authorityOf(lead)?.stateVersion ?? 0`（Host 自动读取最新值） | 陈旧决议自动通过 CAS → PF-12 |
| E0-9 | `coordinator.confirmRecoveryTx` | 确认后无条件 `convergence: 'settled'` | 把"用户同意恢复"表述为"未知原生效果已收敛" → PF-12 |
| E0-10 | `fallback/index.ts` `ScopedFailureDetector.observe` | 仅按 tool/args/error 文本累计；无事件发生身份去重；成功不打断连续失败；scopeKey 不含 epoch | 重复事件提前达到阈值/跨代际累计 → PF-13 |
| E0-11 | `service.ts` `observeHandoffCycle` | 无失败签名时统一用 `'no-observable-failure'` 作为 block signature | 不同阻塞问题误判为同一震荡 → PF-13 |
| E0-12 | `packages/host/src/service.ts` `controlView` | `recoveryPending = snapshot.recoveryCases.length > 0`；approvals 仅来自进程内 `held` | 已 confirmed 的 Case 仍显示为待恢复；队列不反映持久化真实状态 → PF-12/PF-10 |

## 4. 设计要点

### 4.1 PF-09 审批发生身份

`approval/asked` 的 `id`（`ApprovalRequestId`，每请求一个新 UUID，随原生 Session 日志持久化）成为审批发生身份：

- 持久化字段：`native_request_id`（发生身份）、`request_seq`（`approval/asked` 的原生事件序号）、`native_turn`（当前 turn 开始序号）、保留 `call_id` / `native_approval_id` 作为审计关联，不再承担唯一性。
- Schema v7：新增列与 `UNIQUE(lead_session_id, native_request_id) WHERE native_request_id IS NOT NULL`；移除以 Call ID 为基础的 `approvals_native_unique`。旧行 `native_request_id` 为 NULL，保持原有身份，不得伪造；启动恢复已将 pending/resolving 置为 `uncertain`，旧行不可决议。
- 关联规则：Host 在 `session/event` 中按顺序缓存 `approval/asked`（id/toolName/callId/seq）；`holdApproval` 以 (session, toolName, callId) FIFO 匹配最旧的未消费 ask，得到发生身份；**匹配失败时不持有**（保守失败为 `unavailable`），绝不猜测。
- 结算：用户决议 → `beginApprovalDecision`（域/CAS/角色/冻结/幂等）→ 原生 settle → 由 `approval/decided` 事件（同一 id、真实 outcome）写入 durable 终态，避免把"已发出的决定"当成"原生已批准"。

### 4.2 PF-10 角色隔离与唯一结算入口

- 仅 Sidekick role binding 的审批被持有；Lead 与非 Fusion 审批一律 `next()`。
- 唯一业务入口：`runControlCommand('approve'|'deny')` 与编程入口 `decideApproval` 共用 `beginApprovalDecision` 校验；无进程内原生句柄时拒绝（数据库记录不是授权令牌）。
- 多审批：`held` 以发生身份为键，队列与投影以持久化 `pending/resolving` 行为准；`approval/decided` 只结束对应发生实例，最后一个待决审批结束才回落阶段。

### 4.3 PF-11 收敛与 Resume 资格

- 只有真实发起撤销的控制动作才进入收敛跟踪；`alreadyPaused/alreadyStopped` 重放不写入 `settled`。
- `markConverged` 仅在无有效在途 Activation（prepared/starting/started）时生效。
- `resumeTx` 要求 `convergence === 'settled'` 且无有效在途 Activation；uncertain 效果保持 uncertain，不因 Resume 改写。

### 4.4 PF-12 Recovery 发生身份与真实 CAS

- Case ID 为每次故障的发生实例：`recovery-<uuid>`；同一域同一故障状态（stateVersion + reasonCode + open/awaiting-user）重复启动保持幂等复用。
- `/fusion recover <caseId>@<stateVersion>`（或空格分隔版本号）必须由用户提交其观察到的版本；Host 不再自动填充，缺失/不匹配一律拒绝。
- 确认后 `convergence` 仅在无 uncertain 效果时置 `settled`，否则保持 `uncertain` 并记录用户已知悉的事实；Stop latch 优先。

### 4.5 PF-13 Detector 去重与代际隔离

- 观测样本携带真实发生身份 `(sessionId, eventSeq, phase)`，按 scope 去重；重复投递不累计。
- 成功结果写入进度边界并清空连续失败窗口（保留"同一 scope/key 只 nudge 一次"）。
- scopeKey = domain | batch | activation | epoch；新代际天然隔离。
- 无客观失败签名时不做震荡判定（避免把不同阻塞误判为同一震荡）。

## 5. 实施阶段

| 阶段 | 工作包 | 依赖 | 验证 |
| :--- | :--- | :--- | :--- |
| S1 | PF-09/PF-10：schema v7、审批发生身份关联、唯一结算入口、队列 | E0-1/2/3 | E1 真实 SQLite + E2 Native Testkit |
| S2 | PF-11：收敛真实性 + Resume 资格 | E0-5/6 | E1 确定性竞态（无 sleep）+ E3 |
| S3 | PF-12：Recovery 发生身份 + 真实 CAS + 诚实收敛 | E0-7/8/9/12 | E1 + E2P 重启 |
| S4 | PF-13：Detector 去重/成功重置/代际隔离 | E0-10/11 | E1 + E2 |
| S5 | 生产装配：`approvalBridge=hold` 默认进入 bundle patch、可配置、原生不可用时保守失败且可见 | S1 | E2 + packed profile E3 |
| S6 | `types:packed` 门禁：区分上游基线诊断与本插件引入诊断，未知诊断必须失败 | — | 工程门禁 |
| S7 | M7-A1～A7 原生接缝验证（E0 能力矩阵 + 最小运行探针） | 独立调查 | E0/E1/E2/E3 |
| S8 | 最小真实纵向原型（VS-01～VS-05） | S1/S2/S5/S7 | E3 真浏览器 + 正式 Tarball |
| S9 | 正式 Client 技术架构、能力矩阵、复用矩阵、M7-B～G 计划 | S1～S8 | 文档审计 |
| S10 | RDR/ADD/AC/追踪/Roadmap/AGENTS/Knowledge Note 同步与门禁 | 全部 | `verify:all` + `docs:check` |

## 6. 验证方法

- **E1**：`tests/unit/`（真实 `node:sqlite`、确定性交错，不使用固定 sleep 推断竞态）。
- **E2**：`tests/native/`（Native Testkit + Scripted Provider）。
- **E2P**：独立进程重启/崩溃恢复脚本。
- **E3**：真实 Web Host + Chromium（`scripts/e2e/cdp.mjs`）+ 正式 Tarball 安装的干净 profile。
- 正反例必须成对：重复事件幂等 / 独立事件累计；旧 Approval ID 不可结算新请求 / 合法新审批可 allow-once；迟到结束事件不影响新 Activation / 真实结束才收敛；旧版本 CAS 拒绝 / 用户提交的真实版本通过。

## 7. 退出门槛（M7-FND-01～10）

按任务书 FND-01～10 逐项判定，最低证据等级与通过条件见验收报告。任何安全硬门槛（审批旁路/重复结算/伪造收敛/Sandbox 强制）未闭合时不得判定 Foundation Ready。

## 8. 风险

| 风险 | 处置 |
| :--- | :--- |
| 原生 `approval/asked` 与瀑布的先后顺序在不同版本变化 | 只对精确 rc.5 成立；匹配失败保守失败，不猜测 |
| 同 Session 并行审批的上游限制 | 如实记录上游能力边界，不制造生产不可达状态 |
| M7-A 关键接缝不可用 | 记录 BLOCKED、最小上游接口需求与替代方案，不构建虚假 Projection |
| 低内存构建 | 保持串行、独立堆预算、不与 Chromium E2E 并行 |

## 9. 文档影响

新增 Foundation 验证报告、证据索引、原生 Client 能力矩阵、正式 Client 技术架构与第二轮计划；同步 RDR/ADD/AC/追踪矩阵/Roadmap/AGENTS/Knowledge Note（DOC-01～03、ADD §10.3）。

## 10. 完成标准

PF-09～13 有针对性复现、修复与回归证据；M7-A 每个候选接缝有真实证据等级与限制；纵向原型走通真实链路；工程门禁通过；文档与真实进度一致；工作树审计完成且不提交。


## 11. FND-R 收尾（2026-11-30）

FND-R 在同一工作树（继承上一轮未提交成果）上补齐全套阻塞证据并关闭 P0 缺口：

| 项目 | 结果 | 证据 |
| :--- | :--- | :--- |
| 真实浏览器 E3 纵向原型 | allow 34/34、deny 32/32、stop 34/34、simple 19/19、dual 36/36、recovery 18/18 | [验证报告](../../reference/m7-foundation-verification-report.md) §6；[证据索引](../../reference/m7-foundation-evidence-index.md) §2 |
| 非嵌套 macOS Sandbox | 24 场景 44/44 | 证据索引 §5 |
| 同 Native Session 路由 | Lead/Sidekick 模型与 Effort 在下一请求生效，在途工具不中断 | `tests/native/m7-routing.spec.ts`；Schema v8 |
| 结构化 Projection | 真实浏览器读取、刷新/双域/重启、模型上下文零注入、去重与体积实测 | 报告 §5；`m7-client-projection.spec.ts`、`m7-projection.spec.ts` |
| PF-09～13 | 全部 PASS；新增 13 项 E1/E2 测试（含真实 SIGKILL 双 Case 与早到取消回执） | 报告 §3 |
| GAP-01～08 | P0 全部关闭；04/05/07 以 Fusion-owned 适配关闭 | 报告 §4；能力矩阵 §8 |
| 工程门禁 | `pnpm verify:all` exit 0；42 文件 281 passed / 1 skipped；packed 严格类型 + 32/32 composition | 证据索引 §1 |

关键实现增量：Schema v8 `route_overrides`；`/fusion route`；客户端生产模块（Projection store、控制条、右栏 Sidekick pane/resource、只读 composer、Hero 过滤、显示用待交互、Recovery 面板、统计折叠、布局偏好）；steering correction turn 不再计入被撤回代际（修复 `return_to_batch` 被“上一代未收敛”拒绝）；Stop/Pause 继续把 Lead 在途 turn 纳入收敛。

**FND-01～10：全部 PASS。** 判定与限制见 [验证报告](../../reference/m7-foundation-verification-report.md) §9。Foundation 退出条件满足；本计划不判定 G7、不授权 M7-B～G，交由维护者审查。

## 12. FND-RF 审查修复（2026-11-30）

维护者对 `d8594341ef70105fd1a7af443806907da634fcfc` 的增量审查发现 PF-14～18、V-01、V-02。FND-RF 在同一工作树完成修复，不新增 Milestone，不进入 M7-B～G：

| 项目 | 修复 | 证据 |
| :--- | :--- | :--- |
| PF-14 审批角色隔离 | Lead/非 Fusion/无绑定内部 Sidekick/撤回 Sidekick 不再进入错误 hold；合法 Sidekick 按 live binding + started activation + 当前 epoch + open batch + active user task 判定 | `m7-role-isolation.spec.ts`；E3 lead-approval 24/24 |
| PF-15 occurrence/操作/观察状态 | created/duplicate/terminal/conflict；真实操作摘要与指纹；唯一 ask 匹配；observationToken + decidable；`/fusion approve|deny <id> <token>`；Schema v9 `operation_summary` | `m6-control`、`m7-pf`；E3 allow 43/43、deny 41/41 |
| PF-16 收敛 | Lead dispose 不清 Sidekick 跟踪；旧 handle 不影响新 generation；sent/uncertain effect 不伪造 settled | `m7-convergence-race.spec.ts`；`m7-pf` |
| PF-17 Projection | wire v2 `projectionRevision`；语义去重；append 成功后缓存；durable revision 恢复；Host/Client 共享 validator；真实断线重连 | `m7-projection`、`m7-projection-fold`、`m7-client-projection`；E3 dual 45/45 |
| PF-18 Recovery occurrence | open case 复用、确认后新 UUID、旧确认拒绝 | `m6-control`；E3 recovery 20/20；E2P 28/28 |
| V-01 packed/生产默认 | 正式 Tarball 装入仓库外 `DSH_HOME`；删除 service overlay；记录 SHA/成员/安装位置 | Tarball SHA `fc117954…`；E3 allow/simple/lead-approval/deny/stop/dual/recovery；Sandbox 46/46 |
| V-02 验收合同/接缝 | 恢复 FND-01～10 原始语义；Handoff 独立卡片；直接输入退役 Session；Resource 归属校验 | 验证报告 §12.3；`m7-projection`、`m7-sidekick-input` |

工程门禁：`pnpm verify:all` exit 0；47 文件 298 passed / 1 skipped；packed composition 32/32；`docs:check` 通过。

**FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW；G7 = NOT RUN。** 不 commit/push/tag/Release；不授权 M7-B～G。

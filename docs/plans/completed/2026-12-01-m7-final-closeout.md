# M7 Final Closeout（FC）实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-12-01-M7-FC |
| 状态 | **已完成**（2026-12-01；FC-01～07 实施与证据完成；唯一外部验证项 = 非嵌套 macOS 原生 Sandbox，已于 2026-12-01 在同一最终候选上关闭（46/46），见 [M7 验证报告 §15.9](../../reference/m7-verification-report.md)；2026-12-01 已按维护者授权提交并推送（未 tag/Release/publish），逐项核查见验证报告 §15.10） |
| 依据 | 维护者对 M7-IRF 的远端增量审查结论与 M7 Final Closeout 授权；[M7 验证报告](../../reference/m7-verification-report.md)；[M7 证据索引](../../reference/m7-evidence-index.md)；[UI/UX 设计规范](../../requirements/m7-client-ui-design.md)；[验收标准](../../requirements/dsh-fusion-preset-acceptance.md)；[ADR-0034](../../decisions/ADR-0034-m7-native-first-client-ui.md)、[ADR-0035](../../decisions/ADR-0035-m7-foundation-client-architecture.md) |
| 基线 | `main` / `3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa`（维护者最后远端审查 HEAD）；工作树干净，无 stash；上一轮最终候选 Tarball `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c`（430,898 B / 111 members） |
| 授权 | 仅 M7 已确认剩余缺陷、安全闭合、必要验收与 E2E 资源治理；不新增 Milestone、不重启 Foundation、不重新设计 M7；不 commit/push/tag/Release/npm publish；不进入 M8/M9 |
| 既有合同 | v0.0.0；DSH 精确 `0.2.2-rc.5`；SQLite Schema v10；Projection Wire v2；四包 pnpm Monorepo；单一发布 Bundle；全局配置权威 = Native Plugin Config（`plugins.bundle.config`）；Session 配置 = 持久化独立快照；Client 读 = Native Session Projection；Client 写 = 可信原生命令；生产默认 `approvalBridge: hold`；M6-R 低内存模块化声明装配 |
| 环境 | macOS 15.8 arm64；Node v24.18.0；pnpm 11.25.0；Google Chrome 158；本会话运行在外层 DSH 文件沙箱 `workspace-write`（嵌套）中：`/bin/ps`、`top`、`sandbox-exec` 被外层拒绝；`pgrep`、`lsof`、`footprint` 可用 |

## Goal

在不改变 M7 已接受的产品设计与架构前提下，关闭维护者在 M7-IRF 复审后确认的 **5 个剩余产品缺陷**（FC-01～05），并解决 **E2E Chrome 进程与内存资源泄漏**（FC-07），在真实打包候选上取得 FC-06 所需的定点回归、Packed E3、M6 控制回归与工程门禁证据，形成可以正式关闭 M7、提交维护者最终验收的候选成果。

本轮只完成已经明确的问题，不扩大 M7。

## Background

维护者已完成 M7-IRF 远端增量源码审查，接受 M7 产品设计、ADR-0035 Native-first 架构、UI-26 原生 `plugins.bundle.config` 设置、Composer Session-only 模型菜单、Session 配置快照总体架构、Recovery 正式交互、Sidekick 工作台总体架构与 M7-IRF 主要修复成果，判定 M7 Design / Foundation Architecture / UI-26 / M7-IRF = ACCEPTED（M7-IRF 带有限 follow-up），G7 Maintainer Acceptance = PENDING LIMITED CLOSEOUT，M8 Readiness = READY AFTER CLOSEOUT，Release Readiness = NOT READY。

剩余问题分两类：

1. **产品缺陷**：Sidekick Reset 未对 live Agent 生效；不可用 Lead 默认模型被隐式替换；统计 Aggregate 异步折叠缺少作用域围栏与覆盖完整性；Connection/Binding 同步失效围栏不足；活动态热卸载与归档失败安全缺少真实证据与必要修复。
2. **工程资源问题**：E2E 真实浏览器驱动在正常/异常/中断路径上会遗留 Chrome 进程，长期占用开发机内存；局部 `reapChrome()` 重复修补未收敛，父级 Runner 未真正承担资源所有权。

## Current State（本轮开始前实测）

- 分支 `main`，HEAD `3bd3d9ce1d1c9bfb72ed55e8360ebdbefcfd88aa`，`git status --short` 为空，无维护者未提交修改；工作树与维护者最后远端审查一致。
- 工具链与产物：Node v24.18.0、pnpm 11.25.0、`node_modules` 与 `packages/*/lib` 已就绪；真实 Chrome 可 headless 启动，`DevToolsActivePort` 动态端口与 CDP `/json/version` 验证通过。
- 环境限制：本会话在外层 DSH `workspace-write` 沙箱内，`sandbox-exec` 预检返回 `sandbox_apply: Operation not permitted`（嵌套），因此**非嵌套 macOS 原生 Sandbox 强制证据本轮无法自行取得**，按外部验证交接处理；`ps`/`top` 被拒绝，进程归属与内存测量改用 `pgrep`/`lsof`/`footprint` 并明确口径。
- 已确认缺陷位置：`packages/host/src/service.ts` L1266-1283（`route-reset` 只应用 Lead）、L1465-1482（`applyRouteToLiveAgent`）、L3073-3124（`freezeNewSessionRouting` 隐式回退）、L3168-3179（`applyRouteToAgent` 失败仅记诊断）、L2347-2402（统计折叠提交前不复核作用域）、L613-617（`handles.clear()` 后关闭数据库）、L1138-1150（归档 Pause 失败仅记诊断）；`packages/client/src/connection.ts`（同步确认仅绑定 Generation）；`packages/client/src/stats.ts` L570-646（coverage 完整性）；`scripts/e2e/`（浏览器生命周期分散且多处 `process.exit` 绕过清理）。
- 上一轮历史证据（不得当作本轮新结果）：Packed E3 607/607、生命周期 149/149 + 1 N/A、M6 控制回归 280/280、Native Sandbox 46/46、Unit/Native 60 files / 405 passed / 1 skipped、`verify:all` exit 0。

## Scope

### FC-01 Sidekick Reset 下一合法请求生效（P1）

- `/fusion route-reset` 与 `/fusion route <role>` 统一 live-Agent 生效合同：Reset 复制当前 Deployment Defaults → 持久化 Session 快照 → **Lead 与当前 live Sidekick 都应用**，Sidekick 下一次合法模型请求即使用新配置，不要求等下一 Batch。
- 不中断在途请求/工具/审批；保持同 Batch Native Session；不创建 Activation/Handoff/模型请求；保留其他 Lead Session 隔离。
- 修正误导性"仅下一 Batch 生效"反馈。
- 验收：真实 Scripted Provider 场景覆盖双角色/单角色 Reset、Effort、失败处理、在途执行不变、实际 Native Request 与 Session 身份。

### FC-02 不可用 Lead 默认模型的显式处理（P1）

- 未配置 Deployment Default：允许已有合法原生默认解析。
- 已明确配置但模型/Effort 不可用：**不得自动替换**为其他模型；在实际请求发送前给出可理解错误；保留用户经设置或模型菜单纠正的能力；不死锁、不创建替代 Session、不产生未经确认的替代模型请求。
- 检查 `applyRouteToAgent()` 等直接相关失败路径的同类隐式回退。
- 验收：无全局配置的原生选择、合法显式默认、Provider/Model 被移除、Effort 不可用、已有 Session 模型不可用、用户显式纠正后合法执行、Scripted Provider 证明无替代模型请求。

### FC-03 统计 Aggregate 作用域围栏及完整性（P1）

- 捕获异步折叠开始时的实际统计作用域；提交前重新核实 scope signature/identity；需要时使用 generation/revision 围栏；丢弃过期 Aggregate；防止旧结果覆盖新结果；作用域改变后不与新 live 数据混合；新 Aggregate 未就绪时明确标记部分覆盖；dispose 后不发布。
- Client：Lead 自身统计缺失时整体覆盖不得标记 complete；核实全部历史 Sidekick、live/retained/ended 边界、原始字段覆盖、已知零值与未知值、Cache Ratio 分子分母作用域、Decode Rate 匹配覆盖、missing sessions/metrics 含义。
- 不扩大 Projection、不加载全部历史对话。
- 验收：可控异步 Promise 竞态测试覆盖 retained→live、live→ended、旧折叠晚于新折叠、折叠期间 Scope 再变化、Lead 统计缺失、Aggregate 暂不可用、重复读取刷新、超导航上限、dispose 后迟到结果。

### FC-04 Connection / Binding 同步失效围栏（P0）

- 先核实精确 rc.5 原生合同：Binding/Projection Face 替换是否一定产生新的 Connection Generation。
- 若不保证：同步确认绑定 Connection Generation + Session Binding identity + 必要的 Projection synchronization epoch，并在失效时撤销既有确认；旧同步结果迟到被丢弃；liveness 恢复不能单独恢复陈旧 Projection 的写入资格。
- 必须保留：引用计数、有界 Probe、Observation Token、Recovery CAS、Host Legal Actions、未知命令不重放、同版本权威快照可重新同步、双 Lead 隔离。
- 验收：同 Generation Binding 替换、liveness 失效及恢复、旧 Binding 同步结果迟到、同步中失联、READY 前写不可用、Approval/Recovery/Model/Effort/Reset 不使用失效快照、权威重新同步后恢复、无未知命令自动重放。

### FC-05 活动态热卸载与归档失败安全（P0）

- 先取得 rc.5 生命周期合同：原生 HMR/live recompose、Plugin Module dispose、Host Service dispose、Agent 生命周期、`handles.clear()` 实际行为、原生 Approval callback、Tool Guard 生命周期、SQLite 关闭与异步清理顺序、Workspace Archive Admission。不得假设 `handles.clear()` 能撤销全部 Held Approval。
- E3 专项一：真实 Sidekick 等待 Approval 时**不 Pause/Stop/Archive**，直接 `dsh plugin remove`，同一 Host 存活，证明无失去控制入口的可执行 Sidekick、旧 Approval callback 无合法授权、旧审批不退回原生授权路径、无 marker 副作用、无额外模型请求、无替代 Sidekick、未知 Effect 不被宣告 settled、旧命令/授权不能重新触发。
- E3 专项二：确定性合成长时工具执行期间直接热卸载，证明 Sidekick 实际在执行、移除时未完成、Host 存活、取消/收敛或明确未知、不继续未经控制的请求/工具、原生取消与执行资格撤回顺序成立、不自动重放、用户数据不被擅删。
- 归档失败：核实 Pause 持久化失败时原生 Archive Admission 是否仍完成归档；建立失败注入，正确结果必须是归档被拒绝 / 延迟到安全条件 / 执行可靠撤回或保守冻结且无孤儿 Agent，不得仅记日志后不安全归档。
- 保留既有语义：Fusion Stop 永久不可逆、stop-and-archive 用 durable Pause、Unarchive 不自动恢复执行、恢复后需显式合法 Resume。
- 若公开原生接缝无法满足硬安全合同：报告 BLOCKED 请求维护者决定，不降级为普通限制。

### FC-06 最终定点验收、工程门禁与文档（P0）

- 定点 E1/E2 回归 + 受影响 Packed E3 + 必要完整 M7 E3 回归 + 受影响 M6 控制回归 + 必要非嵌套 Sandbox 复验（受环境限制则如实交接）。
- `CI=true pnpm verify:all`、`git diff --check`、`git status --short`；正式 Tarball 真实安装、仓库外干净 Profile、无 workspace symlink、生产默认 `approvalBridge: hold`、真实 Host + Chromium。
- 文档同步：M7 验证报告、证据索引、Acceptance 状态与 Traceability、技术架构、State Schema、Native Capability Matrix、Compatibility Matrix、Roadmap 中英文、AGENTS.md、双语 Agent Knowledge Note、E2E 资源管理说明、本计划归档。

### FC-07 E2E Chrome 生命周期与资源治理（P0）

- 审计全部 E2E 启动路径并产出 Browser Ownership Matrix（入口、Chrome 所有者、启动数量、退出路径、父级兜底、修复状态），不得只修 M7 最新脚本。
- 共享 Managed Browser（无新增 workspace、无 Playwright/Puppeteer、保留 Node 24 原生 WebSocket + CDP）：唯一 Run ID、唯一临时 `user-data-dir`、真实 CDP endpoint 归属、主进程与受控进程树/进程组所有权、幂等可等待 dispose、启动与退出超时、有界诊断。
- 启动：可执行文件缺失、spawn 失败、提前退出、DevTools endpoint 超时、端口冲突、误连上一轮残留 Chrome。优先动态端口；继续显式端口时必须验证 endpoint 归属。
- 正常退出：证据采集 → 释放 CDP → Browser 级 `Browser.close` → 等待主进程真实退出 → 验证受控进程树结束 → 清理本次 Profile；WebSocket 关闭不算退出证据。
- 异常退出有界降级：Graceful → timeout → SIGTERM → timeout → SIGKILL 本次拥有的进程组（含 Renderer/Utility/GPU Helper）→ 验证退出。
- Driver 消除绕过清理的 `process.exit`；父级 Runner 对 Driver 正常/非零/超时/被强杀、父级 SIGINT/SIGTERM、部分启动失败、多阶段中途失败负责回收，并在退出前等待清理；明确父级 SIGKILL 的保证边界。
- 所有权安全边界：禁止 `killall`/`pkill` 等名称匹配；只终止自己创建或可靠验证归属的进程；无法证明归属只报告；不得误杀用户浏览器/其他 Agent/其他仓库测试。
- 有限复用：同场景内可复用；独立场景默认隔离；Context 复用需验证隔离；不得用换页替代冷启动验收。
- CDP 治理：失败/close/error、未完成请求、请求超时、监听释放、Browser 退出时 pending Promise、stdout/stderr 有界读取；Runner 自身启动的 Host/Proxy 同样纳入有界清理。
- 测试：13 项确定性进程级/单元测试 + 8 类真实 Chrome 验收 + 连续 3 轮测量（启动次数、Browser 主进程峰值、进程树峰值、RSS 峰值及口径、残留、端口释放、Profile 清理、耗时、业务断言）。
- 硬门槛：Driver/Runner 清理后 owned Chrome 残留 = 0；owned CDP endpoint 残留 = 0；误杀外部进程 = 0；正常/失败/中断/强退清理 PASS；E2E 业务断言保留。清理失败不得被忽略后仍报 E2E PASS。

## Non-goals

M8 跨平台 Sandbox、M9 真实模型阈值校准、E4 真实付费 Provider、发布/版本升级、DSH 支持范围扩大、上游修改、新增 Remote endpoint/forwarded event/HTTP 路由、DOM hack / monkey patch、通用进程管理框架、长期 Chrome 池、以降低测试质量换取内存下降、以 `danger-full-access` 冒充 `workspace-write` 证据、以动画/模拟替代真实 Host + Chromium 验收。

## Design

### D1 产品缺陷修复原则

定点修复、保留既有已接受架构：不新增 Schema（保持 v10）、不改变 Projection Wire v2 语义、不改原生 Approval/权限合同、不引入新的全局配置写入源。每个修复都必须有可复现的确定性测试（可控 Promise、Scripted Provider、真实 Store）与必要的真实 E3 证据。

### D2 统计作用域身份

统计折叠以"折叠开始时的 Sidekick 作用域签名（Session 身份 + 生命周期）"为身份，并在提交前以当前 durable snapshot 重新计算签名比对；不一致即丢弃。必要时增加折叠序号/代际，保证旧异步结果不覆盖新结果，dispose 后不再发布。Client 以 Host 的 coverage 与自身可读 Face 求真实交集，Lead 统计缺失时整体不得 complete。

### D3 连接同步证明

同步证明不是单一布尔值，而是与 (Connection Generation, Session Binding identity, Projection synchronization epoch) 绑定的可撤销凭证；Binding 替换、face 非 ready、失联、代际变化、迟到结果都会使既有凭证失效。写操作门禁读取"当前凭证"，liveness 恢复不直接恢复写入资格。

### D4 E2E 资源所有权

浏览器由父级 Runner（或受父级监督的唯一 owner）创建并持有：唯一 Run ID 写入 `user-data-dir` 路径与诊断；`spawn` 使用 `detached` 建立独立进程组；cleanup 只对已验证的进程组/子进程树与本次 Profile 操作；父级在 `finally` 与 SIGINT/SIGTERM 处理中 dispose，Driver 只接收已验证 endpoint。无法捕获的父级 SIGKILL 由"运行清单 + 下次启动前的定点回收（仅当归属可证明）"兜底，并如实声明保证边界。

### D5 复用边界

只在同一 E3 场景的连续阶段内复用 Browser；独立场景、不同 DSH Profile、Recovery/卸载/重装、全新客户端验证保持隔离或新建 Context/Browser。默认串行大场景；不建立长期池。

## Implementation

1. **Phase 0 基线**：核实 HEAD/分支/工作树；建立浏览器 Ownership Matrix 与泄漏复现；写本计划。
2. **Phase 1 FC-07**：共享 Managed Browser + 全部 Driver/父 Runner 改造 + 13 项确定性测试 + 真实 Chrome 验收与测量（先做，避免后续 E3 继续泄漏）。
3. **Phase 2 FC-04**：rc.5 连接合同核实 + Client 同步失效围栏 + 确定性测试。
4. **Phase 3 FC-01/02/03**：Host 模型配置生效与显式失败 + 统计作用域围栏与 Client 覆盖 + Scripted Provider/竞态测试。
5. **Phase 4 FC-05**：rc.5 生命周期合同 + 活动态审批/工具热卸载 E3 专项 + 归档失败安全修复。
6. **Phase 5 FC-06**：定点回归、受影响 Packed E3、M6 控制回归、`verify:all`、`git diff --check`、`git status --short`、正式候选身份与文档同步。

## Validation

### 退出验收（逐工作包）

| 工作包 | 必须满足 |
| :--- | :--- |
| FC-01 | Sidekick Reset 下一合法请求生效，在途执行不变 |
| FC-02 | 不可用配置无自动替代请求，错误可理解可纠正 |
| FC-03 | Aggregate 作用域及完整性正确，无重复计数/伪造完整 |
| FC-04 | Binding/连接同步失效围栏成立，失效状态不可变更 |
| FC-05 | 活动态热卸载与归档失败安全，无孤儿审批/执行 |
| FC-06 | 正式验收、工程门禁及文档通过 |
| FC-07 | 测试拥有的 Chrome 零残留，业务断言保留 |

### FC-07 硬门槛

```text
Owned Chrome residual after Driver cleanup = 0
Owned Chrome residual after Runner exit    = 0
Owned CDP endpoints remaining               = 0
Foreign processes terminated               = 0
Normal exit cleanup                        = PASS
Failure exit cleanup                       = PASS
Interrupt cleanup                          = PASS
Driver forced-exit recovery                = PASS
E2E business assertions                    = PRESERVED
```

### 不得作为非阻塞限制关闭的问题

Sidekick Reset 不符合实际请求生效合同；显式默认模型失效后自动替换；统计作用域重复计数或伪造完整性；使用失效同步状态进行变更；热卸载后不可控执行或可决议旧审批；归档失败遗留孤儿执行；必须取得的安全证据缺失；测试结束仍有本次拥有的 Chrome 残留；测试脚本误杀外部浏览器；通过削弱 E2E 断言降低资源开销。

### 环境边界

非嵌套原生 OS Sandbox 强制证据在本会话被外层沙箱阻断（`sandbox-exec` 返回 `Operation not permitted`）。按任务书要求：记录失败命令、错误、最小复现与对应 FC/G7 条目，完成其余可执行工作，并生成 External Validation Prompt；不得关闭外层沙箱或被测 DSH 原生 Sandbox，不得用 `danger-full-access` 冒充 `workspace-write`。

## Risks

1. **共享 E2E 基础设施改动面大**：6 个 Driver + 9 个父 Runner；任何清理逻辑错误都可能误杀用户浏览器或破坏业务断言。以"父级所有权 + 进程组 + 归属验证 + 默认隔离"降低风险，并以真实 Chrome 回归验证业务断言。
2. **统计竞态难以稳定复现**：用可控 Promise 与真实 SQLite Store 构造确定性时序，不依赖 sleep。
3. **原生生命周期合同不完全公开**：以 rc.5 源码与真实 Host 行为取证；无法满足硬安全合同时如实报告 BLOCKED。
4. **外层沙箱导致部分安全证据不可得**：按外部验证交接处理，不用环境问题掩盖代码缺陷。
5. **多个 Agent 并行修改**：以互斥写作用域 + 任务依赖串行化 `service.ts` 与 `scripts/e2e/`，最终门禁前所有子 Agent 停止写入。

## Documentation Impact

M7 验证报告（新增 Final Closeout 章节与 G7 复判）、M7 证据索引、Acceptance 实现状态、技术架构/State Schema/Native Capability Matrix/Compatibility Matrix（按实际变化）、Roadmap 中英文、AGENTS.md（当前项目状态）、双语 Agent Knowledge Note、新增 `docs/reference/m7-e2e-browser-resource-management.md`（浏览器所有权、共享 API、Driver/Runner 责任、复用策略、清理与超时合同、macOS/Linux 差异、SIGKILL 保证边界、遗留 Chrome 诊断、避免误杀）、本计划归档。

## Completion Criteria

1. FC-01～05 的缺陷均有"原问题 → 源码位置 → 修复 → 确定性测试 → 真实/定点证据"闭环，或按任务书明确报告 BLOCKED。
2. FC-07 达到全部硬门槛，并提供真实测量数据（无法测量的指标如实标注口径与环境限制）。
3. FC-06：受影响回归与 `CI=true pnpm verify:all` 通过；`git diff --check` 干净；正式 Tarball 身份记录；文档同步完成。
4. 最终报告包含 A 总体判定、B FC-01～05 关闭记录、C Chrome 资源专项、D 生命周期安全专项、E 正式候选与 G7-01～12 矩阵、F External Validation（如需）、G 工作树与提交建议。
5. 不 commit/push/tag/Release/npm publish；不新增 Milestone；不进入 M8/M9。

## 实际结果

**判定：M7 Final Closeout Implementation = COMPLETED；G7 = PASS（2026-12-01 非嵌套 macOS 外部验证补齐 G7-12）；M7 = READY FOR FINAL MAINTAINER ACCEPTANCE；Commit Readiness = READY。**

最终候选（当前工作树，重建 byte-identical）：Tarball SHA-256 `54542d06a3c878efb5406423dc44c1c9234622f3598b78deb5663b493c7d7e00`，439,745 bytes / 111 members；`CI=true pnpm verify:all` exit 0（lint 0 warning、typecheck 4 包、build、test 64 files / 453 passed / 1 skipped、smoke:compose 32/32、pack:check、types:packed 34 peers strict consumer、smoke:packed）；`compat:check`、`docs:check`、`git diff --check` 全部通过。

### 工作包结果

| 工作包 | 判定 | 证据摘要 |
| :--- | :--- | :--- |
| FC-01 Sidekick Reset 下一合法请求生效 | PASS | E2 4 项（修复前 3 项失败）；E3 menu 45/45、settings 52/52 |
| FC-02 不可用 Lead 默认模型显式失败 | PASS | E2 4 项（修复前 2 项失败）；provider 请求数为 0，用户纠正后同 Session 可执行 |
| FC-03 统计 Aggregate 作用域围栏与完整性 | PASS | E2 竞态 2 项 + E1 统计 29 项；wire v2 向后兼容 `statsComplete`；E3 stats 37/37 |
| FC-04 Connection / Binding 同步失效围栏 | PASS | 核实 rc.5 不保证 binding 替换伴随新 generation；E1 27 项；E3 connection 71/71 |
| FC-05 活动态热卸载与归档失败安全 | PASS | E2 2 项 + 反向对照；E3 生命周期 159/159 + 1 N/A（新增 10 项 Host 存活断言）、热卸载专项 54/54 |
| FC-06 最终定点验收、工程门禁与文档 | PASS（2026-12-01 非嵌套 macOS 外部验证补齐） | 见下 |
| FC-07 E2E Chrome 生命周期与资源治理 | PASS | 硬门槛全部 PASS；15 项进程级测试；旧基线 10 进程/187,572 KB → 0；3 轮测量 |

### FC-06 新鲜证据

- **E1/E2**：64 files / 453 passed / 1 skipped（新增 4 个测试文件 27 项 + 既有文件 21 项；三个缺陷包均有反向对照）。
- **正式 Packed E3**（真实 Web Host + Chromium + 生产 Tarball，串行）：M7 浏览器 **571/571**（12 场景）+ recovery **36/36** + 生命周期 **159/159 + 1 N/A** + 活动长时工具热卸载 **54/54** = **820/820 + 1 NOT APPLICABLE**；M6 控制回归 **280/280**；全部 exit 0，运行后测试拥有的 Chrome/Host 残留为 0。
- **工程门禁**：`CI=true pnpm verify:all` exit 0；`compat:check`、`docs:check`、`git diff --check` 干净；低内存构建合同未变。
- **FC-07**：旧正常退出路径基线残留 10 个 Chrome 进程 / footprint 187,572 KB / 端口开放 / Profile 残留 → 新实现在 Driver/Runner 正常、失败、中断、强杀路径残留全部 0；3 轮真实 Chrome 测量每轮残留 0；用户本机 Chrome 未被触碰。

### 显式限制与外部验证

1. 本会话运行在外层 DSH `workspace-write` 嵌套沙箱内，`sandbox-exec` 返回 `sandbox_apply: Operation not permitted`（exit 71），**非嵌套 macOS 原生 OS 强制证据无法自行取得**。由于 FC-05 修改了审批撤销、Agent 取消、Guard 生命周期、Host dispose 与归档准入调用链，必须在同一候选上由外部非嵌套环境复验 `pnpm e2e:m6:sandbox`（G7-12）。完整交接 Prompt 见验证报告 §15.8。
2. FC-05 的 durable Pause 失败分支由 E2 确定性注入覆盖（真实 Host 外部无法注入）。
3. M1/M3 各 1 条自 `eec9770` 起的既有 stale console 断言，如实标注，未修改业务断言。
4. 真实 Provider（E4）、Windows/Linux/SSH/WSL、M8/M9 未授权/未执行。

### 产出

- 代码：`packages/host/src/service.ts`、`packages/client/src/{connection,stats}.ts`、`packages/contracts/src/projection.ts`。
- E2E：`scripts/e2e/browser.mjs`（共享 Managed Browser）、`reap-browsers.mjs`、`session-log.mjs`、`m7-closeout-lifecycle.mjs`、6 个 Driver 与 9 个 Runner 改造。
- 测试：`tests/native/{m7-closeout-routing,m7-closeout-stats,m7-unload-safety}.spec.ts`、`tests/unit/e2e-browser-lifecycle.spec.ts` 等。
- 文档：`docs/reference/m7-verification-report.md` §15、`docs/reference/m7-evidence-index.md` §0.7、`docs/reference/m7-e2e-browser-resource-management.md`、技术设计/能力矩阵/兼容矩阵/State Schema/Acceptance/Roadmap/AGENTS.md/双语 Knowledge Note 同步、本计划归档。
- 工作树（最终）：tracked modified 41 文件（+2,198/−555）、untracked 13 项；`evidence/` 仍被 gitignore；`git diff --check` 干净；2026-12-01 已按维护者授权提交并推送（未 tag/Release/publish）；候选 Tarball 在文档同步后重打包仍为 `54542d06…`。

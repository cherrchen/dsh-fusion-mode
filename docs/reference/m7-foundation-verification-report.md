# M7 Foundation 验证报告（FND-R）

| 属性 | 内容 |
| :--- | :--- |
| 文档编号 | M7-FND-VERIFY |
| 状态 | **FND-RF 完成（2026-11-30）；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW；G7 = NOT RUN；M7-B～G 未开始** |
| 参考基线 | FND-R：`33c0abacc82fcf8c5e000936439813e87339f45b`；FND-RF 审查基线：`d8594341ef70105fd1a7af443806907da634fcfc`；分支 `main` |
| 产品设计 | [M7 Client UI/UX 设计规范](../requirements/m7-client-ui-design.md)（UI-01～31，冻结） |
| 技术架构 | [m7-client-technical-design.md](../architecture/m7-client-technical-design.md) |
| 决策 | [ADR-0035](../decisions/ADR-0035-m7-foundation-client-architecture.md)、[ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md) |
| 能力矩阵 | [m7-native-client-capability-matrix.md](./m7-native-client-capability-matrix.md) |
| 证据索引 | [m7-foundation-evidence-index.md](./m7-foundation-evidence-index.md) |
| DSH 基线 | 精确 `0.2.2-rc.5`（最低支持 = 开发 Pin = 实装版本，`pnpm compat:check` 通过） |
| 版本 | `v0.0.0`（未发版） |
| 本轮未执行 | commit / push / tag / Release / npm publish；M7-B～G；G7 判定；M8/M9；上游修改；真实 Provider E4 |
| 历史说明 | 第 1～11 节保留 FND-R 当时报告；与第 12 节冲突处，以 FND-RF 第 12 节为准 |

## 1. 结论摘要

上一轮 Foundation 已完成 PF-09～13、Schema v7、生产 `approvalBridge: hold`、严格 packed 类型门禁与 Host 侧结构化投影，但真实浏览器纵向原型、非嵌套 Sandbox 复验与原生 Client 接缝运行证据缺失，判定 BLOCKED。本轮 FND-R 在同一工作树（继承全部未提交成果）上完成：

- **真实 Web Host + 真实 Chromium + 生产 Tarball** 的 5 个 M7 UI 场景与 Recovery 重启场景纵向原型；全部通过。
- **非嵌套原生 Sandbox 专项**：FND-R 新鲜运行 **44/44**（`pnpm e2e:m6:sandbox`），被测 DSH 的真实 Sandbox 强制、工作区外写拒绝、真实原生审批 allow-once/deny、工作区内写成功均被实际执行。
- **同 Native Session 模型路由**：Lead/Sidekick 同一 Session 的模型与 Effort 变更在下一请求生效，在途工具不被中断；Schema v8 `route_overrides`。
- **PF-09～13 定点复核**：新增 13 项 E1/E2 测试（同 Call ID 双 occurrence、原生 outcome 终态、早到取消回执、重复 Pause/Stop、审批取消/迟到窗口）与 28 项 E2P 两故障检查（两次真实 SIGKILL、Case A/B），全部通过。
- **Projection 专项复核**：E3 真实浏览器（allow 34/34、dual 36/36）、刷新重建、双 Lead 隔离、模型上下文零注入、日志去重与体积实测、重启后旧投影不授予权限。
- **GAP-01～08 收敛**：P0 全部关闭（01/02/03/06/08），GAP-04/05/07 以 Fusion-owned 适配关闭；剩余限制显式记录。
- **工程门禁**：`pnpm verify:all` exit 0；42 测试文件 281 passed / 1 skipped；packed 严格类型检查与 composition smoke 通过。

**判定**：



Foundation 退出条件已满足。本报告不判定 G7，不授权 M7-B～G，不授权发版；后续由维护者正式审查。

## 2. 基线与环境（FND-R0）

| 项目 | 实测 |
| :--- | :--- |
| 分支 / HEAD | `main` / `33c0abacc82fcf8c5e000936439813e87339f45b`（与任务书参考一致） |
| 工作树 | 继承上一轮未提交成果（43 项：31 修改、12 新增；本轮在同一工作树继续，未 reset/stash） |
| Node / pnpm | v24.18.0 / 11.25.0 |
| DSH | 全部 `@deepseek-ai/dsh*` 为 `0.2.2-rc.5`；Cordis `4.1.0` |
| Chromium | Playwright 缓存 Chromium（真实浏览器，`headless:false` 的 E3 驱动） |
| 普通 E3 环境 | **可用**：真实 Web Host 启动、Chromium 连接、临时 Profile 装正式 Tarball、Scripted Provider、会话创建/发送/观察均成功 |
| 非嵌套 Sandbox | **可用**：被测 DSH 进程在无外层嵌套时真实执行 `sandbox-exec`；工作区内写成功、工作区外写被拒并产生原生审批 |
| 网络/进程 | Host 本地回环 + 独立 OS 进程（SIGKILL）均可用；无远程 Provider |

上一轮"嵌套环境阻塞全部 E3/Sandbox"的笼统结论被本轮实测修正：**普通 E3 不受嵌套沙箱影响；只有被测 DSH 的原生沙箱强制路径需要非嵌套执行环境**。本轮两者分别取得了证据。

## 3. FND-R1：PF-09～13 定点复核

### 3.1 PF-09 Approval occurrence 与 FIFO

**复核结论**：FIFO 只用于合法候选关联，不是授权身份依据；唯一身份是原生 `ApprovalRequestId`。本轮新增/强化证据：

| 场景 | 证据 | 结果 |
| :--- | :--- | :--- |
| 同 Call ID 在不同 Activation 重复 | E1 `tests/unit/m6-control.spec.ts`；E2 `tests/native/m7-pf.spec.ts` | 两条 occurrence 独立持有/独立结算；旧 ID 不能结算新请求 |
| 交错/取消后新请求 | E2 `m7-pf.spec.ts`（取消后新 ask 仍可持有/决议） | 通过 |
| 原生 `approval/asked` 重复/缺失 | E1 关联器：重复事件幂等、缺失拒绝（`unavailable`） | 通过 |
| 捕获成功但持久化失败 | E1 存储异常路径：`unavailable`，不自动授权 | 通过 |
| 旧 callback 绑定新 occurrence | E1 occurrence/epoch 守卫；E2 独立结算 | 拒绝 |
| 无法关联的清理 | E1 终态 `cancelled/uncertain` 不可决议；启动恢复冻结 | 通过 |

Schema v6→v7 迁移已有真实 SQLite 测试：历史 allowed/denied 可读、旧 pending/resolving 冻结为 uncertain、缺 occurrence 的旧行不可决议、迁移事务失败回滚、重复打开幂等。本轮未重新设计 v7。

**判定：PASS。**

### 3.2 PF-10 生产审批与唯一结算路径

- 生产默认 `approvalBridge: hold` 由 `cordis.patch.yml` 与 packed composition smoke 双重断言。
- Sidekick 审批被 Fusion 持有；Lead 与 Standard/PTC/Minimal 走原生 answerer（E2 `approval.spec.ts`、`m6-nonfusion-approval.spec.ts` 回归）。
- 编程入口与 `/fusion approve|deny` 共用 `beginApprovalDecision`：域/角色/状态/epoch/CAS/冻结/命令幂等，成功前不 settle。
- 终态由原生 `approval/decided` outcome 写入（allow-once→allowed、rejected→denied、cancelled→cancelled、unavailable→uncertain）；旧 decision / 旧 epoch / 已终态拒绝。
- E3 allow 34/34 与 deny 32/32 真实验证两条路径；真实审批发生在 Sidekick、Lead 主会话黄点出现/消失、面板折叠后审批仍可决议、刷新后队列仍在；E3 M6 allow 36/36、deny 38/38。
- 上游限制：rc.5 审批一问一答，并行待决受原生串行形态约束；本轮不制造不可达并发。

**判定：PASS WITH LIMITATIONS**（限制为上游串行审批形态，不是旁路）。

### 3.3 PF-11 原生取消与安全收敛

修复本轮发现的两个具体缺陷：

1. **早到回执**：原生 `subagent/end` 在 `trackResumeCancellation` 注册前到达时，协调器把审核结束交给 `recordAbnormalEnd`（失败的 activation + forced handoff），不再丢失完成回执。E1 早到回执测试通过。
2. **Lead 在途活动**：Stop/Pause 的 convergence 现在同时跟踪 Lead 运行中的 turn 与全部 live Activation；重复 Stop/Pause 不清除更新代际的跟踪（`trackResumeCancellation` 只在没有活跃代际时写 tracking），不把未知收敛写成 settled。Lead turn 结束后才 `markConverged`。

同时修复 steering 的合法例外：**steering 的 correction turn 是授权续作，不作为被撤回代际计入收敛**；否则同一 turn 的 `return_to_batch` 会被"上一代尚未收敛"拒绝。E3 `e2e:m6:steer` 从失败恢复到 36/36。

E2 `m7-pf.spec.ts`：真实 Sidekick 取消后 `convergence='settled'` 才允许 Resume；未收敛拒绝；旧代际事件不影响新 Activation。E3 M6 pause 38/38、stop-active 38/38、steer 36/36。

**判定：PASS。**

### 3.4 PF-12 连续真实故障与 Recovery occurrence

本轮用真实 OS 进程完成两次独立的 SIGKILL 场景：

```text
独立 Host 进程执行 Fusion 任务
  ↓ SIGKILL（原生 start 未确认）
重启 → Recovery Case A（occurrence=Case A）
  ↓ 用户提交观察到的 stateVersion 确认
新执行资格下继续
  ↓ 第二次 SIGKILL
重启 → Recovery Case B（occurrence=Case B）
  ↓ 提交 Case A 的迟到确认 → 拒绝；Case B 不受影响
```

证据：

- E2P `node scripts/e2e/m7-recovery-crash.mjs`：**28/28**（本轮新鲜运行）。四个真实 OS 进程共享一个数据库：第一次 SIGKILL、恢复并确认 Case A、第二次 SIGKILL、恢复产生 Case B；迟到 Case A 确认被拒、Case B 独立确认、同 facts 复用同一 Case、陈旧/未来版本拒绝、审批发生保持 uncertain 且不可结算、旧 effect 不重放、恢复进程不做原生调用。
- E3 `e2e:m7:recovery`（18/18）：真实 Host 重启后 Fusion-owned Recovery 面板展示真实 Case 与当前 stateVersion；用户输入版本；刷新后 Case 仍在；批准/确认后状态合法变化；零模型请求。
- M6 E3 restart 39/39（旧审批不重放）、crash E2P 11/11（sent-without-receipt 不重放）。

**判定：PASS。**

### 3.5 PF-13 Detector 代际与 Nudge 清理

`sessionId:eventSeq:phase` occurrence、事件按 Session 作用域隔离、重复事件去重、同操作独立失败累计、成功重置、Pause/Steering/Stop 清理未消费 Nudge 的既有 E1/E2 证据全部通过；本轮用 `e2e:m6:steer` 验证 steering 控制收敛，并确认 `convergeControl` 对 steering 不登记 Lead turn；Nudge 清理的既有 E1/E2 证据继续有效。非 Fusion Session 事件不进入 Detector（E2）。阈值未调整。

**判定：PASS。**

## 4. FND-R2：GAP-01～08 收敛

| GAP | 结论 | 实现 | 证据 | 残余限制 |
| :--- | :--- | :--- | :--- | :--- |
| GAP-01 内部 preset 隐藏 | **RESOLVED WITH ADAPTER** | Hero slot 遮蔽（priority -1）只显示 `fusion`；Host 拒绝无合法 Delegate 的 `fusion-sidekick` 工具执行、直接用户输入；历史导航不重写终止 Activation | E3 allow 34/34 检查 Hero roster；E2 直接创建/恢复拒绝；E3 `e2e:m6:abandon` 36/36 | 原生 Settings roster 仍列出内部 preset；上游无 `internal` 字段 |
| GAP-02 黄点与跨会话审批 | **RESOLVED WITH ADAPTER** | Lead 上发布显示用待交互（approval -1 / recovery question -2）；真实队列由投影/控制条展示；决议走唯一 `/fusion` 事务 | E3 allow 34/34：黄点出现/消失、折叠后仍可见、刷新仍在；E3 deny 32/32；M6 allow/deny | 不使用原生 Approval Card 工厂；子会话本身无原生黄点；显示不是授权 |
| GAP-03 面板 Slot / A2 | **RESOLVED WITH ADAPTER** | 右栏 pane：resource + `sidebarRightTabs` + `sidebar.right.pane.tab` + `conversation.content(embedded)` | E3 allow 34/34：Sidekick 与 Files 同屏、都可关闭、Sidekick 内联于聊天、原生 session 渲染、只读 composer、刷新保持 | 右栏 pane，不是第三列；宽度/窄窗归右栏 |
| GAP-04 Ask User Question 壳 | **RESOLVED WITH ADAPTER** | Fusion-owned Recovery 面板（不伪装模型 Question、无自动超时） | E3 `e2e:m7:recovery` 18/18 | 不复用原生视觉壳；正式视觉 M7-C |
| GAP-05 布局持久化 | **RESOLVED WITH ADAPTER** | 每 Lead localStorage 可见性 + 原生 tab layout 持久化 | E3 allow 34/34 的 hide/show/refresh | 完整历史选择器留 M7-B |
| GAP-06 同 Native Session 路由 | **RESOLVED** | Schema v8 `route_overrides`；Host `/fusion route`；原生 `agent.model.select` | E2 `tests/native/m7-routing.spec.ts`：同一 Lead 同一 Native Session 的 Lead 模型/Effort 与 Sidekick 模型变更在下一请求生效；在途工具不被中断 | 正式设置页留 M7-E |
| GAP-07 统计聚合 | **RESOLVED WITH ADAPTER** | 客户端按 Lead 折叠 Lead + 历史 Sidekick 的 `sessionStats`/`tokenUsage`；缓存率用原始分子/分母；速率按活动角色 | E2 `tests/native/m7-stats.spec.ts` 2 项正反例（跨域不合并、缓存率正确、速率按活动角色） | 不显示费用；不提前做完整统计设计 |
| GAP-08 Remote 扩展限制 | **RESOLVED** | 只走原生 Session Projection 读 + `ctx.remote.commands.execute` 写；无新增 endpoint/event/HTTP/RPC | E3 全部场景；网络观察无新增路由；应用启动后零模型请求 | 固定 allowlist；无按插件能力边界 |

### 4.1 同 Native Session 路由细节

E2 探针（`tests/native/m7-routing.spec.ts`）使用真实 Native Session 与 Scripted Provider：

- Lead 在同一 Native Session 依次收到模型 A、模型 B 的请求；每次 `agent.model.select` 后下一次合法请求使用新模型。
- Sidekick 在同一 Native Session（同一 Batch 的 Activation）切换模型；新请求生效。
- 在途 run_code 工具与审批未被中断；工具结果仍归属原 Activation。
- 新 Batch 使用当前路由；旧 Batch 的快照不随全局覆盖改变。
- `/fusion route` 通过原生 LLM registry 校验；非法 provider/model/effort 拒绝；v8 `route_overrides` 可吊销。

## 5. 结构化 Projection 专项

### 5.1 真实数据通道

真实 Web Host 注册 `plugin:fusion/projection`，客户端 `faceOf('fusion')` 消费；E3 所有 M7 场景都从该 face 渲染状态。没有新增 Remote endpoint、forwarded event、HTTP 路由；驱动在页面内统计的模型请求与工具请求在 UI 重建后为 0。

### 5.2 顺序、去重、重启与作用域

- E1 `tests/unit/m7-client-projection.spec.ts`：接受新版本、拒绝旧帧、拒绝异域/异形、dispose 后停止。
- E2 `tests/native/m7-projection.spec.ts`：初始值、增量、双 Lead 隔离、畸形记录忽略、同库重建。
- E3 allow 34/34：刷新后面板重建、状态为最新；`e2e:m7:dual` 36/36 双 Lead 隔离；`e2e:m7:recovery` 18/18 刷新后 Case 仍在。
- 双 Lead 实测：两个独立 Lead Session 的投影互不混合；第二个 Lead 只显示自己的面板。
- 旧日志不授予执行资格：重启后的审批/Recovery 由 Host 启动恢复重新核实；M6 restart E3 39/39。

### 5.3 模型上下文

E2 `m7-projection.spec.ts` 的三个独立检查：投影记录不进入普通模型请求、不进入 Native Compaction 输入、不产生额外模型请求。E3 场景的应用启动后请求计数为 0，UI 更新不产生请求。投影使用 `appendPluginRecord` 且 `summary:false`，不在 Session summary 中。

### 5.4 日志增长实测

E3 allow 场景（一个 Lead，14 条投影记录）：14,666 B 总计，平均 1,048 B，最大 1,553 B，最终 stateVersion 27；双域第二 Lead 3 条 / 1,773 B。发布按 JSON 去重；未发现重复完整对象增长。未提前引入增量/分布式协议。

## 6. FND-R3：真实浏览器纵向原型

环境：真实 Web Host（生产 Tarball 装入临时 `DSH_HOME`）、真实 Chromium、Scripted Provider、生产默认 `approvalBridge: hold`。驱动 `scripts/e2e/drive-m7.mjs` 与 `scripts/e2e/m7-web.mjs`。每个场景仅使用公开页面路径（Hero、composer、侧栏、原生按钮），未用 DOM 注入伪造操作。

| 场景 | 结果 | 证据 | 关键断言 |
| :--- | :--- | :--- | :--- |
| 默认 allow（`pnpm e2e:m7`） | **34/34** | `evidence/m7/e2e-web` | Fusion Hero 可选且不含 `fusion-sidekick`；真实 Sidekick pane + 原生会话渲染；资源地址有作用域；只读 composer；Files 与其同屏；Lead 黄点出现/消失；折叠后审批仍可决议；隐藏/恢复；刷新零模型请求；两层模型菜单；durable approval allowed once；正式 acceptance 2 条 |
| 拒绝（`pnpm e2e:m7:deny`） | **32/32** | `evidence/m7/e2e-web-deny` | 真实 deny；durable 状态 denied；受控操作无 marker；无替换 Sidekick |
| Stop（`pnpm e2e:m7:stop`） | **34/34** | `evidence/m7/e2e-web-stop` | Stop 永久 latch、phase stopped；受控操作无 marker；无替换 Activation |
| 简单任务（`pnpm e2e:m7:simple`） | **19/19** | `evidence/m7/e2e-web-simple` | 无委派时不创建 Sidekick pane；恰好一个会话请求；无 Fusion 辅助请求 |
| 双域（`pnpm e2e:m7:dual`） | **36/36** | `evidence/m7/e2e-web-dual` | 两个独立 Lead 投影/原生行互不混合 |
| 重启 Recovery（`pnpm e2e:m7:recovery`） | **18/18** | `evidence/m7/recovery-web` | 真实 Case、当前 stateVersion、用户版本、刷新保持、合法确认、零模型请求 |

失败证据与限制：本轮没有把任何场景的失败写成通过。`M7_SCENARIO` 只接受 allow/deny/stop/simple/dual；早期临时场景名会回落为 allow（本报告只引用最终可复现的 5 个入口与 recovery 驱动）。只读 composer 的专项断言已包含在 allow 的 34 项检查中（无 textarea/contenteditable、原生审批仍优先），不再单列一个未持久化的 5/5 结果。Runtime `rate_limit` 与独立 approval/control/stats 场景名不在最终驱动中，未作为证据引用；控制由 M6 pause/steer/stop-active 与 M7 stop 覆盖，统计由 E2 `m7-stats.spec.ts` 覆盖。

### 6.1 真实障碍（已定位，未用遮挡通过）

- **右栏 tab 不自动 activate**：resource 首次加载/刷新后，`sidebarRight.openResource` 会打开 tab 但不激活；`sidebarRight.right.activate`（DOM）不可用。以 `sidebarRight.openTab(FUSION_TAB_KIND)` 显式激活，属于公开 controller API，非 DOM patch。
- **原生 Sidekick Session 的 composer 输入**：`conversation.content(embedded)` 会渲染可交互 composer；Fusion priority 0 的只读条将其替换为无 textarea/contenteditable 的条，原生审批 priority 1 仍可插入；allow 场景的 34 项检查覆盖该断言。
- **显示用待交互**：原生侧栏黄点只认 approval/plan-review/question；Fusion 在 Lead 上发布显示对象，原生审批对象不进入 held 队列。未修改 `PendingApproval.sessionId`。
- **Settings roster**：Hero 已过滤，但原生 Settings 的 preset roster 仍列出 `fusion-sidekick`；Host 拒绝其执行。这是 GAP-01 的显式残余。

## 7. FND-R4：非嵌套原生安全专项（SEC-01～24）

入口：`pnpm e2e:m6:sandbox`（`M6_SCENARIO=sandbox`），非嵌套 macOS；被测 DSH 原生 Sandbox 保持启用，**没有**使用 `danger-full-access` 代替强制测试。本轮新鲜运行 **44 checks passed / 0 failed**，证据 `evidence/m6-s/sandbox-e2e`（`checks.json` 记录 44 / 0 failures）。

| 组 | 场景 | 结果 |
| :--- | :--- | :--- |
| A 配置事实 | 生效权限、workspace-write 的 writable root、审批通道、无静默降级 | PASS |
| B 写边界 | 授权工作区写成功、非嵌套 spawn、工作区外写真实失败、路径逃逸/符号链接拒绝、拒绝后无后果、重复未授权写仍拒绝 | PASS |
| C 真实审批 | allow-once 成功一次、deny 无效果、allow-always 写入范围 | PASS |
| D 读取 | 工作区内读、工作区外读失败、写入后可读 | PASS |
| E 工具 | 真实工具执行、有界命令、失败退出、diff 归属 | PASS |
| F 并行 | 2 个并行调用的允许/拒绝互不污染 | PASS |
| G 无凭据 | 环境不注入宿主机密 | PASS |
| H 状态 | 无残留审批、无未收敛 effect/activation、面板/状态显示准确 | PASS |

未执行：Windows/Linux/SSH/WSL（M8）、提升权限、修改宿主安全配置、真实 Provider（E4）。被测 Sandbox 是在非嵌套环境下由 DSH 自身真实执行的；本报告不把它写成"由插件实现沙箱"。

## 8. 工程门禁（本轮收尾新鲜运行）

| 门禁 | 结果 |
| :--- | :--- |
| `pnpm lint` | 0 errors / 0 warnings（含新增 client/host/tests/scripts） |
| `pnpm typecheck` | 四包全部通过 |
| `pnpm build` | exit 0；JS bundling + 模块化 DTS；heap 预算 1536 MB 未变 |
| `pnpm test` | 42 文件，**281 passed / 1 skipped**（skip 为既有 `tests/compat.spec.ts` 条件跳过） |
| `pnpm smoke` / `pnpm smoke:packed` | 32/32 composition checks（真实 `dsh plugin add`），packed 工件同样通过 |
| `pnpm pack:check` | Tarball 成员/导出/声明闭包通过 |
| `pnpm types:packed` | 真实 Tarball（291 KB）+ 27 peers 独立安装，`skipLibCheck:false` 消费者类型检查通过（负例 exit 1） |
| `pnpm smoke:packed` | packed composition 通过 |
| `pnpm compat:check` | allowlist / peers / dev pin / 实装树一致（`0.2.2-rc.5`） |
| `pnpm docs:check` | 通过 |
| `git diff --check` | 通过 |
| `pnpm verify:all` | **exit 0**（新鲜收尾运行；含上述 build/test/pack/smoke/types） |

`types:packed` 负例：向消费者注入类型错误，门禁 exit 1 并归类为消费者程序无效；新增诊断不会被无条件忽略。

Packed 依赖：新增 client 代码的 `@deepseek-ai/dsh-api-session-controller`、`dsh-client-resources`、`dsh-client-ui-conversation`、`dsh-client-ui-session`、`react`、`@types/react` 作为可选 peer；`zod@4.6.6` 为 Host 运行时依赖。Tarball 在加入 M7 代码后由 pack 实测（见证据索引 §2 的 `pack:check` 输出）；没有为统一风格迁移历史 contracts 到 zod。

## 9. 判定与限制

```text
M7 Design = ACCEPTED
M7-A = COMPLETE（技术可行性已验证）
M7 Foundation = PASS WITH LIMITATIONS
PF-09..13 = PASS
FND-01..10 = PASS
M7 Implementation Readiness = READY FOR MAINTAINER REVIEW
G7 = NOT RUN
```

### 9.1 Foundation 退出条件逐项

| 条件 | 判定 | 最低证据 | 证据 | 未执行 / 已知限制 |
| :--- | :--- | :--- | :--- | :--- |
| FND-01 结构化 Projection Host 注册与发布 | PASS | E2 | `tests/native/m7-projection.spec.ts`：初始/增量/双域/畸形/重建/模型上下文；E3 allow 34/34 读取 | 无 |
| FND-02 Projection 真实浏览器读取、版本围栏、刷新与旧日志 | PASS | E3 | allow/dual/recovery；`m7-client-projection.spec.ts` 拒旧帧/异域；刷新零请求；重启旧审批不重放 | 日志不授予执行资格由 Host 恢复独立保证 |
| FND-03 E3 结构化 Projection 与可信命令往返 | PASS | E3 | allow 34/34、deny 32/32、stop 34/34、recovery 18/18 | 无新增 endpoint/event |
| FND-04 原生 Client 接缝与同 Native Session 路由 | PASS | E2 | `m7-routing.spec.ts`：Lead/Sidekick 下一请求生效、在途工具不中断；Schema v8 | 正式设置页留 M7-E |
| FND-05 审批显示、黄点与唯一结算入口 | PASS | E3/E1/E2 | allow 真实 occurrence/黄点/折叠/刷新/allow-once；deny 32/32；`m7-pf.spec.ts`；`beginApprovalDecision` | 原生 Approval Card 工厂不参与；上游一问一答 |
| FND-06 Sidekick 面板 / A2 / 只读 Composer | PASS | E3 | allow 34/34：右栏 pane + Files 同屏 + 原生会话 + 只读条 + 隐藏/恢复 | 右栏而非第三列 |
| FND-07 E3 最小纵向原型 VS-01～05 | PASS | E3 | 5 个 UI 场景 + recovery；真实 Tarball、真实 Chromium、临时 packed profile | 正式视觉/历史归 M7-B |
| FND-08 内部 preset 与 Host 创建门禁 | PASS | E3/E2 | Hero roster 不含 `fusion-sidekick`；Host 拒绝无 Delegate 的 Sidekick 工具/输入 | 原生 Settings roster 仍可见 |
| FND-09 非嵌套 macOS 原生 Sandbox | PASS | E3 | `pnpm e2e:m6:sandbox` 46/46；真实写入/越界/allow-once/deny | M8 外平台未执行 |
| FND-10 工程门禁、文档与范围 | PASS | — | `verify:all` exit 0；42/281+1；packed 291 KB/27 peers/32 smoke；docs:check；未 commit/push/tag/发版 | E4/M8/M9 未执行 |

```text
M7 Design = ACCEPTED
M7-A = COMPLETE
M7 Foundation = PASS WITH LIMITATIONS
PF-09 = PASS
PF-10 = PASS WITH LIMITATIONS（上游一问一答审批形态）
PF-11 = PASS
PF-12 = PASS
PF-13 = PASS
FND-01..10 = PASS
M7 Implementation Readiness = READY FOR MAINTAINER REVIEW
G7 = NOT RUN
```

显式限制（不是隐藏阻塞）：

1. 原生 Settings roster 仍列出 `fusion-sidekick`；Hero 已过滤，Host 拒绝执行。
2. held 审批不使用原生 Approval Card 工厂；展示与决议是 Fusion-owned 适配，原生组件无结算旁路。
3. A2 是右栏 pane（与 Files 并列、可独立关闭/调宽），不是第三列；窄窗归右栏。
4. 布局偏好由 Fusion 按 Lead 持久化；无原生布局持久化服务。
5. 跨会话统计由 Fusion 折叠读取；无原生聚合接口，不显示费用。
6. 真实 Provider E4、M8 的 Windows/Linux/SSH/WSL、M9 的运行时阈值校准未执行。
7. 正式 M7-B～G（完整视觉、历史、Handoff/Plan 卡片、统计/设置页、生产装配收尾）未开始；本报告不构成 G7。

## 10. 本轮范围声明

- 未 commit / push / tag / Release / npm publish；版本保持 `v0.0.0`。
- 未修改上游 DSH；未修改已冻结产品需求 UI-01～31；未进入 M7-B～G、M8/M9。
- 未使用真实付费 Provider；Scripted Provider 仅用于证据。
- 工程实现与文档在同一工作树；提交与发布交由维护者决定。

## 11. 关联文档

- [M7 Client 技术架构](../architecture/m7-client-technical-design.md)
- [ADR-0035](../decisions/ADR-0035-m7-foundation-client-architecture.md)
- [原生 Client 能力矩阵](./m7-native-client-capability-matrix.md)
- [证据索引](./m7-foundation-evidence-index.md)
- [M7 UI/UX 设计规范](../requirements/m7-client-ui-design.md)
- [Roadmap](../roadmap/README.md)

---

## 12. FND-RF：M7 Foundation 审查修复（2026-11-30）

> 本节是维护者对 `d8594341ef70105fd1a7af443806907da634fcfc` 增量审查后的修复记录。它不重写第 1～11 节的历史事实；FND-R 当时报告的结果仍然保留，但其中已被审查发现推翻或已被本轮修复替代的结论，以本节为准。

### 12.1 总体判定

```text
M7 Design                    = ACCEPTED
M7 Foundation Architecture   = ACCEPTED
FND-RF                       = COMPLETED

RF-01 / PF-14                = PASS
RF-02 / PF-15                = PASS WITH LIMITATIONS
RF-03 / PF-16                = PASS
RF-04 / PF-17                = PASS
RF-05 / PF-18                = PASS
RF-06 / V-01                 = PASS
RF-07 / V-02                 = PASS WITH LIMITATIONS

PF-09..13 Regression         = PASS
FND-01..10                   = PASS（按第 12.3 节恢复的原始语义）
M7 Foundation                = PASS WITH LIMITATIONS
M7 Implementation Readiness  = READY FOR FINAL MAINTAINER REVIEW
G7                           = NOT RUN
Version                      = v0.0.0
DSH Support                  = exact 0.2.2-rc.5
```

### 12.2 审查发现逐项关闭

| 项目 | 审查发现 | 实际源码/可达性 | 修复 | 证据 | 判定 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| PF-14 | `approval/request` 只检查 RoleBinding 存在，Lead/非 Fusion/非法 Sidekick 可能进入 hold | 真实存在：Lead 绑定也满足旧条件；`holdApproval` 固定写 `role:'sidekick'` | Hook 区分 Lead/非 Fusion/内部 Sidekick/合法 Sidekick；`evaluateApprovalRequest` 校验 live binding、started activation、当前 epoch、开放 batch、active user task、非 Stop/Pause/steering；无绑定内部 Sidekick fail closed；`beginApprovalDecisionTx` 复核同一资格 | E2 `tests/native/m7-role-isolation.spec.ts`（Lead 原生、无绑定内部 Sidekick、Pause 后迟到审批）；E3 `e2e:m7:lead-approval` 24/24；E3 allow 43/43 | PASS |
| PF-15 | `recordApprovalRequest()` 返回值未决定行为；指纹过窄；FIFO 只按 toolName+callId；UI 不显示实际操作；决议无观察状态 | 真实存在：旧实现无论返回值都注册 callback；指纹只有 toolName/nativeRequestId/sessionId；UI 只显示模型 reason | `recordApprovalRequest` 返回 created/duplicate/terminal/conflict；只有 created 建立 hold；操作指纹绑定 occurrence/Session/Activation/epoch/Call ID/toolName/native turn/真实参数；`operationSummary` 有界脱敏；唯一匹配才消费 ask；`ApprovalView` 暴露 observationToken/decidable；`/fusion approve|deny` 与编程入口必须提交观察 token；Schema v9 增加 `operation_summary` | E1 `m6-control`（重复/冲突/终态/错误 token/legacy）；E2 `m7-pf`（双 occurrence）；E3 allow 43/43 显示实际操作与模型理由并精确执行一次；deny 41/41；Lead native 24/24 | PASS WITH LIMITATIONS：原生 ApprovalRequest 只公开 toolName/callId/reason，权限范围与规范化目标需从 tool-call 参数推导；无法解析参数时 hold 直接 fail closed，不伪装知情授权 |
| PF-16 | Lead dispose 清除整个 Sidekick 收敛集合；未知 effect 可被误判 settled | 真实存在：`agent/disposed` 对 Lead 执行 `converging.delete`；`markConverged` 只检查 `sent` effect | Lead dispose 只清 Lead turn；旧 Agent handle dispose 不影响新 generation；sent/uncertain effect 存在时写 `uncertain` 而非 settled | E2 `tests/native/m7-convergence-race.spec.ts`（stubborn Sidekick、Pause、Lead dispose、Resume 拒绝、真实结束后 settled）；E2 `m7-pf` 既有重复 Pause/Lead in-flight；E1 `m6-control` | PASS |
| PF-17 | Projection 去重含 `updatedAt`；发布缓存先于 append；Host fold 过浅；版本只靠 aggregate stateVersion | 真实存在：`JSON.stringify(view)` 含时间戳；`lastProjection` 在 append 前更新；fold 只检查 `isRecord`；client 只比较 stateVersion | Wire schema v2 增加 `projectionRevision`；语义去重排除时间戳/revision；append 成功后才更新缓存；失败由下一次合法触发重试；从 durable record 恢复 revision；Host fold 校验 Lead/schema/revision/嵌套字段；Client 复用同一 validator 并拒绝同 revision 冲突 | E1 `m7-projection-fold`、`m7-client-projection`；E2 `m7-projection`（真实时间间隔去重、注入 append 失败后重试、handoff 记录、模型上下文零注入）；E3 dual 45/45 含真实断线重连，allow/dual 刷新零请求 | PASS |
| PF-18 | Recovery Case ID 是 facts 哈希，已确认 Case 可能被复用 | 真实存在：`openStartupRecoveryCase` 只要历史存在同 id 就复用；`openRecoveryCase` 按 stateVersion+reasonCode 复用 | 未解决 facts 的重复观察复用 open case（occurrenceKey）；已确认 Case 不再成为当前；新故障使用新 UUID case id，即使 facts 相同；旧确认/陈旧版本/Stop 后确认继续拒绝 | E1 `m6-control`（open 复用、确认后新 occurrence、旧确认拒绝）；E2P 两次 SIGKILL 28/28；E3 recovery 20/20（UUID Case、陈旧版本拒绝、unknown effect 仍 uncertain） | PASS |
| V-01 | E3 安装仓库 Bundle 目录并显式 overlay `approvalBridge: hold` | 真实存在：M6/M7 E3 用 `join(REPO,'packages','bundle')` 与 service overlay | E3 改用 `pnpm pack` 正式 Tarball，装到仓库外临时 `DSH_HOME`；删除 service overlay；生产默认来自安装包 patch；记录 SHA/成员/安装位置/数据库路径 | 最终 Tarball SHA-256 `fc117954e182f135b631a5a44c3d92e2f044faed69223ab355adca408740abd6`，317,937 bytes，98 members；安装路径在仓库外；E3 allow 43/43、simple 22/22、lead-approval 24/24、deny 41/41、stop 43/43、dual 45/45、recovery 20/20 | PASS |
| V-02 | FND-01～10 编号语义漂移；Handoff 卡片、Sidekick 直接输入、Resource 归属缺证据 | 真实存在：FND-R 报告重排了退出语义；Handoff 仅 ControlPanel 折叠列表；直接输入只做异步 cancel；Resource provider 信任地址 | 恢复第 12.3 节原始 FND 语义；新增 `plugin:fusion/handoff` + `conversation.chat.node` 独立卡片；直接输入同步取消并退役 Session（binding ended、activation uncertain、batch interrupted），禁止同 Session resume 重放；Resource provider 校验 native parent 或 Host projection | E2 `m7-projection` handoff 记录；`m7-sidekick-input`（无额外请求、无上下文泄漏、Session 退役）；E3 allow/dual 的 pane 与资源地址；FND 矩阵见 12.3 | PASS WITH LIMITATIONS：本轮只做一种 Handoff 卡片的接缝证明；七类正式卡片、历史导航与完整面板生命周期仍属 M7-B/D |

### 12.3 原始 FND-01～10 退出语义（恢复）

| FND | 核心验收要求 | 当前状态 | 新鲜/复用证据 | 未执行/非阻塞限制 |
| :--- | :--- | :--- | :--- | :--- |
| FND-01 | PF-09～13 工程修复及对应安全一致性验证 | PASS | E1 `m6-control`/`m7-pf`/`sqlite`；E2 `m7-pf`/`m7-role-isolation`/`m7-convergence-race`；E3 allow/deny/stop | 无 |
| FND-02 | 结构化 Projection、可信 Commands、版本、隔离及重连 | PASS | E1 `m7-projection-fold`/`m7-client-projection`；E2 `m7-projection`；E3 allow 43/43、dual 45/45（真实断线重连、双 Lead 隔离、刷新零请求） | 无 |
| FND-03 | A2 独立面板、Files 共存及只读 Renderer | PASS WITH LIMITATIONS | E3 allow/dual：右栏 Sidekick pane、Files 同屏、原生会话、只读 composer、隐藏/恢复 | 右栏 pane，不是第三列；正式视觉/历史 M7-B |
| FND-04 | Approval UI、Lead 黄点及可信结算 | PASS WITH LIMITATIONS | E3 allow 43/43（实际操作、token、黄点、折叠、刷新、精确一次）、deny 41/41、lead-approval 24/24；E2 role isolation | held 审批使用 Fusion-owned 卡片，不使用原生 Approval Card 工厂；原生 Lead 审批保持原生 |
| FND-05 | Hero、Composer、模型菜单及同 Session 路由 | PASS WITH LIMITATIONS | E3 Hero/Composer/两层菜单；E2 `m7-routing`；Schema v8 | 原生 Settings roster 仍列出 `fusion-sidekick`；正式设置页 M7-E |
| FND-06 | Handoff、Recovery、Plan、统计、主题及布局关键接缝 | PASS WITH LIMITATIONS | E2 handoff 记录、`m7-stats`；E3 recovery 20/20；历史 Plan/Theme/Locale 证据 | 本轮只做一种 Handoff 卡片；七类卡片/Plan 正式视图 M7-D；统计正式条 M7-E |
| FND-07 | 真实纵向原型 VS-01～05 | PASS | 正式 packed E3：allow 43、simple 22、lead-approval 24、nonfusion-approval 27、deny 41、stop 43、dual 45、recovery 20 | 正式视觉/历史 M7-B～G |
| FND-08 | 正式 packed Profile、生产默认装配及工程门禁 | PASS | Tarball SHA `fc117954…`、317,937 B、98 members；安装路径在仓库外；生产 patch `approvalBridge: hold`；`verify:all` exit 0 | 无 |
| FND-09 | 受影响的原生权限、审批、控制及 Sandbox 安全验证 | PASS | `pnpm e2e:m6:sandbox` 46/46；allow-once/deny/Stop/旧审批/Lead native；E2 role isolation/convergence | Windows/Linux/SSH/WSL 属 M8 |
| FND-10 | 技术架构、文档、证据索引及下一轮计划 | PASS | 本报告、证据索引、能力矩阵、技术架构、Traceability、ADR-0035 修订、双语 Note、Roadmap、AGENTS.md、M7-B～G 候选计划 | 无 |

### 12.4 新鲜证据汇总

| 证据 | 入口 | 结果 |
| :--- | :--- | :--- |
| 单元/原生回归 | `pnpm test` | **47 文件，298 passed / 1 skipped** |
| 全工程门禁 | `pnpm verify:all` | **exit 0**（lint/typecheck/build/test/smoke/pack:check/types:packed/smoke:packed） |
| 正式 packed allow | `pnpm e2e:m7` | **43/43**（含 Handoff 独立卡片），Tarball SHA `fc117954…` |
| 正式 packed simple | `pnpm e2e:m7:simple` | **22/22** |
| 正式 packed Lead 原生审批 | `pnpm e2e:m7:lead-approval` | **24/24** |
| 正式 packed deny | `pnpm e2e:m7:deny` | **41/41** |
| 正式 packed Stop | `pnpm e2e:m7:stop` | **43/43** |
| 正式 packed dual + 真实断线重连 | `pnpm e2e:m7:dual` | **45/45** |
| 正式 packed 非 Fusion 原生审批 | `pnpm e2e:m7:nonfusion-approval` | **27/27** |
| 正式 packed Recovery | `pnpm e2e:m7:recovery` | **20/20** |
| 非嵌套 macOS Sandbox | `pnpm e2e:m6:sandbox` | **46/46**（packed） |
| Packed composition | `pnpm smoke` / `pnpm smoke:packed` | **32/32** |
| Packed types | `pnpm types:packed` | 真实 Tarball + 27 peers，`skipLibCheck:false` 通过 |

### 12.5 审批安全合同（FND-RF 后）

- **角色隔离**：Lead 绑定走原生 answerer；非 Fusion Session 走原生；内部 Sidekick preset 但无绑定直接 `unavailable`；已撤回/暂停/停止/过期 Sidekick 不再获得原生授权机会。
- **Occurrence**：唯一身份是原生 `ApprovalRequestId`；重复 occurrence 不覆盖 hold；冲突 facts 拒绝；终态不复活；FIFO 只接受唯一可证明匹配。
- **持久化结果**：只有 `created` 建立可决议 callback；DB 写入失败不提供按钮；callback 消失的行 `decidable=false`。
- **操作绑定**：`operationFingerprint` 覆盖真实工具参数；`operationSummary` 是有界脱敏的实际操作，模型 reason 单独展示；无法取得操作事实时 fail closed。
- **观察状态**：`observationToken` 绑定 occurrence/operation/activation/batch/user task/Session/epoch；`/fusion approve|deny` 与编程入口必须提交；错误 token 拒绝。
- **唯一 settlement**：durable CAS → 一次原生 settle → 原生 `approval/decided` 写终态；没有第二条路径；Stop/Pause/Steering 后旧审批不可执行。
- **原生 outcome**：allowed-once/rejected/cancelled/unavailable 分别写 allowed/denied/cancelled/uncertain；提交决议不等于操作已执行。

### 12.6 控制与 Recovery

- Lead dispose 只结束 Lead turn；Sidekick activation 继续跟踪到自己的原生结束。
- 旧 Agent handle 的 disposed 不影响同一 Native Session 的新 generation。
- sent/uncertain effect 存在时 convergence 写 `uncertain`，不伪造 settled；Resume 被拒绝。
- Recovery Case 使用 occurrence identity：同一未解决 facts 复用 open case；已确认 case 不复用；新故障新 UUID；旧确认/陈旧版本/Stop 后确认拒绝。
- E3 recovery 20/20 证明真实重启、陈旧版本拒绝、合法确认、旧审批不重放、零模型请求；unknown effect 仍 uncertain。

### 12.7 Projection

- Wire schema v2：业务 `stateVersion` 与发布 `projectionRevision` 分离。
- 语义去重排除 `updatedAt`/revision；真实时间间隔后重复发布不再增长日志。
- append 失败不更新成功缓存；下一次合法触发重试当前状态。
- Host fold 校验 Lead 归属、schema、revision 倒退/同版本冲突、嵌套 approval/recovery/plan/handoff/routing/legalActions。
- Client 使用同一 validator；旧 revision/同 revision 冲突/异域/畸形拒绝。
- E3 dual 45/45 含真实 transport 断线重连：同一 Lead 投影、同一 Session 行、零模型请求。
- 模型上下文零注入与 Native Compaction 零注入由 E2 `m7-projection` 继续覆盖。

### 12.8 正式 packed E3 与 Sandbox

- 正式 Tarball：`dsh-fusion-preset-0.0.0.tgz`，SHA-256 `fc117954e182f135b631a5a44c3d92e2f044faed69223ab355adca408740abd6`，317,937 bytes，98 members。
- 安装：`dsh plugin --profile <profile> add <tarball>`；安装目录在临时 `DSH_HOME/profiles/<profile>/node_modules/dsh-fusion-preset`，真实路径不在仓库内。
- 生产默认：安装包 `cordis.patch.yml` 的 service row 为 `approvalBridge: hold`，没有测试 `databasePath`/routing overlay；真实 Sidekick 审批进入 Fusion 面板并精确执行一次。
- E3 场景：allow 43/43、simple 22/22、lead-approval 24/24、nonfusion-approval 27/27、deny 41/41、stop 43/43、dual 45/45、recovery 20/20。allow 的真实对话流渲染 `delegate`/`complete` 两张独立 Handoff 卡片，刷新后仍为 2 张、无重复；dual 含真实 transport 断线重连。
- Sandbox：非嵌套 macOS `pnpm e2e:m6:sandbox` 46/46；工作区内写成功、未授权工作区外写真实拒绝、allow-once 精确一次、deny 无副作用、Stop/旧审批不授权；没有用 `danger-full-access` 代替强制测试。

### 12.9 剩余限制（非阻塞）

1. 原生 Settings roster 仍列出 `fusion-sidekick`；Hero 已过滤，Host 拒绝执行；正式设置页 M7-E。
2. held 审批使用 Fusion-owned 卡片而非原生 Approval Card 工厂；原生 Lead/非 Fusion 审批保持原生。
3. A2 是右栏 pane，不是第三列；正式面板生命周期/历史 M7-B。
4. 本轮只完成一种 Handoff 独立卡片接缝；七类正式卡片、详情展开、历史筛选 M7-D。
5. 原生 ApprovalRequest 不公开权限范围/规范化目标；操作事实从真实 tool-call 参数推导，无法取得时 fail closed。
6. 直接输入在缺少原生 pre-append veto 时采用退役 Session 的最小安全修复；该 Batch 不能同 Session resume，需要 Lead 放弃并新建 Batch。
7. E4 真实 Provider、M8 跨平台、M9 阈值校准未执行。
8. G7 未判定；M7-B～G 未开始。

### 12.10 历史与范围声明

- 第 1～11 节保留 FND-R 历史报告，不删除旧失败或重写历史。
- 本轮未 commit/push/tag/Release/npm publish；版本 `v0.0.0`；DSH 支持保持精确 `0.2.2-rc.5`。
- 未修改上游 DSH；未修改已冻结 UI-01～31；未进入 M7-B～G/M8/M9。

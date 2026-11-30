<div align="center">

# M7 Foundation Agent Knowledge Note

中文 | [English](./m7-foundation.en.md)

</div>

> 供后续 Coding Agent 快速接手 M7 Foundation 的稳定结论。事实来源为 [M7 Foundation 验证报告](../../docs/reference/m7-foundation-verification-report.md)、[原生 Client 能力矩阵](../../docs/reference/m7-native-client-capability-matrix.md) 与 [正式 Client 技术架构](../../docs/architecture/m7-client-technical-design.md)。本笔记不重复历史证据，只记录"必须知道、否则会做错"的内容。

## 1. 当前状态

- M7 产品设计（UI-01～31）已冻结。M7 Foundation 已完成 PF-09～13、FND-RF 的 PF-14～18、真实 packed 浏览器 E3、非嵌套 macOS Sandbox、GAP-01～08、结构化 Projection v2 与同 Native Session 路由。
- **FND-RF = COMPLETED；M7 Foundation = PASS WITH LIMITATIONS；M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW；G7 = NOT RUN；M7-B～G 未开始。**
- 版本 `v0.0.0`；DSH 支持精确 `0.2.2-rc.5`（最低 = 开发 Pin = 实装一致）。

## 2. 必须保持的工程事实

1. **审批发生身份来自原生 `approval/asked` 的 `ApprovalRequestId`**。它由 `ApprovalService` 每次 `request()` 生成 UUID，并在派发 `approval/request` 瀑布之前同步写入 Session 日志。Call ID 会跨 Turn/Activation 复用，**绝不能**当作发生身份（schema v7 已把唯一键换成 `native_request_id`，旧行为 NULL 且永不决议）。
2. **审批按真实角色隔离**。只有 live Sidekick binding、started activation、当前 epoch、开放 batch、active user task 且非 Stop/Pause/steering 的请求进入 Fusion hold；Lead/非 Fusion 走原生；无绑定的内部 Sidekick 直接 `unavailable`；已撤回 Sidekick 不退回原生授权。匹配必须唯一，失败即 `unavailable`。
3. **结算状态跟随原生审计 outcome**。用户决议只写 `resolving`；`approval/decided` 的 outcome 决定 `allowed/denied/cancelled/uncertain`。迟到或重复 outcome 不改写终态行。
4. **只有一个决议入口**：`beginApprovalDecision` 的域/角色/CAS/冻结/幂等 + 观察 token + activation/batch/user-task 资格校验先于任何原生 settle；编程入口与 `/fusion approve|deny <id> <observationToken>` 共用它。`operationSummary` 是有界脱敏的实际工具参数，模型 reason 单独展示；无进程内原生句柄时数据库记录不是授权。
5. **审批显示与授权分离**。held 请求不进入原生审批 composer；Lead 卡片调用 `/fusion approve|deny`。原生 Session 行的黄点来自 Fusion 在 Lead 上发布的**显示用待交互**（approval precedence -1、recovery question -2）；它不是 `PendingApproval` 实例，不能被原生组件结算，原生审批 0 优先。不得改 `PendingApproval.sessionId`、伪造模型 Question、改列表 DOM。
6. **收敛必须真实**。Lead dispose 只结束 Lead turn，不清除 Sidekick activation；旧 Agent handle 的 disposed 不影响同一 Native Session 的新 generation；重复 Pause/Stop 不清除更新代际的跟踪；`markConverged` 在仍有有效 Activation、`sent` 或 `uncertain` 效果时写 `uncertain`，不伪造 settled；`resumeTx` 要求 `convergence === 'settled'` 且无有效 Activation。Stop/Pause 把 Lead 在途 turn 纳入收敛；**steering 的 correction turn 是授权续作，不计入被撤回代际**（否则同一 turn 的 `return_to_batch` 会被"上一代尚未收敛"拒绝）。
7. **Recovery 是发生实例**：未解决 facts 的重复观察复用同一 open Case（`occurrenceKey`）；已确认 Case 不再成为当前；新故障使用新 UUID case id，即使 facts 相同。`/fusion recover <caseId> <stateVersion>` 的版本必须来自用户观察，Host 不自动填最新版本；确认后若仍有 uncertain 效果，`convergence` 保持 `uncertain`。
8. **Detector 按真实事件去重**：样本携带 `(sessionId, eventSeq, phase)`；scope 含 epoch；只有"同一操作成功"才重置连续失败；用户控制优先，旧代际迟到事件不产生 forced handoff。
9. **结构化 Projection 走原生 Session Projection**：Host 通过 `ctx.sessionProjections.register` 注册 `fusion` 键，把完整 `FusionProjectionView` 写入 `plugin:fusion/projection` 日志记录，浏览器用 `ctx.sessions.binding(id).session.projections.faceOf('fusion')` 读取。wire 为 `schemaVersion=2`，业务 `stateVersion` 与发布 `projectionRevision` 分离；语义去重排除 `updatedAt`/revision；append 成功后才更新缓存；Host fold 与 Client store 复用 contracts validator，拒绝异域/旧 revision/同 revision 冲突/畸形嵌套。日志记录 log-only，永不进入模型上下文。旧日志不授予执行资格。
10. **可信命令仍走 M6 路径**：Host `ctx.commands.register('/fusion')`，浏览器 `ctx.remote.commands.execute(sessionId, line, [])`；不新增 Remote endpoint / forwarded event / HTTP 路由 / RPC 前缀。Session ID 只是定位，信任来自 owner peer + Host 解析的 Agent。
11. **Sidekick 工作台是右栏 pane**：`ctx.resources.register` + `sidebarRightTabs.register({kind})` + `sidebar.right.pane.tab` + `conversation.content(variant:'embedded')`；与原生 Files 同屏、独立关闭。关闭/隐藏面板不是 Stop/Pause。`conversation.composer` 用 Fusion 只读条替换（priority 0）；原生审批 priority 1 仍优先。
12. **内部 preset 双层门禁**：Hero 的 slot 遮蔽只显示 `fusion`；Host 对无合法 Delegate/Activation 的 `fusion-sidekick` 拒绝工具执行。直接用户消息会同步取消并退役该 Session（binding ended、activation uncertain、batch interrupted），禁止同 Session resume 重放拒绝文本。`fusionchat` resource provider 必须校验 native parent 或 Host projection。Hero 过滤不是安全边界；上游 Settings roster 仍列出内部 preset（残余）。
13. **同 Native Session 路由**：Schema v8 `route_overrides` + Host `/fusion route` + 原生 `agent.model.select`；变更在下一合法请求生效，不打断在途请求/工具/审批；活动 Batch 保留快照，新 Batch 使用当前配置。不得在客户端伪造模型选择。
14. **布局偏好与统计是客户端作用域投影**：按 Lead Session 持久化；统计用原生 `sessionStats`/`tokenUsage` 原始字段折叠，缓存率用原始分子/分母、速率按活动角色；不得自造费用/速率，不得建第二套领域状态机。
15. **唯一新增运行时依赖是 `zod@4.6.6`**（Host wire schema）；四包边界不变；声明装配保持 M6-R 的模块化 `tsc`，不恢复 DTS bundling。
16. **审批操作事实与观察状态**：`recordApprovalRequest` 返回 created/duplicate/terminal/conflict，只有 created 建立 callback；Schema v9 `operation_summary` 保存有界脱敏的真实工具参数；`ApprovalView` 的 `observationToken` 绑定 occurrence/operation/activation/batch/user task/Session/epoch；错误 token/无 token 拒绝。
17. **正式 packed E3 是唯一 E3 对象**：`pnpm pack` Tarball 装入仓库外临时 `DSH_HOME`，不安装 `packages/bundle` 目录，不覆盖 service row；生产 `approvalBridge: hold` 来自安装包 patch。最终 Tarball SHA-256 `fc117954e182f135b631a5a44c3d92e2f044faed69223ab355adca408740abd6`。
18. **Handoff 独立卡片接缝**：`plugin:fusion/handoff` durable 记录 + `conversation.chat.node` keyed 卡片，按 handoffId 去重；不是 system message，不产生额外模型请求。七类正式卡片仍属 M7-D。

## 3. 快速验证

```bash
pnpm verify:all                 # 47 文件 298 passed / 1 skipped；packed / smoke / types
pnpm e2e:m7                     # allow 43/43
pnpm e2e:m7:lead-approval       # 24/24
pnpm e2e:m7:deny                # 35/35
pnpm e2e:m7:stop                # 37/37
pnpm e2e:m7:simple              # 22/22
pnpm e2e:m7:dual                # 43/43（含真实断线重连）
pnpm e2e:m7:recovery            # 20/20
pnpm e2e:m6:sandbox             # 非嵌套 Sandbox 46/46
node scripts/e2e/m7-recovery-crash.mjs
```

## 4. 显式限制

Settings roster 仍可见 `fusion-sidekick`；held 审批不使用原生 Approval Card 工厂；A2 是右栏 pane 而非第三列；本轮只做一种 Handoff 卡片接缝；原生 ApprovalRequest 不公开权限范围；直接输入退役 Session 会终止该 Batch 的 same-Session resume；真实 Provider E4、M8 外平台、M9 阈值校准未执行；G7 未判定，M7-B～G 未授权。

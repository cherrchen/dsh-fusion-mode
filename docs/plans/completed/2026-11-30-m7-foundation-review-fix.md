# M7 Foundation Review Fix（FND-RF）实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-30-M7-FOUNDATION-REVIEW-FIX |
| 状态 | 完成（FND-RF = COMPLETED；不新增 Milestone，不进入 M7-B～G） |
| 依据 | 维护者对 `d8594341ef70105fd1a7af443806907da634fcfc` 的增量审查；[M7 Foundation 验证报告](../../reference/m7-foundation-verification-report.md)；[ADR-0035](../../decisions/ADR-0035-m7-foundation-client-architecture.md) |
| 基线 | `main` / `d8594341ef70105fd1a7af443806907da634fcfc`；继承工作树既有成果，不 reset/覆盖 |
| 授权 | 仅 FND-RF 修复、验证与文档；不 commit/push/tag/Release/npm publish；不扩 DSH 支持；不进入 M7-B～G/M8/M9 |

## Goal

关闭维护者审查发现的 PF-14～18、V-01、V-02，使 M7 Foundation 的审批安全、控制收敛、Projection 一致性、Recovery occurrence、正式 packed 装配与验收合同达到可最终增量审查的状态。

## Background

FND-R 的历史证据与报告保留；本轮不重新实施 Foundation，也不改变 ADR-0035 的 native-first 技术方向。审查发现的实际源码问题：

- PF-14：`approval/request` 只检查 RoleBinding 存在，Lead/非 Fusion/非法 Sidekick 可能进入错误的 hold 路径。
- PF-15：`recordApprovalRequest()` 的返回值未决定行为；操作指纹过窄；FIFO 只按 toolName+callId；UI 未展示实际操作；决议未携带用户观察状态。
- PF-16：Lead `agent/disposed` 清除整个 Sidekick 收敛集合；未知 effect 可被误判为 settled。
- PF-17：Projection 去重包含 `updatedAt`；发布缓存先于 append 成功；Host fold 校验过浅；版本只靠 aggregate stateVersion。
- PF-18：Recovery Case ID 是 facts 哈希，已确认 Case 可能被复用。
- V-01：E3 安装仓库 Bundle 目录并显式 overlay `approvalBridge: hold`，未证明正式 Tarball 与生产默认装配。
- V-02：FND-01～10 编号语义漂移；Handoff 独立卡片、Sidekick 直接输入与 Resource 归属缺少接缝证据。

## Current State

源码、测试与历史报告均在当前工作树；本计划执行前 42 个测试文件、281 passed / 1 skipped。`packages/bundle/cordis.patch.yml` 的生产默认是 `approvalBridge: hold`，但 E3 overlay 覆盖了同一行并安装仓库目录。

## Scope

### RF-01 / PF-14 角色隔离

- Lead、非 Fusion、无绑定的内部 Sidekick、已撤回 Sidekick 均不进入 Fusion hold。
- 合法 Sidekick 仅在 live binding、started activation、当前 epoch、开放 batch、active user task 且非 Stop/Pause/steering 时进入 hold。
- `holdApproval()`、持久化、`beginApprovalDecision()` 与原生 callback settlement 统一复核身份。

### RF-02 / PF-15 occurrence、操作绑定与观察状态

- `recordApprovalRequest()` 返回 `created/duplicate/terminal/conflict`；只有 created 建立可决议 hold。
- 操作指纹绑定 occurrence、Session、Activation、epoch、Call ID、toolName、native turn 与真实工具参数；`operationSummary` 只保存有界、脱敏的实际操作事实。
- FIFO 只接受唯一可证明匹配；同 toolName/callId 多候选 fail closed。
- `ApprovalView` 暴露 `observationToken` 与 `decidable`；`/fusion approve|deny` 必须提交用户观察到的 token；编程入口同样必须提交。
- Schema v9 增加 `operation_summary`；不重写历史行。

### RF-03 / PF-16 收敛

- Lead dispose 只清除 Lead turn 跟踪，不清除 Sidekick activation。
- 旧 Agent handle 的 disposed 事件不影响同一 Native Session 的新 generation。
- `markConverged()` 在 sent/uncertain effect 存在时写 `uncertain`，不伪造 settled。
- 保留 steering correction turn 例外与 Stop latch 永久性。

### RF-04 / PF-17 Projection

- wire schema v2：`projectionRevision` 与业务 `stateVersion` 分离；语义去重排除 `updatedAt`/revision。
- append 成功后才更新发布缓存；失败由下一次合法触发重试。
- 从 durable plugin record 恢复 revision；Host fold 校验 Lead 归属、schema、revision 倒退/同版本冲突、嵌套 approval/recovery/plan/handoff/routing/legalActions。
- Client store 使用同一 wire validator，拒绝旧 revision 与同 revision 冲突。

### RF-05 / PF-18 Recovery occurrence

- 未解决 facts 的重复观察复用同一 open case（occurrenceKey 持久在 summaryJson）。
- 已确认 Case 不再成为当前 Case；新故障使用新 UUID case id，即使 facts 相同。
- 旧确认、陈旧/未来版本与 Stop 后确认继续拒绝；未知 effect 不因确认而收敛。

### RF-06 / V-01 packed 与生产默认

- E3 使用 `pnpm pack` 生成的正式 Tarball，装入仓库外临时 `DSH_HOME`；不安装 `packages/bundle` 目录。
- 移除 M6/M7 E2E 中覆盖 `approvalBridge: hold` 的 service row overlay；生产装配来自安装包 `cordis.patch.yml`。
- 记录 Tarball SHA-256、成员数、安装位置、数据库路径；真实 Sidekick 审批进入 Fusion 是默认生效证据。
- 重新运行非嵌套 macOS Sandbox 正反例。

### RF-07 / V-02 验收合同与接缝

- 恢复 FND-01～10 的原始退出语义；PF-14～18 作为补充，不新建 Milestone。
- 新增 `plugin:fusion/handoff` 真实记录 + `conversation.chat.node` 独立卡片；刷新按 handoffId 去重。
- Sidekick 直接输入：同步取消 + 退役 Session（binding ended、activation uncertain、batch interrupted），禁止同 Session resume 重放拒绝文本。
- Resource provider 校验 native parent 或 Host projection，拒绝错误 Lead/Sidekick 组合。

## Non-goals

M7-B～G 正式 UI、完整七类 Handoff 卡片、正式审批/Recovery 视觉、全局模型设置、完整卸载生命周期、M8 跨平台、M9 阈值校准、E4 真实 Provider。

## Design

- 继续使用原生 Session Projection 读通道与 `ctx.remote.commands.execute` 写通道；不新增 endpoint/event/HTTP/RPC。
- 审批权威仍是原生 ApprovalService/Sandbox；Fusion 只记录关联并做唯一 durable 决议事务。
- 观察 token 是 Host 从 durable 行重算的绑定值，不是 capability；决议事务仍逐项验证。
- Projection revision 是发布顺序，不是业务版本；业务 CAS 继续用 aggregate stateVersion。
- Sidekick 直接输入在缺少原生 pre-append veto 时采用“退役 Session”最小安全修复，而不是把异步 cancel 描述为前置拒绝。

## Implementation

### Phase 1：审批安全与控制收敛

PF-14、PF-15、PF-16、PF-18 的源码修复与 E1/E2 回归。

### Phase 2：Projection 与客户端

PF-17 的 wire v2、发布/重试/fold/client store；Handoff 卡片、Resource 归属与直接输入边界。

### Phase 3：正式 packed E3、Sandbox 与文档

Tarball E3（allow/simple/lead-approval/deny/stop/dual/recovery）、Sandbox 46/46、FND 合同恢复、报告/证据索引/能力矩阵/ADR/Note/Roadmap/AGENTS 更新。

## Validation

- 受影响 E1/E2：`m6-control`、`m7-pf`、`m7-projection`、`m7-client-projection`、`m7-projection-fold`、`m7-role-isolation`、`m7-convergence-race`、`m7-sidekick-input`、`m6-nonfusion-approval`。
- 正式 E3：`pnpm e2e:m7`、`e2e:m7:simple`、`e2e:m7:lead-approval`、`e2e:m7:deny`、`e2e:m7:stop`、`e2e:m7:dual`、`e2e:m7:recovery`。
- 非嵌套 Sandbox：`pnpm e2e:m6:sandbox`。
- 工程门禁：`pnpm verify:all`、`pnpm docs:check`、`git diff --check`。

## Risks

- 观察 token 改变 `/fusion approve|deny` 参数合同；旧脚本必须同步，旧式无 token 决议必须拒绝。
- 直接输入退役 Session 会终止该 Batch 的 same-Session resume；这是安全优先的显式行为，需在文档中说明。
- Schema v9 与 wire v2 均为未发版内部合同；迁移必须保留旧行可读且不可重新决议。
- E3 依赖真实 Chromium 与非嵌套 Sandbox；环境阻塞必须如实报告，不能降低证据等级。

## Documentation Impact

更新验证报告、证据索引、能力矩阵、Client 技术架构、验收标准、Traceability、ADR-0035 修订、双语 Agent Note、Roadmap、AGENTS.md 与 M7-B～G 候选计划。

## Completion Criteria

PF-14～18、V-01、V-02 均有明确处置；审批角色隔离、occurrence/观察状态、收敛、Projection、Recovery、packed 生产装配与原生 Sandbox 证据通过；`verify:all` exit 0；文档检查通过；不 commit/push/tag/Release；G7 保持 NOT RUN。

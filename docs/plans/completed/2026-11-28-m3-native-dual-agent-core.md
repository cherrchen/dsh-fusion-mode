# M3 原生双 Agent 主链与控制权协议实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-28-M3 |
| 状态 | 已完成（G3 = PASS WITH LIMITATIONS） |
| 里程碑 | [M3](../../roadmap/README.md) |
| 关联需求 | REQ-001、REQ-004、REQ-005、REQ-007、REQ-009、REQ-010、REQ-011、REQ-012、REQ-015、REQ-019、REQ-020 |
| 关联决策 | DEC-001、DEC-010、DEC-019、DEC-031、DEC-034、DEC-038、DEC-041、DEC-044、DEC-045、DEC-049～052 |
| 参考 HEAD | `44ad63fec36d036a630ffebfbb750213bdfd2f1e`（M2 完成提交；工作树干净） |
| DSH 基线 | 最低 `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5` |
| 验证报告 | [m3-verification-report.md](../../reference/m3-verification-report.md)（完成后生成） |
| 证据索引 | [m3-evidence-index.md](../../reference/m3-evidence-index.md)（完成后生成） |

## 1. 目标与范围

在 M1 原生 Fusion/PTC 集成与 M2 SQLite 事务状态核心之上，实现真正可运行的双 Agent 协作主链：

1. Lead 跨 User Turn 的持久逻辑身份；独立 UserTask 与 Steering 的可信数据合同。
2. Sidekick 按 Batch 创建；同 Batch 多 Activation（升级、返工、修订）恢复同一 Native Session；新 Batch 必须新建 Sidekick。
3. 双角色独立 Model Route / Reasoning Effort，路由快照持久化，同批恢复不换路由。
4. 正式 Handoff 类型 `delegate`（fresh / continue）、`return_to_batch`、`rework`、`escalate`、`complete`，统一两阶段持久化与 Effect Journal。
5. 统一原生 Effect Dispatch 合同（Stop 最终校验、取消句柄、回执代际核对）与 Activation Handle Registry。
6. 最小 Batch 生命周期与 Lead-only 验收 / 废弃 / UserTask 结束入口。
7. 四项前置工程修复：跨 Session Boundary 关联、Stop/Effect 竞态、Activation Handle 身份与清理、PID 单写者锁并发边界。
8. 最短真实 Headless 主链（E2 原生 testkit）与真实 Web Host 主链（E3），G3-01～13 验收。

不在本阶段范围（M4～M9）：Communication Pool 完整检索、Tool Evidence 查询/分页/预算、Continuation 完整生成与版本失效、Lead Repair Supplement 注入、双角色 Compaction 证据保留验收、Global Plan/PlanTask 工作流、完整 Criteria/Acceptance 证据引擎、正式用户 Steering/Stop/独立审批交互、Runtime 自动兜底、正式 UI 与模型设置界面、真实 Provider（E4）。

## 2. 进入条件与基线

- **进入条件**：G1、G2 已通过（PASS WITH LIMITATIONS）；M1-C 预绑定路径可用；M2 的 SQLite 权威、Effect Journal、保守恢复已实测。
- **基线（本次开始前实跑）**：`pnpm build` 通过；`pnpm test` 18 文件 110 passed / 1 skipped（见 `evidence/m3/baseline/`）。
- **权威顺序**：维护者授权 > 仓库 AGENTS.md > 已接受 ADR/验收合同 > ADD > Prompt 建议细节。

## 3. 当前状态调查（E0）

M2 交付的 `FusionCoordinator` / `DshFusionPresetService` 已具备可信 Actor、事务 Handoff、Effect Journal 与保守恢复，但存在 M3 必须处理的缺口：

| 编号 | 位置 | 问题 | M3 处置 |
| :--- | :--- | :--- | :--- |
| E0-1 | `service.ts` `onSourceBoundary` / `takeStaged` | staged 只按 `rootCallId` 查找；`stagedKey` 含 Lead 但遍历忽略，跨域同 rootCallId 可串线 | 前置修复 PF-1 |
| E0-2 | `service.ts` `startActivation` / `deliverCompletion` | Effect 标 `sent` 与实际原生调用之间存在动态 import / 句柄查找等异步边界，Stop 可插入 | 前置修复 PF-2 + 统一 Effect Executor |
| E0-3 | `service.ts` `live.set(sessionId)` / `live.delete(activationId)` | Handle 身份不一致，旧 Activation 结算可误删同 Session 新 Handle | 前置修复 PF-3 + Activation Handle Registry |
| E0-4 | `database.ts` `acquireLock` / `readLock` | 无法解析的锁文件被视为陈旧锁删除；创建中、清理竞态、错误归属释放无保护 | 前置修复 PF-4 |
| E0-5 | `migrations.ts` v2 | `activation_intents_native_unique` 全局唯一禁止同一 Sidekick Session 多 Activation | Schema v3 |
| E0-6 | `coordinator.ts` | Handoff 仅 `delegate`/`complete`；Completion 后无 `awaiting-review`→`rework` 路径；无 accept/abandon；无 UserTask 生命周期 | M3-A/B/D/E |
| E0-7 | `service.ts` `settleActivation` | 无合法 Handoff 时由 Host 驱动伪造 completion 并覆盖显式 message | M3-D 收敛为异常结束记录，不再伪造成功 |
| E0-8 | `presets.ts`/`tools.ts` | 路由配置在 preset/collab-tools 两份，只有 Sidekick 静态路由，无快照/校验 | M3-C 单一真源 + 路由解析 |

## 4. 设计

### 4.1 领域合同（contracts）

- `lifecycle.ts`：Batch / UserTask / SidekickBinding / Activation 的合法状态转移与终态判定；Handoff 类型与发起角色矩阵。
- `handoff.ts`：按角色的 `CollabHandoffInput` 判别联合；Batch 决策与 UserTask 结束入参/出参；工具名常量。
- `routing.ts`：`ModelRoute` 解析规则（显式 > 继承）、字段校验、快照比较。
- `domain.ts` 扩展：`HandoffRecord.strategy`、`ActivationIntentRecord.strategy` 增加 `resume`、`EffectType` 增加 `resume-activation`、`RoleBindingRecord` 的 `activationId` 明确为“当前有效 Activation”。

### 4.2 Schema v3（单调迁移）

- 删除 `activation_intents_native_unique`（全局 Session 唯一），改为：
  - `activation_intents_session_state` 普通索引（session + state）；
  - 部分唯一索引 `activation_intents_active_unique ON activation_intents(native_session_id) WHERE state IN ('prepared','starting','started')`：同一 Session 同时最多一个有效 Activation。
- `role_bindings.native_session_id` 保持全局唯一：一个 Native Session 永久归属一个协作域。
- `batches` 保持 `(lead_session_id, batch_id)` 主键与 `sidekick_session_id` 唯一：Batch 与 Sidekick 一对一。
- `handoffs` 增加 `strategy TEXT`（fresh / continue / resume），保留 M2 全部记录。
- 迁移只增不改：v1/v2 历史不动；失败回滚；未知版本拒绝。
- 当前 Activation 查询采用确定性规则（state 优先级 + 最新 created_at + activation_id），不返回“任意一条”。

### 4.3 生命周期

```text
UserTask:  active → awaiting-acceptance → accepted
           active → cancelled

Batch:     planned → delegating → active
           active → awaiting-decision → active        (escalate → return_to_batch)
           active → awaiting-review → rework → active (complete → rework)
           awaiting-review → accepted
           awaiting-decision/awaiting-review → abandoned
           非终态 → cancelled (Stop)

Sidekick:  created → live → retained → ended
           live → live（同批多次 Activation）
```

- 一个 Batch 恒绑定一个 Native Session 与一个逻辑 Sidekick；同一 Session 可有多个 Activation。
- Completion 后 binding = `retained`；accepted/abandoned/cancelled 后 = `ended`，不可恢复。
- 新 Batch 恒新建 Session：`delegate` 只创建新预留 Session，不存在复用路径。

### 4.4 Handoff 类型与两阶段协议

| 类型 | 发起方 | 事务内效果 |
| :--- | :--- | :--- |
| `delegate` | Lead | 新 Batch + 新 Sidekick Session + 新 ActivationIntent（fresh/continue）+ start effect |
| `escalate` | Sidekick | Batch→awaiting-decision、Owner→Lead、Epoch+1、deliver-completion effect |
| `complete` | Sidekick | Batch→awaiting-review、Owner→Lead、Epoch+1、Continuation candidate→valid、deliver-completion effect |
| `return_to_batch` | Lead | 原 Batch/Session + 新 ActivationIntent(resume) + resume effect |
| `rework` | Lead | 同 return_to_batch，Batch→rework→active |

保持 M2 的 prepared → committed → delivered 与 effect intended/sent/confirmed；所有类型共用同一状态机。

### 4.5 原生 Effect Dispatch 合同

`application/effect-executor.ts` 统一定义：

```text
1. prepare          异步、可等待（动态 import、Agent 句柄解析、路由/参数准备）
2. final validate   同步重新核验：门域、Activation/Effect 状态、Owner、Epoch、Stop、目标身份
3. mark sent        同步短事务（写前日志）
4. register handle  同步登记 AbortController / ActivationHandle Registry
5. invoke native    同步发起（startActivation / sendMessage / followup / interrupt）
6. receipt          回到域队列，重新核对 Epoch / Stop 后代际写入
```

- 第 2～5 步之间不得存在 `await`。
- `sent` 之前失败 → `failed`（可证明未调用）；调用后无法确认 → `uncertain`，不重放。
- Stop 通过 Registry 取消启动中的 AbortController，不依赖 Activation 返回后才登记的句柄。

### 4.6 Activation Handle Registry

`infrastructure/dsh/activation/handle-registry.ts`：以 `activationId` 为键，记录 `activationId / sessionId / batchId / epoch / AbortController / dispose`；提供 `register/release/bindRun/abortDomain/liveActivations`；同一 Session 新 Activation 登记时不得被旧 Activation 的迟到结算释放。

### 4.7 身份与边界

- 外层 Boundary 关联使用 `(LeadSessionId, SourceSessionId, rootCallId, HandoffId, epoch)`；`takeStaged` 必须全部匹配，普通 / 非 Fusion Session 的 tools/result 不触发。
- Lead 逻辑身份 = 持久 Native Session ID；`agent/created(source='resume')` 重新核验 preset 与 binding，不新建协作域。
- `user/message` 中 `source.kind === 'user'` 是唯一可信的独立用户输入来源；`fusion-handoff` / `agent` 不创建 UserTask。
- 同任务纠正不新建 UserTask；Lead 通过 `collab_task_complete` 结束 UserTask。

### 4.8 模型路由

- 单一真源：host service 配置 `lead` / `sidekick`（provider / model / reasoningEffort）。
- Lead 生效路由由原生 Session/Agent 解析并持久化为 binding 快照；配置的 `lead` 作为声明值、继承默认与审计断言。
- Sidekick 路由：显式 `sidekick` 字段 > 继承 Lead 快照；缺 provider/model 无法解析时明确失败，不静默回退。
- 委派事务持久化路由快照；同批 resume 复用 binding 快照（原生 descriptor 亦恢复原路由）；新批重新解析。
- 非法配置在加载期失败；原生激活拒绝时 Activation 失败，不转移 Owner。

## 5. 工作包

| 工作包 | 内容 | 退出证据 |
| :--- | :--- | :--- |
| PF | 四项前置工程修复 + 针对性回归 | G3-01 |
| M3-A | Lead / UserTask 生命周期、休眠、原生 Session 重载核验 | G3-02、G3-08、G3-10 |
| M3-B | Batch / Sidekick 生命周期、Schema v3、多 Activation | G3-03、G3-04 |
| M3-C | 独立模型路由与 Reasoning Effort、快照、同批一致性 | G3-05 |
| M3-D | 五类 Handoff、两阶段、Effect Dispatch、Handle Registry、PTC 安全边界 | G3-06、G3-07 |
| M3-E | 同批 Escalation/Return、Completion/Rework、Accept/Abandon、终态 | G3-09 |
| M3-F | 角色协议、选择性上下文、Headless 主链、Web 主链 | G3-11、G3-12 |
| GATE | 全部门禁、M1/M2 回归、文档与证据 | G3-13 |

## 6. G3 验证矩阵

| 编号 | 验证内容 | 层级 |
| :--- | :--- | :--- |
| G3-01 | 跨 Session Boundary 匹配；Stop/Effect 最终校验；Activation Handle 生命周期；PID 单写者锁并发边界；M2 回归 | E1 + E2 + E2P |
| G3-02 | Lead 生命周期：同 Lead 多 UserTask、Handoff 不建 UserTask、简单任务、原生重载 | E1 + E2 |
| G3-03 | Sidekick 生命周期：新批新 Session、同批多 Activation、Completion 保留、终态不可恢复 | E1 + E2 |
| G3-04 | Schema 迁移：v1→v2→v3、历史保留、同 Session 多 Activation、跨域唯一、确定性当前 Activation、失败回滚、未知版本拒绝 | E1 |
| G3-05 | 独立路由：不同模型 / Effort、同批恢复、新批绑定、缺省继承、非法处理 | E2（真实 Adapter 请求） |
| G3-06 | 五类 Handoff 正例 + 角色/目标/终态/跨域/重复负例 | E2 |
| G3-07 | PTC 终止与串行安全：只接受一次、concludeTurn 无额外请求、失败不启动、Guard、双 Owner、过期 Epoch、重复 Boundary | E2 |
| G3-08 | Lead 休眠与上下文隔离：零请求、communicate 不唤醒、刷新不唤醒、canary 隔离、无额外 LLM | E2 + E3 |
| G3-09 | 返工与终态：同批 Rework、accepted/abandoned 终止、替代批新 Sidekick、无 Handoff 结束不伪造成功 | E2 |
| G3-10 | 保守恢复与原生身份：重载、不一致拒绝、Stop/Uncertain 不清除、不重放、恢复无请求 | E1 + E2 |
| G3-11 | 真实 Headless 主链（E2 native testkit，14 步） | E2 |
| G3-12 | 真实 Web Host 主链（E3，多 Batch + Escalation + Rework） | E3 |
| G3-13 | M1/M2 回归与工程门禁 | 全部门禁 |

## 7. 风险与边界

- PTC 安全边界仍以 M1 已验证的外层 root `tools/result` 为准，不重新设计终止机制。
- 冷恢复（`subagents.sendMessage` → `agents.resume`）依据 pin 公开源码与类型：恢复要求 session persistence + session query；测试装配补足；若原生行为不符，保留最小反例并降级证据等级。
- Completion 后 Lead 未被唤醒的异常路径（无合法 Handoff）采用“明确异常记录 + Batch 待决策 + 不唤醒”的保守策略，M6 才实现 Runtime 兜底。
- 真实模型（E4）、Windows/Linux、SSH/WSL、multi-root、嵌套 seatbelt 沙箱强制路径仍不在本阶段验证范围。
- 不修改上游源码；不扩大兼容 allowlist；不引入新框架。

## 8. 文档影响

- 新增 ADR-0010（Native Session 与多 Activation 生命周期解耦）、ADR-0011（正式 Handoff 类型与原生恢复）、ADR-0012（统一 Effect Dispatch 与安全边界）、ADR-0013（Schema v3 与单写者锁）。
- 更新 ADD 生命周期/Handoff/Effect/路由合同、RDR 技术假设、验收与追踪矩阵、Schema 参考（新增 m3-state-schema）、兼容矩阵、Roadmap、双语 README、AGENTS.md、双语 Agent Note。
- 新增 M3 验证报告与证据索引；原始证据保存在 `evidence/m3/`。

## 9. 完成标准（G3 退出）

1. 四项前置问题修复并有针对性回归。
2. Lead 跨 UserTask 持久；新 Batch 新 Sidekick；Escalate/Return/Rework 恢复原 Sidekick。
3. 同 Session 多 Activation 数据模型与当前 Activation 确定性成立。
4. Completion 后保留、accepted/abandoned 后终止。
5. 独立 Model Route / Effort 有真实 Adapter 请求证据。
6. Sidekick 执行期间 Lead 零额外协作请求；未选历史隔离。
7. PTC Handoff 安全边界成立；失败不转移资格；重复事件不重复 Effect。
8. Headless 与真实 Web Host 主链通过。
9. M1/M2 回归与全部工程门禁通过。
10. 文档、ADR、追踪矩阵与证据一致；最终判定 PASS / PASS WITH LIMITATIONS / FAIL / BLOCKED，不用 PASS WITH LIMITATIONS 掩盖硬门槛失败。

# M6 用户控制、独立审批与 Runtime 兜底实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-29-M6 |
| 状态 | 已完成（2026-11-29；G6 = PASS WITH LIMITATIONS，M6 = COMPLETED，Commit Readiness = READY，M7 Readiness = READY） |
| 里程碑 | [M6](../../roadmap/README.md) |
| 关联需求 | REQ-005、REQ-009、REQ-010、REQ-013、REQ-015、REQ-016、REQ-018 |
| 关联决策 | DEC-010、DEC-016、DEC-017、DEC-023、DEC-034、DEC-035、DEC-038、DEC-041、DEC-042、DEC-045、DEC-046、DEC-047 |
| 参考 HEAD | `1834104c3e33acdb0742983950079de7cd710c72`（M5 收尾提交；工作树干净） |
| M5 工程提交 | `a6ee97fe7d5dbecb4ae47f3636900810783ef336` |
| DSH 基线 | 最低支持版本与开发 Pin 均为 `0.2.2-rc.5`；项目版本 `v0.0.0` |
| 前序 | G1～G5 均 PASS WITH LIMITATIONS |
| 验证报告 | [m6-verification-report.md](../../reference/m6-verification-report.md) |

## 1. 目标与范围

在 M5 已成立的双 Agent 正常协作闭环之上，交付 M6 的三组正式能力：

1. **用户控制**：整体协作域 Stop、可恢复 Pause、中途自然语言纠正（Steering）、同 Batch 修订与废弃后新建替代 Batch，以及原生取消与实际收敛的诚实区分。
2. **独立审批**：Sidekick 原生审批请求的正式记录、真实 Web 用户决议、可信 CAS/幂等/错域拒绝、原生审批策略保护，以及 Stop / Steering / 重启竞态下的安全边界。
3. **Runtime 兜底**：事件驱动的故障分类、保守等价失败提醒、客观 Forced Handoff 与 Ping-Pong 防护；用户控制永远优先。

同时完成两项维护者指定的前置工程修复：

- **PF-07**：Criterion 级复验边界与证据发生身份（不再以整体 `updatedAt` 判定复验）。
- **PF-08**：原生事件作用域核对（非 Fusion Session 的 PTC 事件不得进入 Fusion 派生缓存/检测器）与锁合同一致性核对。

**本阶段不提前完成**：M7 正式双角色视图布局与完整输出流、M8 全平台发布安全验收、M9 真实模型阈值校准。G6 只要求最小但真实的浏览器用户操作入口。

## 2. 进入条件与基线

- **进入条件**：G3/G4/G5 通过；M1-A（Sidekick 原生审批）与 M1-B（整体 Stop 原生接线）路径可用。
- **本地基线（本次重跑）**：`pnpm build` 通过；`pnpm test` 30 文件 225 passed / 1 skipped（与 M5 报告一致）。
- **CI 基线限制（如实记录）**：参考 HEAD 的 GitHub CI 为红，原因两项且均与 M6 代码无关——(a) `docs:check` 在干净检出中因 `docs` 链接到 `evidence/`（被 `.gitignore` 排除）而报 3 条 broken link；(b) `0.2.2-rc.1` 矩阵车道因该版本未发布 `@deepseek-ai/dsh-error` 等包而安装失败。本地工作树因保留 `evidence/` 而 `docs:check` 通过。该两项在 M6 中按"历史基线限制"记录，不隐藏、不以放宽门禁的方式伪装通过。
- **权威顺序**：维护者本次授权 > 仓库 `AGENTS.md` > 已接受 ADR/验收合同 > ADD > 本计划。

## 3. 当前状态调查（E0，节选）

| 编号 | 位置 | 现状 | M6 处置 |
| :--- | :--- | :--- | :--- |
| E0-1 | `coordinator.ts` `assertAcceptanceEvidence` | 以最近一次失败的 `createdAt` 与证据 `updatedAt` 做整体比较；任何一条晚于失败的证据即可满足整批复验 | PF-07：按 Criterion 记录复验边界并按条件核验该条件自身的合法新证据 |
| E0-2 | `service.ts` `recordToolEvidenceEvent` | `this.evidence.ingest()` 在作用域核验 `evidenceLeadOf()` 之前执行，普通 Session 的 PTC 事件会进入派生缓存 | PF-08：派生缓存移至可信作用域核验之后 |
| E0-3 | `service.ts` `stop()` | 有持久化 Latch 与进程内 native 取消，但无收敛结果状态、无 Pause、无用户入口 | M6-A/B：控制合同 + 收敛状态 + Pause |
| E0-4 | `service.ts` `onUserMessage()` | 活动任务期间的用户纠正只写 `user-task.steering` 审计，旧 Sidekick 继续执行 | M6-C：Steering 立即失效旧 Epoch 并收敛旧执行 |
| E0-5 | `service.ts` `restoreApprovalPolicy()` | 无条件 `setApprovalPolicy(session,'ask')`；失败仅 warning | M6-D：核验策略来源，保护用户显式限制，失败显式反映 |
| E0-6 | `approvals` 表 | 存在但未承接正式记录；`approvalBridge:'hold'` 的 `decideApproval` 无真实用户通道 | M6-D：正式 Approval 记录 + 可信决议结算 |
| E0-7 | `recovery.ts` | 仅依据持久化状态冻结/恢复；未核对原生 Session 存在性 | M6-E：可核验边界 + Recovery Case + 用户确认 |
| E0-8 | Runtime 兜底 | `recordAbnormalEnd` 仅记录异常结束并保留 `awaiting-decision`；无检测器、无 nudge、无 forced handoff | M6-F：事件归一化 → 分类 → 等价失败/震荡检测 → 干预 |
| E0-9 | 客户端 | 仅有 locale 注册骨架；无控制面、无审批入口 | M6-A：最小真实控制面（不提前实现 M7 布局） |

## 4. 设计要点

### 4.1 用户控制合同

Host 侧新增业务合同（逻辑合同，不等于 DSH 已有 Remote API；实际接线以公开接口证据为准）：

```ts
interface CollaborationControl {
  stop(input: StopCommand): Promise<CommandResult>
  pause(input: PauseCommand): Promise<CommandResult>
  steer(input: SteeringCommand): Promise<CommandResult>
  confirmRecovery(input: RecoveryConfirmation): Promise<CommandResult>
  decideApproval(input: ApprovalDecisionCommand): Promise<CommandResult>
}
```

所有控制请求具备：可信来源、Lead Session、Command ID（幂等）、必要 StateVersion / Epoch / Revision、目标身份与完整 Payload。`CommandResult` 返回 `ok/conflict/stale/not-authorized/already-applied` 等确定性结果。

- **Stop** 不需要 StateVersion 精确匹配（它必须永远优先），但必须幂等；写入 Stop Latch、递增 Epoch、撤销 Owner、取消未提交 Handoff、禁止未发送 Effect、把已发送未结算 Effect 标为 uncertain、撤销待审批、冻结 Plan/Batch/Task 业务状态，并记录 Audit。
- **Pause** 复用同一收敛流程但保留合法任务与 Batch 身份；Latch 为 `paused` 而非不可恢复的 Stop；恢复必须来自可信用户控制。
- **Steering** 在同一 UserTask 内持久化新的纠正发生身份，递增 Epoch，冻结并收敛旧执行，交给 Lead 处理，不新增 UserTask、不重建 Sidekick。
- **审批/恢复确认** 需要精确 CAS（Epoch、Activation、Approval 身份、Operation Fingerprint）。

### 4.2 收敛状态（不虚报已结束）

持久化 `phase` 之外新增 **收敛维度**：`convergence: pending | cancelled-requested | settled | uncertain`（具体字段名以实现为准）。Stop/Pause 的返回与投影必须区分「Latch 已持久化」「原生取消已发起」「原生已确认收敛」「存在未知副作用」四种事实。

### 4.3 Steering 与同批修订

```text
Sidekick active → 用户 Steering → 冻结旧 Epoch → 原生收敛
  → Lead 处理最新约束 → 同 Batch Revision（保留原 Sidekick Session）
  → 新 Activation/Epoch；或废弃原 Batch（逻辑身份 ended）→ 新 Batch 新 Sidekick
```

强制约束：旧委派快照不可变、旧 Completion/Task Progress 不得污染新 Revision、旧审批不复用、不重放结果未知的原生操作。

### 4.4 审批

复用原生 ApprovalService/Permission pipeline 作为唯一授权；插件数据库只做关联、代际、指纹、幂等与审计。`approvals` 扩展为正式记录：Approval ID、Native Request Identity、Source Role/Session、UserTask/Batch/Activation、Epoch、Operation Fingerprint、状态机与结算事实。数据库 `allowed` 永远不是授权令牌。

### 4.5 Runtime 兜底

事件驱动：`NativeEventNormalizer → FaultClassifier → ScopedDetectionState → EquivalentFailureDetector → HandoffOscillationDetector → RuntimeInterventionCoordinator`。默认 observe-only 记录候选；生产默认启用确定性异常结束处理；等价失败提醒只在下一次正常原生请求中以 `systemPrompt`/消息贡献方式插入，不额外创建模型请求。阈值可配置，真实模型校准留待 M9（OQ-025 不关闭）。

### 4.6 数据与迁移

Schema v5 → v6（单调迁移，不改写 v1～v5）：Control Command Journal、Steering Records、Recovery Cases、Runtime Interventions、Approval 决议元数据、Criterion 复验边界。所有控制意图走短同步事务；原生取消/settle/恢复/模型请求一律在事务外。

## 5. 实施工作包

### 5.1 M6 前置工程修复

- PF-07：`assertAcceptanceEvidence` 改为「按 Criterion 的复验边界 + 该条件自身合法新证据」；区分证据的**调用发生**（`callEventSeq`/首次观察时间）与**结果结算/补录**时间；未观察到调用事件的证据不得用于复验通过；非工具型 Criterion 允许诚实的重新核验说明。补充负例：多条件仅无关条件有新证据、失败前调用失败后迟到结果、无关新成功调用、合法未受影响旧证据复用、跨 Revision。
- PF-08：派生 `PtcEvidenceIndex` 摄入移至作用域核验之后；普通 Session 事件不进入 Fusion 检测器；保持 M1 PTC 配对语义。核对 ADR-0025 锁合同并补「主锁不存在 + takeover 标记存在」跨进程用例。

### 5.2 M6-A：真实 Web 控制与审批接缝（优先纵向切片）

1. 以 DSH rc.5 公开源码/包导出/真实运行证据核实可用的 Client → Host 控制路径与审批归属路径。
2. 选定接缝后实现最小操作面：整体 Stop、Pause、用户纠正、侧边审批可见与结算、明确恢复确认、必要状态与错误展示。
3. 若确认存在上游阻塞：记录缺失接口、源码位置、已验证替代路径、最小复现、最小上游 ADR/补丁建议与对 G6/G7 的影响；不修改上游、不新增未授权 HTTP/RPC、不以测试通道冒充用户通道。

### 5.3 M6-B：整体 Stop、Pause 与安全收敛

- Stop 覆盖 Lead Turn、活动/Resume 中 Sidekick、未返回 Handle 的 Activation、在途 PTC 程序与内部调用、Prepared/Committed Handoff、Intended/Sent Effect、Pending Approval、待投递 Completion、Runtime 干预。
- 事务内落 Latch/Epoch/Owner/Handoff/Effect/Approval/业务状态；事务外发起原生取消；不等待、不固定 sleep 冒充收敛；无法确认时进入 uncertain 并冻结。
- Pause 与 Stop 语义分离；非法恢复路径（模型工具、普通消息、恢复确认解除 Stop）必须失败。

### 5.4 M6-C：Steering、Interrupt Handoff 与 Batch 修订

- 区分新独立 UserTask / 当前任务 Steering / Fusion Handoff / Runtime 通知 / 用户决议；只信任 `source.kind === 'user'`。
- Steering 立即生效：持久化身份与原始约束、递增 Epoch、失效旧 Handoff/Approval/Effect、事务外原生中断、等待可信安全边界、交 Lead。
- 多次快速纠正串行处理（U1/U2/U3），保留顺序、不重复调度、不丢弃中间消息。
- 正式注册 `collab_interrupt`（Lead-only；不得伪装用户 Stop/Pause/恢复）；同 Batch Revision 与废弃替代实现为正式业务命令。

### 5.5 M6-D：独立审批、可信决议与权限安全

- 审批策略保护：核验当前策略来源与优先级；只恢复 Fusion 委派默认产生的 `never`；用户显式 `never`/deny/更高限制不得被覆盖；策略不可用或恢复失败必须显式反映。
- 正式审批记录 + 用户决议（allow-once/deny）：可信来源、Lead Session、精确 Approval ID、Native Request Identity、Source Session、Activation、Epoch、Fingerprint、pending 状态、Owner/Epoch、Stop/Pause/Steering 与原生限制全部校验。
- 竞态：重复/冲突 Command ID、双标签页并发、迟到、已取消、旧 Epoch、错域、同 Call ID 新 Activation、Host 重启。
- 结算：事务记录决议意图 → 合法安全边界调用原生 settle → 以原生事件记录结算事实；绝不把点击当成功、绝不以数据库记录直接放行工具。

### 5.6 M6-E：保守恢复与用户确认

- 启动恢复核对：原生 Session 是否存在/匹配 RoleBinding/Preset/父 Session/Batch 身份（以 rc.5 公开接口为限）；不可核验的边界如实记录。
- Recovery Case：投影当前域状态、Stop Latch、最后 UserTask/Batch、未决 Effect、失效审批、可确认/不可确认副作用、可用恢复动作。
- 用户确认：可信来源 + Recovery Case ID + Expected StateVersion + Command ID；不把未知 Effect 改写为 confirmed、不删除历史、不重放旧操作、不自动解除 Stop Latch、不自动唤醒 Agent。
- 真实跨进程验证：干净退出、活动 Sidekick 中崩溃、Effect 已发未回执、Approval pending、Stop 后重启。

### 5.7 M6-F：事件驱动 Runtime Fallback

- Native Event Normalizer / Fault Classifier / Scoped Detection State / Equivalent Failure Detector / Handoff Oscillation Detector / Runtime Intervention Coordinator。
- 分类至少覆盖：正常、用户 Stop/撤权、Pause/Steering、等待审批、网络异常、限流、预算耗尽、Compaction 失败、异常结束无合法 Handoff、持续等价失败、无进展反复 Handoff、未知 Effect。
- 等价失败指纹：工具名 + 规范化参数指纹 + 原生错误类别/稳定签名 + Batch/Revision + Activation/Epoch + 已确认进展事件；有界窗口与阈值可配置；生产默认保守。
- 提醒：只在下一次正常原生请求注入一次，不额外创建 LLM 请求、不重复注入。
- Forced Handoff：仅客观触发类型、原生结束原因、错误签名、触发事件与 Evidence Ref、Batch/Activation 身份、检索入口；不全池注入、不唤醒源 Sidekick、不伪造 Completion、不自动产生 Continuation。
- Ping-Pong 防护：`observe → nudge → forced handoff → suspend`，同一阻塞无进展时暂停而非无限唤醒；为触发检测而新建 Agent 一律禁止。

### 5.8 M6-G：真实 Web 安全集成与 G6 验收

- 测试入口：`pnpm e2e:m6`（真实 Web Host + 浏览器）、`pnpm e2e:m6:headless`（真实无 UI Host）、`pnpm e2e:m6:recovery`（真实跨进程）、以及 `pnpm e2e:m6:lock`（如需要）。
- 场景 A～H（Stop / 独立审批 / 同批修订 / 废弃替代 / Pause 恢复 / Host 崩溃恢复 / 等价失败 / Forced Handoff 与震荡）。
- 证据：原生事件、请求计数、数据库状态、真实文件 marker、浏览器截图/DOM；区分 E1/E2/E2P/E3；不改用 Native Testkit 或直接 Host API 冒充真实 Web 用户。

## 6. 验证与门禁

- 开发中按模块运行最小测试集；最终完整门禁：`compat:check`、`lint`、`typecheck`、`build`、`test`、`smoke`、`pack:check`、`smoke:packed`、`docs:check`、`e2e:m1/m2/m3/m3:headless`、`e2e:m4/m4:headless`、`e2e:m5/m5:headless`、`e2e:m5:lock`、新增 `e2e:m6*`。
- 证据分级沿用 E0/E1/E2/E2P/E3；E4 未授权。
- Sandbox 强制路径的嵌套限制如实保留；不以 `danger-full-access` 结果宣称 Sandbox 强制验收通过。

## 7. 风险与依赖

| 编号 | 风险 | 缓解 |
| :--- | :--- | :--- |
| R-1 | out-of-tree 客户端无法新增 Remote endpoint，审批/控制 UI 受上游限制 | M6-A 先核实公开接缝；必要时提交最小上游接口缺口与 ADR 建议，G6 保持 BLOCKED 而不伪造 |
| R-2 | 原生审批聚合按发起 Session 渲染 | 以「可发现」为最低门槛（投影中给出待审批与打开原 Session 的入口），并如实记录限制 |
| R-3 | 原生取消与实际副作用收敛无法完全确认 | 显式 `uncertain` 状态 + 用户核验；不承诺监管任意后台进程 |
| R-4 | Runtime 阈值未真实校准 | 保守默认 + 可配置 + observe-only/Shadow；OQ-025 保持 M9 待验证 |
| R-5 | CI 基线红灯（docs evidence 链接、rc.1 车道缺包） | 如实记录为历史限制；本地门禁必须全绿；不修改 `SUPPORTED_DSH_RELEASES` 掩盖 |

## 8. 文档影响

- 新增 ADR-0026～0032（真实 Web 控制接缝、Stop/Pause/Steering 与收敛、同 Batch Revision 与 Interrupt Handoff、独立审批与可信结算、保守恢复与用户确认、Runtime 分类/等价失败/防震荡、PF-07/PF-08）。
- 更新 ADD（§7.3、§9、§10.3、§12.1 as-built）、RDR（OQ-005/016/025/028/029 状态）、验收标准（AC-07/10/13/16/21/22、S-02/03/06/08 证据映射）、追踪矩阵、兼容矩阵、Roadmap 中英、README 中英、AGENTS.md 现状、双语 M6 Agent Note。
- 新增参考：`m6-verification-report.md`、`m6-state-schema.md`、`m6-evidence-index.md`。
- 证据目录：`evidence/m6/`（不覆盖 M1～M5）。

## 9. 完成标准

1. PF-07 / PF-08 收敛并有反例与回归。
2. M6-A～F 全部工作包按范围完成，或明确记录上游阻塞。
3. G6-01～15 逐条判定（PASS / PASS WITH LIMITATIONS / FAIL / BLOCKED），不以降低安全标准换取 PASS。
4. 真实 Web 核心 Stop、独立审批、用户纠正与安全负例通过（或如实 BLOCKED）。
5. M1～M5 正常主链与正式门禁回归通过。
6. 文档与证据同步；`git diff --check` 通过；版本保持 `v0.0.0`；不 commit/push/tag/release。


## 12. 执行进展（2026-11-29 续）

| 工作包 | 结果 | 证据 |
| :--- | :--- | :--- |
| M6-F 确定性 Runtime 兜底 | 完成：故障分类（用户控制/审批等待优先）、等价失败检测与一次性 systemPrompt 提醒（不创建请求）、客观 Forced Handoff（不转发结束文本、不产生 Continuation/Acceptance）、Ping-Pong nudge→Pause | E1 10 用例；E2 2 用例 |
| M6-E 保守恢复 | 完成：启动恢复补 `convergence`、uncertain 域自动开 Case、`/fusion recover` 精确 StateVersion 确认、不重放旧 Effect | E2 1 用例（两次 mount 模拟崩溃） |
| M6-A/B/C/D 回归 | 通过：真实 Web 审批 allow、deny、Stop 与用户纠正（Steering） | `e2e:m6` 36/36；`e2e:m6:stop` 38/38；`e2e:m6:deny` 38/38；`e2e:m6:steer` 36/36 |
| 审批策略保护 | 收敛实现：只恢复本 delegation 新建 Sidekick、Resume 不重写、失败显式 `approvalChannel=unavailable` | E1/代码审计；真实 Web 负例未运行 |
| 缺陷修复 | Stop 在审批待决时审计序号冲突（`UNIQUE(lead_session_id, seq)`）→ `recordEvent` 从当前聚合推进；构建脚本 dts 堆预算改为可配置的 4GB（8GB 物理内存机器） | E3 + 门禁 |

**当时仍未完成（历史执行记录；后续已由 M6-R/M6-S/M6-Final 关闭）**：真实 Web 的审批 deny 与用户纠正场景；M1～M5 全部 E2E 车道重跑；`pnpm build` 的 host 声明 bundling 在 8GB 机器上 OOM（使 `pack:check`/`smoke:packed` 无法运行，需更大内存机器或降低声明图内存）；真实模型阈值校准（M9/OQ-025）；CI 基线两项历史红灯。


## M6-S 专项收尾记录（2026-11-29）

M6-S 已关闭 macOS 原生 Sandbox、重启旧 Approval 与 Pause 业务恢复三项安全硬门槛：sandbox E3 44/44、restart E3 39/39、pause E3 41/41、deny 回归 38/38，`pnpm verify:all` exit 0，`pnpm compat:check` / `pnpm docs:check` / `git diff --check` 均通过。剩余阻塞不是已证实的安全代码缺陷，而是 rc.1 兼容车道安装/实测缺口及维护者最低版本决策；计划仍保留 active，不擅自迁移 completed 或提交。

## M6-Final 关闭记录（2026-11-29）

维护者授权的 M6 最终收尾已完成：

1. ADR-0033 将最低支持版本、开发 Pin 与正式 allowlist 收敛为精确 `0.2.2-rc.5`；rc.1～rc.4 退休但历史调查与证据保留。
2. 审批策略来源保护通过源码核查与新增负例：只有本 delegation 新建 Sidekick、且该 Session 最新 `approval/policy` 事件证明 `never` 来源为 `delegation` 时才恢复 `ask`；用户后续限制不会被覆盖，Resume 不重写。
3. 新增非 Fusion 原生审批对照：普通 Session 审批仍走原生 answerer，不产生 Fusion approval/intervention/evidence/control 记录。
4. 修正 restart E3 驱动：重启后必须回到原 Lead Session。最新真实 Web 证据 39/39，旧 `/fusion approve` 明确拒绝，持久状态 `uncertain`，无 replay、无新模型请求。
5. 本轮新产物 `pnpm verify:all` exit 0；37 测试文件、252 passed / 1 skipped；compose 32/32；pack/types/packed smoke 通过。新鲜 allow/deny/restart 分别为 36/36、38/38、39/39。
6. `pnpm compat:check`、`pnpm docs:check`、`git diff --check` 通过；证据在 `evidence/m6-final/`。

最终判定：**G6 = PASS WITH LIMITATIONS，M6 = COMPLETED，Commit Readiness = READY，M7 Readiness = READY**。限制归属：M7 正式审批/恢复 UI，M8 Windows/Linux/SSH/WSL Sandbox 覆盖，M9 真实模型与 Runtime 阈值校准；真实 Provider E4 仍未授权且不是 G6 阻塞项。

# M4 通信池、工具证据与续接组装实施计划

| 属性 | 内容 |
| :--- | :--- |
| 计划编号 | PLAN-2026-11-29-M4 |
| 状态 | 已完成 |
| 里程碑 | [M4](../../roadmap/README.md) |
| 关联需求 | REQ-006、REQ-007、REQ-008、REQ-011、REQ-012、REQ-015、REQ-020 |
| 关联决策 | DEC-012、DEC-013、DEC-014、DEC-019、DEC-020、DEC-032、DEC-036、DEC-039、DEC-043、DEC-044、DEC-045 |
| 参考 HEAD | `b6b3270b4a9e49c38d172724166ed71442502820`（M3 完成提交；工作树干净） |
| DSH 基线 | 最低 `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5` |
| 前序 | G1、G2、G3 均 PASS WITH LIMITATIONS |
| 验证报告 | [m4-verification-report.md](../../reference/m4-verification-report.md)（完成后生成） |

## 1. 目标与范围

在 M3 已成立的原生双 Agent 主链、Schema v3 与统一 Effect Dispatch 之上，建立正式的会话级通信池、原始工具证据索引、按需检索、Continuation 联合提交与版本生命周期、Fresh/Continue 策略解析、Lead Repair Supplement 与确定性 System Prompt 装配，并验证双角色原生 Compaction 后的知识与证据保留能力。

同时纳入维护者授权的四项 M3 遗留工程修复（PF-01～PF-04）。

### 1.1 不在本阶段范围

- M5 完整 Global Plan/PlanTask/Batch Criteria/Acceptance 工作流。
- M6 完整 Steering、独立审批产品化、用户恢复交互与 Runtime 自动兜底。
- M7 正式客户端 UI；M8 完整发布与平台安全验收；M9 真实模型（E4）实验。

## 2. 进入条件与基线

- **进入条件**：G3 通过；M3 的 Handoff/Activation/Effect 状态机、Schema v3、Handle Registry 与 E3 脚本可复用。
- **基线（本次开始前实跑，2026-11-29）**：`pnpm build` 通过；`pnpm test` 22 文件 135 passed / 1 skipped；`pnpm compat:check` 通过。产物见 `evidence/m4/baseline/`。
- **权威顺序**：维护者授权 > 仓库 AGENTS.md > 已接受 ADR/验收合同 > ADD > 本计划。

## 3. 当前状态调查（E0）

| 编号 | 位置 | 现状 | M4 处置 |
| :--- | :--- | :--- | :--- |
| E0-1 | `service.ts` `startActivation`/`resumeActivation`/`deliverReport` `uncertain` 回调 | 结果未知被写成普通失败并恢复 Lead Owner | PF-01：新增正式不确定性领域入口 |
| E0-2 | `service.ts` `resumeActivation` | `resume()` 返回后 `restoreApprovalPolicy` 与 `followup` 之间无二次授权核验 | PF-02：分阶段子操作 + 最终同步核验 |
| E0-3 | `handle-registry.ts` | `bind()` 只写 entry；release 后的迟到 disposer 不会执行 | PF-03：迟到绑定立即清理 |
| E0-4 | `database.ts` `claimTakeover` | EEXIST 分支在 pid 不可达时无条件 `unlink`，可删除竞争进程新发布的 takeover | PF-04：保守 reap 协议 |
| E0-5 | `evidence.ts` / `ptc_tool_calls` | 进程内 Map 配对；缺失 start 时以 result seq 冒充；只索引内层 PTC 事件；无查询/预算/归属 | M4-B 正式索引 |
| E0-6 | `contracts/domain.ts` `CommunicationRecord` | 无字节、完整性与作用域标记；无 Search/Query | M4-A |
| E0-7 | `coordinator.ts` `prepareReportHandoffTx` | `evidenceRefs` 恒空、`expiresAt` 恒 null、Continuation 无正式发布/失效原因 | M4-C |
| E0-8 | `coordinator.ts` `prepareDelegateTx` | `continue` 只查找单条记录；无解析矩阵、无快照、无 Repair 组装 | M4-D/E |
| E0-9 | 组合 | 工程与测试组合中未装配原生 Compaction | M4-F 增加 devDependency 并在 E2/E3 组合中启用 |
| E0-10 | 文档 | M3 报告 `limited real-model` 表述缺乏证据；ADD §12.2 声称“双角色压缩已有正例”但仓库无压缩接线 | 更正口径，不篡改历史结果 |

## 4. 设计

### 4.1 作用域引用合同（`packages/contracts/src/references.ts`）

模型可见引用统一为 `<scopeTag>~<rawId>`：

- `scopeTag` = 由 Lead Session id 派生的 12 位十六进制标签（纯 JS FNV-1a-64，`contracts` 不依赖 Node）。
- 引用解析：缺少 `~` 的旧引用 `scopeTag = null`（M1～M3 兼容）。
- 授权顺序：**先解引用 → 再校验作用域标签 → 最后做同域读取**。标签不匹配立即 `NOT_AUTHORIZED`，不读取任何其他域数据、不泄露存在性。
- 旧引用（无标签）只在同域读取命中时被接受；未命中归类为「作用域不可确认」，保守拒绝而**不**自动 Fresh 回退。
- Communication / Evidence / Continuation / Repair 四类引用共用同一编码与校验。

### 4.2 预算（`packages/contracts/src/budget.ts`）

单一预算真源，宿主与工具共享：

| 项 | 默认 | 上限 |
| :--- | ---: | ---: |
| Search 返回条数 | 20 | 100 |
| 单次查询响应 | — | 64 KiB |
| 单条 Communication | — | 16 KiB |
| 单条 Continuation | — | 32 KiB |
| 单次 Handoff 选定材料合计 | — | 128 KiB |

字节一律按 UTF-8 实际长度计算（纯 JS `utf8ByteLength`，禁止 `.length` 代替）。超限返回 `EVIDENCE_BUDGET_EXCEEDED`，附可查询引用与调整建议，绝不静默截断后标记 `full`。

### 4.3 Schema v4（单调迁移）

- `communications`：`content_bytes`、`integrity`、`scope_tag`；检索索引 `(lead_session_id, batch_id, seq)`、`(lead_session_id, source_role, seq)`。
- 新表 `tool_evidence`：正式证据索引权威（`evidence_id`、`native_session_id`、`native_call_id`、`call_event_seq`、`result_event_seq`、`category`、`args/result/error`、`result_status`、`completeness`、`content_hash`、归属 `user_task_id/batch_id/activation_id`、`occurrence_seq`）。唯一键 `(lead_session_id, native_session_id, native_call_id, occurrence_seq)`。
- `handoffs`：`selected_evidence_refs_json`、`requested_strategy`、`effective_strategy`、`fallback_reason`、`context_snapshot_id`、`selected_repair_ids_json`。
- `continuations`：`scope_tag`、`state_reason`、`superseded_by`。
- `repair_supplements`：`scope_tag`、`base_continuation_version`、`operation_key`（唯一）。
- 新表 `activation_contexts`：Activation Context Snapshot（请求/生效策略、fallback、continuation 版本、repair 集合、内容 hash、预算元数据）。
- 新表 `artifacts`：内容寻址大对象（hash、字节、相对路径、状态）。
- `ptc_tool_calls` 保留为 M1 历史表，不再写入；`tool_evidence` 是唯一证据权威。

### 4.4 PF-01：Persist Uncertain

- 新增 `activationUncertain` / `reportDeliveryUncertain` 领域入口与 tx：
  - Effect `sent → uncertain`；Activation `starting/started → uncertain`；Handoff `committed → uncertain`；
  - 域 `phase = uncertain`、`owner = null`、`epoch + 1`、`reasonCode = 'native-effect-uncertain'`；
  - **不恢复旧 Owner**、不重放、不投递。
- `dispatchNativeEffect` 的异常分类按真实 seam 的发布前/发布后合同：`invoke()` 内发生在原生发布之前的 reject 视为已知失败（`failed`）；无法证明无副作用一律 `uncertain`。为复合 Effect 增加显式 `published` 标记，供 seam 声明“已发布”。
- 数据库不可写时 fail-closed 到进程内冻结（`frozenDomains`），并尽量执行原生取消。

### 4.5 PF-02：关闭 Resume 内 Stop 窗口

- `resumeActivation` 拆为阶段：`resume`（可等待）→ `restoreApprovalPolicy`（可等待）→ **最终同步核验** → `followup`。
- 最终核验同步读取 `AbortSignal`、持久 Scope/Activation/Owner/Epoch/Stop，全部通过才在同一同步块投递。
- 失效时安全释放已恢复 Agent（flush + dispose），不投递、不恢复 Owner、Effect Journal 记录真实副作用。

### 4.6 PF-03：迟到 Handle

- `register()` 返回的 `bind()`：若 entry 已释放，立即执行 disposer（且只执行一次）；`dispose` 的异步失败必须可诊断（registry 暴露 `diagnostics`），不得静默宣称已释放。
- 旧 Activation 的迟到资源不影响新 Activation（`currentBySession` 只在该 Session 的最新 Activation 上生效）。

### 4.7 PF-04：接管锁

- 陈旧主锁与陈旧 takeover 一律使用 **`rename` 到唯一 quarantine 路径 → 复核内容 → 必要时 `link` 还原** 的协议，不再 `unlink` 未验证归属的文件。
- 竞争发布由 `link()` 的排他性保证：任意时刻至多一个 writer 发布成功。
- 不可确认归属 → 报告 `locked` 并提供明确人工清理说明；不递归增加锁层。

### 4.8 M4-A：Communication Pool

- `collab_search_communications`：`{query?, batchId?, sourceRole?, userTaskId?, cursor?, limit?}` → 有界摘要 + 稳定 ref + 来源元数据 + 完整性 + `nextCursor`。
- `collab_query_communications`：`{refs}` → 完整内容或明确不可用状态；批量全部校验后才读取。
- 分页为 keyset（`seq` 升序），cursor 绑定作用域 tag + 查询条件指纹 + 排序语义；篡改/失效/外域 cursor 拒绝。
- 检索使用参数化 SQL 与确定性排序；不使用向量/embedding。

### 4.9 M4-B：Tool Evidence Index

- 索引 `tool/call`/`tool/result`（外层）与 `tool/ptc-dispatch-start`/`tool/ptc-dispatch`（内层）。
- 配对键：`(leadSessionId, nativeSessionId, nativeCallId)`；`occurrence_seq` 取首个观察事件序号；稳定 `evidenceId` 由该四元组哈希。
- 状态：`pending/success/failure/cancelled/unknown`；完整性：`full/truncated/pruned/unavailable`；两者独立。
- 只索引合法 Fusion Session；进入索引前完成作用域确认；迟到结果沿用原始归属；无法恢复归属则标记 `originKnown = 0` 且不对任何域可见。
- 控制类工具（`collab_*`）不进入工作证据索引；其行为由 Audit/Handoff/Effect/Communication 自身记录追溯。
- 查询：`collab_search_tool_calls` / `collab_query_tool_calls`，返回参数、结果或原生可取得的表示、错误、调用/结果 Event Seq、root/parent/sub 关联、状态、完整性、内容 hash。

### 4.10 M4-C：Continuation

- `ContinuationSubmission = { prompt, evidenceRefs }`；PTC SDK Schema 同步升级（同时接受旧字符串形式）。
- 第一阶段写 prepared handoff + candidate continuation + payload hash（覆盖全部业务字段）；第二阶段在真实安全边界同一事务发布 `valid`。
- 版本：每 Batch 单调递增；`candidate → valid → superseded/expired/revoked`。
- Lead 报告只发布 `continuationRef` + 版本元数据，不发布正文；`collab_query_continuation` 按需读取。
- 过期：使用可信 Host 时间；默认无期限（`expiresAt = null`），可配置有效期；文档明示。

### 4.11 M4-D：Fresh / Continue 解析

- `resolveActivationContext`：`requestedStrategy` → `effectiveStrategy` + `fallbackReason`。
- 矩阵：合法有效 → continue；同域缺失/过期/被替代 → fresh + 原因；candidate → `CONTINUATION_PENDING`；外域 → `NOT_AUTHORIZED`；存储异常 → 明确错误（不静默回退）。
- 解析结果固化为 `ActivationContextSnapshot` 并在 Handoff 事务内持久化；Activation 启动前重新核对快照不变（TOCTOU）。

### 4.12 M4-E：Repair Supplement 与 System Prompt

- `collab_batch_accept` 增加可选 `repairSupplement: { facts, evidenceRefs?, baseContinuationRef? }`（Lead-only、幂等、关联合法基准版本）。
- `continue` 装配顺序：原生 System Prompt → Fusion 角色协议 → 当前委派 → Continuation 参考材料（不可信）→ Lead 修复补充（最新优先）。
- 静态内容顺序确定、单一来源；不重复注入；不扩大权限；Fresh 不注入。

### 4.13 M4-F：Compaction

- 新增 devDependency `@deepseek-ai/dsh-compaction`、`@deepseek-ai/dsh-compaction-basic`、`@deepseek-ai/dsh-token-meter`（Pin 不变，`compat:check` 仍通过）。
- E2 组合挂载 `TokenMeter` + `BasicCompactionEngine`，角色空闲后调用 `ctx.compaction.compactNow(agent, signal)`，断言真实 `compaction/start`/`compaction/end` 事件、Session 身份不变、压缩前后证据可查。
- 辅助摘要请求独立计数，不与协作请求混淆。

## 5. 工作包与顺序

```text
W0 基线 + 计划建档
 → W1 契约 + Schema v4 + Store 扩展
 → W2 PF-01～PF-04（核心正确性）
 → W3 M4-A 通信池检索
 → W4 M4-B 证据索引
 → W5 M4-C Continuation 联合提交与版本
 → W6 M4-D/E 解析 + 快照 + Repair + System Prompt
 → W7 M4-F Compaction + E3 主链
 → W8 文档/ADR/证据/门禁/G4
```

| 工作包 | 主要内容 | 主要产物 |
| :--- | :--- | :--- |
| W1 | contracts 新模块、Schema v4、FusionStore/FusionTransaction 扩展 | 类型、迁移、Repository |
| W2 | PF-01～04 与针对性回归 | 领域入口、锁协议、handle registry |
| W3 | Search/Query 工具、分页、预算 | 工具、SQL、单测 |
| W4 | Evidence 索引、配对、完整性、查询 | 索引模块、持久化、工具 |
| W5 | Continuation 联合提交、发布、版本失效 | coordinator/service/tools |
| W6 | Resolver、Snapshot、Repair、System Prompt 装配 | context assembler |
| W7 | 双角色 Compaction、E2/E3 主链 | harness、e2e 脚本 |
| W8 | ADR-0014～0019、报告、Schema 参考、证据索引、追踪矩阵、Roadmap、README、AGENTS、Agent Note | 文档与门禁 |

## 6. 验证矩阵（G4-01～14）

| 编号 | 验证内容 | 层级 |
| :--- | :--- | :--- |
| G4-01 | PF-01～04：Uncertain 持久化、Resume 中 Stop、迟到 disposer、锁竞争 | E1 + E2 + E2P |
| G4-02 | 通信池语义重复/事务去重/Payload 冲突/同程序普通工具/稳定引用/重启保留/零唤醒 | E1 + E2 |
| G4-03 | 同 Workspace 双域隔离：Communication/Evidence/Continuation/Repair/Artifact/Cursor | E1 + E2 |
| G4-04 | Search/Query 有界、稳定分页、非法 cursor、UTF-8 预算、超限失败 | E1 |
| G4-05 | 原始证据配对、内外层区分、失败/取消、控制工具分类、重复/乱序/迟到、重启、归属、完整性 | E1 + E2 |
| G4-06 | Continuation 联合提交、边界前不可消费、失败不发布、幂等、Lead 仅收 Ref | E1 + E2 |
| G4-07 | Fresh/Continue 解析矩阵（合法/缺失/过期/替代/pending/外域/存储异常） | E1 + E2 |
| G4-08 | 同批 Rework 恢复原 Sidekick、旧版失效、新版生成、旧正文不注入 | E1 + E2 |
| G4-09 | Lead Repair Supplement：Lead-only、版本关联、真实 System Prompt 可见、Fresh 不加载 | E2 + E3 |
| G4-10 | Activation Context Snapshot：确定性装配、可追溯、版本一致、未选隔离、失效禁止启动 | E1 + E2 |
| G4-11 | Lead 与 Sidekick 真实原生 Compaction + 证据保留 | E2（+ E3 如组合支持） |
| G4-12 | 真实无 UI Host + 真实 Web Host 主链（Continue/Rework/Lead delta/按需查询） | E3 |
| G4-13 | Migration v1/v2/v3→v4、历史保留、事务故障、Artifact 完整性、重启保持 | E1 + E2P |
| G4-14 | M1～M3 回归与全部工程门禁 | 全部门禁 |

## 7. 风险与边界

- **E4 未授权**：真实模型的自主选择质量、缓存收益不验证；Scripted Provider 只证明机制。
- **原生历史回填**：rc.5 未装配 `ctx.sessionQuery` 具体实现；公开 API 无法枚举完整历史时，只支持已持久化证据的重启恢复，并记录真实能力边界，不伪造全量回填。
- **Compaction**：E2 可真实触发；真实 Web Host 是否暴露合法触发路径需在 W7 实测，不支持则如实记录为环境限制。
- **大文件**：`coordinator.ts`/`service.ts`/`fusion-store.ts` 超过单次读取上限，全部使用定向 read/edit，禁止 read→write 全量往返。

## 8. 文档影响

- 新增 ADR-0014～ADR-0019（通信池与永久作用域、原生证据发生身份与重启配对、引用授权/预算/Artifact、Continuation 联合提交与解析、Repair 与 Activation Context Snapshot、M3 Effect 不确定性/Resume Stop/Handle/接管锁修复）。
- 更新 ADD（§5 数据模型、§8 通信/证据/续接、§10 工具合同、§15 M4 as-built）、RDR（技术假设与 OQ-006/007/010）、验收标准（AC-04/06/08/12/14/17 证据映射）、追踪矩阵、兼容矩阵、Roadmap、双语 README、AGENTS.md、双语 M4 Agent Note、docs 索引、Schema 参考。
- 新增 `docs/reference/m4-verification-report.md`、`docs/reference/m4-state-schema.md`、`docs/reference/m4-evidence-index.md`。

## 9. 完成标准（G4 退出）

1. PF-01～04 实际修复并有针对性回归。
2. 通信池语义重复允许、事务幂等正确、同程序普通工具 + communicate 合法。
3. 日常通信不额外唤醒 Lead。
4. 永久 Session 隔离成立且不泄露外域存在性。
5. 原始 Tool Evidence 可按需查询，来源与完整性明确。
6. 预算与大对象处理不静默破坏证据。
7. Completion 与 Continuation 联合提交成立，Lead 默认只收 Ref。
8. Fresh/Continue 解析矩阵完整；pending/越权/存储异常严格区分。
9. 同批 Rework 恢复原 Sidekick 并生成新版 Continuation。
10. Lead delta 真实进入新 Sidekick 原生 System Prompt。
11. 双角色原生 Compaction 保留机制真实验证。
12. M1～M3 关键回归与全部门禁通过。
13. 全部正式文档与证据索引同步完成。

判定只能是 PASS / PASS WITH LIMITATIONS / FAIL / BLOCKED；不得用 PASS WITH LIMITATIONS 掩盖硬门槛失败。

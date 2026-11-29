# M4 验证报告：通信池、工具证据与续接组装

| 属性 | 内容 |
| :--- | :--- |
| 里程碑 | M4 |
| 判定 | **PASS WITH LIMITATIONS**（G4）；Commit Readiness 见 §12 |
| 参考 HEAD | `b6b3270b4a9e49c38d172724166ed71442502820`（M3 完成提交）+ M4 工作树变更（未提交） |
| DSH 基线 | 最低 `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5` |
| 项目版本 | `v0.0.0`（未发布） |
| 证据目录 | `evidence/m4/`（原始运行产物，gitignored） |
| 证据索引 | [m4-evidence-index.md](./m4-evidence-index.md) |
| Schema 参考 | [m4-state-schema.md](./m4-state-schema.md) |
| 决策记录 | ADR-0014～ADR-0019 |

## 1. 判定摘要

G4 的硬门槛成立：M3 遗留四项工程问题修复并有针对性回归；会话级 Communication Pool 的写入、检索、引用与预算成立；原始 Tool Evidence 以真实原生事件为准并与内容完整性分离；Continuation 与 Completion 联合提交、仅在原生安全边界后发布；Fresh/Continue 解析矩阵严格区分缺失、过期、被替代、pending、越权与存储异常；Lead Repair Supplement 与 Activation Context Snapshot 真实进入新 Sidekick 的原生系统提示；双角色真实原生 Compaction 后身份与早期证据保持；M1～M3 关键回归与工程门禁通过。

限制项全部属于 M5～M9 范围、E4 未授权或明确的平台/环境限制（见 §10），未用于掩盖硬门槛失败。

## 2. 环境与基线

- 平台：macOS（宿主自身运行在 DSH 沙箱内，嵌套 seatbelt 不可用，PTC 使用 `danger-full-access` 的隔离临时环境；生产默认配置未放宽）。
- Node：`v24.18.0`；pnpm `11.25.0`；本机安装 DSH `0.2.2-rc.5`。
- M4 开始前基线（`evidence/m4/baseline/build-test.log`）：`pnpm build` 通过；`pnpm test` 22 文件 135 passed / 1 skipped；`pnpm compat:check` 通过。
- 工作树状态：基于干净 HEAD 的未提交变更；未 commit / push / tag / 发布。

## 3. M3 遗留工程修复（PF-01～PF-04）

| 编号 | 问题 | 修复 | 回归证据 |
| :--- | :--- | :--- | :--- |
| PF-01 | `invoke()` 之后的一切异常被写成 `failed`，并可能恢复冲突的 Lead Owner | `dispatchNativeEffect` 增加 `EffectPublication` 发布标记：发布前的 reject 才是已知失败，发布后一律 `uncertain`；新增 `activationUncertain` / `reportDeliveryUncertain` 领域入口，在单个事务内把 Effect/Activation/Handoff 置为 `uncertain`、域进入 `uncertain`、`owner = NULL`、`epoch + 1`，**从不恢复旧 Owner**；已持久化 Stop 的域保持 `stopped`（Stop 优先）；数据库无法记录时进入进程内 fail-closed 冻结并拒绝该域全部业务工具 | E1 `tests/unit/m4-pf.spec.ts`「classifies an unpublished rejection as a known failure」「classifies a rejection after publication as uncertain and never as failure」；E1 `m4-pf` 其余 Effect/Handle 用例；E2 `tests/native/stop.spec.ts`（既有 Stop 正负例保持） |
| PF-02 | `agents.resume()` 与 `followup()` 之间无二次授权核验 | `resumeActivation` 重排为「所有可等待操作 → 同步最终核验 → 同一同步块投递」：`restoreApprovalPolicy` 与 abort 检查全部前置，随后调用同步的 `confirmResumeDeliverySync`（重读 Scope/Activation/Owner/Epoch/Stop/Handoff），失败则安全释放已恢复 Agent 并抛 `KnownEffectFailure` | E1 `m4-pf`「keeps a proven no-delivery failure as failed even after publication」；E2 `tests/native/m3-chain.spec.ts` 同批 resume 全链（每次 resume 都必须通过该核验才能投递） |
| PF-03 | `bind()` 只写 entry；已释放 Activation 的迟到 disposer 不会执行，清理失败被静默吞掉 | `register().bind` 在 entry 已释放时立即执行 disposer 且只执行一次；`ActivationHandleRegistry.diagnostics` 暴露清理失败；晚到的旧 Activation 资源不影响同 Session 的新 Activation | E1 `m4-pf`「runs a disposer that arrives only after the activation was released」「a late handle of an old activation never releases the newer activation」「reports a failed late cleanup instead of claiming the resource was released」 |
| PF-04 | 陈旧 takeover 清理可在竞争进程发布新标记后删除新记录；"读 nonce 再 unlink" 不是原子比较删除 | 主锁与 takeover 都用「临时文件 + fsync + 硬链接」原子发布；清理一律「rename 到唯一 quarantine → 复核内容 → 必要时 link 还原」，不再 unlink 未验证归属的文件；归属不可确认时拒绝接管并给出人工清理路径；成为 writer 必须赢得排他 `link` | E1 `m4-pf`「recovers a provably stale main lock」「refuses to take over while another live process owns the lock」「refuses an unreadable lock instead of deleting it」「reaps a takeover marker whose cleaner is unreachable only after verifying its content」「refuses to reap while a competitor holds the takeover marker and keeps that marker」；E2P `pnpm e2e:m3:lock`（见 §9） |

## 4. M4-A～F 完成情况

| 工作包 | 结果 | 主要证据 |
| :--- | :--- | :--- |
| M4-A 通信池检索 | `collab_search_communications` / `collab_query_communications`；稳定 scope-bound 引用；keyset 分页绑定作用域+条件指纹+排序；UTF-8 字节预算；语义重复允许、事务幂等、Payload 冲突拒绝 | E1 `m4-context`（引用/游标/分页/去重/预算）、`m4-chain`（真实写入与查询） |
| M4-B 工具证据 | `tool_evidence` 成为唯一权威；索引外层 `tool/call`/`tool/result` 与内层 `tool/ptc-dispatch*`；发生身份 = Lead + Native Session + Native Call Id + 首个事件序号；Call/Result 各自事件序号；业务状态与内容完整性分离；迟到结果沿用原归属；控制工具不入索引；`collab_search_tool_calls` / `collab_query_tool_calls` | E1 `m4-evidence-occurrence`（27 例）、`m4-chain`（真实 fixture 工具的参数与结果、`collab_*` 不入索引）；E2 `ptc-integration` |
| M4-C Continuation | 提交与 Completion 联合；候选仅在原生安全边界后发布 `valid`；每 Batch 单调版本；`candidate/valid/superseded/expired/revoked`；Lead 报告只含 Ref 与版本；`collab_query_continuation` 按需读取 | E1 `m4-context`（解析矩阵）、`m4-chain`（valid/v1、正文不进入 Lead 报告） |
| M4-D Fresh/Continue | 解析矩阵与 `requested/effective/fallbackReason` 持久化；Activation Context Snapshot 在委派事务内固化并在启动前按内容 hash 复核 | E1 `m4-context`（矩阵与装配）、`m4-chain`（continue 装配、fresh 不加载） |
| M4-E Repair 与系统提示 | `collab_batch_accept` 扩展 `repairFacts/repairEvidenceRefs/repairBaseContinuationRef`；Lead-only、幂等、绑定基准版本；装配顺序为 Continuation → 修复补充（最新在后）；角色协议与静态前缀单一来源 | E2 `m4-chain`「assembles the continuation and the Lead repair supplement for a continue batch」「loads neither the continuation nor the repair supplement for a fresh batch」 |
| M4-F 双角色 Compaction 与真实 Host | 组合真实 `@deepseek-ai/dsh-compaction-basic` + `dsh-token-meter`（Pin 不变、`compat:check` 仍通过）；Lead 与 Sidekick 各取得真实 `compaction/start`/`compaction/end`；Session 身份与早期证据保持；E3 真实 Host 主链见 §8 | E2 `tests/native/m4-compaction.spec.ts`（2 例）；E3 §8 |

## 5. G4 验收矩阵

| 编号 | 验收内容 | 结果 | 证据（层级） |
| :--- | :--- | :--- | :--- |
| G4-01 | PF-01～04：Uncertain 持久化、Resume 中 Stop、迟到 disposer、锁竞争 | PASS | E1 `m4-pf`（11 例）；E2P `e2e:m3:lock`（§9） |
| G4-02 | 通信池语义重复/事务去重/Payload 冲突/同程序普通工具+communicate/稳定引用/重启保留/零唤醒 | PASS | E1 `m4-context`；E2 `m4-chain`（fixture 工具与 communicate 同一 PTC 程序）；E3 §8 |
| G4-03 | 同 Workspace 双域隔离（Communication/Evidence/Continuation/Repair/Cursor） | PASS | E1 `m4-context`（外域 ref/cursor → `NOT_AUTHORIZED`，跨域查询返回空）；E2 `m3-safety` 双域同 rootCallId（既有）；E3 §8 |
| G4-04 | Search/Query 有界、稳定分页、非法 cursor、UTF-8 预算、超限明确失败 | PASS | E1 `m4-context`（分页 `[1,2]→[3,4]→[5]`、篡改/外域/条件不符 cursor、CJK 字节预算超限） |
| G4-05 | 原始证据配对、内外层区分、失败/取消、控制工具分类、重复/乱序/迟到、重启、归属、完整性 | PASS | E1 `m4-evidence-occurrence`（27 例）、`m4-chain`；E2 `ptc-integration` |
| G4-06 | Continuation 联合提交、边界前不可消费、失败不发布、幂等、Lead 仅收 Ref | PASS | E1 `m4-context`（candidate → `CONTINUATION_PENDING`）；E2 `m4-chain`（valid 只在边界后、报告只含 Ref） |
| G4-07 | Fresh/Continue 解析矩阵（合法/缺失/过期/替代/pending/外域/撤销/存储异常） | PASS | E1 `m4-context`（矩阵全分支）；E2 `m4-chain` |
| G4-08 | 同批 Rework 恢复原 Sidekick、旧版失效、新版生成、旧正文不注入 | PASS | E1 `m3-core`（既有 continuation 失效语义）+ `m4-context`；E2 `m3-chain`（rework 恢复原 Session） |
| G4-09 | Lead Repair Supplement：Lead-only、版本关联、真实 System Prompt 可见、Fresh 不加载 | PASS | E2 `m4-chain`（第 2、3 例）；E3 §8 |
| G4-10 | Activation Context Snapshot：确定性装配、可追溯、版本一致、未选隔离、失效禁止启动 | PASS | E1 `m4-context`（装配顺序/hash/预算）；E2 `m4-chain`（continue 请求含材料、fresh 请求不含） |
| G4-11 | Lead 与 Sidekick 真实原生 Compaction + 证据保留 | PASS | E2 `m4-compaction`（2 例，真实 `compaction/start|end`） |
| G4-12 | 真实无 UI Host + 真实 Web Host 主链 | PASS | E3 §8 |
| G4-13 | Migration v1/v2/v3→v4、历史保留、事务故障、Artifact 完整性、重启保持 | PASS | E1 `sqlite.spec`（迁移链）、`m4-artifact-store`（9 例：内容寻址、幂等、篡改、缺失、孤儿、穿越、权限）；E2P §9 |
| G4-14 | M1～M3 回归与全部工程门禁 | PASS | §9 |

## 6. 通信语义重复与事务去重

- **语义重复允许**：两次不同原生调用写入相同内容会产生两条记录（`(lead_session_id, record_id)` 主键，唯一键只有 `operation_key` 与 `seq`）。
- **事务重复去重**：同一 Operation Key（Lead + 源 Session + rootCallId + 内层 callId 的哈希）重复投递返回既有记录与其引用，不新增行。
- **Payload 冲突拒绝**：同 Key 不同内容或标签返回 `CONFLICT`。
- **同程序普通工具 + communicate**：E2 `m4-chain` 第一例在同一个 `run_code` 程序中先调用 `fixture_native_probe` 再 `collab_communicate`，两者都产生真实结果，Lead 不因此被唤醒。
- **稳定引用**：`scopeTag~comm_*`，随机重启后由域标签与记录 id 重新解析，数据库重开后仍有效。

## 7. 原始证据配对与完整性

- 外层 `tool/call` 与内层 `tool/ptc-dispatch-start` 记录 `call_event_seq`；对应结果事件记录 `result_event_seq`；两者不相等，互相不能替代。
- `evidence_id` 由「Lead Session + Native Session + Native Call Id + 首个观察事件序号」派生，因此同一 Call Id 在不同 Session 或不同代际不会碰撞。
- 结果先于调用到达时先建行，迟到调用事件不降级；重复结算只填一次；`pending`/`cancelled` 不算成功；内容被截断或剪枝不改写业务结果状态。
- 控制类 `collab_*` 不进入工作证据索引（E2 断言 `evidence.some(record => record.toolName.startsWith('collab_')) === false`）。
- 无法恢复历史归属的行 `originKnown = false` 且不归属任何任务；M1 遗留 `ptc_tool_calls` 行（`lead_session_id` 为 NULL）永不对任何域可见。

## 8. 真实 Host 主链（E3）

两条 E3 车道均已实跑并通过，使用真实 Web-profile Host 组合（不是 Native Testkit），模型请求全部由 Scripted Provider 响应：

- **无 UI Host 车道**（`pnpm e2e:m4:headless`）：**118/118 检查通过**。覆盖真实 Web-profile Host 组合 + 公共 `ctx.sessionController` 主链（Lead → batch 1 Sidekick 真实工具 + `collab_communicate` + Continuation → Lead 报告只含引用 → batch 2 `continue` 进入**不同的** Native Sidekick Session）、SQLite 断言（Continuation `valid` v1、`activation_contexts.effective_strategy = 'continue'`、`tool_evidence.category = 'work'` 且带真实参数、Communications 12 位作用域标签），以及同 Workspace 下第二个 Lead Session 的隔离（工具拒绝为 `another collaboration domain`、按域读取零行、搜索零记录、投影不含对方任何行或 canary）。
- **真实浏览器 Web Host 车道**（`pnpm e2e:m4`）：**52/52 检查通过**。覆盖插件在真实 Web Host 加载（client-module 控制台行与组合 profile 行）、Fusion 会话通过真实浏览器客户端创建、M4 工具只出现在 Fusion preset（Fusion 请求只暴露 `run_code` 直调 + 五个 program-only binding；同 Host 的 standard preset 会话不暴露它们且无 `run_code`）、委派批次与 Continuation 完成、页面刷新 **0 新模型请求 / 0 新 Session**。

原始产物：`evidence/m4/e2e-headless/`、`evidence/m4/e2e-web/` 与两份 `.log`。

## 9. 工程门禁（本轮实跑）

```bash
pnpm compat:check && pnpm lint && pnpm typecheck && pnpm build && pnpm test \
  && pnpm smoke && pnpm pack:check && pnpm smoke:packed && pnpm docs:check
pnpm e2e:m1 && pnpm e2e:m2 && pnpm e2e:m3 && pnpm e2e:m3:headless && pnpm e2e:m3:lock
pnpm e2e:m4 && pnpm e2e:m4:headless
```

| 门禁 | 结果 |
| :--- | :--- |
| `pnpm compat:check` | PASS（allowlist / peers / dev pin / installed tree 一致） |
| `pnpm lint` | 0 errors（1 条既有风格 warning） |
| `pnpm typecheck` | 四包通过 |
| `pnpm test` | PASS：28 文件 206 passed / 1 skipped |
| `pnpm build` | PASS |
| `pnpm smoke` | PASS |
| `pnpm pack:check` | PASS |
| `pnpm smoke:packed` | PASS |
| `pnpm docs:check` | PASS（12/12） |
| `pnpm e2e:m1` | PASS |
| `pnpm e2e:m2` | PASS（19/19） |
| `pnpm e2e:m3` | PASS（52/52） |
| `pnpm e2e:m3:headless` | PASS（33/33） |
| `pnpm e2e:m3:lock` | PASS（12/12） |
| `pnpm e2e:m4` | PASS（52/52） |
| `pnpm e2e:m4:headless` | PASS（118/118） |

## 10. 已知限制（不阻断 G4）

- **E4 真实 Provider 未授权未运行**：模型自主选择通信/证据的能力、缓存收益与成本未验证；E2/E3 的模型请求全部由 Scripted Provider 响应，只证明机制。
- **内层事件来源**：证据来自 `tool/call`、`tool/result`、`tool/ptc-dispatch-start`、`tool/ptc-dispatch` 四类真实事件；未解析 `run_code` 的字符串输出。
- **原生历史回填**：rc.5 工作区未装配 `ctx.sessionQuery` 具体实现，公开 API 无法枚举完整历史；M4 只保证已持久化证据的重启恢复，不宣称全量回填。
- **Compaction 是组合层能力，不是插件默认装配**：`@deepseek-ai/dsh-compaction`、`dsh-compaction-basic`、`dsh-token-meter` 只作为**开发/测试依赖**固定在 `0.2.2-rc.5`，仅由 E2 testkit 在 `compaction: true` 时挂载并显式调用 `ctx.compaction.compactNow`；插件 bundle 与 `cordis.patch.yml` 不挂载任何 Compaction 插件，生产 Host 由自身 Profile 决定是否启用。M4 的压缩证据只证明「原生压缩机制下身份与证据保留」，不代表插件默认提供、也不代表真实 Web Host 的压缩触发路径已验证（后者未取证）。
- **Artifact 大对象**：内容寻址存储已实现并单测覆盖（原子发布、hash 校验、孤儿回收、路径穿越拒绝），但 M4 的证据查询路径尚未把超大载荷自动外置到 Artifact；超限仍以明确 `EVIDENCE_BUDGET_EXCEEDED` 拒绝。
- **跨进程恢复**：不自动继续活跃 Sidekick/Batch；重启后相关域冻结为 `uncertain` 或终止 Sidekick binding，正式用户恢复交互属 M6。
- **Sandbox**：测试运行在 macOS 嵌套 seatbelt 内，PTC 以 `danger-full-access` 在隔离临时环境执行；`workspace-write` 强制路径仍未在非嵌套环境验证。
- **审批与 UI**：Sidekick 独立审批仍使用原生链路；跨会话审批聚合、正式双角色 UI、模型设置界面属 M6/M7。
- **保留策略**：Continuation 默认无期限（`expiresAt = null`），可配置 TTL；全局数据删除期限与配额留待维护者决策（OQ-010）。
- **平台**：Windows/Linux、SSH/WSL、multi-root 未验证。
- **`dsh headless` 应用限制**：上游 `assertAdoptable` 显式拒绝 preset 会话，Fusion 不能用该内置 headless 应用直接运行。

## 11. M5 前置条件与可复用模块

M5 可直接复用：`FusionCoordinator` 的 Handoff/Activation/Effect 状态机与事务边界；Schema v4 的通信/证据/续接/快照/Artifact 结构；`domain/references.ts` 的作用域授权；`domain/cursor.ts` 的 keyset 游标；`domain/continuation.ts` 的解析矩阵；`application/context-assembly.ts` 的确定性装配；`infrastructure/artifacts` 的内容寻址存储；`evidence/occurrence.ts` 的事件归一化；E2 的 `mountFusionHarness`（含 Compaction 挂载）与 E3 脚本。

M5 需要新增：Global Plan / PlanTask / Batch Criteria 的结构化工作流；正式 Batch Acceptance 与 `repairSupplement` 的联合验收；全局整体验收与最终交付说明；Criteria 证据绑定与复验规则。

## 12. 提交前收尾

- 源码审计：以 `b6b3270` 为基线的完整 diff 已检查；删除项均为 M4 正式合同替换（通信引用改为带作用域引用、Continuation 提交形状升级、证据写入迁到 `tool_evidence`、Activation 段改为装配材料、锁协议替换）并有等价或更严格的替代断言；无新增 `skip`/`todo`（`m4-artifact-store` 的权限断言按平台跳过，与既有 `compat.spec` 条件跳过同类）。
- `git diff --check`：clean。
- 文档：ADR-0014～0019、M4 Schema 参考、M4 验证报告、M4 证据索引、ADD/RDR/验收/追踪/兼容矩阵/Roadmap/README/AGENTS/双语 Agent Note 同步完成。
- 卫生：`/evidence/` 在 `.gitignore` 内；未发现密钥或临时探针文件；无 `Generated with`/`Co-Authored-By` 等署名；未修改上游、未改版本号、未创建 tag 或发布。

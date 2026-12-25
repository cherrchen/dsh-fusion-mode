# M3 验证报告：原生双 Agent 主链与控制权协议

| 属性 | 内容 |
| :--- | :--- |
| 里程碑 | M3 |
| 判定 | **PASS WITH LIMITATIONS**（G3）；**Commit Readiness = READY**（见 §11） |
| 参考 HEAD | `44ad63fec36d036a630ffebfbb750213bdfd2f1e`（M2 完成提交）+ 未提交的 M3 工作树变更 |
| DSH 基线 | 最低 `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5` |
| 项目版本 | `v0.0.0`（未发布） |
| 证据目录 | `evidence/m3/`（原始运行产物，gitignored） |
| 证据索引 | [m3-evidence-index.md](./m3-evidence-index.md) |
| Schema 参考 | [m3-state-schema.md](./m3-state-schema.md) |
| 决策记录 | ADR-0010～ADR-0013 |

## 1. 判定摘要

G3 的全部硬门槛成立：四项前置工程问题修复并有针对性回归；Lead 跨 UserTask 保持原生身份；新 Batch 新建 Sidekick；Escalate/Return/Rework 恢复原 Sidekick；同 Session 多 Activation 模型可靠；Completion 后保留、终态后终止；双角色独立路由与推理强度有真实 Adapter 请求证据；Sidekick 执行期间 Lead 零额外协作请求；PTC Handoff 安全边界与 Effect Dispatch 成立；原生 Testkit（E2）与真实 Web-profile Host 组合（E3，含浏览器 Web Host 与无 UI Host）主链通过；M1/M2 回归与工程门禁通过。

> **证据层级口径**：E1 = 进程内单元测试与真实 SQLite；E2 = Native Testkit（AgentLoop/tools/PTC/审批/subagent 真实，模型为 Scripted Provider）；E2P = 跨进程；E3 = 真实 Web-profile Host 组合（浏览器 Web 与无 UI 两种驱动，模型仍为 Scripted Provider）；E4 = 真实 Provider，未授权、未运行。**E2 不是真实 Host 证据，E3 不是真实模型证据，两者不得互相替代或混写。**

限制项全部属于 M4～M9 范围、E4 未授权或明确的平台/环境限制，未被用来掩盖硬门槛失败（见 §9）。

## 2. 环境与基线

- 平台：macOS（主机自身运行在 DSH 沙箱内，嵌套 seatbelt 不可用，PTC 使用 `danger-full-access` 的隔离临时环境；生产默认配置未放宽）。
- Node：`v24.18.0`；pnpm `11.25.0`；DSH 安装版本 `0.2.2-rc.5`。
- M3 开始前基线（`evidence/m3/baseline/`）：`pnpm build` 通过；`pnpm test` 18 文件 110 passed / 1 skipped；M1 E3 33/33、M2 跨进程 19/19（历史证据）。
- 工作树状态：基于干净 HEAD 的未提交变更；未 commit / push / tag / 发布。

## 3. 四项前置工程修复

| 编号 | 问题 | 修复 | 回归证据 |
| :--- | :--- | :--- | :--- |
| PF-1 | 外层 `tools/result` 只按 `rootCallId` 查找 staged Handoff，跨域同 id 可串线 | staged 键改为 `(LeadSessionId, SourceSessionId, rootCallId)`，并核对 source Agent/root call；普通/非 Fusion Session 结果不触发 | `tests/native/m3-safety.spec.ts`「never crosses two domains that reuse the same native call ids」；`tests/unit/m3-core.spec.ts`「commits an accepted handoff exactly once」 |
| PF-2 | Effect 标 `sent` 后、原生调用前存在异步边界；Stop 可插入；启动中的操作无取消句柄 | `application/effect-executor.ts`：prepare（可等待、可取消）→ finalize（同步校验+写 sent）→ invoke（同一同步块）→ receipt；AbortController 在 prepare 前登记 | `tests/unit/m3-core.spec.ts`「cancels a preparation…」「refuses the invocation…」「runs finalize and invoke in one synchronous block」；`tests/native/stop.spec.ts`（真实 PTC 取消、Stop latch、无重唤醒） |
| PF-3 | Handle 以 Session/Activation 两种身份登记与删除，旧结算可误删新 Handle | `ActivationHandleRegistry` 以 Activation 为键；同 Session 允许多 Activation，释放只针对精确 Activation | `tests/unit/m3-core.spec.ts`「keeps the newest Activation…」「aborts every handle…」；`tests/native/m3-chain.spec.ts` 断言结算后 `handles.size === 0` |
| PF-4 | 无法解析的锁被当作陈旧锁删除；创建中/并发清理/错误归属释放存在竞态 | 临时文件+硬链接原子发布；不可确认即拒绝接管；`.takeover` 单写者清理并复核 nonce；释放校验 pid+nonce | `tests/unit/sqlite.spec.ts`；`pnpm e2e:m3:lock` 12/12（并发首次打开、半写记录、陈旧接管、错误归属释放、SIGKILL 恢复、正常重开） |

## 4. M3-A～F 完成情况

| 工作包 | 结果 | 主要证据 |
| :--- | :--- | :--- |
| M3-A Lead/UserTask | Lead 逻辑身份由持久 Native Session 表达；`user/message`（source user）打开/维持 UserTask，`fusion-handoff`/`fusion-decision` 不创建；`collab_task_complete` 为最小结束入口；简单任务不建 Sidekick/Batch；Lead 休眠时零请求；重载核验拒绝非 Lead/子 Session | E1 `m3-core`「keeps the Lead identity…」；E2 `m3-safety`「simple task」「does not fabricate…」；E2 `m3-chain` 请求序列 |
| M3-B Batch/Sidekick | 新 Batch 新 Native Session；同批多 Activation（含 resume）；Schema v3；Completion 后 retained、终态 ended；终止后不可恢复 | E1 `m3-core`「two Activations…」「new Sidekick Session…」「abandon…」；E2 `m3-chain`（4 Activation / 2 Session） |
| M3-C 路由 | 单一权威在 service 配置；Lead 生效路由持久化为快照；Sidekick 显式>继承；同批 resume 复用快照；非法 provider 明确失败不静默切换 | E1 `mode.spec`（配置校验）；E2 `routing.spec`（3 例真实 Adapter 请求）；E3 捕获（`mock-sidekick` + `high`） |
| M3-D Handoff/Effect | 五类 Handoff 共用两阶段；PTC 边界提交；Effect Dispatch；Handle Registry；无 Handoff 结束不伪造成功 | E2 `handoff.spec`（4 例）、`m3-chain`、`m3-safety`；E1 `m3-core` |
| M3-E 恢复/终态 | Escalate→Return、Complete→Rework 恢复原 Session；accepted/abandoned 终止；Rework 使旧 continuation 失效；Stop 不产生替代任务 | E2 `m3-chain` 全链；E1 `m3-core` |
| M3-F 集成 | Lead/Sidekick 协议更新；选择性材料注入（选定 canary 进入、未选定不进入）；Headless 与真实 Web Host 主链 | E2 `m3-safety`「selected communication material…」；E2 `m3-chain`；E3 `pnpm e2e:m3` |

## 5. G3 验收矩阵

| 编号 | 验收内容 | 结果 | 证据（层级） |
| :--- | :--- | :--- | :--- |
| G3-01 | 四项前置修复 + M2 回归 | PASS | E1/E2/E2P：见 §3 |
| G3-02 | Lead 生命周期 / UserTask / 简单任务 / 重载 | PASS | E1 `m3-core`；E2 `m3-safety`、`m3-chain` |
| G3-03 | Sidekick 生命周期 / 多 Activation / 终态 | PASS | E1 `m3-core`；E2 `m3-chain` |
| G3-04 | Schema 迁移 v1→v2→v3、历史保留、部分唯一、确定性当前 Activation、未知版本拒绝 | PASS | E1 `sqlite.spec`、`m3-core`（当前 Activation） |
| G3-05 | 独立模型路由与 Effort、继承、同批一致性、非法路由 | PASS | E2 `routing.spec`；E3 capture |
| G3-06 | 五类 Handoff 正例与角色/目标/终态/跨域/重复负例 | PASS | E2 `handoff.spec`、`m3-chain`；E1 `m3-core` |
| G3-07 | PTC 终止、串行安全、Guard、双 Owner、过期 Epoch、重复 Boundary | PASS | E2 `handoff.spec`、`stop.spec`；E1 `m3-core` |
| G3-08 | Lead 休眠（零请求）、communicate 不唤醒、刷新不唤醒、上下文隔离 | PASS | E2 请求序列；E3 capture（刷新 13→13 请求、3→3 Session） |
| G3-09 | Rework 恢复原 Sidekick、终态终止、替代批新 Session、无 Handoff 不伪造 | PASS | E2 `m3-chain`、`m3-safety`；E1 `m3-core` |
| G3-10 | 保守恢复与原生身份核验、Stop/Uncertain 不清除、不重放、恢复无请求 | PASS | E1 `m3-core`、`m2-persistence.spec`；E2P `pnpm e2e:m2` 19/19 |
| G3-11 | 真实 Headless 主链（14 步） | PASS | E3 `pnpm e2e:m3:headless` 33/33（真实 Host 组合、无 UI/浏览器、`ctx.sessionController` 驱动）；补充：E2 `m3-chain` 全链、E3 浏览器 52/52 |
| G3-12 | 真实 Web Host 主链（多 Batch + Escalation/Return + Completion/Rework） | PASS | E3 `pnpm e2e:m3`：52 项检查全通过（`evidence/m3/e3-web/`） |
| G3-13 | M1/M2 回归与工程门禁 | PASS | `pnpm test` 22 文件 135 passed / 1 skipped；`pnpm e2e:m1` 全通过；`pnpm e2e:m2` 19/19；其余门禁见 §7 |

## 6. 关键原生证据

- **真实无 UI Host 主链**（`pnpm e2e:m3:headless`，33/33）：以 Web 模板初始化真实 Host profile，安装打包插件，通过公共 `ctx.sessionController` 创建 Fusion 会话并投递两轮用户任务；无浏览器、无 CDP、无 Native Testkit。两个 Batch、两个 Sidekick Session（3 turns / 1 turn）、4 个 Activation（2 fresh + 2 resume）、Handoff 时间线一致、两 Batch/两 UserTask accepted、Effect 全 confirmed。`dsh headless` 应用显式拒绝 preset 会话（`assertAdoptable`），故采用该最小真实 Host 组合；never upstream-modified。

- **Headless 主链**（`m3-chain`）：同一 Lead 会话跨 2 个 UserTask；Batch1 依次经历 delegate→escalate→return_to_batch→complete→rework→complete→accept，产生 3 个 Activation（同一 `fusion-sidekick-*` Session，原生 turn 1/2/3），Batch2 产生全新 Session；请求分类为 `[lead, sidekick, lead, sidekick, lead, sidekick, lead, lead, lead, sidekick, lead, lead]`，Sidekick 全部命中 `mock-sidekick` + `high`，结算后 `handles.size === 0`。
- **同批恢复**：恢复请求的 Native Session 与首次相同，session id 不变、turn 递增、历史 assistant/tool 消息仍在上下文中，Lead 决策以 `fusion-decision` 消息到达，而非伪造 Sidekick 历史。
- **真实 Web Host**：两个 Batch 各自创建 Sidekick Session（第一个 3 turns、第二个 1 turn）；4 个 Activation（2 fresh + 2 resume）全部 delivered；Handoff 时间线 `[delegate, escalate, return_to_batch, complete, rework, complete, delegate, complete]`；两个 Batch accepted、两个 UserTask accepted、两个 Sidekick binding ended；Effect 全部 confirmed；页面刷新 0 新请求、0 新 Session。
- **Lead 休眠**：Sidekick 运行期间 Lead 请求数为零；`collab_communicate`、状态查询与客户端刷新均不唤醒。

## 7. 工程门禁（本轮实跑）

```bash
pnpm compat:check && pnpm lint && pnpm typecheck && pnpm build && pnpm test \
  && pnpm smoke && pnpm pack:check && pnpm smoke:packed && pnpm docs:check
pnpm e2e:m1 && pnpm e2e:m2 && pnpm e2e:m3 && pnpm e2e:m3:headless && pnpm e2e:m3:lock
```

结果：`evidence/m3/gates.log` 与 `evidence/m3/gates-final.log`（均 `GATES_EXIT:0`）；`pnpm test` 22 文件 135 passed / 1 skipped；E2P 19/19；E3 浏览器 52/52；真实无 UI Host 33/33；锁 12/12；M1 回归通过；打包与装配 smoke 通过。

## 8. 既有测试语义演进（G3-13 要求说明）

1. **M1/M2 的 `delegate` 输入**：不再接受任意 `continuation` 正文；改为 `strategy: "fresh" | "continue"`（continue 需合法 `continuationRef`）。原因：M1 临时接口不构成正式产品合同（Prompt §9.3）。保留的不变量：PTC 内交接、两阶段边界、幂等、无重复 Agent。替代断言：`handoff.spec` 断言 fresh 不携带 continuation、continue 需既有 valid continuation；`m3-chain` 覆盖 recovery/rework 语义。
2. **Completion 投递**：M2 在 Sidekick 未交接时由 Host 伪造 completion；M3 改为异常结束记录且不唤醒（Prompt §10.3）。替代断言：`m3-safety`「does not fabricate a completion…」。
3. **SettlementOutcome**：`deliver-completion` 更名为 `deliver-report` 并携带报告文本；跨进程脚本同步更新。语义更强：报告只投递显式 Handoff message（+ 标注的 closing output），不再用 Activation 最终输出覆盖。
4. **模式行配置**：`dsh-fusion-preset-mode` 不再接受路由；路由唯一权威移到 `dsh-fusion-preset-service` 的 `routing`。M1 E3 脚本与 overlay 同步更新，并新增「delegation objective 到达 Sidekick」断言替代旧 continuation-canary 断言。

## 9. 已知限制（不阻断 G3）

- **E4 真实 Provider 未授权未运行**：模型自主判断能力、成本/时延未验证；E3 使用 Scripted Provider，只能证明机制。
- **跨进程恢复**：不自动继续活跃 Sidekick/Batch；重启后相关域冻结为 uncertain 或终止 Sidekick binding，正式用户恢复交互属 M6。同一 Native Session 不能被两个 Host 同时驱动。
- **Session Query 冷恢复路径**：rc.5 工作区未装配 `ctx.sessionQuery` 具体实现，同批恢复改用公开 `ctx.agents.resume` 接缝；若后续装配 query，可替换为 `subagents.sendMessage`。
- **Sandbox**：测试运行在 macOS 嵌套 seatbelt 内，PTC 以 `danger-full-access` 在隔离临时环境执行；workspace-write 强制路径仍未在非嵌套环境验证，未写成生产默认。
- **审批与 UI**：Sidekick 审批仍使用原生链路；跨会话审批聚合、正式双角色 UI、模型设置界面属 M6/M7。
- **Compaction/Continuation 完整机制**：M3 只建立合法引用合同与最小 continue 接线；版本失效、回退、Lead delta 注入属 M4。
- **平台**：Windows/Linux、SSH/WSL、multi-root 未验证。
- **`dsh headless` 应用限制**：上游 `assertAdoptable` 显式拒绝 preset 会话，故 Fusion 不能用该内置 headless 应用直接运行；M3 的无 UI 证据来自真实 Web-profile Host 组合 + 公共 `ctx.sessionController`，不修改上游、也不以 Native Testkit 替代真实 Host。

## 10. M4 前置条件与可复用模块

M4 可直接复用：`FusionCoordinator` 的 Handoff/Activation/Effect 状态机与事务边界；Schema v3 的多 Activation 模型；`FusionStore` 的 scoped 读写；`ActivationHandleRegistry` 与 `dispatchNativeEffect`；Communication Pool 写入与选择引用校验；E2 的 `mountFusionHarness` 与 `tests/native/m3-chain.spec.ts` 脚本模式；E3 的 `m3-web.mjs` + `drive-m3.mjs` + scripted fixture 动态步骤。

M4 需要新增：Continuation 版本失效/回退/解析、Lead Repair Supplement 注入、Tool Evidence 查询与预算、双角色 Compaction 后证据保留验收。

## 11. 提交前收尾与 Commit Readiness（2026-11-28）

### 11.1 文档同步（本次完成）

- **ADD**：新增 §15 as-built（身份/Handoff/Effect/Schema/验证层级/差异清单/M4 前置），并在 §4/§6.1/§7.2/§10.1/§12.2.1/§14 加 M3 指针。
- **RDR**：版本基线、§4.3、OQ-001/002/003/016/030 状态与 ASM-001/002/004/005/007/008/012/013 证据更新；产品决策未改。
- **验收标准**：新增 M3 证据映射（AC-01/03/05/08/13、S-01/04/06），不改变最终判定。
- **追踪矩阵**：M3 进度说明、REQ-004/005/010/011 状态、DEC-019/031/035/044/051 演进、OQ 状态，并新增 §4 M3 落地对照。
- **兼容矩阵**：rc.5 结果与计数、M2 19/19、M3 原生接缝表、headless 上游限制与未验证项。
- **README（中英）**：状态、命令、文档链接、限制同步；**AGENTS**：M3 证据与 10 条不变量。
- **Agent Note**：新增双语 `m3-native-dual-agent-contracts`，记录 headless/AbortSignal/sessionQuery/大文件等易复发问题。

### 11.2 源码完整性专项审计

触发背景：开发期 `coordinator.ts`、`service.ts`、`fusion-store.ts`、`database.ts` 曾因工具读取上限（约 50KB）发生重建/追加。

| 检查 | 方法 | 结果 |
| :--- | :--- | :--- |
| 方法完整性 | 以 `44ad63f` 为参照比较 4 个文件的方法集合 | 缺失项均为 M3 有意替换：`beginActivationStart`→`prepareActivationStart`+`markStartSentSync`、`completionDelivered`→`reportDelivered`、`prepareCompleteTx`→`prepareReportHandoffTx` 等；无调用点残留（typecheck 通过） |
| 事件监听 | 比较 `ctx.on(...)` 集合 | 无缺失；M3 新增 `subagent/start`、`subagent/end` |
| 错误处理 | 比较 `FusionModeError` 错误码集合 | 无缺失；`STOPPED` 仍由 `domain/execution.ts` 守卫产生 |
| 测试降级 | 复核 tests diff 的删除断言与 skip/todo | 删除的 28 条 expect 均为已文档化的合同演进（M1 continuation/delegate、Host 伪造 completion、v2→v3、mode 路由迁移）；新增 50 条覆盖替代语义；无新增 skip/todo |
| 遗留物 | 工作树扫描 | 发现并删除未跟踪探针 `packages/host/src/scratch-limit.ts`（仅 probe 常量，无引用、未进入实现） |

结论：未发现非预期功能丢失、原生事件遗漏、安全约束弱化、错误处理删除或旧测试降级；行为等价性另由全量测试与真实 Host/跨进程回归复核。

### 11.3 最终检查

- `pnpm docs:check`：PASS（0 errors, 0 warnings）。
- `git diff --check`：clean。
- `pnpm lint`：0 errors（warning 为仓库既有风格项）；`pnpm typecheck`：四包通过；`pnpm test`：22 文件 135 passed / 1 skipped。
- 证据：E3 浏览器 52/52；真实无 UI Host 33/33；跨进程锁 12/12；M2 19/19；M1 回归通过。
- 卫生：`/evidence/` 在 `.gitignore` 内（运行产物不入库）；未发现密钥/token；无 `Generated with`/`Co-Authored-By` 等署名；未修改上游、未改版本号、未创建 tag 或发布 npm。

### 11.4 判定

**Commit Readiness = READY（evidence level: E1/E2/E2P/E3；E4 真实 Provider 未获授权、未运行，E3 中的模型请求全部由 Scripted Provider 响应）**。工作树只包含 M3 计划内变更与新增测试/脚本/文档；人工复核后可按 conventional commits 提交，建议提交信息：`feat: complete M3 native dual-agent core and handoff protocol`。提交正文需保留 G3 限制声明与证据路径，且不得包含 AI 署名。

<div align="center">

# Agent Note：M6 用户控制、独立审批与 Runtime 兜底的工程要点

中文 | [English](./m6-user-control-approval-fallback.en.md)

</div>

M6 引入了一套与 M1～M5 不同性质的机制：**用户控制路径**、**审批决议路径**与**收敛/恢复状态**。这份笔记记录后续 Agent 最容易踩的坑。完整合同见 [M6 状态参考](../../docs/reference/m6-state-schema.md)、[M6 验证报告](../../docs/reference/m6-verification-report.md) 与 [ADR-0026](../../docs/decisions/ADR-0026-user-control-seam-and-approval-holding.md)～[ADR-0029](../../docs/decisions/ADR-0029-criterion-reverification-and-event-scoping.md)。

## 1. 用户控制只走原生、经认证的路径

- 控制由 Host 注册的 `/fusion` 命令承载（`ctx.commands.register`），客户端通过既有 `remote.commands.execute` 提交；命令以 `command/run {source:{kind:'user'}}` 审计，**不产生模型请求**。
- 信任来自 Host 解析出的 `Agent`（`controlTarget` 只接受 `preset=fusion`、无 parent、且是本域 Lead 绑定），客户端传入的 `sessionId` 只是定位。
- 不要为控制新增 Remote endpoint / forwarded 事件 / HTTP 路由；out-of-tree 客户端没有这些接缝（ADR-0006/0026）。
- 模型工具永远不得伪造用户 Stop、批准或恢复；`collab_*` 里也没有这些入口。

## 2. Stop / Pause / Steering 共用一个代际撤回事务

- `withdrawGenerationTx` 是唯一入口：拒绝未提交 Handoff、取消 prepared/starting Activation、started→`uncertain`、intended Effect→failed、sent Effect→uncertain；Stop 额外结束 UserTask/Batch/Sidekick 身份并撤销 Continuation，Pause/Steering 只把开放 Batch 置 `interrupted`、Sidekick 绑定置 `retained`。
- `stopRequested` 是永久 Latch；`pauseRequested` 可逆且只能由可信 `/fusion resume` 复位。Stop 后 Pause/Resume/Recovery 一律拒绝。
- Steering 属于同一 UserTask：不新建 UserTask、不新建 Sidekick、不改 Batch ID；`interrupting` 期间 Lead 可执行业务工具但**不能发起新 Handoff**。

## 3. 收敛维度不要混进相位

- `CollaborationRecord.convergence` ∈ `idle|cancel-requested|settled|uncertain`。相位（`stopped`/`paused`/`interrupting`）表达“控制动作已生效”，收敛表达“原生取消是否被观察到结束”。
- 只有真实的 Activation 结束事件才会让 Service 计数到 0 并调用 `markConverged`；一个从未拿到句柄的 Activation 可能长期停在 `cancel-requested`，这是诚实状态，不要用固定 sleep 或“看起来结束了”把它改成 `settled`。
- 无法持久化 uncertainty 时沿用 M4 的进程内冻结集合（fail closed）。

## 4. 审批：记录不是授权

- `approvals` 行保存 native request 身份、Activation、Epoch、Operation Fingerprint、决议 Command ID；状态机 `pending→resolving→allowed|denied`（另有 cancelled/expired/uncertain）。
- 决议分两阶段：`beginApprovalDecision` 在短事务里做 CAS 并把记录置 `resolving`；原生 settle 在事务外；`finishApprovalDecision` 依据原生结果写 `allowed`/`denied`。**不要**把点击当成功，也不要用数据库 `allowed` 直接放行工具。
- `approvalBridge: 'hold'` 会用 `prepend` 抢占原生 `approval/request` waterfall；不要另注册第二个客户端 `approval/request` 监听器（waterfall 首个非 `next()` 应答者胜出，重复注册会竞争）。
- 重启后 pending/resolving 不再可结算，必须走恢复路径标记 uncertain/cancelled，旧 `allowed` 不得重放。

## 5. 复验与事件作用域（PF-07 / PF-08）

- 通过结论必须**逐 Criterion** 自证复验：该条件在此前的失败结论中被判 fail/unverified 时，需要它自己的、调用发生在失败之后的证据。`updatedAt` 不是新鲜度；结果先到且没有调用事件的证据不得用于复验；同 UserTask 其他 Batch 的证据不能单独完成本批复验。
- Fusion 的证据索引与检测流只消费**可信 Fusion 作用域**的 Session 事件；普通 Session 的 PTC 事件必须被丢弃（`service.recordToolEvidenceEvent` 先做作用域判断再 ingest）。

## 6. Runtime 兜底是确定性的观察者，不是第三个 Agent

- 只消费可信作用域的真实事件：工具结果 / Activation 结束 / Handoff 历史；不读模型自述，不周期探测。
- 分类优先：用户控制（Stop/Pause/Steering）与审批等待**永不**当作失败；网络/限流/预算/Compaction 与“无解释异常结束”分流，只有后者触发 Forced Handoff。
- 等价失败指纹必须保守：工具名 + 规范化参数 + 稳定错误签名 + Batch + Activation；连续相同才计数，每 scope 每指纹只提醒一次，状态有界（`ScopedFailureDetector`）。
- 提醒只在**下一次正常请求**求值时注入一次（scoped `systemPrompt` provider 读取即清空），绝不创建新请求；E2 断言总请求数不变。
- Forced Handoff 文本只含客观触发事实与证据检索入口；不转发 Sidekick 结束文本、不产生 Completion/Continuation/Acceptance、不唤醒源 Sidekick。
- 防震荡：escalate→return 同一阻塞 cycle 先 nudge、再显式 Pause；禁止为触发检测而新建 Agent。
- 阈值是配置（默认保守），真实模型校准属 M9/OQ-025。

## 7. 恢复是冻结 + 询问，绝不重放

- 启动恢复只核验持久化事实与原生状态：uncertain 域保持 `uncertain`（`convergence` 也如实置位），成功观测到的取消才置 `settled`。
- 每个 uncertain 域在恢复后自动开 `recovery_cases`（`awaiting-user`），`/fusion status` 显示 `recoveryPending`；用户以 `/fusion recover <caseId>` 精确 StateVersion 确认。
- 不重放旧 Effect/Activation/Approval/Handoff，不把未知改写为 confirmed，Stop Latch 优先。
- 原生 Session 历史不自动回放；Case 摘要显式标注该限制（rc.5 的 `ctx.sessionQuery` 未接线）。

## 8. 当前边界（不要过度宣称）

- G6 已按 M6 final closeout 判定为 **PASS WITH LIMITATIONS**；这不是无条件 PASS。正式审批/恢复 UI 属 M7，Windows/Linux/SSH/WSL Sandbox 覆盖属 M8，真实模型阈值校准属 M9/OQ-025。
- 审批策略恢复必须同时满足“本 delegation 新建 Sidekick”和“该 Session 最新 `approval/policy` 事件证明 `never` 来源为 `delegation`”；用户后来的限制、缺失来源或非 never 状态都不能被提升。
- 普通非 Fusion Session 的原生审批仍走原生 answerer；Fusion 的 `hold` 只在 `bindingOf(session)` 命中时接管，不命中必须 `next()`。
- Host 重启后的旧 pending/resolving Approval 在启动恢复中持久化为 `uncertain`；旧 `/fusion approve|deny` 必须得到明确拒绝，不得依赖浏览器超时证明安全。
- Runtime 检测只用 scripted provider 证明机制与分类边界；真实模型误报率与阈值未校准（M9/OQ-025）。

## M6-R：低内存构建（2026-11-29）

- 8GB 机器上原 host 声明 bundling（rolldown-plugin-dts）稳定 SIGABRT（exit 134，max RSS≈1.93GB 即 abort），4/6/8GB 堆与单入口 probe 均不能解决；这是 V8 heap limit 主动 abort，不是操作系统 OOM Killer。
- 正式方案：`dts:false` 的 JS bundling + `scripts/assemble-declarations.mjs` 装配各 Workspace 的 `tsc` 声明；用 TypeScript AST 逐文件精确替换私有 specifier/源码扩展名，七个公开入口生成轻量 re-export 声明。禁止再引入全量声明 bundler 或手写声明。
- 构建串行化：根 `pnpm -r --workspace-concurrency=1 run build`，bundle 内 clean → js-host → js-client → declarations 四阶段独立子进程；`DSH_FUSION_BUILD_HEAP_MB` 默认 1536。
- 发布合同不放松：`pack:check` 校验声明闭包/外部依赖/无私有引用，新增 `types:packed` 在仓库外安装真实 Tarball + 固定 peers，并用 `skipLibCheck:false` 严格编译七个入口的 Consumer。
- 关键数字：冷构建 4.29s、峰值 391MB、66 个 `.d.ts`、Tarball 231KB；改码重建后新声明出现、回滚后旧标记为 0。
- 注意：别在低内存机器上同时跑 Chrome E2E 与全量 tsc/build，串行是设计前提。


## M6-S 最终安全补强（2026-11-29）

- 非嵌套 macOS 上已取得原生 `workspace-write` 强制证据：合法工作区写成功，越界写在显式一次授权前后均被拒绝，一次授权只执行一次。
- 审批策略恢复必须同时满足“本 delegation 新建 Sidekick”和“原生 Session 事件证明 never 来源为 delegation”；否则保守不提升并显式 unavailable。
- Host 重启后无法重新持有的旧 pending Approval 在启动恢复中收敛为 `uncertain`；不再是可操作 pending，不能决议或重放。
- `/fusion resume` 现在通过 durable trusted `interrupt` Handoff/Effect 唤醒 Lead；同 Batch/Sidekick 以新 resume Activation 继续，不重放旧操作或旧审批。Pause 场景 M6-S 为 41/41。


## M6-Final 收尾事实（2026-11-29）

- 正式 DSH 兼容 allowlist 现在只有精确版本 `0.2.2-rc.5`；rc.1～rc.4 是退休历史目标，不是运行时支持范围。
- M6-Final 的非 Fusion 原生审批对照证明普通 Session 不产生 Fusion approval/intervention/evidence/control 记录。
- 重启后回到原 Lead Session 再执行旧 `/fusion approve` 会得到明确拒绝；如果浏览器停在新会话首页，那不是 Host 已结算失败，而是命令没有进入原协作域。

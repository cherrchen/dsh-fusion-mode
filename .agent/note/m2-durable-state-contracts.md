<div align="center">

# M2 持久化状态核心的必守事实（Agent 知识）

中文 | [English](./m2-durable-state-contracts.en.md)

</div>

## 背景

M2（2026-11-28）把 M1 的进程内协作域替换为以 Lead Session 为作用域、由私有 SQLite 权威管理的持久化状态核心。以下事实与不变量用于后续里程碑，避免重新踩坑；完整证据见 [M2 验证报告](../../docs/reference/m2-verification-report.md) 与 [状态参考](../../docs/reference/m2-state-schema.md)。

## 必须保持的事实与不变量

1. **SQLite 是业务状态唯一权威，生产无内存降级。** 打开/迁移/事务失败一律 fail closed：Fusion 业务操作拒绝，非 Fusion 模式继续；不要为了“让测试过”恢复内存 fallback。
2. **作用域是 Lead Session。** 每张业务表以 `lead_session_id` 为复合主键首列；Repository 只提供 scoped read/transaction。唯一的全局读取（`listCollaborations`、`findRoleBindingBySession`、`findActivationBySession`）只服务于启动恢复与受信的 `agent/created`，绝不可暴露为模型/客户端查询。
3. **Actor 只来自 Host。** 角色来自挂载 preset 行，Sidekick 的域/角色来自持久 RoleBinding，Lead 域在 Fusion preset 根 Session 的 `agent/created` 初始化；模型参数中的 role/scope/epoch/owner 不参与授权。未绑定或身份不符的 Sidekick 必须拒绝。
4. **事务短且同步，原生副作用在事务外。** 事务内只写业务状态与 Journal；Effect 采用写前日志（intended → sent → confirmed/failed/uncertain）。`sent` 但无回执只能冻结 uncertain，**禁止重放**。
5. **Handoff 两阶段。** 工具回调只写 prepared 并置 owner=NULL；只有外层 root `tools/result` 成功才原子提交 Owner/Epoch/Effect；外层失败拒绝 Intent，不启动目标、不解除 Guard。
6. **版本字段不混用。** `stateVersion`（聚合 CAS）≠ `planRevision` ≠ `batchRevision/revision` ≠ `epoch`（执行代际）≠ `seq`（域内序号）。Owner/Stop/Handoff 变更必须同事务递增 epoch 或 seq。
7. **幂等键来自真实调用。** Operation Key = 哈希（kind + lead + sourceSession + rootCallId + PTC subCallId）。同 Key 同 payload 返回既有结果，异 payload 冲突；不要用全局 rootCallId 或随机 id。
8. **Stop 优先。** Stop 走独立短事务（不排在被阻塞命令后），永久 Latch；数据库不可写时仍执行原生取消，但返回 `persisted=false`。模型工具不能清除 Stop/Uncertain。
9. **恢复保守。** 干净 `lead-active` 保留视图、不唤醒模型；sidekick-active 或未知 Effect 冻结 uncertain；旧 Sidekick binding 结束、需要存活 Sidekick 的 Batch 取消；未投递 completion 取消并记录，不自动唤醒 Lead。
10. **进程内对象不是业务状态。** Agent、AbortController、Promise、审批 callback、activation handle、工具 Guard 只在进程内；重启后不得据数据库状态字符串伪造运行中的 Agent。

## 常用验证入口

```sh
pnpm exec vitest run tests/unit     # E1：迁移/事务/隔离/幂等/恢复
pnpm exec vitest run tests/native   # E2：真实 testkit 的 handoff/stop/审批/fail-closed
pnpm e2e:m2                         # 跨进程正例 + Uncertain/Stop 负例（真实独立进程）
pnpm e2e:m1                         # 真实 Web Host + 浏览器回归
pnpm verify:all && pnpm docs:check
```

## 容易踩的坑

- **Node 原生 TS 只支持 strip-only**：`scripts/m2/phase.ts` 由 `node --experimental-transform-types` 启动；直接在 strip-only 模式运行含参数属性的源文件会报 `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`。
- **跨进程 driver 依赖 contracts 的构建产物**：`scripts/m2/cross-process.mjs` 会先构建 `packages/contracts`，否则 bare import 解析到旧 `dist`。
- **不要重复调用 `coordinator.recover()`**：第二次会把第一次已冻结的状态当作“本来如此”，掩盖 unknown effect 计数；验证进程只报告第一次恢复结果。
- **M1 旧证据没有可信归属**：`ptc_tool_calls.lead_session_id` 为 NULL，任何域查询都看不到它；不得用 Workspace/时间/Batch 猜归属。
- **数据库路径默认按 profile 分域**：同一 profile 的第二个 Host 进程会被 pid 锁拒绝，不同 profile 使用不同子目录。

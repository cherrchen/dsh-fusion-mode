<div align="center">

# M3 原生双 Agent 主链的必守事实（Agent 知识）

中文 | [English](./m3-native-dual-agent-contracts.en.md)

</div>

## 背景

M3（2026-11-28）在 M2 的持久状态下实现原生双 Agent 主链：Lead 生命周期、Batch/Sidekick、多 Activation、五类正式 Handoff、独立路由与统一 Effect Dispatch。以下事实供 M4 及后续里程碑复用，避免重新踩坑；完整证据见 [M3 验证报告](../../docs/reference/m3-verification-report.md)、[M3 状态参考](../../docs/reference/m3-state-schema.md) 与 ADR-0010～0013。

## 必须保持的事实与不变量

1. **一个 Lead 就是一个持久根 Native Session。** `agent/created`（preset=`fusion`、无 parent）幂等认领；重载只核验，不创建第二 Lead；子 Session 或错误 preset 明确拒绝。
2. **UserTask 只由真实用户消息打开/维持。** `user/message`（source.kind=user）建任务，`fusion-handoff`/`fusion-decision` 不建；`collab_task_complete`（Lead-only）是最小结束入口；简单任务不建 Batch/Sidekick。
3. **Batch 与 Sidekick Native Session 一对一。** 新委派恒新 Session；同批升级/返工/修订恢复原 Session；accepted/abandoned/cancelled 后 Binding `ended` 且不可恢复。
4. **Native Session ≠ Activation。** 同一 Session 可有多个 Activation，但 Schema v3 的部分唯一索引只允许一个 `prepared/starting/started`；当前 Activation 按状态优先级+时间/id 确定性读取，禁止任意历史行。
5. **五类 Handoff 共用两阶段状态机。** Lead：`delegate`/`return_to_batch`/`rework`；Sidekick：`escalate`/`complete`。模型工具只暴露本角色 kind；`interrupt`/`forced` 是受信控制路径。
6. **同批 resume 必须使用原生 Agent resume。** `ctx.agents.resume({ resumeSessionId })` 恢复原 Session，preset 重新挂载后再以 `followup` 投递 `fusion-decision`；不要复制历史、不要伪造 Sidekick 消息。
7. **Effect Dispatch 只有一个合同。** prepare（可等待/可取消）→ finalize（同步校验 + intended→sent）→ invoke（同一同步块）→ 回执按域队列与代际核验；finalize 与 invoke 之间禁止 `await`。
8. **Stop 绝对优先。** 同步 Latch，取消在途原生调用/审批/PTC 程序并冻结业务工具；迟到结算只补审计，不恢复执行资格、不投递、不创建替代 Sidekick。
9. **路由单一权威。** 只来自 `dsh-fusion-preset-service` 的 `routing.{lead,sidekick}`；mode/collab-tools 行不携带路由；同批复用快照；非法 route 显式失败，不静默切换。
10. **无合法 Handoff 的结束不得伪造成功。** 记录 `activation.ended-without-handoff`、Batch 转 `awaiting-decision`、Binding retained，不投递、不唤醒；自动兜底属 M6。
11. **Schema v3 与锁是可靠性的底座。** 迁移单调、失败回滚、未知版本拒绝；锁采用原子发布、不可确认即拒绝接管、单写者陈旧接管与 pid+nonce 释放校验。
12. **恢复保守。** `sent` 无回执只能 uncertain，永不重放；重启不自动继续活跃 Sidekick；SQLite 是业务状态唯一权威，无内存 fallback；Native Session 日志是消息/事件权威。

## 常用验证入口

```sh
pnpm test                    # E1 单元与构建产物断言
pnpm e2e:m1                  # 真实 Web Host + 浏览器 M1/M2/M3 回归
pnpm e2e:m2                  # 跨进程恢复 19/19
pnpm e2e:m3                  # 浏览器真实 Host 双批主链 52/52
pnpm e2e:m3:headless         # 无 UI 真实 Host（sessionController 驱动）33/33
pnpm e2e:m3:lock             # 单写者锁 12/12
pnpm docs:check && git diff --check
```

## 容易踩的坑

- **`dsh headless` 不能承载 preset 会话。** 上游 `assertAdoptable` 显式拒绝 `agentPreset` 会话；无 UI 证据必须用真实 Host 组合（Web profile + `ctx.sessionController`）驱动，不能改上游，也不能拿 Native Testkit 冒充真实 Host。
- **`ctx.sessionController.prompt` 需要 AbortSignal。** 第二个参数必须传入 `AbortSignal`，否则内部 `throwIfAborted` 崩溃。
- **rc.5 工作区没有 `ctx.sessionQuery` 具体实现。** 同批冷恢复用 `ctx.agents.resume`；`subagents.sendMessage` 的冷路径不可用，不要据此设计。
- **嵌套 seatbelt 使 PTC 只能用 `danger-full-access`**（隔离临时环境）；`workspace-write` 强制路径需非嵌套环境复验。
- **presetless Testkit 的角色来自持久 RoleBinding**；不要用模型参数推断角色。预设挂载时以 preset 行为准。
- **Sidekick 名称必须唯一**（`sidekick-<activation 后缀>`），否则原生 subagent 命名冲突。
- **锁不可确认时拒绝接管**；崩溃后可能需人工清理锁文件，这是保守策略的代价。
- **大文件工具读取有上限。** 对超过约 50KB 的源文件不要 read→write 全量往返；使用定向 edit/追加并检查 `wc -lc`。
- **M1～M3 从未装配原生 Compaction。** ADD §12.2 的「双角色压缩已有正例」在仓库中没有证据：M1～M3 的组合从未挂载 compaction 插件，也没有 `compaction/*` 事件的实测记录；原生 Compaction 到 M4 才真正接线并在 E2/E3 组合中验证。不得把 M4 的压缩证据回溯为 M1～M3 的结论，也不得据此声称双角色压缩在 M3 已通过。

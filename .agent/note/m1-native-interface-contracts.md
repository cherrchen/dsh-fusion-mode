<div align="center">

# M1 原生接口合同要点（Agent 知识）

中文 | [English](./m1-native-interface-contracts.en.md)

</div>

## 背景

M1（2026-11-28）在 DSH `0.2.2-rc.5` 上实测了 Fusion Mode、PTC、审批、Stop、Handoff、客户端与 SQLite 相关原生接口。以下事实与不变量用于后续里程碑，避免重新踩坑；完整证据见 [M1 验证报告](../../docs/reference/m1-verification-report.md)。

## 必须保持的事实与不变量

1. **Mode = 原生 agent preset**：通过 `ctx.agentPresets.register()` 注册；Session 头记录 `agentPreset`；客户端 roster 数据驱动。不要再引入“模式开关”或自建 mode 概念。
2. **client anchor 不可移动**：`dsh-fusion-preset-client` 行必须挂在裸包名上，否则 `lib/client.js` 不会进入浏览器；subpath 行永远不会成为 client row。
3. **PTC 只直调 `run_code`**：协作工具是生成 SDK 的程序内绑定；按名直接调用会 `UNKNOWN_TOOL`。不要为测试方便退回独立 Function Calling。
4. **`concludeTurn()` 不是“中止程序”**：PTC 会转发嵌套成功结果的终止标记，但程序可捕获错误继续跑。因此 handoff 必须两阶段（工具成功 + 外层 root `tools/result` 提交）+ 单调 `agent.ctx.tools.guard`。
5. **委派子会话默认审批 `never`**：上游 `dsh-subagent` 固定写 `approvalPolicy:'never'`（source `delegation`）。合法恢复方式是在 `agent/created`（串行、首个 prompt 之前）调用公开 `setApprovalPolicy(session,'ask')`；禁止自动批准或转交 Lead。
6. **Stop 语义**：`agent.cancel({kind:'user'})` + `subagents.interrupt(child,{kind:'user'})` 会传播到 PTC 程序与内部调用；host 需 Stop latch（永久，直到新域），并在 Stop 后抑制完成投递。子 Agent 用 `delivery:'caller'`，由 host 决定是否唤醒 Lead，避免 Stop 后被原生通知唤醒。
7. **证据来源是事件**：内层调用用 `tool/ptc-dispatch-start`/`tool/ptc-dispatch` 配对（`subCallId` 只做相等比较），`rootCallId` 关联外层。绝不能用 `run_code` 返回值冒充内部证据。
8. **SQLite**：目标 Node 自带 `node:sqlite`；私有库自行建目录（0700/0600）、WAL、`BEGIN IMMEDIATE`、`schema_migrations` 单调并在更高版本时 fail-closed。
9. **客户端限制**：out-of-tree 客户端不能新增 Remote endpoint / forwarded 事件；自绘审批/Stop 面板必须复用原生 `session.cancel`、`subagents.interruptByUser` 与原生 approval 链路（ADR-0006）。
10. **环境限制**：宿主会话自身在 macOS seatbelt 内时，嵌套 `sandbox-exec` 不可用；此时 PTC 只能以 `danger-full-access` 验证，沙箱强制路径必须在非嵌套环境重跑，且不得在证据中混淆。

## 验证入口

```sh
pnpm test        # E1 + E2（真实 testkit）
pnpm e2e:m1      # E3：真实 Web Host + headless Chrome
pnpm verify:all  # 全门禁（不含 docs:check）
pnpm docs:check
```

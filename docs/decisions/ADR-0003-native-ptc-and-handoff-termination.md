# ADR-0003：复用原生 PTC 作为 Fusion 的唯一工具调用呈现，并定义 Handoff 终止合同

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M1 基线） |
| Date | 2026-11-28 |
| Deciders | 项目维护者 + M1 原生接口实测 |
| Scope | PTC 复用边界、工具可见性、Handoff 终止语义、取消传播 |
| 需求基线 | [REQ-020](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §7.2、§10.1、§12.2](../architecture/dsh-fusion-preset.md) |

## Context

产品要求 Lead 与 Sidekick 都使用 DSH PTC Mode 的 Programmatic Tool Calling，并且 `collab_*` 工具原则上通过原生 PTC SDK 暴露；不得自建 Code Mode / JS 执行器 / 工具 RPC / 第二套 Sandbox，也不得把 Fusion 退化成“PTC 的子模式”。

M1 在 pin 上确认的机制：

- `@deepseek-ai/dsh-tool-executor-ptc` 是工具执行器：注册后模型只看到一个 `run_code` 传输工具，其余工具以生成 TypeScript SDK 的形式进入 system prompt（`tools:sdk` 段），直接按名调用会 `UNKNOWN_TOOL`。
- 内部调用完整经过原生 pipeline：`tools/pre-execute` → approval（`ask` 时）→ guards → `tools/execute` → `tools/post-execute`，与原生 Function Calling 同源。
- 内部调用与结果以 `tool/ptc-dispatch-start` / `tool/ptc-dispatch` 会话事件成对持久化，带 `rootCallId` / `parentCallId` / `subCallId`。
- `concludeTurn()` 只把“成功结果”标记为终止；PTC 复合调用会转发嵌套成功结果的终止标记，但**不会中止程序本身**；程序捕获错误后可继续执行。

## Decision

1. Fusion preset 内挂 `@deepseek-ai/dsh-tool-executor-ptc`，ctx 服务仍由根层 `ptc-runtime-node` 提供；不复制其实现、不改上游。
2. `collab_communicate` / `collab_handoff` 通过 `ctx.tools.register` 注册在 preset 作用域内，因此只出现在 Fusion 的 SDK 中，其它模式零感知。
3. Handoff 采用**两阶段 + 单调守卫**：
   1. 工具先校验角色/状态，记录 handoff intent，预留 Sidekick Session id，注册 `agent.ctx.tools.guard`（仅 deny，不可被前置策略反转），然后 `exec.concludeTurn()` 并立即返回；
   2. 目标 Agent 只在**外层 root call 的权威 `tools/result`**（`exec.parent === undefined` 且 `rootCallId` 命中暂存）成功到达后才启动；若外层程序失败，host 取消源 turn，保证不再产生额外模型请求；
   3. 源程序在 handoff 之后继续发起的任何内部调用都被 guard 拒绝（E2 已实测）。
4. Stop 复用原生取消：`agent.cancel({kind:'user'})` 与 `subagents.interrupt(childSessionId,{kind:'user'})` 会经 PTC executor 的 `exec.signal` 传播到在途内部调用；host 另设 Stop latch，之后所有 Fusion 工具调用直接拒绝。
5. 不新增第二套代码执行器、RPC、Sandbox 或审批通道。

## Alternatives Considered

- 只用原生 Function Calling 呈现协作工具：违反产品授权，被否决。
- 自建 handoff 终止（直接 abort agent / await whenIdle）：会死锁或绕过原生 turn 边界，被否决。
- 依赖模型在 handoff 后主动结束程序：提示词约定不足以满足“不能绕过执行资格”，被否决（仅作为补充）。

## Consequences

- 模型丢掉的内部错误细节只有 `message`（原生限制），M4 证据索引以会话事件为准。
- `run_code` 是保留名；协作工具不能单独调用，测试需以 PTC 形态断言。
- 程序捕获 guard 拒绝后仍可能做纯计算，但无法产生业务副作用（工具调用被拒）。
- 合成/E3 证据显示 Lead 请求 tools 仅 `["run_code"]`，SDK 含协作工具。

## Related Documents

- [ADR-0002](./ADR-0002-fusion-mode-as-native-agent-preset.md)
- [M1 验证报告](../reference/m1-verification-report.md)
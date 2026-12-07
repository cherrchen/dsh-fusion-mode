# M8-B3-R4 原生队列发送与队列变更源码审计（Q13 / Q15）

FR 补核：运行中的 Composer 会显示 `Cmd/Ctrl+Enter 插话发送全部排队消息`。空草稿快捷键走 `input/editor/view-binding.ts` → `input/hub.ts::steerQueue`，逐条调用同一个 `session/updateQueue{kind:'steer'}`；`session/steer-unavailable` 即停止处理。它不是另一个 Release 或 send-now 入口，Stop hold（native idle）仍不适用。现行 Q13 = **NOT APPLICABLE / REQUIREMENT WITHDRAWN**，见 [DEC-B3-13](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md#dec-b3-13--user-authorised-queue-release-r4)。

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **COMPLETED / READ-ONLY SOURCE AUDIT**；本文件是 R4-A 证据，不是产品验收、不是决策文本 |
| 日期 | 2026-12-07 |
| 审计对象 | 实际安装的 DSH **0.2.2-rc.5** 源码（`node_modules/.pnpm/@deepseek-ai+dsh-*@0.2.2-rc.5_*/node_modules/@deepseek-ai/dsh-*/src/**`） |
| 关联任务 | R4-A / `task-3`（Q13 Native Manual Queue Send、Q15 Native Queue Mutation 源码边界） |
| 决策关联 | **DEC-B3-13 / DEC-B3-14（拟议，尚未入库）**：新的可信原生用户 Send（或合法原生手动队列发送）重新授权 Stop 后 pending 用户发生 B/C/D；统一队列释放的产品定义 |
| 证据方法 | 逐文件阅读安装包源码并交叉核对行号；不运行真实 Host 实验，不修改 `node_modules`，不修改任何生产代码 |
| 不宣称 | 真实 Runtime 行为、跨版本行为、Fusion 产品契约的最终通过。Fusion worktree 正被 R4 其它任务并发修改，本文件对 Fusion 实现只按**函数名**引用，不给行号 |

本审计回答 5 个问题：(1) 运行中用户 Send 的原生路径与可观测性；(2) rc.5 是否存在 Native Manual Queue Send；(3) 公开 Inbox 变更接缝与 claim 契约；(4) 处置/重启后的 pending inbox 语义；(5) pre-step reject 后 claimed 消息的命运。第 6 节给出 **DEC-B3-13 / DEC-B3-14 的产品含义**（含当前 worktree 实现的逐条风险核对建议）。

## 0. 结论摘要

| 问题 | 结论 | 关键证据 |
| :--- | :--- | :--- |
| Q1 运行中用户 Send | 客户端 Composer 经 `session/prompt` Remote 进入 Host；Host 用 `agent.followup()`（默认 queue → `next-turn`）或 `agent.steer()`（steer → `next-step`）。**Send 当时不写 `user/message`**：先写 durable `agent/inbox/spliced`；`user/message` 仅在 step 被 admit 时写入 | SC/src/index.ts:461-492、SC/src/commands.ts:321-387、AL/src/agent.ts:171-190、AL/src/agent.ts:465-484 |
| Q1 可信用户发生 | 原生没有"可信用户"认证谓词。最早可观测是 `agent/inbox/inserted`（live）或 durable `agent/inbox/spliced`，载荷是完整 `UserMessage`；唯一宿主生成的 prompt 关联字段是 `source.rpcId`（客户端铸造的 `SessionRequestId`）与可选 `principal`。`source.kind === 'user'` 只是生产者声明的元数据，内部组件也可携带 | AG/src/runtime-types.ts:311-329、AG/src/types.ts:103-122、LLM/src/message.ts:103-136、SC/src/types.ts:393-404 |
| Q2 原生 Manual Queue Send | **不存在** "send now / promote / 立即发送 / 重排" 操作。rc.5 只有 `session/updateQueue`，其 `QueueAction` 封闭为 `edit / remove / steer`。`steer` 是唯一"提升"类操作：仅当目标在 `next-turn` 且 `agent.status === 'running'` 时，把该 occurrence 从 `next-turn` 移到 `next-step`（下一次 step 边界投递），不立即发起模型请求；Fusion maintenance hold 期间 `agent.status` 为 `idle`，该操作被 Host 拒绝且 UI 禁用 | SC/src/types.ts:143-151、SC/src/commands.ts:447-519、UC/src/client/queue/QueueDock.tsx:237-320、AL/src/agent.ts:157-159 |
| Q3 公开 Inbox 接缝 | 公开接缝 = Agent 的 `send/followup/steer/inject/cancel/runMaintenance` + `Inbox` 的 `clear/append/prepend/replace/remove/splice`。`claim` **不在公开 `Inbox` 接口**，只属于 agent-loop 的具体实现，且该模块不经包导出暴露。身份 = `MessageId`，两个 pending 列表内全局唯一；移除/清空记 `outcome:'canceled'`，claim 移除**不记 outcome** | AG/src/runtime-types.ts:43-51、74-127、190-273；AL/src/inbox.ts:96-173、186-231；AL/package.json:16-23 |
| Q4 处置/重启 | `dsh-agent-loop` 对**已发布** Agent 的处置调用 `cancel({kind:'disposed'}, {keepInbox: !ready})`，ready=true → `keepInbox:false` → durably 清空 pending inbox。优雅 Host 停机（SIGTERM/SIGINT → root fiber dispose）走该路径；**异常退出不清空**，durable log 保留，resume 时由 `inbox` projection fold 重建。用户 Stop（`session/cancel`）使用 `keepInbox:true` 保留 | AL/src/index.ts:494-546、AL/src/index.ts:640、AL/src/index.ts:643-646；CLI/src/profile-boot.ts:294-324；AG/src/runtime-types.ts:43-51 |
| Q5 pre-step reject | claimed 消息在该处**结束**：不 requeue、不重新作为 `user/message`、不发 `discarded`；turn 以 `blocked` 关闭。durable 记录只有 removal splice（无 outcome、无消息 id）与 `turn/end{blocked}`；原始文本仍在更早的 inserted splice 中，但 pending fold 已不再包含它。`enter` 改写时未列入 `messages` 的 claimed 项同样被静默消费 | AG/src/runtime-types.ts:319-329、138-146；AL/src/agent.ts:289-323、352-357、425-431、465-484；AG/src/consumed-work.ts:33-59 |

## 引用约定

本文件以下列前缀引用安装包源码（相对仓库根目录，均为 `0.2.2-rc.5` 实际安装目录；安装包 tarball 的 `files` 包含 `src`，因此这些文件属于公开发布源码）：

| 前缀 | 安装目录 |
| :--- | :--- |
| `AL` | `node_modules/.pnpm/@deepseek-ai+dsh-agent-loop@0.2.2-rc.5_66051a451d729c22100e9d094fdd4f91/node_modules/@deepseek-ai/dsh-agent-loop/` |
| `AG` | `node_modules/.pnpm/@deepseek-ai+dsh-agent@0.2.2-rc.5_0ed64d44925d0c713f38f0da8dc986ac/node_modules/@deepseek-ai/dsh-agent/` |
| `SC` | `node_modules/.pnpm/@deepseek-ai+dsh-api-session-controller@0.2.2-rc.5_aceb4664e51258e1291b3cbf47d73069/node_modules/@deepseek-ai/dsh-api-session-controller/` |
| `UC` | `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-conversation@0.2.2-rc.5_@deepseek-ai+cordis@4.1.0/node_modules/@deepseek-ai/dsh-client-ui-conversation/` |
| `LLM` | `node_modules/.pnpm/@deepseek-ai+dsh-llm@0.2.2-rc.5_@deepseek-ai+cordis@4.1.0_@deepseek-ai+dsh-error@0.2.2-rc.5_@deepseek-ai+cordis@4.1.0_/node_modules/@deepseek-ai/dsh-llm/` |
| `SES` | `node_modules/.pnpm/@deepseek-ai+dsh-session@0.2.2-rc.5_@deepseek-ai+cordis@4.1.0_@deepseek-ai+dsh-error@0._93b5b71f35bf79ee6eda07b634b3ef9f/node_modules/@deepseek-ai/dsh-session/` |
| `CLI` | `node_modules/.pnpm/@deepseek-ai+dsh@0.2.2-rc.5_01bac18838b3b2410f7082e047e9fc16/node_modules/@deepseek-ai/dsh/` |
| `LS` | `node_modules/.pnpm/@deepseek-ai+dsh-experimental-liveshare@0.2.2-rc.5_@deepseek-ai+cordis@4.1.0_@deepseek-_ec9e3989c676303dcd4a8b3afb646832/node_modules/@deepseek-ai/dsh-experimental-liveshare/` |

引用格式：`前缀/src/<file>:<line>[-<line>]`。行号对应本次审计读取的 rc.5 安装副本；`node_modules` 不得修改。

## 1. Q1：运行中用户 Send 的原生路径

### 1.1 入口链：Composer → Remote → Host → Agent

| 层 | 行为 | 证据 |
| :--- | :--- | :--- |
| 浏览器 Composer | 提交策略把手势解析为 `queue` 或 `steer`；默认 busy-Enter = `queue`；未运行（含 maintenance hold）时一律 `queue` | UC/src/client/input/submission-policy.ts:18-39；UC/src/submission-settings.ts:11-18 |
| 客户端 Session 面 | `prompt(content, mode, signal, requestId)` → `remote.session.prompt({requestId, sessionId, mode, content, clientTimeZone})` | SC/src/client/sessions/session.ts:270-290；SC/src/client/contract/session.ts:87-103 |
| Host Remote | `@Remote('prompt')`：校验内容/时区，构造 `MessageSource` | SC/src/index.ts:461-492；source 构造在 483-491 |
| Host 命令层 | 空 content 的 continuation 只允许 `mode==='queue'` 且走 `agent.followup(空消息)`；正常 content 先 admit 附件，再按 mode 选择 `agent.steer(message)` 或 `agent.followup(message)` | SC/src/commands.ts:321-339；340-387；373-374 |
| Agent | `followup` = `send(msg,'next-turn',true)`；`steer` = `send(msg,'next-step',true)`；`inject` = `send(msg,'next-step',false)` | AL/src/agent.ts:171-190；AG/src/runtime-types.ts:234-271 |

**结论：** 运行中用户 Send **不是**"先 append `user/message` 再 followup/steer"。发送动作只把 `UserMessage` 插入原生 inbox（durable splice），`user/message` 只在 step admit 时由 loop 写入。默认 Send 手势在运行中为 `queue` → `agent.followup` → `next-turn`（下一 turn）；只有用户显式选择 steer（busy-Enter 设置或 Cmd/Ctrl 加速手势）才会 `agent.steer` → `next-step`（当前 turn 的下一个 step 边界）。

### 1.2 followup / steer 的精确运行时语义

`send(message, target, wakeup)` 的步骤如下（AL/src/agent.ts:171-178）：

1. 计算 `wakingAfterAbort = wakeup && phase.kind !== 'idle' && phase.abort.signal.aborted`；若为真，waking input 被**改道**到 `next-turn`，不加入已中止的 activity。
2. `this.inbox.splice(resolvedTarget, Infinity, 0, [message])`：同步写 durable `agent/inbox/spliced` 并发出 `agent/inbox/inserted`（见 1.3）。
3. `wakeup` 时调用 `wakeDriver(wakingAfterAbort)`。

`wakeDriver`（AL/src/agent.ts:227-257）在 `running` phase 不会另起 driver；只有 `maintenance` 或"已中止 activity 的 waking input"才把 `wakeRequested` latch 到当前 activity。当前 turn 的 loop 自己在 step 边界 claim：

- `turn()` 打开 turn 后以 `target='next-turn'` 调 `preStep`；之后若还有 pending 则 `target='next-step'`（AL/src/agent.ts:332-357、400-407）。
- 一个 turn 结束后若 `inbox.hasPending` 为真，则重置 abort controller 并立即开下一 turn（AL/src/agent.ts:433-438）。
- `steer` 的 message 位于 `next-step`，会被下一个 pre-step 的 `claim` 取走；若当前 turn 已到收尾，`next-step` 的 pending 同样会让 loop 继续/开启新 turn，因此不会"丢失在 idle"。

### 1.3 `user/message` 的写入时机

`preStep` 先 claim（AL/src/agent.ts:289-293），随后才做 model selection、tool resolve、system prompt assembly，再进入 `agent/pre-step` waterfall（AL/src/agent.ts:294-312）。被 admit 的消息在 `step()` 的首次 attempt 才写入：

- `source.kind === 'runtime-context'` 的 claimed 消息被改写为 runtime context 的 `user/message`；
- 其余 claimed 消息直接 `session.append('user/message', message)`；
- 写入发生在 `step/start` 之后、request 构造之前（AL/src/agent.ts:465-484）。

因此观察链是：`agent/inbox/spliced`（inserted）→ `agent/inbox/claimed` →（若未拒绝）`step/start` → `user/message`。

### 1.4 可观测点与"可信用户发生"

| 观测点 | 触发时机 | 载荷/证明力 | 证据 |
| :--- | :--- | :--- | :--- |
| `agent/inbox/inserted`（live emit） | `Session.append('agent/inbox/spliced')` 返回后、同一次 `mutate` 内同步 emit | 完整 `UserMessage`（id、content、source）。**发生在 claim 之前**，是 Stop-hold 场景中唯一"新 Send 已进入 inbox"的 live 通知 | AL/src/inbox.ts:215-229；AG/src/runtime-types.ts:311-318；AG/src/types.ts:103-116 |
| `agent/inbox/spliced`（durable session event） | 与 insert 同一事务性 append | `{target,start,removedCount?,inserted,outcome?}`；`inserted` 是完整 `UserMessage`。无 actor/cause 字段 | AG/src/types.ts:103-122 |
| `agent/inbox/claimed`（live emit） | claim 的 durable splice 之后，pre-step waterfall 之前 | message + turn；此时 occurrence 已离开 inbox | AL/src/inbox.ts:102-113；AL/src/agent.ts:289-293 |
| `user/message`（durable session event） | step admit 时 | 已进入模型可见历史；**post-claim**，不能作为 pre-claim 释放依据 | SES/src/types.ts:308-315；AL/src/agent.ts:465-484 |
| `api-session/activity` | `user/message` 且 `source.kind === 'user'` | session-controller 对 client 的活动广播；同样 post-admission | SC/src/index.ts:243-246 |
| `session/prompt` 返回 `{accepted:true}` | Host admit 成功后 | 客户端把回执或"带 requestId 的 inbox 行"视为接受证明 | SC/src/commands.ts:389-413（durable 去重读 `rpcId`）；SC/src/client/sessions/session.ts:325-345 |

**"可信用户发生"不是原生属性。** 原生唯一的 prompt 关联身份是 `source.rpcId`（`SessionRequestId`，客户端铸造，Host 记录在 durable message source 上并用于幂等重放）；`source.principal` 只在非 owner remote 调用者时写入，owner 的 Web prompt 没有 principal。因此：

- `source.kind === 'user'` 是**生产者声明**，不是认证。`MessageSourceMap` 是 merge-extensible，`user` 只是基础成员；`createUserMessage` 接受任意 `MessageSource`（LLM/src/message.ts:103-136、241-253）。
- `rpcId` 由 Host 在 `session/prompt` 与 `subagents/prompt` 两条浏览器 prompt 路径写入（SC/src/index.ts:483-491；dsh-subagent/src/index.ts:177-185、465-470）。其他内部/宿主路径（headless、SDK、ACP、subagent activation、plan-mode、goal command 等）都以 `kind:'user'` 生成消息但**不带 rpcId**（见 1.5）。
- 空 content 的 continuation 使用 `kind:'retry'` 且同样带 rpcId（SC/src/index.ts:485-490），它是"继续失败代际"而不是新的用户发生；可信 Send 判定必须排除 `retry`。
- 结论：若产品需要一个"可信原生用户 Send"判定，rc.5 可用的最窄判别是 **`source.kind === 'user' && typeof source.rpcId === 'string'` 且该 id 不在旧 occurrence 集合中**；它仍是数据字段而非密码学证明，只能作为同进程 Host 策略的输入。

### 1.5 非用户/内部消息携带 `source.kind:'user'` 的实例

| 生产者 | 路径 | 说明 | 证据 |
| :--- | :--- | :--- | :--- |
| headless 任务 | `agent.followup(createUserMessage({source:{kind:'user'}}))` | CLI 任务输入，无 rpcId | dsh-headless/src/index.ts:420-423 |
| SDK JSON-RPC | `createUserMessage({source:{kind:'user'}})` → `followup` | 非浏览器客户端，无 rpcId | dsh-sdk-jsonrpc-server/src/server.ts:275-279 |
| ACP | `createUserMessage({source:{kind:'user'}})` → `followup` | 自动化入口，无 rpcId | dsh-acp/src/session.ts:270-275 |
| Subagent activation 任务 | manager 内以 `{source:{kind:'user'}}` 投递初始任务 | 内部委派输入，无 rpcId | dsh-subagent/src/manager.ts:405-412 |
| Plan mode steer | `agent.steer(createUserMessage({source:{kind:'user'}}))` | 斜杠命令产生的 steer，无 rpcId | dsh-plan-mode/src/index.ts:262-268 |
| goal command | `invocation.agent.followup(createUserMessage({source:{kind:'user'}}))` | 命令输入，无 rpcId | dsh-command-goal/src/index.ts:119-121 |
| chat import | 直接构造 durable user 消息 `source:{kind:'user'}` | 导入历史，不经 inbox | dsh-deepseek-chat-import/src/conversation.ts:260-266 |

对照：其他内部生产者普遍使用自己的 kind（`runtime-context`、`schedule`、`goal`、`ptc-mode`、`working-directory`、`user-approval`、`user-question-reply` 等），但这些 kind 同样只是声明，不能阻止某个生产者使用 `'user'`。**因此 `source.kind === 'user'` 既不是"人类用户"的充分条件，也不是必要条件（内部 activation 就是 user）**。

## 2. Q2：rc.5 是否存在 Native Manual Queue Send

### 2.1 操作枚举：QueueAction 是封闭三值联合

`SC/src/types.ts:143-151`：

```ts
export type QueueAction =
  | { readonly kind: 'edit'; readonly content: readonly TextBlock[] }
  | { readonly kind: 'remove' }
  | { readonly kind: 'steer' }
```

Host 处理器对 `action.kind` 做 switch，默认分支是 `assertNever` 闭合守卫（SC/src/commands.ts:495-517，`assertNever` 在 514-516）。**没有** `send`、`sendNow`、`promote`、`move`、`reorder`、`clear`、`retry` 等 kind。

### 2.2 UI 入口

| 入口 | 内容 | 证据 |
| :--- | :--- | :--- |
| Queue Dock | `conversation.input.dock` slot，`id:'queue'`，`order:20`，渲染 `next-turn` pending 行 | UC/src/client/queue/QueueDock.tsx:392-413；105-137 |
| 单行按钮 | 编辑（InlineEditor）、删除（trash）、**插话发送（send 图标，label `queue.steer`）** | UC/src/client/queue/QueueDock.tsx:237-320；locales 376-390 |
| steer 按钮可用性 | `disabled={busy !== null || !running}`，tooltip `queue.steer.unavailable`（"仅运行中可插话发送"） | UC/src/client/queue/QueueDock.tsx:124-125、300-317 |
| 全队列插话 | Cmd/Ctrl+Enter（空 draft 加速手势）把当前 `next-turn` 快照逐条 `updateQueue(id,{kind:'steer'})`，FIFO 顺序 | UC/src/client/input/hub.ts:283-306；UC/src/client/contract/draft-editor.ts:83-88 |
| 写权限条件 | `queueMutable = subagent === null || subagent.address.mode === 'continuable'`；与 running 无关 | UC/src/client/queue/QueueDock.tsx:125 |

Dock 只显示 `inbox['next-turn']`；`next-step` 项不在队列 UI 中展示。

### 2.3 Remote、Host handler、身份与授权

| 项 | 事实 | 证据 |
| :--- | :--- | :--- |
| Remote endpoint | `session/updateQueue`（`@Remote('updateQueue')`） | SC/src/index.ts:504-512 |
| Host handler | `SessionCommandController.updateQueue`：先按 id 在 `next-turn`/`next-step` 两表定位，找不到抛 `session/queue-item-not-found` | SC/src/commands.ts:442-519；483-490 |
| occurrence 身份 | 唯一身份就是 `MessageId`（`itemId`）；没有独立 queue-item 记录或序号 | SC/src/types.ts:353-363；UC 的 row key = `row.id`（QueueDock.tsx:195） |
| steer 前置条件 | 目标必须在 `next-turn` **且** `agent.status === 'running'`，否则 `session/steer-unavailable` | SC/src/commands.ts:492-494 |
| steer 动作 | `agent.inbox.remove(itemId)` 后 `agent.steer(message)`（同一 message 对象，身份不变） | SC/src/commands.ts:510-513 |
| edit 动作 | `agent.inbox.replace(itemId, freezeMessage({...message, content}))`，保留原 id | SC/src/commands.ts:496-501 |
| remove 动作 | `agent.inbox.remove(itemId)`；若 source 带 `rpcId` 则 retire 上传凭据 | SC/src/commands.ts:502-509 |
| 授权来源 | Remote 网关的常规授权；Liveshare 分类表把 `session/updateQueue` 归为 **owner-only**，`session/prompt` 为 reader-session-input；表由 client 编译面 `Extract<keyof TypertRemoteMap, string>` 校验全覆盖，因此可视为"client 可命名 endpoint 的完整枚举" | LS/src/endpoint-classification.ts:33-38、68-70、106 |
| 命令身份 | **无** Host 铸造的 command/operation id：请求只有 `sessionId/itemId/action`，Host 不记录 actor，也不产生命令审计记录 | SC/src/types.ts:353-363；SC/src/commands.ts:447-518 |
| 额外拒绝 | 非 continuable subagent owner 的 Session 拒绝队列变更 | SC/src/commands.ts:474-482 |

### 2.4 效果：promote / steer，而非 immediate send

`steer` 的实际效果：

1. 从 `next-turn` **任意位置**（不要求队首）移除指定 occurrence；
2. `agent.steer` 把它 append 到 `next-step`；
3. `agent.steer` 的 `wakeDriver` 在 running phase 不另起 driver；当前 turn 的下一个 pre-step 会 claim `next-step`（AL/src/agent.ts:289-293、400-407）；
4. **不会**立即发起模型请求；请求仍在下一次 step 的 `prepareRequest/llm.stream` 才发生（AL/src/agent.ts:441-616）。

因此它是"把某个已排队 occurrence 提前到当前运行 turn 的下一 step"，即 promote + steer；它**允许绕过 FIFO 队首**（用户显式操作），但不会重排其余 `next-turn` 项。全队列 steer 手势按快照 FIFO 逐条执行，保持被 steer 项之间的相对顺序。**没有**"立即发送/立即请求"语义，也**没有**多 occurrence 的原子重排 API。

### 2.5 hold（maintenance）期间的可用性矩阵

Fusion Global Stop 的 hold 通过 `agent.runMaintenance` 实现；maintenance 期间 public status **保持 `idle`**（AL/src/agent.ts:157-159；AG/src/runtime-types.ts:223-232）。由此：

| 操作 | hold 期间是否可用 | 原因 |
| :--- | :--- | :--- |
| `session/updateQueue{kind:'steer'}` | **不可用**：Host 返回 `session/steer-unavailable`；QueueDock 按钮也禁用 | `agent.status==='idle'` 不满足 SC/src/commands.ts:492-494；UC QueueDock.tsx:300-317 |
| `session/updateQueue{kind:'edit'}` | **可用**：无 running 前置条件，编辑 pending 行并重新插入 | SC/src/commands.ts:496-501 |
| `session/updateQueue{kind:'remove'}` | **可用**：删除 pending occurrence | SC/src/commands.ts:502-509 |
| `session/prompt`（queue 或 steer） | **可用**：Host 不检查 running；`send` 会把 waking input 写入 inbox 并在 maintenance 上 latch `wakeRequested`，maintenance 结束后按 pending 唤醒 | SC/src/commands.ts:373-374；AL/src/agent.ts:171-178、204-225、235-257 |
| `session/cancel` | 可用（keepInbox:true），会中止 maintenance 的 signal | SC/src/commands.ts:521-540；AL/src/agent.ts:192-202 |

**要点：** rc.5 没有任何"对已排队消息执行手动发送"的合法操作能在 hold 期间触发；唯一能在 hold 期间进入 inbox 并唤醒后续的是**新的 `session/prompt` 发送**。用户实际可做的队列变更只有 edit/remove；send 图标的 steer 按钮在 hold 期间不可点击、Host 也会拒绝。

### 2.6 缺失操作的证明（absence proof）

| 证明 | 内容 | 证据 |
| :--- | :--- | :--- |
| 类型封闭 | `QueueAction` 只有 edit/remove/steer；switch 以 `assertNever` 关闭 | SC/src/types.ts:143-151；SC/src/commands.ts:495-517 |
| endpoint 枚举 | client 可命名的全部 Remote endpoint 表只有 `session/updateQueue` 一个队列变更入口；没有 `session/queueSend`、`session/queueReorder`、`session/promptQueued` 等 | LS/src/endpoint-classification.ts:39-251（队列相关：68-70、106） |
| UI 枚举 | Queue Dock 只有 edit/remove/steer 三个按钮；无 "Send now"、无上下移动、无多选、无"清空队列"（只能逐条 remove） | UC/src/client/queue/QueueDock.tsx:237-320 |
| 检索 | 对安装源码检索 `sendNow`/`send-now`/`promoteMessage`/`queueReorder`/`moveQueue`/`queue/send` 无命中（仅本审计引用的 `updateQueue` 实现链） | 本次审计检索 |
| 产品文案 | native locale 中只有 edit/remove/steer 的队列文案；steer 的中文标签是"插话发送"，不是"发送/立即发送" | UC/src/client/locales.ts:376-390 |

**结论：** "Native Manual Queue Send"在 rc.5 **不存在**；最接近的是 `session/updateQueue{kind:'steer'}` 的"把某个排队 occurrence 插话到当前运行 turn"，它要求 agent 正在 running，因此在 Fusion Stop hold 期间不可用。

## 3. Q3：公开 Inbox 变更接缝与 claim 契约

### 3.1 公开接缝总表

| 接缝 | 契约 | 语义 | 证据 |
| :--- | :--- | :--- | :--- |
| `Agent.send(message,target,wakeup)` | 公开 | 路由到 `next-turn`/`next-step` 并可选唤醒；waking-after-abort 改道 `next-turn` | AG/src/runtime-types.ts:234-245；AL/src/agent.ts:171-178 |
| `Agent.followup(message)` | 公开 | `send(msg,'next-turn',true)` | AG/src/runtime-types.ts:246-252；AL/src/agent.ts:180-182 |
| `Agent.steer(message)` | 公开 | `send(msg,'next-step',true)` | AG/src/runtime-types.ts:253-261；AL/src/agent.ts:184-186 |
| `Agent.inject(message)` | 公开 | `send(msg,'next-step',false)`，不唤醒 | AG/src/runtime-types.ts:262-271；AL/src/agent.ts:188-190 |
| `Agent.cancel(cause,{keepInbox}?)` | 公开 | 默认清空两表并 abort；`keepInbox:true` 保留 pending 且不写 canceled splice | AG/src/runtime-types.ts:43-51、205-213；AL/src/agent.ts:192-202 |
| `Agent.runMaintenance(task)` | 公开 | 仅在真正 idle 获取 phase；期间 status 保持 idle；结束后若 latch 的 wake + pending 则启动 driver | AG/src/runtime-types.ts:223-232；AL/src/agent.ts:204-225 |
| `Inbox.nextTurn / nextStep` | 公开只读 | pending 视图 | AG/src/runtime-types.ts:74-79 |
| `Inbox.clear()` | 公开 | 先 `next-step` 后 `next-turn` 全清；`outcome:'canceled'` | AG/src/runtime-types.ts:81-82；AL/src/inbox.ts:96-100 |
| `Inbox.append(target,msg)` | 公开 | 追加 | AG/src/runtime-types.ts:84-89；AL/src/inbox.ts:115-122 |
| `Inbox.prepend(target,msg)` | 公开 | 前插 | AG/src/runtime-types.ts:91-96；AL/src/inbox.ts:124-131 |
| `Inbox.replace(id,msg)` | 公开 | 原位替换；返回是否仍 pending | AG/src/runtime-types.ts:98-104；AL/src/inbox.ts:133-144 |
| `Inbox.remove(id)` | 公开 | 按 id 移除；返回是否仍 pending | AG/src/runtime-types.ts:106-111；AL/src/inbox.ts:146-156 |
| `Inbox.splice(target,start,deleteCount,inserted)` | 公开 | 标准 splice 语义（负 start、clamp），durable 记录 normalized 结果 | AG/src/runtime-types.ts:113-126；AL/src/inbox.ts:158-173、186-231 |
| `Inbox.claim(target,turn)` | **非公开** | 只存在于具体实现 `ReactLoopInbox`，不在 `Inbox` 接口，也不经包导出暴露 | AL/src/inbox.ts:102-113；AG/src/runtime-types.ts:74-127；AL/package.json:16-23 |

补充：`Session.append('agent/inbox/spliced')` 在技术上也能写该事件，但它不是 Inbox 契约的一部分；projection fold 会校验 start/removedCount/重复 id 并拒绝非法历史（AL/src/inbox.ts:26-64）。

### 3.2 身份与唯一性

- 身份 = `MessageId`（LLM/src/message.ts:139-164）。`UserMessage.id` 在构造时生成并在所有表示边界保留。
- 两个 pending 列表共享同一唯一性约束：任何插入后若同一 id 同时出现在两表，`mutate` 抛错（AL/src/inbox.ts:206-213）；projection fold 对 durable 历史做同样校验（AL/src/inbox.ts:41-48）。
- `replace` 允许调用者保留 id（controller 的 edit 用 `{...message, content}` 保留原 id）或换 id；换 id 时旧 id 以 `discarded` 事件结束、新 id 以 `inserted` 事件出现。
- `MessageId` 是 native occurrence 身份；Fusion 的 `nativeMessageIds`/`blockingOccurrenceId` 与 Remote `itemId` 均使用同一身份。没有第二套队列序号。

### 3.3 持久化事件与通知时序

`mutate()` 的顺序（AL/src/inbox.ts:185-231）：

1. 读取当前 projection state，归一化 start/deleteCount；
2. 计算候选并做唯一性检查；
3. 构造 `agent/inbox/spliced`（`target/start/removedCount?/inserted/outcome?`），`session.append` 写 durable；projection registry 在 append 返回前应用该事件；
4. 若 `discardRemoved` 为真，对 removed 逐个 emit `agent/inbox/discarded`；
5. 对 `event.data.inserted` 逐个 emit `agent/inbox/inserted`。

关键区别：

| 路径 | 是否 `outcome:'canceled'` | 是否 emit `discarded` | 是否 emit `inserted` |
| :--- | :--- | :--- | :--- |
| `clear()` / `remove()` / `replace()` 的旧项 | 是（`discardRemoved=true`） | 是 | replace 的新项是 |
| `claim()` | **否**（`discardRemoved=false`） | **否** | 否（claim 只移除） |
| `append/prepend/splice` 插入 | 删除时是 | 否 | 是 |

`agent/inbox/*` 事件是 `emit` 通知：fire-and-forget、逐 listener 捕获同步异常与 promise rejection、不可 veto（AG/src/runtime-types.ts:311-337；AG/src/dispatch.ts:54-82、119-137）。监听器在收到 `inserted` 时，durable splice 与 projection 已提交，因此监听器内读 `agent.inbox.nextTurn/nextStep` 已包含新消息。

### 3.4 claim 契约

| 项 | 事实 | 证据 |
| :--- | :--- | :--- |
| 谁 claim | 只有 loop 的 `preStep`；外部插件无法调用公开 claim | AL/src/agent.ts:289-293；AL/src/inbox.ts:102-113 |
| target=`next-turn` | claim **全部 `next-step`** 再 claim **1 条 `next-turn`**（队首） | AL/src/inbox.ts:108-113 |
| target=`next-step` | 只 claim 全部 `next-step` | 同上 |
| 时机 | claim 在 model selection、tool resolve、prompt assembly 之前；`agent/inbox/claimed` 在 claim 内同步 emit，早于可拒绝的 `agent/pre-step` waterfall | AL/src/agent.ts:289-312；AL/src/inbox.ts:102-113 |
| pre-step 决策 | waterfall 返回 `{kind:'reject'}` 或 `{kind:'enter', messages}`；默认（调用 `next()`）进入并包含 claimed 消息 | AG/src/runtime-types.ts:138-146、338-351；AL/src/agent.ts:302-318 |
| reject 的 turn 结果 | `turnEnds={kind:'blocked'}`，turn 以 `turn/end{blocked}` 关闭，无 `step/start`/`step/end` | AL/src/agent.ts:352-357、425-431；SES/src/types.ts:206-238（blocked 在 211） |
| claimed-but-rejected | 消息在此结束：**不 requeue、不重新作为 `user/message`、不发 `discarded`**，turn 无 step | AG/src/runtime-types.ts:319-329（原文明确） |
| enter 改写 | 只把 `decision.messages` 写入；未列入的 claimed 消息同样静默结束 | AL/src/agent.ts:465-484 |
| 空 batch | 首 step 的 `messages.length===0` 仍消耗 turn boundary，但无模型请求 | AL/src/agent.ts:359-365 |

**合并结论：** claim 一旦发生，occurrence 已离开 inbox（durable splice 已提交）；之后无论 reject、enter 改写还是空 batch，未进入 `messages` 的项都不会回到 pending。所谓"claimed-but-rejected 是否丢失"在 native 合同里的答案是 **consumed / ended（不是 requeue，也不是 discard）**；durable log 只留下无 outcome、无 id 的 removal 记录和 `turn/end{blocked}`。

### 3.5 两个 pending 列表与 FIFO

- `next-step` 总是先于 `next-turn` 被 claim；因此 `steer/inject` 项天然排在 queued turn 项之前。这是 native 的两车道语义，不是单一全局 FIFO。
- `next-turn` 内按插入顺序；每次只 claim 一条，剩余项在后续 turn 继续。
- `session/updateQueue{kind:'steer'}` 可以把 `next-turn` 的任意项提前到 `next-step`，即用户显式改变投递顺序；native 没有其他重排 API。
- 工具产生的 `additionalContexts` 通过 `inbox.splice('next-step', end, 0, [context])` 加入（AL/src/agent.ts:600-609）。

### 3.6 生命周期

| 阶段 | pending 状态 | 说明 |
| :--- | :--- | :--- |
| insert | 在列表中，durable splice 已写 | `inserted` 通知 |
| 普通移除/清空/替换 | 离开列表，durable 记 `outcome:'canceled'` | `discarded` 通知；Fusion 用户 Stop 的 `keepInbox:false` 清理就是这条路径 |
| claim | 离开列表，durable 无 outcome、无消息 id | `claimed` 通知；之后要么进入 step（`user/message`），要么结束 |
| Agent 正常处置 | 见 Q4：ready agent 的销毁会 `clear()` | 用户 cancel 用 keepInbox:true 保留 |
| Agent 异常消失/进程崩溃 | durable log 保留 splices；resume 时 fold 重建 | 没有 live 事件重放 |
| Session resume | 由 `inbox` projection fold 计算 pending | 见 Q4.5 |

## 4. Q4：处置 / 重启语义

### 4.1 agent-loop 的 teardown

`initializeAgent` 的 teardown（AL/src/index.ts:494-546）按固定顺序：

1. abort lifetime signal；
2. 等待 publication；
3. 若 machine 已构造：`machine.cancel({ kind: 'disposed' }, { keepInbox: !ready })`（AL/src/index.ts:515），然后 `await machine.whenIdle()`；
4. dispose scope、关闭 session write handle、离开 registries。

`ready` 只在 Agent 成功发布后设为 true（AL/src/index.ts:640）。因此：

- **已发布 Agent 的处置**：`keepInbox:false` → `inbox.clear()`（先 next-step 后 next-turn，写 `outcome:'canceled'` 的 durable splice）→ 再 abort。pending occurrence 被 durable 清除。
- **初始化失败/未发布 Agent**：`ready=false` → `keepInbox:true`，保留 inbox（AL/src/index.ts:456-461 的 JSDoc 也说明初始化失败保留 pending input）；setup 失败回滚路径另用 `agent.cancel({kind:'disposed'},{keepInbox:true})`（AL/src/index.ts:643-646）。

工厂级 teardown：`FactoryOwnership.dispose()` 在插件 fiber 卸载时 abort + 等待所有 live agent 的 disposer（AL/src/index.ts:95-108）；agent-loop 在 `Service.init` 用 `ctx.effect(() => () => ownership.dispose(), 'agentLoop.transactions()')` 注册（AL/src/index.ts:328-335）。也就是说 **agent-loop 插件卸载/整个 Host fiber dispose 会以 keepInbox:false 清理每个 ready Agent 的 inbox**。

### 4.2 `keepInbox:true` 的既有路径

| 调用方 | 场景 | 证据 |
| :--- | :--- | :--- |
| `session/cancel` Remote | 用户 Stop（普通 Session） | SC/src/commands.ts:521-540（538 行 `agent.cancel({kind:'user'},{keepInbox:true})`） |
| goal round driver | goal 轮次中止 | dsh-goal-round-driver/src/index.ts:310 |
| subagent manager | 中断 activation 时保留 child inbox | dsh-subagent/src/manager.ts:227 |
| DeepSeek account | 登出中止 | dsh-deepseek-account/src/account-tasks.ts:30 |
| Liveshare source cancel | 共享源取消 | LS/src/host/source-access.ts:558 |
| Workspace archive stop | **没有** keepInbox：按注释 "queued input is discarded with a logged inbox splice" | AG/src/archive-admission.ts:34-37 |

`keepInbox:true` 的合同：保留 queued/steering 项，不写 canceled splice；当前 turn 仍被 abort（AG/src/runtime-types.ts:43-51、205-213；AL/src/agent.ts:192-202）。它只影响**本次 cancel**；不能阻止之后任何 ready-Agent teardown 的 `clear()`。

### 4.3 优雅 Host 停机

`dsh` profile 启动路径为 SIGTERM/SIGINT 注册 `interrupt`（CLI/src/profile-boot.ts:311-321），`dispose()` 对 `app.current.fiber.dispose()` 与 proxy disposer 做一次幂等清理（CLI/src/profile-boot.ts:294-303）。`createProcessShutdown` 有 5 秒 grace，超时强制 exit（CLI/src/process-shutdown.ts:4、52-63）；SIGTERM 最终 exit 0，SIGINT 为 130。

因此优雅停机的链路是：

`SIGTERM/SIGINT` → `profile-boot.dispose()` → 根 fiber dispose → agent-loop fiber 卸载 → `FactoryOwnership.dispose()` → 每个 live Agent 的 `teardown()` → `cancel({kind:'disposed'},{keepInbox:false})`（ready=true）→ **durable 清空 pending inbox** → 关闭 session handle。

结论：**rc.5 的优雅 Host 停机不会保留 pending inbox**；它会把 pending occurrence 以 `outcome:'canceled'` 的 splice 永久写入 native Session log。Fusion 自身在 teardown 阶段调用 `keepInbox:true` 为时已晚，无法撤销已经提交的 `clear()`（R3 的 Q10 已记录该事实）：keepInbox 是"本次 cancel 不清空"，不是"禁止其它 teardown 清空"。

### 4.4 异常退出

异常退出（SIGKILL、进程崩溃、Host 未走 dispose 即消失）不会执行 teardown，因此没有 `clear()` splice；durable log 保留最后一次提交的 `agent/inbox/spliced` insert 历史。resume 时：

1. `resumeWith` 以 write 打开 Session，冷读全部事件；
2. 若尾部 turn 未闭合，用 `interruptedTurnClosers(persisted)` 合成 `step/end`/`turn/end{interrupted}` 并 append（AL/src/index.ts:788-812；SES/src/repair.ts:202-212、60-107）；repair **只闭合 turn/step 与未完成 tool call，不恢复 inbox**；
3. `SessionPreparation.create` 以 persisted events 为 seed 重建 Session；
4. `initializeAgent` 通过已注册的 `inbox` projection reader 取得 fold 后的 pending state（AL/src/index.ts:568-578、333-334；AL/src/inbox.ts:26-64）。

因此：**异常退出后的 pending inbox 会由 durable log 的 projection fold 重建**；崩溃发生在 claim 之后、`user/message` 之前时，该 occurrence 已被 "移除" 且不在 pending fold 中（见 Q5），不会被恢复。

### 4.5 resume 是否重建 pending inbox

是。`inbox` projection 定义（AL/src/inbox.ts:26-64）以 `agent/inbox/spliced` 为唯一输入 fold 出 `next-turn`/`next-step`；agent-loop 在 `Service.init` 注册该 projection（AL/src/index.ts:333-334），每个 Agent 构造时把 `readerFor(session)` 交给 `ReactLoopInbox`（AL/src/index.ts:569-572；AL/src/agent.ts:146-151）。resume 的 Session seed 来自持久化事件，故 fold 结果就是崩溃前最后提交的 pending 状态。

注意时序事实：**resume 不会为重建的 pending 消息重新发 `agent/inbox/inserted`**。依赖 live inserted 的授权逻辑在重启后必须主动扫描 `agent.inbox` / projection，而不能等待事件重放。

### 4.6 结论矩阵

| 场景 | native teardown | pending inbox 结果 |
| :--- | :--- | :--- |
| 用户 Stop（`session/cancel`） | `cancel(user,{keepInbox:true})` | 保留，后续可继续运行 |
| agent-loop 插件卸载 / Host 优雅停机 | ready Agent `cancel(disposed,{keepInbox:false})` | **durable 清空**（canceled splice） |
| 初始化失败 / 未发布 Agent | `cancel(disposed,{keepInbox:true})` | 保留（同一 Session 后续可恢复） |
| 进程崩溃 / SIGKILL | 不执行 teardown | 保留；resume 由 projection 重建 |
| Session 归档 stop | 无 keepInbox 的 `cancel(user)` | 清空（设计如此） |

## 5. Q5：plugin pre-step reject 后 claimed 消息的命运

### 5.1 代码路径

1. `preStep` 调 `inbox.claim(target, turn)`：durable splice 移除消息（无 outcome），同步 emit `agent/inbox/claimed`（AL/src/agent.ts:289-293；AL/src/inbox.ts:102-113）。
2. loop 执行 model selection、tool resolve、prompt assembly，然后 `dispatch.waterfall('agent/pre-step', {messages: claimed, ...})`（AL/src/agent.ts:294-312）。
3. 任一 plugin listener 返回 `{kind:'reject'}`（或调用 `next()` 后由后续 listener 返回 reject），`preStep` 直接返回 reject（AL/src/agent.ts:313-318）。
4. `turn()` 将 `turnEnds={kind:'blocked'}` 并返回 false（AL/src/agent.ts:352-357）。
5. `finally` append `turn/end{reason:{kind:'blocked'}}`（AL/src/agent.ts:425-431）；若 open step 存在则先 `step/end`，但 rejected batch 没有 step。
6. claimed 消息没有再出现：不 requeue、不 emit `discarded`、不 append `user/message`。

### 5.2 可观测性

| 观测 | 是否能看到 | 说明 |
| :--- | :--- | :--- |
| `agent/inbox/claimed` | 能（live，fire-and-forget） | 每消息带 `message` 与 `turn`；发生在 reject 之前 |
| `agent/inbox/discarded` | **不能** | claim 使用 `discardRemoved=false`，不 emit discarded |
| `user/message` | **不能** | reject 从未进入 step |
| `turn/end{blocked}` | 能（durable） | 只说明"本 turn 无 step 地结束"，不携带被丢弃消息的 id/content |
| durable `agent/inbox/spliced` | 能 | removal 事件只有 `removedCount`，没有 removed 消息身份；原始消息 payload 在更早的 insertion splice 里，但 fold 已将其从 pending 移除 |
| `foldConsumedWork` | 能推断 | 把"open turn 内的无 outcome 移除"计为 claim，并用 `turn/end` 的 reason 判断是否 account；`blocked` 表示 claimed 输入 "will never run"（AG/src/consumed-work.ts:33-59、61-108） |

### 5.3 是否丢失

**是（consumed/ended）。** 这是 native 合同的明确文字，不是实现偶然：

> "If the proposed step is rejected, the claimed message ends here: it is neither discarded nor re-emitted as a `user/message`, and the turn closes without a step."（AG/src/runtime-types.ts:319-329）

因此对 Fusion：

- 任何在 hold 释放后仍未被 durable admission 覆盖的 pending occurrence，一旦被 native claim 进入 pre-step，就必须由 Fusion 在 pre-step 里决定是 admit 还是 consume；reject 等于**永久消费该发生**（Q06 风险的根因）。
- claimed 消息不能靠"稍后重新插入"恢复成原 occurrence：`prepend` 可以重新插入同一对象，但原 claim 已进入 durable 历史与 live 事件流，重插产生新的 wake 与再次 claim 的可能，且不是原子 veto（R3 §4.2/§4.3 已记录，见 [R3 final report](./m8-b3-r3-final-report.md) §4.2-4.3 与 [R3 architecture decision](./m8-b3-r3-final-architecture-decision.md) §4）。
- 若 pre-step listener 返回 `enter` 但改写 `messages`，未列入的 claimed 项同样被消费（AL/src/agent.ts:465-484）；因此"过滤后执行"与"reject 其余"在 native 语义上没有区别，都是消费。

## 6. 产品含义（DEC-B3-13 / DEC-B3-14）

> 说明：DEC-B3-13/14 尚未入库；DEC-B3-13 的内容按 R4 任务描述理解为"新的可信原生用户 Send（或合法原生手动队列发送）重新授权 Stop 后 pending 用户发生 B/C/D"；DEC-B3-14 按 R4 上下文理解为"统一队列释放 / 手动队列发送的产品边界"。以下内容是**源码事实 + 建议**，不是已批准的决策文本。

### 6.1 DEC-B3-13 的原生事实基础

| 事实 | 产品含义 |
| :--- | :--- |
| 新 Send 在 hold 期间**一定可以**进入 inbox 并 latch wake；不依赖 running | `session/prompt` 的 queue/steer 都不检查 running；maintenance 结束会按 latch 唤醒（SC/src/commands.ts:373-374；AL/src/agent.ts:171-178、204-225） |
| 新 Send 的最早可观测是 `agent/inbox/inserted` 或 durable `agent/inbox/spliced` | Fusion 可以在 hold 中同步看到新 occurrence（含 id/rpcId/source），并在 durable admission 后释放 hold |
| "可信"只能由 Host 策略定义 | native 没有用户认证谓词；最窄判别是 `source.kind==='user' && rpcId`，但 rpcId 是客户端铸造，且只覆盖浏览器 `session/prompt`/`subagents/prompt` 路径 |
| 非浏览器用户输入（SDK/ACP/headless）没有 rpcId | 若以 rpcId 作为唯一"可信用户"判别，这些真实用户输入会被判为非用户；产品需显式决定是否只支持 Web 用户发生，或接受这些输入的 occurrence 不被自动重新授权 |
| 队列 steer **在 hold 期间不可用** | DEC-B3-13 若把"合法原生 Manual Queue Send"当作释放触发器，rc.5 **没有**这样的合法操作；唯一合法的原生触发是新的 `session/prompt` Send。若要提供"发送已排队消息"的产品按钮，必须由 Fusion 自己的合法 dock 控件 + Host command 实现，不能冒充 `session/updateQueue{kind:'steer'}` |
| 新 Send 的可见性不等于可执行性 | 新 Send 是否触发重新授权，取决于 Fusion 的 durable task-decision 与 admission 策略；native 层没有 re-authorization 概念，它只按 FIFO claim |

### 6.2 建议的"可信用户 Send"判定（最少可证明集合）

1. **来源**：`message.source.kind === 'user'` 且 `message.source.rpcId` 为非空字符串（浏览器 prompt 路径）。如需覆盖 SDK/ACP/headless，应单独列出允许的 source 形态，而不是放宽 `kind==='user'`。
2. **新发生**：同一 `MessageId` 不在 Fusion 已观察/已持久化的 pending 集合中，或更严格：该 `inserted` 事件不是 `updateQueue{kind:'edit'}`/`steer` 的**重插入**。native 的 `agent/inbox/spliced` 事件没有 cause 字段，因此 Fusion 只能靠比较 insertion 事件的 `seq` 与自身记录的移除/编辑操作，或靠"消息首次出现"去重；不能从 native 事件本身区分"新 Send"与"旧 occurrence 的 edit/steer 重插入"。
3. **顺序**：以 `inserted` 对应的 durable splice seq 作为发生顺序，与 Fusion 的 Stop/decision 记录做 durable 排序；**不要**依赖进程内 set（重启后为空）。
4. **释放前提**：durable admission 必须覆盖当前仍 pending 的全部"可证明用户 occurrence"（按 native claim 顺序：先 `next-step` 后 `next-turn[0]`）；只要存在一个未覆盖的可证明 occurrence，释放后它就会被 claim 进 pre-step，而 Fusion 的 reject 会把它消费掉（Q06）。
5. **不可证明项**：native 内部消息（非 user-kind 或无 rpcId）不能获得"用户发送"的重新授权；它们的处置必须是显式产品决策（删除、保留但不拦截、或改用 Fusion 自有 command 通道），不能默认当作可删除的内部残留。

### 6.3 统一队列释放的可实现路径（rc.5 边界内）

| 方案 | 可行性 | 说明 |
| :--- | :--- | :--- |
| A. 依赖新的 `session/prompt` Send 触发 | **可行** | inserted 事件 + durable admission + 释放 maintenance；native 无 re-authorization，全部由 Fusion 实现 |
| B. 依赖 native `session/updateQueue{kind:'steer'}` 作为手动发送 | **不可行（hold 期间）** | hold 时 agent.status=idle，Host 拒绝 `session/steer-unavailable`；UI 也禁用；仅 running 时可用 |
| C. Fusion 自有 dock 控件 + Host `/fusion` command 执行"发送队列/释放" | **可行，需新产品接缝** | 控件放在合法 `conversation.input.dock`；Host command 是唯一权威；**不要**在 Client 侧直接伪造 `session/prompt` 或调用 `updateQueue` 绕过 Host admission |
| D. 用 `inbox.prepend` 把已 claim 的消息塞回队首 | **不推荐 / 非原子** | 原 claim 已 durable 化并 emit claimed；重插会再次 claim/wake，可能形成循环；R3 已将其列为非原子绕行 |
| E. 通过 bridge 直接改 native queue / 操作 Session log | **禁止** | 违反 out-of-tree、公开接缝与 durable 真相约束 |

### 6.4 对当前 worktree 实现（按函数名）的逐条核对建议

当前 worktree 的 Fusion Host 正在实现 Stop 后队列重新授权（`holdStoppedLead`、`pendingUserOccurrences`、`admitStoppedUserQueue`、`releaseStoppedLeadHold`、`nativeUserRequestIdOf`、`knownLeadUserMessages`、`preStopLeadUserMessages`）。对照 native 事实，需要复核：

1. **edit 重插入会伪造"新 Send"事件。** `agent.inbox.replace`（edit）会 emit `discarded`（旧）+ `inserted`（新，保留同一 id/rpcId）。在 hold 期间 edit 是合法且 UI 可用的（2.5 节）。当前 `inserted` 处理器只按 `nativeUserRequestIdOf` 判 user，并把该 id 与 `preStopLeadUserMessages` 比较；因此**只要该 id 不在 preStop 集合**（例如进程重启后集合为空，或消息在 Stop 之后才插入），这次 edit 重插入就会被当作可信 user Send，调用 `admitStoppedUserQueue` 并在覆盖后释放 hold。建议：以"消息首次插入"（id 不在已知 pending/已知集合）或比较 durable splice seq 与自身记录的 edit/steer 操作来排除重插入；仅凭 rpcId 不足。
2. **steer 重插入同样不是新 Send。** `updateQueue{kind:'steer'}` 会在 running 时 remove+insert 同一 message；若 hold 已释放且 agent 处于 running，Fusion 的 `inserted` 处理器可能再次触发释放/授权路径。虽然 hold 时 steer 不可用，但释放后的 running 窗口存在，应同样去重。
3. **rpcId 不是"用户"的普适证明。** 浏览器 `session/prompt` 与 `subagents/prompt` 有 rpcId；SDK/ACP/headless 的真实用户输入没有。若策略是"rpcId 即可信"，需在 DEC 文本中明确"只覆盖浏览器提交"；否则需为其它 surface 定义替代来源或显式排除，且不得把它们当"内部残留"静默删除。
4. **重启后内存集合为空。** `knownLeadUserMessages`/`preStopLeadUserMessages` 是进程内 Map；崩溃/优雅重启后，恢复的 pending 在 inbox 中但不在这些集合里。可信分类必须能从 durable log 重建（例如用 insertion splice 的 seq 与 Fusion 自己的 durable Stop/decision 记录比较），否则会把 pre-Stop occurrence 当 post-Stop 新发送。
5. **释放前提的顺序。** native claim(target='next-turn') 一次取**全部 next-step + 1 个 next-turn 队首**（3.4）。因此"全部可证明 occurrence 均已 admitted"必须按两表顺序覆盖；只覆盖 next-turn 或不覆盖 next-step 会导致 next-step 项被 claim 后消费（尤其 `inject`/`steer` 产生的 user-kind 项）。当前 `releaseStoppedLeadHold` 在释放前会移除所有 `nativeUserRequestIdOf === undefined` 的项；这消除了不可证明项，但也意味着**删除**它们——DEC-B3-14 必须明确这是允许的（R3 的 DEC-B3-09 禁止"静默删除"用户发生，但内部消息不是用户发生；产品需给出定义）。
6. **pre-step 的 admitted 过滤。** native 的 claim batch 可能包含多条 next-step 消息；`enter` 改写时未列入的项会被消费。当前 awaiting 分支在找到任一 admitted id 后把 batch 过滤为"所有 user-kind"而不是"仅 nativeMessageIds 中 admitted 的 id"，存在把未 durable admitted 的 user-kind 消息一起送入模型请求的路径（例如释放后、claim 前新到的 steer）。建议按 durable admitted id 精确过滤，并显式消费其余项（记录原因），不要让"user-kind"代替"admitted"。
7. **优雅重启无法保住 held queue。** ready-Agent 的 native teardown 一定会 `keepInbox:false` 清空（4.1/4.3）；Fusion teardown 的 `keepInbox:true` 不能撤销。任何"跨优雅重启保留队列"的产品承诺在 rc.5 都不可实现；DEC-B3-14 若包含该语义，必须标记为 upstream limitation 或改写为"重启后从 durable decision 恢复 pending 事实、但 native inbox 已清空"的诚实描述。
8. **Q06 不受重新授权完全消除。** 即使新 Send 重新授权了 pending B/C/D，native 仍然"claim → pre-step 拒绝即消费"。只有当释放前所有可能被 claim 的 occurrence 都已 admitted（或已移除）时，Fusion 的 reject 才不会消费真实用户发生；否则 Q06 仍是真实安全 blocker。DEC-B3-13/14 的验收必须包含"释放时队首/next-step 含未 admitted 项"的负例。

### 6.5 建议的最小验收 oracle

| 编号 | 场景 | 期望 |
| :--- | :--- | :--- |
| R4A-01 | hold 期间 `session/prompt`（queue）新 Send | `agent/inbox/inserted` 可见；hold 不释放直到 durable admission 覆盖全部 pending；释放后 native claim 只执行 admitted 项 |
| R4A-02 | hold 期间 `session/prompt`（steer）新 Send | 同上；注意 composer 在 running=false 时实际总用 queue（submission-policy.ts:36） |
| R4A-03 | hold 期间 `session/updateQueue{kind:'edit'}` 一条已存在 occurrence | **不得**被当作新 Send 触发重新授权/释放 |
| R4A-04 | hold 期间 `session/updateQueue{kind:'steer'}` | Host 返回 `session/steer-unavailable`；UI 按钮禁用 |
| R4A-05 | 释放时队首是较早的非 admitted occurrence | 不得释放；若释放则记录该 occurrence 被消费的负例 |
| R4A-06 | 优雅重启（SIGTERM 走 fiber dispose） | pending inbox 被 canceled splice 清空；不得宣称队列跨重启保留 |
| R4A-07 | SIGKILL 后 resume | durable pending 由 projection 重建；无 `inserted` 重放；Fusion 必须扫描 inbox 而不是等事件 |
| R4A-08 | pre-step reject 一个 claimed batch | `turn/end{blocked}`；claimed 不 requeue、无 `discarded`、无 `user/message`；consumed-work 可解释 |
| R4A-09 | 非 Web 用户输入（SDK/ACP/headless）进入同一 Lead inbox | 按产品选择显式分类；不得因无 rpcId 而被静默当作内部残留删除 |
| R4A-10 | 两条独立排队 occurrence 的 id/rpcId | 保持原身份；不合并、不重排、不同文本不合并 |

## 7. 未证明与待决

| 项 | 状态 |
| :--- | :--- |
| 真实 Host/Chromium 行为 | 本审计只做源码推导；建议用 native harness 或真实 packed Host 验证 R4A-01～10 |
| Fusion worktree 当前实现 | 正在并发修改；本文件按函数名核对，不保证行号；第 6.4 节 5/6 条需要 lead 对照最新实现复核 |
| DEC-B3-13/14 文本 | 未入库；6.1-6.2 是对任务描述的解释，不是决策 |
| 跨版本 | 只审计 rc.5；其他版本可能不同，不得外推 |
| native Session log 的 claim 历史重建 | 本审计确认 durable splice 无消息 id、无 cause；是否存在其它公开 API 能重建 claimed 历史：未见（`consumed-work` 只做聚合判断） |

## 附录 A：关键源码索引

| 主题 | 文件:行 |
| :--- | :--- |
| Agent Send/Followup/Steer/Inject | AL/src/agent.ts:171-190 |
| Agent Cancel / keepInbox | AL/src/agent.ts:192-202；AG/src/runtime-types.ts:43-51 |
| Agent runMaintenance / wake latch | AL/src/agent.ts:204-257 |
| preStep / claim / pre-step waterfall / reject | AL/src/agent.ts:289-323、332-357、425-431、465-484 |
| Inbox 实现（clear/claim/append/prepend/replace/remove/splice/mutate） | AL/src/inbox.ts:96-173、185-231 |
| Inbox projection fold | AL/src/inbox.ts:26-64 |
| agent-loop teardown / ready / rollback | AL/src/index.ts:95-108、328-335、456-546、568-578、622-651、788-812 |
| Inbox/Agent 公开类型与事件 | AG/src/runtime-types.ts:43-51、74-146、190-273、275-431 |
| durable inbox 事件与投影类型 | AG/src/types.ts:39-57、103-122 |
| agent 事件 emit 语义 | AG/src/dispatch.ts:54-82、119-137 |
| consumed-work | AG/src/consumed-work.ts:33-59、61-108 |
| 消息 source 类型/构造 | LLM/src/message.ts:103-136、241-253 |
| Session user/message 与 turn/end | SES/src/types.ts:193-238、287-315 |
| Session 崩溃 repair | SES/src/repair.ts:60-107、202-212 |
| session/prompt Remote 与 source 构造 | SC/src/index.ts:461-492 |
| prompt admission（followup vs steer） | SC/src/commands.ts:321-413 |
| updateQueue handler / QueueAction | SC/src/commands.ts:442-519；SC/src/types.ts:143-151、353-363 |
| client queue 契约 | SC/src/client/contract/session.ts:87-124；SC/src/client/sessions/session.ts:243-323、365-368 |
| session-controller activity 广播 | SC/src/index.ts:243-246 |
| QueueDock 与 slot | UC/src/client/queue/QueueDock.tsx:105-137、191-320、392-413 |
| 全队列 steer 手势 | UC/src/client/input/hub.ts:283-306；UC/src/client/contract/draft-editor.ts:83-88 |
| 提交模式策略 / 默认 busy-Enter | UC/src/client/input/submission-policy.ts:18-39；UC/src/submission-settings.ts:11-18 |
| endpoint 枚举 / owner-only 分类 | LS/src/endpoint-classification.ts:33-38、39-251 |
| 优雅停机与信号 | CLI/src/profile-boot.ts:294-324；CLI/src/process-shutdown.ts:4、22-76 |
| 归档 stop 无 keepInbox | AG/src/archive-admission.ts:15-37 |

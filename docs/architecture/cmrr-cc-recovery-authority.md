# CMRR CC-01 恢复权威：未知原生事实的显式身份

| 属性 | 内容 |
| :--- | :--- |
| 状态 | **设计检查点（设计先行）；实现与 E1/E2 证据随本计划执行补记** |
| 范围 | F1（恢复案例的显式事实身份与确认边界）+ F7（Resume 的运行时准入与送达回执）+ R05（Sidekick 输入隔离/投毒历史防线，见第 5 节） |
| 权威 | SQLite 协作域是唯一业务权威；进程内观察只是观察，从来不是授权 |
| 约束 | 不做 schema 迁移；不自动重放、不新起 Sidekick；Activation ID 按发生实例不可变；不声明 E3/packed 证据 |

本文是 CC-01 F1/F7 的设计检查点，先于生产代码修改落盘，用来固定四个不能混淆的概念和逐发生场景的处置表。

## 1. 四层区分

| 层 | 含义 | 谁拥有 |
| :--- | :--- | :--- |
| **Truth（客观事实）** | 原生侧实际发生了什么：Activation 是否真的结束、Effect 是否真的送达 | 只能由原生观察（回调、回执、重启后的不可再验）获得；Host 不猜测 |
| **Authority（持久事实）** | SQLite 里记录的 effect/activation/case 状态 | 域事务唯一可写；`uncertain`/`cancelled`/`acknowledged` 都是事实状态而非决定 |
| **Decision（用户决定）** | 用户对恢复案例的确认（ack） | `confirmRecovery` 的可信命令事务；ack 记录用户接受了未知，不把未知改写成已知 |
| **Admission（行动准入）** | Resume / `markConverged` / legalActions 是否放行 | 每次按当时的 authority 集合重新计算，绝不信任单次写入的乐观标志 |

关键不变量：

- `uncertain` effect/activation 是持久事实，只能靠**原生观察到的确切结束**（`recordWithdrawnActivationEnd`）或**用户对显式枚举该事实的 case 的确认**来关闭；`cancelled` Activation 只表示原生生命周期确实结束，不表示外部效果被撤销。
- 恢复案例的确认只对它**显式枚举的 ID 集合**生效：`summaryJson.occurrence.effects`/`activations` 是确认的边界；历史上没有显式事实的 generic case 授权零个 ID（audit-only），永不吸收新出现的事实。
- `acknowledged` effect 状态 = 未知被保留（未知没有消失），只有该 case 拥有的 effect ID 集合可以改状态。
- 准入按**当前** `recoveryAuthority(tx)` 重算：effective（prepared/starting/started）、sent、unknown（未被已确认 case 枚举的 uncertain 集合）三者任一非空都不得放行 Resume/settled。

## 2. 逐发生场景处置表

| 场景 | 启动恢复 | 恢复案例 | 确认（ack） | `markConverged` | Resume 准入 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 仅未知 Effect | `uncertain` + `unknown-native-effect` | occurrence.effects=[id]，无重复 | 枚举命中才生效；ack 只写这些 effect 的 `acknowledged` | sent/unknown 任一非空 → `uncertain`，并在事务后开/复用 case | `unresolved` 拒绝 |
| 仅未知 Activation | `uncertain` + `unknown-native-activation` | occurrence.activations=[id] | 枚举命中才生效；activation 不写成 converged | 同上 | `unresolved`/`not converged` 拒绝 |
| 两者皆有 | `uncertain` + `unknown-native-effect` | 两个数组同时枚举 | 单一 case 绑定同一发生实例的全部 ID | 同上 | 同上 |
| 仍有 live（prepared/starting/started） | 按各步骤收敛（取消/冻结） | — | `effective` 非空 → 确认拒绝 | 直接返回，不写 settled | `still effective` 拒绝 |
| Stop | stopRequested 优先于一切 | 不再放行 | 拒绝 | 收敛到 stopped | `stopped` 拒绝 |
| 已 ack（历史确认） | 已确认 case 的显式 ID 从 unknown 集合剔除；durable `uncertain` activation 保持原样 | 相同 ID 的 open case 直接复用（dedupe by identity） | 同一命令幂等重放；新命令不重复记功 | 无未知 → 正常 `settled` | 合法新 pause→converge→resume 放行 |
| 已 ack + 新未知 | 新 ID 集合与旧 case 不同 → 旧 open case `superseded`，开新 case | 新 case 只枚举新 ID | 旧 case 的确认不得消费新事实 | 新 unknown 出现 → `uncertain` | 按当前集合拒绝 |

## 3. F7 Resume 准入与送达回执

- `resumeRuntimeDenial`（service 私有）：只查 `tearingDown` 与 `runtimeRevoked`；archive 清除仍走现有显式 Resume 合同，不并入。
- `resumeAdmissionOf(leadSessionId)`（coordinator）：`resumeDenial(tx, collaboration)` 的只读投影，供 `legalActions` 与 `resumeTx` 共享同一组否决条件；读取失败按拒绝处理。
- `resume` 结果新增 `delivery?: Promise<DispatchOutcome>`：durable 准入之后才发起原生 wake-up；可信命令路径 await 该回执，只有 `accepted` 或无需 wake 才报成功；`uncertain` 与未送达分别给出诚实文本。
- `resumeDeliverySettledTx`：除 `sent` 外允许 `intended` 的已知未送达失败；`uncertain`/`acknowledged`/`confirmed`/`failed` 终态永不改写；同时取消 committed interrupt handoff 并记录审计。
- `deliverResume`：`dispatchNativeEffect` 返回 `refused`/`cancelled` 时幂等调用 `resumeDeliveryFailed`（覆盖 finalize 返回 null 与发布前中止两类漏账）；`uncertain` 语义不变；失败路径在 finally 中释放句柄；任何意外异常记日志并冻结，不产出未处理 rejection。
- 重放：`resume-control:${commandId}` 的 interrupt effect 决定诚实回执——`confirmed` 才允许 `resumed:true`；`sent`/`intended`/`failed`/`uncertain` 一律 `resumed:false, replayed:true` 并说明原因，绝不二次 wake。
- 启动恢复：`committed` interrupt handoff 的 effect 为 `failed`/缺失 → handoff `cancelled`；effect `uncertain` → 保持 `uncertain`（不当作已送达）。

## 4. R05 Sidekick 输入隔离与投毒历史防线

R05 处理"用户直接向 Sidekick Session 注入输入"与"持久历史被投毒后冷恢复"两类威胁，范围与本文其余部分一致：不做 schema 迁移、不改上游、不自动生成替代 Activation、不在插件日志中携带用户内容。

- **rc.5 上游接缝**：`dsh-subagent` 的 `startActivation` 回执携带为子 Session 保留的初始 user 消息的确切 ID；`dsh-agent-loop` 在启动空闲 Agent 前从持久日志恢复 Session，其 append 观察者可以在 `buildRequest` 最终信号检查之前取消。Host 只使用这两条接缝，不做任何上游修改。
- **回执即证明**：start-activation effect 在确认时把该确切消息 ID 持久化在 `nativeReceipt` 中。`sidekickInitialMessageId` 只承认唯一一条 confirmed start-activation effect 的回执；回执缺失、为空或退化为 Session ID 本身时一律视为不可证明（fallback ID 不能证明提示词），绝不通过提示词文本或首行记录猜测。
- **自有历史校验**：`resume` 绑定与 Resume Activation 送达前，Host 重读冷加载的持久历史，要求其中 user 来源的 `user/message` 事件恰好一条且 ID 等于持久回执；任何不符（多出注入消息、初始消息缺失、读取失败）都使该精确 Session 进入进程内 quarantine，Resume effect 以固定的有界原因 `failed`，不投毒判断绝不依赖运行时缓存。
- **隔离围栏（同一精确 Session，无跨域扩散）**：quarantine 是进程内集合，成员 Session 的执行准入、审批请求/决定、`agent/pre-step` 原生观察者（拒绝任何从恢复的投毒历史发出的模型请求）、return/rework handoff 早期围栏同时生效；effect 检查点落账后才对已失败 Activation 的精确 Session 做 best-effort 的 `refuseSidekickInput`，运行时围栏永久保留。
- **不新增效果种类**：整个防线不引入任何新的 effect 类型，恢复语义沿用本文第 1–3 节的同一权威与准入模型；退休语义不变——历史绑定在成功退休后结束，隔离不退休、不替换、不重启 Sidekick。

## 5. 测试映射

| 测试 | 覆盖 |
| :--- | :--- |
| `cmrr-authority` 世界测试（activation-only + 暂停 + 重启 + 新 pause 恢复） | 表中"仅未知 Activation"与"已 ack + 新未知" |
| 已 ack 后新故障（未知 effect 辅助注入） | 旧 case 确认不得吸收新 ID |
| `cmrr-client` F7（pause 写失败 → runtimeRevoked → resume 拒绝 → 恢复后正常 pause/resume） | 运行时准入 + legalActions |
| `m6-control` intended-end（`resumeDeliveryFailed` 直达协调器） | committed interrupt 取消 + 零送达 |

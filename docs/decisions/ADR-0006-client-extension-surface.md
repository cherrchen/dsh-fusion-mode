# ADR-0006：M1 客户端扩展面与“不新增 Remote endpoint”的既有接口限制

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M1 基线；正式 Fusion UI 留待 M7） |
| Date | 2026-11-28 |
| Deciders | 项目维护者 + M1-D 实测 |
| Scope | client module 边界、模式选择面、刷新/重连语义、Stop 与审批入口的既有通道 |
| 需求基线 | [REQ-016](../requirements/dsh-fusion-preset.md)、[AC-21](../requirements/dsh-fusion-preset-acceptance.md) |
| 架构设计 | [ADD §11](../architecture/dsh-fusion-preset.md) |

## Context

M1-D 要求用真实 Client Module / Slot / Session Projection / Remote 机制建立最小客户端扩展骨架。实测 pin 的客户端装配后确认：

- 客户端模块由 web host 的 client-module scan 从 loader 行读取：包必须在 `exports["./client"]` 暴露浏览器产物、声明 `dsh.client`（`platform: 'web'`），且 loader 行必须挂在**裸包名**上（subpath 行永不成为 client row）。本仓库的 anchor 行即为此保留。
- 客户端模块就是在浏览器里运行的 Cordis 插件，可以用 `inject` 消费客户端服务（如 `locale`、`slots`、`sessions`、`remote`）。
- **客户端侧 Remote endpoint 不可由 out-of-tree 插件新增**：客户端 `$mount` 需要生成的 remote 产物，`registerRemoteEvents` 由应用静态 allowlist 控制；因此插件既不能声明新的 host→client forwarded 事件，也不能声明新的客户端→host 方法。
- 原生已有可复用的用户动作通道：`remote.session.cancel({sessionId})`（停止当前会话 turn）与 `remote.subagents.interruptByUser(childSessionId)`（中断子会话）；原生 `ui-approval` 负责审批卡片，且内置插件先注册、客户端 `$on` 无 prepend。
- 原生 `concept: agent preset selector` 与 `subagent catalog` 已能呈现“当前模式”和“当前活动的 Sidekick”。

## Decision

1. M1 客户端交付 **最小骨架**：`packages/client` 的浏览器模块在真实 client graph 中加载，并通过真实客户端 locale 服务注册自己的 namespace（可观测的注册证据 + 控制台标记），不冻结任何布局。
2. Fusion Mode 的 M1 用户可见面使用**原生客户端能力**：
   - 模式选择/展示由原生 `client-ui-agent-preset` 从 roster 驱动（E3 截图证实显示 `Fusion`）；
   - Sidekick 身份与活动状态由原生 subagent catalog 呈现（E3 证实出现 1 个子智能体与子会话）；
   - 刷新/重连只重读 projection，不触发模型请求、不创建 Agent（E3 断言 capture 与 session 数不增）。
3. **不实现**自绘审批面板、整体 Stop 按钮与角色视图：它们需要新的 Remote endpoint 或原生事件的 prepend 权，均受上述限制；属于 M7（客户端集成）范围，并需 M6 先冻结审批/停止的 host 合同。
4. M7 的实现路径记为前置条件：整体 Stop = 客户端组合调用 `session.cancel`（Lead）与 `subagents.interruptByUser`（Sidekick）；审批决策继续走原生 approval 链路，若要跨会话聚合则优先复用原生 Session state（`pendingInput` 含 `approval`）而不是新增事件。

## Alternatives Considered

- **DOM hack / iframe / 独立 Web App**：违反项目客户端组合原则，被否决。
- **自行注册 forwarded 事件或 remote**：out-of-tree 客户端不允许，且被应用 allowlist 拒绝；被否决（记录为上游接口缺口，见下）。
- **用 Lead 会话承载 Sidekick 审批 UI**：违反审批归属，被否决。
- **M1 就冻结正式 UI**：产品明确要求不提前冻结布局，被否决。

## Consequences

- M1 的 G1 对客户端项只能判定为“接口与装配验证通过、正式 UI 待 M7”；不得声称独立审批面板/整体 Stop 控件已经交付。
- 上游接口缺口（out-of-tree client 无法新增 remote/forwarded 事件）已记录，若 M6/M7 需要更优体验，应提交最小上游接口 ADR，而非绕过。
- 客户端 bundle 形状（CJS closure、module table、裸包名 anchor）继续由 `tests/client-bundle.spec.ts` 与 pack/compose 冒烟保护。

## Related Documents

- [ADR-0004](./ADR-0004-sidekick-independent-approval.md)
- [M1 验证报告](../reference/m1-verification-report.md)

> **后续效力说明（2026-11-29）**：M1 历史记录不变。整体 Stop 的客户端组合 cancel/interrupt 早期设想由 M6 [ADR-0026](./ADR-0026-user-control-seam-and-approval-holding.md) / [ADR-0027](./ADR-0027-control-convergence-and-steering.md) 的可信 Host 控制合同替代。M7 [ADR-0034](./ADR-0034-m7-native-first-client-ui.md) 允许在 Lead 区域呈现真实 Sidekick 审批，但不得伪造审批归属；不新增 out-of-tree Remote endpoint/forwarded event 的限制继续有效。

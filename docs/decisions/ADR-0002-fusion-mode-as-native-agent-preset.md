# ADR-0002：以原生 Agent Preset 注册独立 Fusion Mode

| 属性 | 内容 |
| :--- | :--- |
| Status | Accepted（M1 基线） |
| Date | 2026-11-28 |
| Deciders | 项目维护者（本次明确产品授权）+ M1 原生接口实测 |
| Scope | Mode 身份、注册机制、Preset 组合、模式隔离、Headless 降级 |
| 需求基线 | [REQ-019](../requirements/dsh-fusion-preset.md) |
| 架构设计 | [ADD §3.1、§10.4](../architecture/dsh-fusion-preset.md) |
| 路线图 | [M1](../roadmap/README.md) |

## Context

产品要求 Fusion Mode 与 DSH 既有 Standard Mode、PTC Mode 平级、独立，不允许退化为某个模式内的双 Agent 开关。M1 在固定 pin（DSH `0.2.2-rc.5`）上确认：

- pin 中的“模式”就是原生 **agent preset**：`PresetDefinition { id, name?, description?, order?, plugins }`，由 `ctx.agentPresets`（`AgentPresetRegistry`）注册、挂载、选择，并随 Session 头 `meta.agentPreset` 与 `agent-preset/selected` 事件持久化；客户端 `client-ui-agent-preset` 完全由 roster 数据驱动。
- 注册有两种原生入口：profile 中声明 `@deepseek-ai/dsh-agent-preset` 行（YAML），或在插件中调用 `ctx.agentPresets.register(definition)`；两者挂载子行的 `baseUrl` 都是 profile 目录，因此本包 subpath 可被子行解析。
- Standard / PTC 的差异就是 preset 的子行组合：PTC 在 preset 内挂 `@deepseek-ai/dsh-tool-executor-ptc` 取代根层 native executor。
- `headless` profile 不组合 preset registry，按 ADR 约定会“无该能力即无该行”。

## Decision

1. Fusion Mode 通过 **程序化原生产物** 注册：bundle patch 插入 `dsh-fusion-preset-mode` 行，该行注入 `agentPresets` 并调用 `ctx.agentPresets.register()` 注册两个 preset：
   - `fusion`（order 40，用户可见名称 `Fusion`）：Lead 角色组合；
   - `fusion-sidekick`（order 41，内部角色）：Sidekick 子 Agent 通过 `startActivation({ agentPreset: 'fusion-sidekick' })` 挂载。
2. 两个 preset 的子行各自拥有独立的：角色协议 system prompt 段、协作工具集、模型/Reasoning Effort 路由（`sidekick` 配置项）、PTC executor 呈现。
3. 协作工具只在 Fusion preset 的子行中注册。Standard、PTC、Minimal 及其他模式的 preset 与根层组合不变；合成冒烟对“插入行之外零差异”做硬断言。
4. 注册是 effect：卸载 `dsh-fusion-preset-mode` 行即退役两个 preset，不残留半挂载状态。
5. 无 preset registry 的 profile（shipped `headless`）中该行保持 pending，插件降级为“未安装该能力”，不修改该 profile 的其他行。

## Alternatives Considered

- **在 bundle patch 中静态插入 `@deepseek-ai/dsh-agent-preset` 行**：可行且更“零代码”，但 Mode 身份与组合只存在于 YAML，无法被单元测试直接断言，也无法把 Sidekick 路由作为部署配置注入；被否决为主方案，保留为等价实现说明。
- **在 Standard/PTC preset 内增加双 Agent 开关**：违反本次明确产品授权，被否决。
- **自建 mode 概念或客户端私有选择器**：与原生选择、持久化、投影重复，被否决。
- **向 headless 强行注入 preset registry**：超出 M1 范围且改变 shipped profile 语义，被否决。

## Consequences

- 会话持久化 `agentPreset: fusion`；恢复会话时由 preset 投影重建组合。
- 客户端 roster 将 `fusion` 列为 Custom 分组下的可选模式；`fusion-sidekick` 也会出现在 roster 中（M1 限制，M7 评估隐藏或自定义展示）。
- 无品牌图标/自定义 hero 位（M1 不做 UI 冻结）。
- 依赖 `@deepseek-ai/dsh-agent-preset-registry` 的公开 API；该包成为兼容合同的一部分（见兼容矩阵）。
- 合成冒烟与 `tests/patch.spec.ts` 的行断言必须随插入行更新（已更新）。

## Related Documents

- [ADR-0003](./ADR-0003-native-ptc-and-handoff-termination.md)
- [ADR-0004](./ADR-0004-sidekick-independent-approval.md)
- [M1 验证报告](../reference/m1-verification-report.md)
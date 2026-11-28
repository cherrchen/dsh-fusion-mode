<div align="center">

# 项目文档

中文 | [English](./README.en.md)

</div>

该目录保存 `dsh-fusion-mode` 的长期文档与工程知识。文档基线与工程初始化已完成（四包 pnpm workspace、单一发布包、DSH `0.2.2` 基线），**M1 尚未启动**：插件尚未实现，架构、接口与数据模型均为目标设计，须在锁定的 DSH 源码上验证。

## 文档地图

| 目录 | 用途 |
| --- | --- |
| [`roadmap/`](./roadmap/README.md) | 跨版本路线图、里程碑状态、版本编号口径与进度总账（唯一真源） |
| [`requirements/`](./requirements/README.md) | 产品、功能与非功能需求，以及功能/安全验收标准 |
| [`architecture/`](./architecture/README.md) | 目标架构、子系统设计与接口合同 |
| [`decisions/`](./decisions/README.md) | Architecture Decision Records（含立项决策基线） |
| [`plans/`](./plans/README.md) | 当前与已完成的单次任务实施计划 |
| [`development/`](./development/README.md) | 开发与实施工作流、验证层级与工程实践 |
| [`guide/`](./guide/README.md) | 用户指南：README 省略的操作细节与语义说明 |
| [`reference/`](./reference/README.md) | 稳定技术参考（当前为版本兼容矩阵与需求/决策/验收追踪矩阵） |
| [`troubleshooting/`](./troubleshooting/README.md) | 已知问题、诊断方法和解决方案 |

## 当前文档

| 文档 | 位置 |
| --- | --- |
| 路线图与进度总账（M1～M9、G1～G9） | [`roadmap/README.md`](./roadmap/README.md) |
| 需求基线（REQ / BR / NFR / OQ / ASM / RSK / DEP） | [`requirements/dsh-fusion-mode.md`](./requirements/dsh-fusion-mode.md) |
| 验收标准（AC-01～18、S-01～08） | [`requirements/dsh-fusion-mode-acceptance.md`](./requirements/dsh-fusion-mode-acceptance.md) |
| 系统架构与接口设计（ADD） | [`architecture/dsh-fusion-mode.md`](./architecture/dsh-fusion-mode.md) |
| 立项决策基线（DEC-001～048） | [`decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md`](./decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md) |
| DSH 版本兼容矩阵 | [`reference/dsh-compatibility-matrix.md`](./reference/dsh-compatibility-matrix.md) |
| 需求、决策与里程碑追踪矩阵 | [`reference/dsh-fusion-mode-traceability.md`](./reference/dsh-fusion-mode-traceability.md) |
| 实施与验证工作流 | [`development/implementation-workflow.md`](./development/implementation-workflow.md) |
| 文档迁移记录 | [`plans/completed/2026-11-28-docs-migration.md`](./plans/completed/2026-11-28-docs-migration.md) |

## 建议阅读顺序

首次接触项目，建议按 **需求基线 → 追踪矩阵 → 系统架构 → 验收标准 → 路线图** 的顺序阅读；日常开发与评审可直接通过追踪矩阵定位 `REQ` / `DEC` / `OQ` / `M` / `AC` 条目。

## 当前边界与状态

- **技术基线**：最低目标 DSH `0.2.2-rc.1`，开发 Pin `0.2.2-rc.5`；工程结构为 `contracts` / `host` / `client` / `bundle` 四包 pnpm workspace，对外只发布 `dsh-fusion-mode`。已验证范围、证据与限制见[版本兼容矩阵](./reference/dsh-compatibility-matrix.md)。文档中的插件工具名、TypeScript 类型与数据库表结构是工程设计合同，并非 DSH 官方内置 API 签名，实现前须在锁定源码上验证。
- **尚未验证的关键风险**：Sidekick 独立审批的原生权限调用链、整体 Stop 信号传播、新 Sidekick 首次激活的预绑定与上下文注入时机、客户端双角色输出流与面板扩展能力，以及真实模型下的成本与延迟表现。这些风险已纳入 M1 前置 Spike 与 M6/M7/M9 阶段门槛。
- **待立项确认事项**：仓库实际可用性、各模块负责人、UI 最终布局与只读计划展示策略、历史数据留存期限、真实模型测试预算与发布支持矩阵。
- **不修改上游**：本项目的全部产物为外部 DSH 插件/bundle，不得修改 `deepseek-harness` 仓库中的任何包。

## 基本原则

### Single Source of Truth

同一个项目事实不要在多个文档中独立维护。优先通过链接引用唯一真源：决策正文在 `decisions/`，需求与开放问题在 `requirements/`，里程碑状态在 `roadmap/README.md`，验收条目在验收标准中。

### 当前事实与未来设计分离

当前已经实现的系统状态，必须与 Proposal、Target Design 或未来规划明确区分。本项目尚未实现，任何架构与接口描述都不得被读作“已上线能力”。

### 文档与代码共同演进

实现变化导致文档事实失效时，应在同一变更中更新文档。

### 保存重要决策

重要架构和工程决策记录在 `decisions/`。立项阶段的 48 条产品与核心架构决策已固化为 [ADR-0001](./decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md)；实施期架构决策按[路线图](./roadmap/README.md)的计划另立 ADR。

### 保存开发计划

大型开发任务使用 `plans/active/`；任务完成后迁移至 `plans/completed/`，而不是直接删除。

## 语言

项目以中文文档为主。

所有 README 同时维护：

- `README.md`
- `README.en.md`

其中 `README.md` 为中文主版本。修改任意一个语言版本时，应检查另一个版本是否需要同步；如发生冲突，以中文版为准。

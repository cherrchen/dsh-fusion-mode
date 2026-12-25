<div align="center">

# Agent 笔记（note）

中文 | [English](./README.en.md)

</div>

本目录是后续 Coding Agent 长期沉淀项目知识的位置。

## 这里可以保存什么

- repository observations（仓库观察结论）；
- recurring implementation patterns（反复出现的实现模式）；
- compatibility notes（兼容性说明）；
- upstream integration notes（上游集成说明）；
- migration context（迁移背景）；
- Agent 容易反复重新发现的重要事实；
- 长期有效的代码考古结果。

核心判断标准：

> 只有后续 Agent 很可能需要重新发现，并且重新发现成本较高的知识，才值得放入本目录。

## 当前状态

- [doc-system-boundaries.md](./doc-system-boundaries.md) — 文档系统边界与唯一真源：Roadmap、Plan、ADR、CHANGELOG 四者各自的单一真相源职责与更新时机。
- [dsh-compat-contract.md](./dsh-compat-contract.md) — DSH 兼容性契约：allowlist 的唯一真源、`dshFusionPresetCompat` 门禁对测试的影响、`packages/host/src/compat/` 适配层规则、升级车道用法与容易踩的安静坑。
- [m2-durable-state-contracts.md](./m2-durable-state-contracts.md) — M2 持久化状态核心的必守事实：作用域、事务边界、Effect 写前日志、幂等键、Stop/恢复语义与常用验证入口。
- [m3-native-dual-agent-contracts.md](./m3-native-dual-agent-contracts.md) — M3 原生双 Agent 主链的必守事实：多 Activation 生命周期、五类 Handoff、原生 resume、Effect Dispatch、路由快照、Schema v3 与真实 Host 证据。
- [m4-communication-evidence-continuation.md](./m4-communication-evidence-continuation.md) — M4 通信池、工具证据与续接组装的必守事实：Schema v4 权威切换、发生身份、作用域引用、证据两轴、续接边界、修复补充与激活快照。
- [m5-global-plan-batch-acceptance.md](./m5-global-plan-batch-acceptance.md) — M5 Global Plan、批次委派快照、Task Progress、正式验收、Lead 自修复/同批返工、Global Acceptance 与 PF-05/PF-06 的必守事实：版本分离、快照不可变、证据资格、幂等与人工清理边界。
- [m6-user-control-approval-fallback.md](./m6-user-control-approval-fallback.md) — M6 用户控制、独立审批与 Runtime 兜底的必守事实：原生命令接缝、代际撤回与诚实收敛、审批记录与两阶段决议、恢复 Case、PF-07/PF-08 事件作用域、低内存构建与 rc.5 兼容基线。
- [m8-b2-native-ui-runtime-seams.md](./m8-b2-native-ui-runtime-seams.md) — M8-B2 后长期有效的 rc.5 原生 UI 运行时接缝事实：ApprovalCard Enter/Escape provenance、ordered PTC 审批序列化、projection 边界发布、Todo/Stats 口径与 nested sandbox 限制。

## 不应该存放什么

- 聊天记录备份；
- scratchpad；
- Chain of Thought；
- 临时 TODO；
- 每次任务的流水账。

## 双语要求

本目录下的所有正式文档必须中英双语：

```text
<name>.md       中文主版本（canonical）
<name>.en.md    英文副文档
```

例如未来创建：

```text
upstream-integration.md
upstream-integration.en.md
```

修改任意一个语言版本时，必须检查另一个版本是否需要同步；如发生冲突，以中文版为准。

不要为普通笔记自动创建空的 `.en.md` 文件，只有确定为正式知识文档时才成对创建。

## 推荐命名

使用小写中划线命名，例如：

```text
<topic>.md
```

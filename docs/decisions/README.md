<div align="center">

# 决策记录（Architecture Decision Records）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

Architecture Decision Records（ADR），用于记录重要架构与工程决策：

- Context（背景）；
- Decision（决策）；
- Alternatives（备选方案）；
- Consequences（影响）。

## 不应该存放什么

- 未形成决策的讨论或提案；
- 日常开发计划（放入 `../plans/`）。

## 当前状态

- [ADR-0001-dsh-fusion-mode-decision-baseline.md](./ADR-0001-dsh-fusion-mode-decision-baseline.md) — 立项决策基线：将 DEC-001～048 固化为可追溯的决策记录，区分已确认、候选与已替代方案（Accepted；项目立项评审待完成）。
- [ADR-0002-fusion-mode-as-native-agent-preset.md](./ADR-0002-fusion-mode-as-native-agent-preset.md) — 独立 Fusion Mode 以原生 Agent Preset 程序化注册，含模式隔离与 headless 降级（M1 冻结）。
- [ADR-0003-native-ptc-and-handoff-termination.md](./ADR-0003-native-ptc-and-handoff-termination.md) — 复用原生 PTC 呈现协作工具，并冻结 Handoff 两阶段终止与单调守卫合同（M1 冻结）。
- [ADR-0004-sidekick-independent-approval.md](./ADR-0004-sidekick-independent-approval.md) — Sidekick 独立审批走原生 `ask` 策略恢复 + 原生 UI，不自动批准、不转交 Lead（M1 冻结；产品化留待 M6）。
- [ADR-0005-ptc-evidence-and-sqlite.md](./ADR-0005-ptc-evidence-and-sqlite.md) — PTC 原始证据以会话事件配对，插件私有 SQLite 以 `node:sqlite` 承载（M1 冻结；完整索引留待 M4）。
- [ADR-0006-client-extension-surface.md](./ADR-0006-client-extension-surface.md) — M1 客户端只交付 client module 骨架；不新增 Remote endpoint 的既有接口限制与 M7 前置条件（M1 冻结）。
- 实施期其余架构决策（事务状态、通信池、Continuation、Runtime 兜底、打包发布等）仍未冻结；计划与编号映射见[路线图](../roadmap/README.md)。后续冻结按 `ADR-0007～0011` 顺延编号。

不要提前创建空的 ADR 文件；仅在做出真实决策时新增。

## 推荐命名

```text
ADR-0001-short-title.md
ADR-0002-short-title.md
```

编号递增，标题使用小写中划线。
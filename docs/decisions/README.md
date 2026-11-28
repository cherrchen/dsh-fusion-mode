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
- 实施期 10 项架构决策（原生双 Agent、事务状态、Handoff、通信池、Continuation、Stop/恢复、独立审批、Client 视图、Runtime 兜底、打包发布）尚未冻结；计划与编号映射见[路线图](../roadmap/README.md)。冻结时按 `ADR-0002～0011` 建档。

不要提前创建空的 ADR 文件；仅在做出真实决策时新增。

## 推荐命名

```text
ADR-0001-short-title.md
ADR-0002-short-title.md
```

编号递增，标题使用小写中划线。

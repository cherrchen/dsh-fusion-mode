<div align="center">

# 架构文档（Architecture）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

- Current Architecture（当前架构）；
- Target Architecture（目标架构）；
- 子系统设计（subsystem design）；
- 组件边界（component boundaries）；
- 数据流（data flow）；
- 接口（interfaces）。

## 不应该存放什么

- 需求（放入 `../requirements/`）；
- 决策记录（放入 `../decisions/`）；
- 实施计划（放入 `../plans/`）。

## 重要要求

不得将 Proposal 或 Target Architecture 描述成当前已经实现的系统事实。

描述未来设计的文档必须明确标注其状态。

## 当前状态

- [dsh-fusion-preset.md](./dsh-fusion-preset.md) — ADD：M1～M6 实现合同与后续目标架构；§11 为 M7 Native-first Client 目标设计。产品行为见 [UI/UX 设计规范](../requirements/m7-client-ui-design.md)。

区分 as-built 与目标设计；M7 原生接口仍须实测。

## 推荐命名

使用小写中划线命名，例如：

```text
<subsystem-or-topic>.md
```
- [m7-client-technical-design.md](./m7-client-technical-design.md) — M7 正式 Client 技术架构：Projection、命令、Sidekick pane、审批显示、Recovery、路由与模块边界（Foundation 冻结）。

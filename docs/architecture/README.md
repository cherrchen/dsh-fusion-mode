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

- [dsh-fusion-mode.md](./dsh-fusion-mode.md) — 目标架构与接口设计（ADD）：技术选型、模块职责、隔离域与生命周期、数据模型与 SQLite 存储、状态机、Handoff 协议、Sidekick 独立审批、工具/Ports/Remote 合同与工程目录（状态：设计稿，待评审；插件尚未实现）。

本文描述的是目标设计，不代表代码已实现或原生接口已实测。

## 推荐命名

使用小写中划线命名，例如：

```text
<subsystem-or-topic>.md
```

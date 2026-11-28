<div align="center">

# 技术参考（Reference）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

稳定的参考资料，例如：

- configuration reference；
- API reference；
- schemas；
- protocols；
- file formats。

## 不应该存放什么

- Proposal 或 Target Design；
- brainstorming 与临时讨论；
- 开发计划；
- 尚未确定的设想。

这里只放已经确定、相对稳定的事实性参考内容。

## 当前状态

- [dsh-compatibility-matrix.md](./dsh-compatibility-matrix.md) — DSH `0.2.2-rc.1` / `0.2.2-rc.5` 的实际验证结果、环境基线与未验证范围。
- [dsh-fusion-mode-traceability.md](./dsh-fusion-mode-traceability.md) — 需求（REQ）、决策（DEC）、开放问题（OQ）、里程碑（M1～M9）与验收（AC / S）的端到端追踪矩阵；条目正文分散在需求基线、决策基线与验收标准中。
- [m1-verification-report.md](./m1-verification-report.md) — M1 原生集成与独立 Fusion Mode 的验证报告：M1-A～D 判定、门禁结果、证据与已知限制；[证据索引](./m1-evidence-index.md) 为其可复现命令与原始断言目录。

## 推荐命名

使用小写中划线命名，例如：

```text
<topic>.md
```
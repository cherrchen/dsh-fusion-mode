<div align="center">

# 开发流程（Development）

中文 | [English](./README.en.md)

</div>

## 这里存放什么

- 环境搭建（environment setup）；
- 开发工作流（development workflow）；
- 测试（testing）；
- Lint；
- 格式化（formatting）；
- 构建（build）；
- 发布（release）；
- 调试（debugging）。

## 不应该存放什么

- 稳定技术参考（放入 `../reference/`）；
- 需求、架构或计划。

## 当前状态

- [implementation-workflow.md](./implementation-workflow.md) — M1 起的实施与验证工作流：上下文对齐、测试先行、E0～E4 分层回归、证据归档、遇阻提案与仓库门禁。

构建、测试、打包门禁以 `package.json` 脚本为准，完整门禁顺序见根目录 [`AGENTS.md`](../../AGENTS.md)。

## 已确定的工具链事实

- 包管理器：pnpm（`11.25.0`）。
- 语言与构建：TypeScript（strict，独立 host/client 两个 face）+ tsdown（逐入口 ESM bundle）。
- 门禁：oxlint、`tsc --noEmit`、vitest、组合冒烟、打包门禁、文档检查、兼容性契约检查。

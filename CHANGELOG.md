<div align="center">

# Changelog

中文 | [English](./CHANGELOG.en.md)

</div>

本文件记录每个**已发布**版本对使用者可见的变更。

- 格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。
- 安装方式、受支持的上游运行时与已知限制见 [README](./README.md)。
- 每个版本的实施证据、编号口径与发布状态见[路线图 §进度总账](./docs/roadmap/README.md#进度总账)；GitHub Release 的正文由 `scripts/release-notes.mjs` 从 commit 历史生成，是本文件之外的完整原始清单。

## [Unreleased]

### Added

- pnpm workspace 工程结构：`packages/contracts`、`packages/host`、`packages/client` 与唯一发布包 `packages/bundle`；各包可独立 typecheck/build，`tests/workspace.spec.ts` 固定依赖方向与无环约束。
- `docs/reference/dsh-compatibility-matrix.md`：记录 DSH `0.2.2-rc.1` / `0.2.2-rc.5` 的实际验证结果、证据范围与未验证项。
- 项目定名 `dsh-fusion-preset`：DSH 异构双 Agent 协作插件（Lead + Sidekick）的 out-of-tree 插件工程。包含 bundle 三行（`dsh-fusion-preset-compat` 启动门禁、`dsh-fusion-preset-service` 宿主服务行、`dsh-fusion-preset-client` 裸包名 client 图锚点）、host/client 分半构建、DSH 兼容性代码契约（精确版本 allowlist、混装/缺包/不支持三态判定、`warn` 升级车道）、组合冒烟与打包门禁、CI / release / upgrade / diag 工作流、lefthook 本地钩子，以及双语 README / CHANGELOG。
- 文档基线：需求、架构、验收、决策与追踪矩阵迁入 `docs/` 九分区，路线图记录 M1～M9 里程碑与 AC / S 验收门槛。

### Changed

- 插件与开发工具链的 Node.js 最低版本升至 `24.22.3`，覆盖 SQLite 迁移前备份所需的 `DatabaseSync.serialize()`。

- DSH 基线调整为最低目标 `0.2.2-rc.1`、开发 Pin `0.2.2-rc.5`，Cordis `4.1.0`，Node `>=24.9.0`；同步 allowlist、peer、lockfile、CI 矩阵、升级脚本与文档。
- 发布包改为由 `packages/bundle` 构建；tsdown 将私有 workspace 包内联，tarball 不再依赖私有包；`pack:check` 与冒烟只针对该产物。
- 组合冒烟扩展为安装、加载、禁用、卸载四个生命周期阶段。

> 协作功能尚未实现；`packages/host` 与 `packages/client` 仍为可运行的插件骨架。M1 原生接口 Spike（M1-A～D）通过前，不承诺任何协作能力或性能收益。

# 2026-11-28 项目更名：dsh-plugin-scaffold → dsh-fusion-preset

> 状态：已完成（2026-11-28）

## 背景

此前的[文档迁移](./2026-11-28-docs-migration.md)已把四卷 `dsh-fusion-preset` 文档并入 `docs/` 九分区，但根 README、`package.json`、运行时标识符与 Agent 笔记仍保留脚手架身份。本任务把项目身份、包名与全部运行时标识符统一到 `dsh-fusion-preset`，并让 README 如实描述“设计基线已建立、协作行为尚未实现”的当前状态。

## 决策

- **包名**：`dsh-fusion-preset`（裸包名，用户确认）。
- **仓库地址**：`git+https://github.com/cherrchen/dsh-fusion-preset.git`。
- **完整标识符改名**（用户确认）：不保留旧名兼容层；当前 `v0.0.0` 未发布，无需兼容过渡。
- **README 重写**：以项目简介、当前边界、标识符、安装/验证组合、文档导航为主，不复制需求或架构细节。

## 变更映射

| 项目 | 旧值 | 新值 |
| :--- | :--- | :--- |
| npm 包名 | `@dsh-electron/dsh-plugin-scaffold` | `dsh-fusion-preset` |
| 仓库 URL | `git+https://github.com/cherrchen/dsh-plugin-scaffold.git` | `git+https://github.com/cherrchen/dsh-fusion-preset.git` |
| patch 行 id | `dsh-plugin-scaffold-compat` / `-service` / `-client` | `dsh-fusion-preset-compat` / `-service` / `-client` |
| patch 行 specifier | `@dsh-electron/dsh-plugin-scaffold/{compat,service}` 与裸包名 | `dsh-fusion-preset/{compat,service}` 与裸包名 |
| 兼容性门禁服务 | `dshPluginScaffoldCompat` | `dshFusionPresetCompat` |
| 宿主服务 | `dshPluginScaffold` | `dshFusionPreset` |
| 升级车道开关 | `DSH_PLUGIN_SCAFFOLD_COMPAT` | `DSH_FUSION_PRESET_COMPAT` |
| Connection 通道 | `/dsh-plugin-scaffold` | `/dsh-fusion-preset` |
| 冒烟临时目录 | `dsh-plugin-scaffold-smoke` | `dsh-fusion-preset-smoke` |
| 打包产物 | `dsh-plugin-scaffold-0.0.0.tgz` | `dsh-fusion-preset-0.0.0.tgz` |

## 涉及范围

- `package.json`：`name`、`description`、`repository.url`。
- `cordis.patch.yml`、`tsdown.config.ts`。
- `src/`：`index.ts`、`service.ts`、`compat.ts`、`contract.ts`、`client/index.ts`、`compat/dsh-version.ts`。
- `tests/`：`compat.spec.ts`、`client-bundle.spec.ts`、`patch.spec.ts`、`support/compat.ts`。
- `scripts/`：`check-pack.mjs`、`smoke-compose.mjs`、`upgrade-dsh.mjs`、`install-lefthook.mjs`、`lib/dsh-runtime.mjs`（该目录名 `lib` 在首次批量替换时被误排除，冒烟因此暴露问题后补改）。
- `.github/workflows/upgrade.yml`。
- `README.md` / `README.en.md`（重写）、`CHANGELOG.md` / `CHANGELOG.en.md`、`AGENTS.md`、`.agent/note/` 中的标识符。
- `docs/plans/completed/2026-11-28-docs-migration.md` 的“后续”改为指向本计划；该迁移记录中的原始脚手架名称作为历史保留。
- 需求 `OQ-020`、`DEP-005`、追踪矩阵与路线图：把“npm scope / 仓库地址待定”同步为已定包名 `dsh-fusion-preset`（unscoped）与 `package.json` 中的仓库地址；负责人仍为待确认项（npm 包名可用性于 2026-11-28 验证后关闭 OQ-020）。

## 验证

| 检查 | 结果 |
| :--- | :--- |
| `pnpm compat:check` | PASS：allowlist、开发 pin、已安装树一致 |
| `pnpm docs:check` | PASS：0 errors / 0 warnings |
| `pnpm verify:all` | PASS：lint、typecheck、build、test（39 passed，1 skipped）、组合冒烟（17 passed）、`pack:check`（19 members）、`smoke:packed`（17 passed） |
| 旧标识符扫描 | 0 处残留（历史迁移记录中的旧名除外；`scripts/lib` 已补改） |
| 打包产物 | `dsh-fusion-preset-0.0.0.tgz` |
| 组合行 | `dsh-fusion-preset-compat` / `-service` / `-client` 均通过真实 `dsh plugin add` 与打包产物冒烟 |

## 残留

- 协作行为尚未实现，`service.ts` 仍为占位服务、客户端 `apply` 为空。
- 代码与文档的 DSH 基线仍不一致：代码 allowlist 为 `0.2.1-rc.2`，文档目标为 `0.2.3-alpha.2`，由 M1 的 OQ-001 处理。
- `LICENSE` 的版权人未改（不属于项目标识改名范围）。

## 后续

- 2026-11-28：DSH 基线、Monorepo 结构与发布包形态由[项目初始化计划](./2026-11-28-monorepo-and-dsh-baseline.md)继续调整；本记录中的旧基线与单包结构仅代表当时的中间状态。
- 2026-11-28：查询 npm registry（`https://registry.npmjs.org/dsh-fusion-preset` 返回 404），确认无同名包；OQ-020 已关闭，负责人与阶段启动授权继续保留在 DEP-005。

# 构建与发布流水线（低内存）

> 状态：M6-R（2026-11-29）。本文件是"如何构建发布包"的唯一现行说明；决策背景见 [ADR-0032](../decisions/ADR-0032-low-memory-modular-declarations.md)。

## 1. 设计目标

发布包 `dsh-fusion-preset` 由三个私有 Workspace 包组装而成，但构建过程必须在 **8GB 物理内存** 的开发机上稳定完成。原实现用 rolldown-plugin-dts 一次性打包五个包的声明图，实测需要数 GB 常驻内存并触发 V8 abort（SIGABRT / exit 134，非 OS OOM Killer）：

| 旧构建实验 | 结果 |
| :--- | :--- |
| 默认堆（约 2.2GB） | `FATAL ERROR: Reached heap limit`，max RSS ≈ 1.93GB 即 abort |
| 4 / 6 / 8GB 堆 | 全部 abort（8GB 机器无法同时提供声明图所需常驻内存与系统内存） |
| 单入口 probe（仅 `src/service.ts`） | 同样 abort（不是入口数量问题） |
| stub 掉 M6-F 模块 / isolatedDeclarations | 同样 abort |
| 清理泄漏 Chrome、释放内存后重试 | 同样 abort |

结论：内存热点在"全量声明打包"本身，因此正式放弃它，改为 **JS Bundling + 模块化 tsc 声明装配**。

## 2. 流水线

根构建是拓扑有序的串行流程，每条命令都是独立子进程：

1. `node scripts/sync-bundle-metadata.mjs` — 同步 bundle 元数据。
2. `node scripts/clean-artifacts.mjs` — 删除 `packages/*/dist` 与 `packages/bundle/lib`（每次构建都从零开始，杜绝陈旧产物）。
3. `pnpm -r --workspace-concurrency=1 run build`：
   - `contracts`：`tsc -p tsconfig.build.json` → `dist/*.d.ts`；
   - `host`：同上；
   - `client`：同上；
   - `bundle`：`node ../../scripts/build-bundle.mjs`，再拆成四个顺序子进程：
     a. `clean-bundle-lib`；
     b. `tsdown --face host`（仅 JS；`dts: false`）；
     c. `tsdown --face client`（仅 JS closure factory；`dts: false`）；
     d. `assemble-declarations`（复制并重写声明）。

`DSH_FUSION_BUILD_HEAP_MB` 保留为子进程堆预算，默认 **1536MB**（实测足够，见 §4）；不再把 8192MB 当作默认需求。

## 3. 声明装配规则

`scripts/assemble-declarations.mjs`：

1. 只读取三个 Workspace 的 `tsc` 输出（`dist/**/*.d.ts`），复制到 `packages/bundle/lib/types/{contracts,host,client}/`，保留原始模块目录结构。
2. 用 TypeScript AST 逐文件定位 import / export / import-type 的字符串字面量，按精确 offset 替换：
   - 私有 `@dsh-fusion-preset/*` → 包内相对路径（映射遵循各 Workspace 的 `exports` 合同）；
   - 源码扩展名 `.ts/.tsx` → `.js`；
   - 文档注释中的私有模块名 → 公开包名。
3. 生成七个轻量公开入口声明（`lib/index.d.ts` 等），re-export 对应模块，公开 API、泛型、模块增强与依赖关系原样保留。
4. 写完后校验：无私有 specifier、无源码扩展名、无绝对路径、每个相对引用都在包内可解析、每个外部类型依赖都在 `peerDependencies`/`dependencies` 中声明。

不创建全项目 TypeScript Program，不引入第二个声明 bundler，不手写或生成与实现不一致的声明。

## 4. 实测数据（8GB macOS，M6-R 验收）

| 指标 | 值 |
| :--- | :--- |
| 物理内存 | 8GB（构建前空闲约 0.9GB） |
| 冷构建（含 pnpm 调度） | **4.29s**，进程树 max RSS **391MB**，exit 0 |
| 重复构建 | 3.92s，max RSS 393MB，exit 0 |
| 代码变更后重建 | 3.96s，max RSS 390MB；新导出的标记出现在声明中，回滚后旧标记为 0（无陈旧内容） |
| bundle 内部阶段 | clean 29ms · js-host ~150–250ms · js-client ~120ms · declarations ~240ms |
| 声明装配峰值 | maxRSS ≈ 150MB |
| 声明文件 | 59 个模块声明 + 7 个公开入口 = **66 个 `.d.ts`** |
| Tarball | **236,312 bytes**（231KB），88 个成员 |

## 5. 发布合同门禁

- `pnpm pack:check`：必需成员、全部 JS/DTS exports、cordis.patch 模块、JS 相对引用闭包、**声明相对引用闭包**、外部类型依赖已声明、无私有 Workspace specifier、无源码扩展名、无绝对路径。
- `pnpm types:packed`：仓库外独立临时项目安装真实 Tarball + 固定版本 Peer Dependencies（`skipLibCheck` 关闭），严格 TypeScript Consumer 编译七个公开入口、代表性 Host/Contracts/Client 类型与 Cordis/DSH 模块增强；上游声明诊断单独记录，本包诊断一律失败。
- `pnpm verify:all`、CI `verify` 与 Release 流程都执行上述两项。

## 6. 本地源码安装（`prepare`）

仓库根 `package.json` 的 `prepare` 生命周期脚本会在本地 `pnpm install` 后执行 `node scripts/prepare-workspace.mjs`，在仓库根运行 `pnpm run build`。因此全新 checkout 只需 `pnpm install`，即可直接把 `packages/bundle` 作为本地源码目录安装：

```sh
pnpm install
dsh plugin --profile web add /abs/path/to/repo/packages/bundle
```

- `GITHUB_ACTIONS=true` 时默认跳过隐式构建（各 CI lane 按需显式构建）；设置 `DSH_FUSION_PREPARE=1` 可强制运行。
- 修改源码后需重新执行 `pnpm build`（或 `pnpm run prepare`），再重新执行 `dsh plugin add`。
- 剩余限制：`packages/bundle` 自身仍没有自包含的 `prepare`，从 GitHub 等 git 源直接安装源码仍不支持——git 托管安装不会触发仓库根的 workspace 构建，且 pnpm 默认会拦截依赖构建脚本（`allowBuilds`/`onlyBuiltDependencies`）；请使用 npm 包或 tarball。

## 7. 已知限制

- `types:packed` 需要访问 npm registry（与 `smoke:packed` 相同的环境前提）。
- 声明重写依赖 Workspace `exports` 合同；合同变化时装配脚本与 pack:check 会失败，必须在同一变更中更新映射。
- 发布包因此包含约 66 个模块化声明文件而非单个打包文件；这是为低内存可复现构建支付的体积成本（Tarball 仍约 231KB）。

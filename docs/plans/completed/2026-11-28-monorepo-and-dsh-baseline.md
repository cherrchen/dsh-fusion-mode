# 项目初始化：Monorepo 迁移与 DSH 0.2.2 基线调整

> 状态：已完成（2026-11-28）
>
> 本计划属于项目初始化，不设置阶段编号，不启动 M1，不实现双 Agent 协作业务，不发布 npm 包或创建 Release。

## 目标

1. 把单包脚手架迁移为 ADD §13 确定的 pnpm workspace 小型 Monorepo：`contracts`、`host`、`client`、`bundle`。
2. 对外仍只发布一个包 `dsh-fusion-preset`；`packages/bundle` 是唯一发布与安装入口。
3. 将最低目标兼容版本设为 DSH `0.2.2-rc.1`（含），开发 Pin 设为 `0.2.2-rc.5`，并同步依赖、peer、门禁、lockfile、CI 与升级脚本。
4. 保留兼容门禁、原生装配与组合/打包冒烟；补足安装、加载、禁用、卸载验证。
5. 同步 README、ADD、Roadmap、兼容性合同、AGENTS、CHANGELOG 与版本矩阵。

## 交付结构

```text
package.json                     # private workspace root：脚本、engines、devDeps
pnpm-workspace.yaml              # packages/*
tsconfig.base.json               # 共享 strict 配置与 workspace paths
packages/
  contracts/    @dsh-fusion-preset/contracts   零依赖：CHANNEL、包名、服务形状
  host/         @dsh-fusion-preset/host        兼容门禁、宿主服务、DSH 适配 seam
  client/       @dsh-fusion-preset/client      浏览器模块与 UI seam
  bundle/       dsh-fusion-preset              唯一发布包：装配入口、patch、tsdown 产物
tests/                                      兼容性、patch、client、workspace 边界
scripts/                                    构建、兼容检查、打包、组合/生命周期冒烟
```

依赖方向：`contracts ← host ← bundle`、`contracts ← client ← bundle`；`host` 与 `client` 互不依赖。`tests/workspace.spec.ts` 以测试固定该方向、无环与单一发布包。

## 实施内容

### DSH 基线

- `SUPPORTED_DSH_RELEASES = ['0.2.2-rc.1', '0.2.2-rc.5']`，新增并导出 `MINIMUM_COMPATIBLE_DSH_RELEASE = '0.2.2-rc.1'`。
- 根 `devDependencies` 全部 DSH 包升至 `0.2.2-rc.5`，Cordis 升至 `4.1.0`；`engines.node` 改为 `>=24.9.0`。
- bundle 的 DSH peer 为 `0.2.2-rc.1 || 0.2.2-rc.5`，Cordis peer 为 `~4.1.0`。
- 更新 `pnpm-workspace.yaml` 的 release-age 豁免与 `pnpm-lock.yaml`。
- 适配 `pluginPackageRoot`：源码态以 pnpm workspace 根为私有边界，安装态回退到 bundle 根，避免把根 devDeps 误判为宿主副本。

### 工程与构建

- 根 package 改为 private workspace；`build` 先同步 bundle 的 README/CHANGELOG/LICENSE 副本，再按拓扑顺序构建四包。
- contracts/host/client 使用独立 `tsconfig.build.json` 输出 `dist/`；bundle 用 tsdown 输出 ESM 宿主面、CJS 浏览器面与自包含 `.d.ts`。
- tsdown 将私有 workspace 包内联；bundle 的 `dependencies` 为空，tarball 不依赖私有包。
- `packages/bundle` 的 README/CHANGELOG/LICENSE 是构建时从根同步的副本（gitignored），根文件仍是唯一真源。

### 脚本与 CI

- `compat:check`：允许列表读 host 合同，peer 读 bundle，开发 Pin 读根，并校验单一发布包、私有根与最小版本。
- `pack:check`：只打包 `packages/bundle`，校验成员、exports、patch 引用、包内相对 import 与私有包泄漏。
- `smoke:compose`：安装 bundle 目录，断言三行；新增从 `dsh.profile.bundles` 移除后的禁用、恢复、`dsh plugin remove` 卸载与 profile 清理。
- `smoke:packed`：对 bundle tarball 复跑同一套组合/生命周期冒烟。
- `upgrade-dsh`、`list-dsh-releases`、`bump-version`、`release-notes` 路径适配；CI/Release/Upgrade/Diag 的 Node 版本升至 `24.9.0`，发布只针对 `packages/bundle`。

### 文档

- README：单一发布包、四包结构、DSH `0.2.2` 要求、安装需先构建、生命周期验证与限制。
- ADD：技术基线更新，标注 §13 的当前落地状态与目标结构差异。
- Roadmap：新增“工程初始化”总账行，M1 进入条件与 G1 更新为 `0.2.2` 基线。
- 新增 `docs/reference/dsh-compatibility-matrix.md`：区分最低目标、开发 Pin、已验证范围与未验证项。
- 需求 SRC-02 / OQ-001 / §12.2、AGENTS、`.agent/note/`、CHANGELOG 同步；P0 `0.2.3-alpha.2` 结论保留为历史证据。

## 验证结果

### `0.2.2-rc.5`（开发 Pin，macOS arm64）

| 检查 | 结果 |
| :--- | :--- |
| `pnpm compat:check` | PASS：allowlist / peer / dev pin / 安装树一致 |
| `pnpm typecheck` | PASS：contracts、host、client、bundle 四包独立 `tsc --noEmit` |
| `pnpm build` | PASS：contracts/host/client `dist` + bundle `lib`（ESM/CJS/d.ts） |
| `pnpm test` | PASS：4 个测试文件，52 passed，1 skipped |
| `pnpm smoke` | PASS：真实 `dsh plugin add`，组合 + 禁用 + 卸载共 30 项 |
| `pnpm pack:check` | PASS：19 个成员，exports / patch / 相对 import / 私有包泄漏检查通过 |
| `pnpm smoke:packed` | PASS：同一套 30 项冒烟，针对打包 tarball |

### `0.2.2-rc.1`（最低目标）

| 检查 | 结果 |
| :--- | :--- |
| 独立 DSH `0.2.2-rc.1` 工作副本 + `pnpm verify:all` | PASS：lint / 四包 typecheck / build / 52 单测 / 组合+禁用+卸载 30 项 / 打包 19 成员 / 打包冒烟 30 项 |
| 原生 Agent / 真实 Web 行为矩阵 | 未在该版本运行；证据范围已在兼容矩阵中标注 |

## 退出验收

- [x] `packages/contracts`、`host`、`client`、`bundle` 依赖方向正确，无循环依赖（`tests/workspace.spec.ts` 12 项断言）。
- [x] Host、Client、Contracts 可分别执行 typecheck 与 build。
- [x] 仅生成一个用户安装包 `dsh-fusion-preset`；tarball 不含私有 workspace 包依赖。
- [x] 根 dev pin、bundle peers、allowlist、lockfile、CI 矩阵一致。
- [x] `compat:check`、`lint`、`typecheck`、`build`、`test`、`smoke`、`pack:check`、`smoke:packed`、`docs:check` 通过。
- [x] 目标 DSH `0.2.2-rc.5` 下实际打包产物可安装、加载、禁用、卸载。
- [x] 记录 `0.2.2-rc.1` 与 `0.2.2-rc.5` 的实际测试结果、限制与未验证平台。
- [x] 文档无旧脚手架结构/旧基线矛盾；计划归档。

## 剩余问题

- 尚未在真实 Web 启动、真实模型、原生 Agent 生命周期上验证；Windows/Linux 未验证。
- `0.2.2-rc.1` 已跑完整 `verify:all`，但原生 Agent 行为、真实 Web 与真实模型仍未验证。
- `packages/bundle` 没有 `prepare`，GitHub 源码直装路径尚未支持；本地安装前必须 `pnpm build`。
- npm 包未发布，M1 未启动；本计划不改变任何协作产品行为。

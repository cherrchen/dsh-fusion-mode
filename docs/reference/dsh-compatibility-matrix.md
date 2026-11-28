# DSH 版本兼容矩阵

> 状态：初始化基线（2026-11-28）
>
> 本文档记录 `dsh-fusion-mode` 对 DSH 版本的实际验证结果。它不是“支持范围”的承诺：`SUPPORTED_DSH_RELEASES` 是精确版本 allowlist，版本号落在下限之上并不代表兼容。

## 结论

| DSH 版本 | 角色 | 实际验证 | 结果 | 证据范围与限制 |
| :--- | :--- | :--- | :--- | :--- |
| `0.2.2-rc.5` | 开发 Pin（完整矩阵） | `pnpm compat:check`、`pnpm verify:all`、`pnpm smoke:packed` | **PASS** | macOS arm64；lint / 四包 typecheck / build / 52 单测 / 组合+禁用+卸载 30 项 / 打包 19 成员 / 打包冒烟 30 项 |
| `0.2.2-rc.1` | 最低目标兼容版本 | 在独立的 DSH `0.2.2-rc.1` 环境中执行完整 `pnpm verify:all`，并对打包产物执行 `smoke:packed` | **PASS** | lint / 四包 typecheck / build / 52 单测 / 组合+禁用+卸载 30 项 / 打包 19 成员 / 打包冒烟 30 项；真实 Web 与原生 Agent 行为仍未验证 |
| 其他 `0.2.2` 版本 | 未验证 | 运行时门禁判定为 `unsupported` | **拒绝启动** | 精确 allowlist，不做范围推断 |
| `0.2.1` 及更早 | 不支持 | 门禁拒绝 | **拒绝启动** | 低于最低目标 |
| `0.2.3-alpha.2` | 历史 P0 基线 | 早期 P0 调研与 Spike | **仅历史证据** | 不属于当前开发基线，不改变支持清单；不得把其结论当作当前版本的验证结果 |

## 环境与依赖基线

| 项 | 值 |
| :--- | :--- |
| Node.js | `>=24.9.0`（DSH `0.2.2` 的 `engines` 下限） |
| pnpm | `11.25.0` |
| 验证平台 | macOS arm64、Node `24.18.0`（本地）；CI 使用 Node `24.9.0` |
| Cordis | `4.1.0`（DSH `0.2.2` 声明 `~4.1.0`） |
| 最低目标 DSH | `0.2.2-rc.1` |
| 开发 Pin | `0.2.2-rc.5` |
| 运行时门禁 | `packages/host/src/compat/dsh-version.ts` 的 `SUPPORTED_DSH_RELEASES = ['0.2.2-rc.1', '0.2.2-rc.5']` |
| peer 声明 | 每个 DSH peer 均为 `0.2.2-rc.1 \|\| 0.2.2-rc.5`，不写宽范围 |

## 验证方法

### 开发 Pin（`0.2.2-rc.5`）

```sh
pnpm install
pnpm compat:check
pnpm verify:all
```

其中 `pnpm verify:all` 覆盖 lint、四包 typecheck、四包 build、单测、组合/生命周期冒烟、打包门禁与打包冒烟。

### 最低版本（`0.2.2-rc.1`）

在一个独立的临时目录安装 DSH `0.2.2-rc.1`，把仓库复制为该基线的工作副本（devDependencies 与 release-age 豁免改为 `0.2.2-rc.1`），然后执行完整门禁：

```sh
pnpm install --no-frozen-lockfile --config.minimumReleaseAge=0
pnpm verify:all
```

另用该版本的 CLI 对打包产物单独执行生命周期冒烟：

```sh
DSH_CLI=/path/to/rc1/node_modules/@deepseek-ai/dsh/lib/bin.js pnpm smoke:packed
```

冒烟使用独立 `$DSH_HOME` 与打包 tarball，因此验证的是真实安装产物，而不是仓库内的链接检出。临时环境还需要允许 `koffi`、`node-pty`、`@deepseek-ai/dsh-subprocess-local` 的构建脚本。

## 已验证内容

- 宿主版本门禁：`unsupported` / `mixed` / `incomplete` 的拒绝路径，以及 `supported` 放行路径。
- 组合结构：三行 patch 的 id、顺序、启用状态与模块归属；除插件行外不改变上游行。
- 生命周期：安装、加载、从 profile 的 `dsh.profile.bundles` 移除后禁用、`dsh plugin remove` 卸载。
- 打包：tarball 成员、`exports` 目标、patch 引用的模块、packed 产物冒烟。
- 工程边界：四包依赖方向、无循环依赖、单一发布包、bundle 不引用私有 workspace 包。

## 尚未验证

- Windows、Linux、SSH/WSL、multi-root 等工作区/平台差异。
- 真实 Web 启动与浏览器中的角色视图、独立审批面板与整体 Stop。
- 原生 Agent/Subagent 生命周期、模型路由、Handoff、Compaction 与真实模型行为。
- npm 发布、GitHub Release 与真实用户安装链路。

## 维护规则

- 版本差异只放在 `packages/host/src/compat/`；业务代码不做版本判断。
- 提升支持版本必须同时更新：`SUPPORTED_DSH_RELEASES`、`packages/bundle/package.json` 的每个 DSH peer、根 `devDependencies` 的开发 Pin、`pnpm-workspace.yaml` 的 release-age 豁免，以及本矩阵。`pnpm compat:check` 在漂移时失败。
- 未实测的版本不得仅因“版本号满足下限”而加入 allowlist；升级车道的绿灯只是“可以支持”的证据，不是授权。

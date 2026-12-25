<div align="center">

# SP-01 原生模型选择器隔离 PoC

中文 | [English](./README.en.md)

</div>

本目录是 **FC-06 / SP-01** 的隔离运行证据装置，属于**测试基础设施**，不是 M8-B 产品代码，也不得安装进任何正式 profile。

它回答的问题只有一个：在**精确 DSH `0.2.2-rc.5`** 上，Fusion 能否通过真实原生注册机制把 Lead / Sidekick 条目挂进原生模型菜单，并在真实 Chromium 中观察到菜单渲染、角色独立配置、普通 Session 零污染、原生入口与权限选择器不变、其他插件扩展不被破坏、键盘/关闭/焦点语义、卸载还原与零真实 Provider 请求。

## 组成

| 文件 | 作用 |
| --- | --- |
| `run.mjs` | Runner：按组合使用隔离 `DSH_HOME`，安装参考 Fusion tarball 与 PoC bundle，启动真实 Web Host，持有 Managed Browser / RunContext / Lease，串行执行 standard / fusion 两个组合，最后移除 PoC bundle 观察 live unload，汇总证据并清理 |
| `drive.mjs` | 浏览器驱动：仅通过 CDP 观察与操作真实 DOM，分 `standard` / `fusion` / `after-remove` 三个阶段写检查与截图 |
| `poc-bundle/` | 可安装的 PoC bundle（`dsh-fusion-sp01-poc`）：一条 bare-name loader row + 手写的 `window.__ModuleLoader__` client 模块，注册 `conversation.input.model.options` 三条条目与 `shell.overlay` 二级面板，选择通过生产 `/fusion route` 可信命令提交 |

PoC 不修改 `packages/`、`package.json`、`pnpm-lock.yaml`、SQLite Schema、Projection Wire 或 Handoff 合同。

## 前置

- 精确 DSH `0.2.2-rc.5`（安装树中的 `node_modules/@deepseek-ai/dsh`）。
- Node `>= 24.9.0`（本轮实测 `v24.18.0`）。
- Google Chrome：`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`（复用 M7 的 Managed Browser / RunContext / Lease）。
- 参考 Fusion tarball：默认使用 M8-A 参考件 `/tmp/m8a-pack/dsh-fusion-preset-0.0.0.tgz`（SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`）。可用 `SP01_FUSION_TARBALL` 指向其他 tarball；两者都不存在时 runner 会用当前 `packages/bundle/lib` 打包（需先 `pnpm build:artifacts`），并在证据里标注来源。

## 运行

```bash
node scripts/poc/sp01/run.mjs
```

可选环境变量：

- `SP01_FUSION_TARBALL`：Fusion tarball 路径。
- `SP01_EVIDENCE_ROOT`：证据根目录（默认 `evidence/m8-a/sp01`，gitignored）。

证据写入 `evidence/m8-a/sp01/<runId>/`：`run.json`（环境、Artifact 身份、逐项检查、CleanupOutcome）、`standard/` 与 `fusion/` 的截图与 `checks-*.json`、Host 日志、`capture.jsonl`（应为空）。

## 场景与检查

**standard 组合**（默认 preset `standard`）：PoC 已安装、条目已在 ledger 上注册，但普通 Session 的原生根菜单不得出现 Fusion 条目；原生 Model / Effort 行、Agent Team 开关与原生权限选择器保持不变。

**fusion 组合**（默认 preset `fusion`）：Fusion Lead Session 原生根菜单出现三条 Fusion 条目；打开 Lead / Sidekick 面板并从原生模型目录选择；`/fusion route` 生效并经原生投影更新角色配置；原生触发标签反映 Lead 的实时选择；角色互相独立；键盘 `ArrowDown` / `Escape` 覆盖注入条目；权限选择器语义不变；Fusion 自身控件与 Agent Team 开关仍在；不产生任何 Provider 请求。

**配置权威观察**：先经 Fusion Lead 面板设定 Lead 模型，再经**原生 Model 行**选择另一个模型，可观察到「原生实时模型已变、Fusion 路由快照未跟随」；再经 Fusion 行选择，原生触发标签被改回。该观察说明单一配置权威在 rc.5 原生菜单结构下**不成立**，属于上报维护者的负面发现，不是 PoC 通过项。

**after-remove**：在运行中的 Host 上执行真实 `dsh plugin --profile web remove dsh-fusion-sp01-poc`，同一页面观察 live unload（诊断面消失、无残留条目）并重新加载页面确认客户端图不再提供 PoC bundle、原生菜单恢复。

## 本轮结果（2026-12-03，本仓库环境）

真实 DSH `0.2.2-rc.5` Web Host + 真实 Chromium 完整运行：**75/75 检查通过**，CleanupOutcome `VERIFIED_CLEAN`，三个阶段均零 Provider 请求。权威证据在 gitignored 的 `evidence/m8-a/sp01/2026-12-03T10-13-09-628Z/`；逐项判定与限制见 [M8-A FC-06 / SP-01 报告](../../../docs/reference/m8-sp01-native-model-selector-poc.md)。

## 限制

- PoC 面板是 P3 视觉复刻（复用 `MenuSurface` 材质与主题 token），不是 `ModelSelect` 组件复用；`ModelSelect` 未从包入口导出。
- 条目是否渲染由组件内部按 Session 的 `fusion` 投影判定；Slot 注册层没有 session 谓词，这与能力矩阵 §3.1 的结论一致。
- 生产 `/fusion route` 的权威语义未改动；PoC 只调用它。
- 该 PoC 不覆盖 M8-B 正式实现、不覆盖卸载后的 Host 重启行为、也不证明最终菜单架构；最终架构 = **PENDING MAINTAINER APPROVAL**。

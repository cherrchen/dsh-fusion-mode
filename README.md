<div align="center">

# dsh-fusion-mode

中文 | [English](./README.en.md)

</div>

## 项目简介

`dsh-fusion-mode` 是一个 out-of-tree 的 **DeepSeek Harness（DSH）插件**，目标是在单个用户可见的会话（Lead Session）内，让 **Lead**（高认知能力模型）与 **Sidekick**（效率导向模型）以异构方式协作：在保证可核验交付质量的前提下，降低高成本推理与上下文膨胀。

核心设计原则：

- **按认知能力分工，而非固定工种**：Lead 负责需求对齐、复杂决策、全局任务组织、验收与最终交付，也可直接执行或修复；Sidekick 在委派批次内自主规划、探索、实现、调试与测试。双方均受 DSH 原生权限约束。
- **上下文隔离与按需传递**：两个 Agent 使用独立的原生 Session 与上下文边界；日常通信进入按 Lead Session 隔离的通信池，仅在交接时由模型按需选择通信记录与真实工具证据注入接收方。
- **确定性 Runtime 兜底**：不引入第三个监控/摘要模型，也不强加固定流水线；Runtime 只负责角色绑定、状态一致性、权限隔离、可靠交接与异常兜底。
- **原生能力优先**：复用 DSH 的 Agent、工具、权限、Compaction 与持久化能力，不修改上游任何包。

> **当前状态：项目初始化（`v0.0.0`，未发布）。** 文档体系、pnpm workspace 工程结构与 DSH `0.2.2` 基线已就绪；协作行为尚未实现，`packages/host` 与 `packages/client` 仍是可运行的插件骨架（兼容门禁、宿主服务、浏览器 client 锚点）。M1 尚未启动，实现顺序与阶段门槛见[路线图](./docs/roadmap/README.md)。

## 当前边界

- **工程结构**：小型 pnpm workspace，分为 `packages/contracts`、`packages/host`、`packages/client` 与 `packages/bundle`；对外只发布一个包 `dsh-fusion-mode`（`packages/bundle`）。
- **DSH 基线**：最低目标兼容版本为 `0.2.2-rc.1`（含），开发 Pin 为 `0.2.2-rc.5`。两者都只按**精确版本**声明；`0.2.2-rc.5` 已跑完整构建/测试/组合/打包链，`0.2.2-rc.1` 已完成打包产物的安装、加载、禁用与卸载冒烟。详见[版本兼容矩阵](./docs/reference/dsh-compatibility-matrix.md)。
- **历史证据**：此前基于 `0.2.3-alpha.2` 的 P0 调研与 Spike 结论保留为历史技术证据，不代表当前基线上的验证结果，也不改变本仓库的 DSH 支持清单。
- **明确排除**：用户编辑 Global Plan、跨 Lead Session 的通信池、第三个监控/摘要 Agent、多 Sidekick 并行等。完整清单见[需求基线](./docs/requirements/dsh-fusion-mode.md)。

## 环境要求

| 场景 | 要求 |
| --- | --- |
| 作为插件使用者 | DSH `0.2.2-rc.1` 或 `0.2.2-rc.5`（精确匹配，不是范围）；由 `dsh plugin` 安装，无需本地 Node 工具链 |
| 从源码开发 | Node.js `>=24.9.0`（DSH `0.2.2` 的 engines 下限）；pnpm `11.25.0`（建议经 corepack 启用） |

## 快速开始

```sh
git clone https://github.com/cherrchen/dsh-fusion-mode.git
cd dsh-fusion-mode
export CI=true
pnpm install
pnpm verify:all
```

`pnpm verify:all` 依次运行 lint、workspace typecheck、构建四个包、单测、组合/生命周期冒烟、打包门禁与打包冒烟；首次运行需要访问 npm registry。它验证的是**插件骨架与工程链**，不是尚未实现的协作功能。

## 安装与验证组合

先构建，再把**发布包目录**（不是仓库根）装进 DSH：

```sh
pnpm build
dsh plugin --profile web add /path/to/repo/packages/bundle
dsh --profile web --dump-config | grep -A4 'dsh-fusion-mode'
```

预期输出：

```text
# == dsh-fusion-mode
- id: dsh-fusion-mode-compat
  name: 'dsh-fusion-mode/compat'
- id: dsh-fusion-mode-service
  name: 'dsh-fusion-mode/service'
- id: dsh-fusion-mode-client
  name: 'dsh-fusion-mode'
```

三行各司其职：`-compat` 是启动门禁（宿主版本不在 allowlist 或被判定为混装时，后续行不启动）；`-service` 是宿主服务半部（当前为占位服务，inject `dshFusionModeCompat`）；`-client` 挂在**裸包名**上，是 web 客户端图读取 `dsh.client` 声明的唯一锚点。

组合冒烟还会验证：从 profile 的 `dsh.profile.bundles` 移除本包后不再出现插件行（禁用），`dsh plugin remove dsh-fusion-mode` 后依赖、bundle 注册与插件行全部消失（卸载）。

> [!TIP]
> `dsh` 不在 PATH 里时（例如用源码仓库跑 DSH），把命令里的 `dsh` 换成 `pnpm dsh`。

## 插件标识

| 项目 | 值 |
| --- | --- |
| npm 包名 | `dsh-fusion-mode` |
| 发布目录 | [`packages/bundle`](./packages/bundle) |
| bundle patch | [`packages/bundle/cordis.patch.yml`](./packages/bundle/cordis.patch.yml) |
| patch 行 id | `dsh-fusion-mode-compat` / `dsh-fusion-mode-service` / `dsh-fusion-mode-client` |
| 兼容性门禁服务 | `dshFusionModeCompat` |
| 宿主服务 | `dshFusionMode` |
| 升级车道开关 | `DSH_FUSION_MODE_COMPAT=warn`（仅升级车道使用） |
| Connection 通道 | `/dsh-fusion-mode` |

## 工程结构

```text
.
├── packages/
│   ├── contracts/               共享类型、Connection 通道与公共数据结构（零运行时依赖）
│   ├── host/                    兼容门禁、宿主服务与 DSH 集成 seam
│   ├── client/                  浏览器模块与 UI 扩展 seam
│   └── bundle/                 唯一发布包：装配入口、patch、lib/ 构建产物
├── tests/                      兼容性、patch 不变量、client 制品、workspace 边界
├── scripts/                    构建、兼容检查、打包门禁、组合/生命周期冒烟、升级流程
└── docs/                       需求、架构、路线图、决策、计划、开发流程、指南、参考与排障
```

依赖方向固定为 `contracts ← host ← bundle`、`contracts ← client ← bundle`；`host` 与 `client` 互不依赖。私有 workspace 包只在构建期存在，tsdown 会把它们内联进 `packages/bundle/lib/`，发布的 tarball 不包含对私有包的运行时依赖。

## 开发命令

```sh
pnpm compat:check       # allowlist / peers / 开发 pin / 已安装树四者一致
pnpm lint               # oxlint
pnpm typecheck          # 四个包分别做 tsc --noEmit
pnpm build              # 生成 bundle 元数据 + 依次构建 contracts/host/client/bundle
pnpm test               # vitest；断言 BUILT bundle 产物，所以要先 build
pnpm smoke              # smoke:compose，真实 dsh plugin add + 禁用/卸载 + --dump-config
pnpm pack:check         # 仅对 packages/bundle 打包，检查成员、exports 与 patch 引用
pnpm smoke:packed       # 对打包产物复跑组合/生命周期冒烟
pnpm docs:check         # 文档结构检查
pnpm verify:all         # 上面除 compat:check 外的完整链
```

单独验证某个包：

```sh
pnpm --filter @dsh-fusion-mode/contracts run typecheck
pnpm --filter @dsh-fusion-mode/host run build
pnpm --filter dsh-fusion-mode run build
```

## 文档

- [版本变更记录（CHANGELOG）](./CHANGELOG.md)
- [项目文档总览](./docs/README.md)
- [路线图与进度总账](./docs/roadmap/README.md) — M1～M9、G1～G9、当前阶段
- [需求基线](./docs/requirements/dsh-fusion-mode.md) — REQ / BR / NFR / OQ / ASM / RSK / DEP
- [验收标准](./docs/requirements/dsh-fusion-mode-acceptance.md) — AC-01～18、S-01～08
- [系统架构与接口设计](./docs/architecture/dsh-fusion-mode.md)
- [决策记录（ADR）](./docs/decisions/README.md)
- [DSH 版本兼容矩阵](./docs/reference/dsh-compatibility-matrix.md) — 已验证版本、证据与限制
- [追踪矩阵](./docs/reference/dsh-fusion-mode-traceability.md)
- [实施与验证工作流](./docs/development/implementation-workflow.md)

Coding Agent 的仓库级规则定义于 [`AGENTS.md`](./AGENTS.md)。

## 已知限制

- **协作功能尚未实现**：`packages/host` 只提供 `dshFusionMode` 占位服务与兼容性裁决，`packages/client` 的 `apply` 为空。
- **验证平台有限**：当前只在 macOS arm64 上完成验证；Windows/Linux、真实 Web 启动、真实模型与原生 Agent 行为尚未验证。
- **`0.2.2-rc.1` 证据范围**：仅完成打包产物的安装、加载、禁用与卸载冒烟，未跑完整单测/原生行为矩阵。
- **尚未发布**：npm 包未发布，未创建 GitHub Release；首个可用版本号待 M1 立项确认。
- **源码安装需要先构建**：`packages/bundle` 没有 `prepare` 脚本，`dsh plugin add` 前必须先在仓库执行 `pnpm build`；从 GitHub 直接安装源码的路径尚未支持。

## 贡献指南

1. 先读 [`AGENTS.md`](./AGENTS.md)（仓库级规则）与[路线图](./docs/roadmap/README.md)（当前里程碑与授权边界）。
2. 从 `main` 拉分支；提交信息遵循 conventional commits。
3. PR 前本地必须全部通过：`pnpm verify:all`、`pnpm compat:check`、`pnpm docs:check`。
4. 影响行为的变更需同批更新 `docs/` 下对应文档；README 保持中英双语同步；有取舍的工程决策请新增 ADR。
5. 硬约束：**不修改上游仓库（deepseek-harness）任何包**。

## 许可证

[MIT](./LICENSE)

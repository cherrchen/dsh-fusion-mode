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

> **当前状态：设计基线与立项评审阶段（`v0.0.0`，未发布）。** 协作行为尚未实现；`src/` 目前是可运行的插件骨架——兼容性门禁、宿主服务行、浏览器 client 图锚点，客户端 `apply` 为空。实现顺序、进入条件与阶段门槛见[路线图](./docs/roadmap/README.md)。

## 当前边界

- **文档基线**：需求、架构、验收标准、决策基线与追踪矩阵已整理进 [`docs/`](./docs/README.md)（2026-11-28）。
- **技术基线**：文档以 DSH `0.2.3-alpha.2`（commit `4b399c39a6d1479cd84ca591b4d7c88e24d38a96`）为目标；**当前代码与兼容性 allowlist 仍是 `0.2.1-rc.2`**。M1 负责切换并在锁定源码上逐项验证（OQ-001）；在此之前，文档中的工具名、TypeScript 类型与数据库表结构只是工程设计合同，不是已实现或已实测的 API。
- **明确排除**：用户编辑 Global Plan、跨 Lead Session 的通信池、第三个监控/摘要 Agent、多 Sidekick 并行等。完整排除清单见[需求基线](./docs/requirements/dsh-fusion-mode.md)。

## 环境要求

| 场景 | 要求 |
| --- | --- |
| 作为插件使用者 | 当前 allowlist 仅支持 DSH `0.2.1-rc.2`（精确匹配，不是范围）；由 `dsh plugin` 安装，无需本地 Node 工具链 |
| 从源码开发 | Node.js `^22.19.0 || >=24`；pnpm `11.25.0`（建议经 corepack 启用）；开发 pin 的 DSH 为 `0.2.1-rc.2` |

## 快速开始

```sh
git clone https://github.com/cherrchen/dsh-fusion-mode.git
cd dsh-fusion-mode
export CI=true
pnpm install
pnpm verify:all
```

`pnpm verify:all` 依次运行 lint、typecheck、build、test、组合冒烟、打包门禁与打包冒烟；首次运行需要访问 npm registry。它验证的是**插件骨架与组合**，不是尚未实现的协作功能。

## 安装与验证组合

```sh
dsh plugin --profile web add /path/to/repo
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

> [!TIP]
> `dsh` 不在 PATH 里时（例如用源码仓库跑 DSH），把命令里的 `dsh` 换成 `pnpm dsh`。

## 插件标识

| 项目 | 值 |
| --- | --- |
| npm 包名 | `dsh-fusion-mode` |
| bundle patch | [`cordis.patch.yml`](./cordis.patch.yml) |
| patch 行 id | `dsh-fusion-mode-compat` / `dsh-fusion-mode-service` / `dsh-fusion-mode-client` |
| 兼容性门禁服务 | `dshFusionModeCompat` |
| 宿主服务 | `dshFusionMode` |
| 升级车道开关 | `DSH_FUSION_MODE_COMPAT=warn`（仅升级车道使用） |
| Connection 通道 | `/dsh-fusion-mode` |

## 开发命令

```sh
pnpm compat:check       # allowlist / peers / 开发 pin / 已安装树四者一致
pnpm lint               # oxlint
pnpm typecheck          # host + client 两面，noEmit
pnpm build              # 声明 + tsdown bundle（host ESM + browser client）
pnpm test               # vitest；断言 BUILT lib/ 产物，所以要先 build
pnpm smoke              # smoke:compose，真实 dsh plugin add + --dump-config
pnpm pack:check         # tarball 成员、exports 目标、patch 引用模块
pnpm smoke:packed       # 对打包产物复跑组合冒烟
pnpm docs:check         # 文档结构检查
pnpm verify:all         # 上面除 compat:check 外的完整链
```

## 项目结构

```text
.
├── src/
│   ├── compat.ts                    启动门禁（版本 allowlist 与混装判定）
│   ├── compat/dsh-version.ts        兼容性契约本体：SUPPORTED_DSH_RELEASES、包清单、分类
│   ├── service.ts                   宿主服务半部（占位服务，协作行为待实现）
│   ├── client/                      浏览器半部（空 apply，角色视图待实现）
│   ├── contract.ts                  host/client 共用的 Connection 通道名
│   └── index.ts                     公共面 barrel；空 apply 同时承载裸包名 client 锚点行
├── tests/                           兼容性判定、patch 不变量、client 制品形态
├── scripts/                         冒烟、兼容性检查、打包门禁、升级流程、lefthook 安装器
└── docs/                            需求、架构、路线图、决策、计划、开发流程、指南、参考与排障
```

## 文档

- [版本变更记录（CHANGELOG）](./CHANGELOG.md)
- [项目文档总览](./docs/README.md)
- [路线图与进度总账](./docs/roadmap/README.md) — M1～M9、G1～G9、当前发布状态
- [需求基线](./docs/requirements/dsh-fusion-mode.md) — REQ / BR / NFR / OQ / ASM / RSK / DEP
- [验收标准](./docs/requirements/dsh-fusion-mode-acceptance.md) — AC-01～18、S-01～08
- [系统架构与接口设计](./docs/architecture/dsh-fusion-mode.md)
- [决策记录（ADR）](./docs/decisions/README.md)
- [追踪矩阵](./docs/reference/dsh-fusion-mode-traceability.md)
- [实施与验证工作流](./docs/development/implementation-workflow.md)

Coding Agent 的仓库级规则定义于 [`AGENTS.md`](./AGENTS.md)。

## 已知限制

- **协作功能尚未实现**：`service.ts` 只提供 `dshFusionMode` 占位服务与兼容性裁决，客户端 `apply` 为空。
- **代码与文档的 DSH 基线不一致**：代码验证的是 `0.2.1-rc.2`，文档目标为 `0.2.3-alpha.2`；M1 完成切换与验证前，不应基于文档假设原生接口可用。
- **精确版本 allowlist**：宿主版本不在清单上或核心包混装时，被门禁的服务行不启动，组合退化为“未安装本插件”。
- **尚未发布**：没有用户指南与故障排查条目；首个可用版本号待 M1 立项确认。

## 贡献指南

1. 先读 [`AGENTS.md`](./AGENTS.md)（仓库级规则）与[路线图](./docs/roadmap/README.md)（当前里程碑与授权边界）。
2. 从 `main` 拉分支；提交信息遵循 conventional commits。
3. PR 前本地必须全部通过：`pnpm verify:all`、`pnpm compat:check`、`pnpm docs:check`。
4. 影响行为的变更需同批更新 `docs/` 下对应文档；README 保持中英双语同步；有取舍的工程决策请新增 ADR。
5. 硬约束：**不修改上游仓库（deepseek-harness）任何包**。

## 许可证

[MIT](./LICENSE)

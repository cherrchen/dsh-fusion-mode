<div align="center">

# dsh-fusion-mode

中文 | [English](./README.en.md)

</div>

## 项目简介

`dsh-fusion-mode` 是一个 out-of-tree 的 **DeepSeek Harness（DSH）插件**，目标是在单个用户可见的会话（Lead Session）内，让 **Lead**（高认知能力模型）与 **Sidekick**（效率导向模型）以异构方式协作：在保证可核验交付质量的前提下，降低高成本推理与上下文膨胀。

核心设计原则：

- **按认知能力分工，而非固定工种**：Lead 负责需求对齐、复杂决策、全局任务组织、验收与最终交付，也可直接执行或修复；Sidekick 在委派批次内自主规划、探索、实现、调试与测试。双方均受 DSH 原生权限约束。
- **上下文隔离与按需传递**：两个 Agent 使用独立的原生 Session 与上下文边界；日常通信进入按 Lead Session 永久隔离的通信池，模型可通过 Search/Query 按需检索通信记录与原始工具证据；交接时以作用域引用选择材料，Continuation 与 Lead 修复补充经确定性装配注入接收方，续接正文默认不进入 Lead 上下文。
- **确定性 Runtime 兜底**：不引入第三个监控/摘要模型，也不强加固定流水线；Runtime 只负责角色绑定、状态一致性、权限隔离、可靠交接与异常兜底。
- **原生能力优先**：复用 DSH 的 Agent、工具、权限、Compaction 与持久化能力，不修改上游任何包。

> **当前状态：M1、M2、M3、M4 与 M5 已完成（`v0.0.0`，未发布）。** 文档体系、pnpm workspace 工程结构与 DSH `0.2.2` 基线已就绪；M1 落地独立 `Fusion` 模式（原生 agent preset）、原生 PTC 集成、Sidekick 独立审批、整体 Stop 与两阶段 Handoff；M2 把协作域状态迁移为以 Lead Session 为作用域的私有 SQLite 权威；M3 交付原生双 Agent 主链——Lead 跨任务持久身份、按 Batch 新建/同批恢复 Sidekick（多 Activation）、五类正式 Handoff、独立模型路由、统一 Effect Dispatch、Schema v3 与单写者锁；M4 交付通信池 Search/Query、原始工具证据索引（Schema v4 `tool_evidence`）、Continuation 联合提交与版本解析、Lead 修复补充与激活上下文快照、双角色原生 Compaction，并修复四项 M3 遗留问题；M5 交付插件自有的 **Global Plan → Batch → Task 进度 → 正式批次验收 → 全局整体验收 → Lead 交付** 工作流：版本化 Criteria 与不可变 Plan/Batch 修订快照、正式 Batch 定义与不可变委派快照、不唤醒 Lead 的 Task 进度、基于 Criteria 结果与真实原始工具证据的正式批次验收（失败可持久化）、Lead 自修复与修复补充及原 Sidekick 同批返工、独立于批次通过的全局验收、简单任务轻量路径，以及 Schema v5 与 PF-05/PF-06 两项工程修复；G4 与 G5 均以真实 Web Host、无 UI 真实 Host、原生测试链与跨进程证据通过（PASS WITH LIMITATIONS），E4 真实 Provider 未授权。用户控制与 Runtime 兜底、审批产品化与正式 UI 仍属 M6～M8，实现顺序与阶段门槛见[路线图](./docs/roadmap/README.md)。

## 当前边界

- **工程结构**：小型 pnpm workspace，分为 `packages/contracts`、`packages/host`、`packages/client` 与 `packages/bundle`；对外只发布一个包 `dsh-fusion-mode`（`packages/bundle`）。
- **DSH 基线**：最低目标兼容版本为 `0.2.2-rc.1`（含），开发 Pin 为 `0.2.2-rc.5`。两者都只按**精确版本**声明；`0.2.2-rc.5` 已跑完整构建/测试/组合/打包链，`0.2.2-rc.1` 已完成打包产物的安装、加载、禁用与卸载冒烟。详见[版本兼容矩阵](./docs/reference/dsh-compatibility-matrix.md)。
- **历史证据**：此前基于 `0.2.3-alpha.2` 的 P0 调研与 Spike 结论保留为历史技术证据，不代表当前基线上的验证结果，也不改变本仓库的 DSH 支持清单。
- **M1～M5 已验证状态**：独立 Fusion preset、仅原生 PTC 的工具面、Sidekick 审批（原生 `ask`）、整体 Stop、首次激活预绑定与两阶段 Handoff 终止已实测；M2 增加私有 SQLite 领域权威、迁移、作用域事务、可信 Actor、Handoff/Effect Journal、幂等、fail-closed 与跨进程恢复；M3 增加持久 Lead 生命周期、按 Batch 的 Sidekick 与多 Activation、五类 Handoff、带持久快照的独立路由、统一 Effect Dispatch、Schema v3 与加固的单写者锁；M4 增加 Schema v4 的 `tool_evidence` 权威、读取前校验的作用域引用、单一 UTF-8 字节预算、Continuation 联合提交与 Fresh/Continue 解析、Lead 修复补充与激活上下文快照、Artifact 存储、PF-01～04 修复与双角色原生 Compaction；M5 增加插件自有的 Global Plan、版本化 Criteria 与不可变修订快照、正式 Batch 定义与不可变委派快照、不唤醒 Lead 的 Task 进度、基于 Criteria 结果与真实原始工具证据的正式批次验收、Lead 自修复与修复补充及原 Sidekick 同批返工、独立于批次通过的全局整体验收、简单任务轻量路径，以及 Schema v5 与 PF-05/PF-06 修复。证据：[M5 验证报告](./docs/reference/m5-verification-report.md)、[M4 验证报告](./docs/reference/m4-verification-report.md)、[M3 验证报告](./docs/reference/m3-verification-report.md)、[M2 验证报告](./docs/reference/m2-verification-report.md)。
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

四行各司其职：`-compat` 是启动门禁（宿主版本不在 allowlist 或被判定为混装时，后续行不启动）；`-service` 是宿主服务半部（持久化协作域、Effect Journal 与原生接线，inject `dshFusionModeCompat`）；`-mode` 注册 `fusion` / `fusion-sidekick` 两个原生 agent preset；`-client` 挂在**裸包名**上，是 web 客户端图读取 `dsh.client` 声明的唯一锚点。

组合冒烟还会验证：从 profile 的 `dsh.profile.bundles` 移除本包后不再出现插件行（禁用），`dsh plugin remove dsh-fusion-mode` 后依赖、bundle 注册与插件行全部消失（卸载）。

> [!TIP]
> `dsh` 不在 PATH 里时（例如用源码仓库跑 DSH），把命令里的 `dsh` 换成 `pnpm dsh`。

## 插件标识

| 项目 | 值 |
| --- | --- |
| npm 包名 | `dsh-fusion-mode` |
| 发布目录 | [`packages/bundle`](./packages/bundle) |
| bundle patch | [`packages/bundle/cordis.patch.yml`](./packages/bundle/cordis.patch.yml) |
| patch 行 id | `dsh-fusion-mode-compat` / `dsh-fusion-mode-service` / `dsh-fusion-mode-mode` / `dsh-fusion-mode-client` |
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
pnpm e2e:m1             # 真实 Web Host + headless Chrome（M1/M2/M3 回归，无需模型 key）
pnpm e2e:m2             # 跨进程持久化恢复正例 + Uncertain/Stop 负例
pnpm e2e:m3             # 真实 Web Host + 浏览器 M3 双批主链（脚本化 Provider）
pnpm e2e:m3:headless    # 无 UI 的真实 Host 主链（同一组合，sessionController 驱动）
pnpm e2e:m3:lock        # 单写者锁跨进程正负例
pnpm e2e:m4             # 真实 Web Host + 浏览器 M4 通信池/证据/续接主链（脚本化 Provider）
pnpm e2e:m4:headless    # 无 UI 的真实 Host M4 主链（同一组合，sessionController 驱动）
pnpm verify:all         # 上面除 compat:check 与 e2e 证据层外的完整链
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
- [M2 验证报告](./docs/reference/m2-verification-report.md) — 领域状态与事务持久化的 G2 验收、跨进程恢复与限制
- [M2 状态与 Schema 参考](./docs/reference/m2-state-schema.md) — SQLite v2 Schema、身份/授权、状态机与恢复矩阵
- [M3 验证报告](./docs/reference/m3-verification-report.md) — 原生双 Agent 主链的 G3 验收、真实 Host/无 UI Host/锁证据、完整性审计与限制
- [M3 状态与 Schema 参考](./docs/reference/m3-state-schema.md) — SQLite v3 Schema、多 Activation、当前 Activation 与锁格式
- [M3 证据索引](./docs/reference/m3-evidence-index.md) — 可复现命令、run-id 与断言摘要
- [M4 验证报告](./docs/reference/m4-verification-report.md) — 通信池、工具证据与续接组装的 G4 验收、PF-01～04 修复、E2/E3 证据与限制
- [M4 状态与 Schema 参考](./docs/reference/m4-state-schema.md) — SQLite v4 Schema、作用域引用、证据完整性、Continuation 版本关系与激活上下文快照
- [M4 证据索引](./docs/reference/m4-evidence-index.md) — 可复现命令、run-id 与断言摘要
- [DSH 版本兼容矩阵](./docs/reference/dsh-compatibility-matrix.md) — 已验证版本、证据与限制
- [追踪矩阵](./docs/reference/dsh-fusion-mode-traceability.md)
- [实施与验证工作流](./docs/development/implementation-workflow.md)

Coding Agent 的仓库级规则定义于 [`AGENTS.md`](./AGENTS.md)。

## 已知限制

- **协作业务尚未完成**：M5 已交付插件自有的 Global Plan、Batch 定义与不可变委派快照、Task 进度、基于 Criteria 与真实原始工具证据的正式批次验收、Lead 修复补充与同批返工，以及独立于批次通过的全局整体验收；纠错兜底与用户恢复交互、审批产品化、正式 UI 与发布打包仍分别属于 M6～M8。
- **E4 真实 Provider 未授权未运行**：M4 与 M5 的模型请求全部由脚本化 Provider 响应，只证明检索、引用、装配、压缩与 Plan/Batch/验收机制；模型自主选择通信/证据/计划并判断验收的能力、缓存收益与真实成本尚未验证，在获得 Provider、模型、预算与数据边界授权前保持阻塞。
- **验证平台有限**：当前只在 macOS arm64 上完成验证；Windows/Linux/SSH/WSL、远端/多根工作区与真实模型尚未验证。M1 继承限制（嵌套 seatbelt 使 PTC 只能以 `danger-full-access` 在隔离临时环境运行、`workspace-write` 强制路径未验证、跨会话审批 UI、out-of-tree 客户端无新增 Remote endpoint）保持开放。
- **跨进程恢复证据等级**：`pnpm e2e:m2` 在两个真实 OS 进程上验证生产持久化核心的恢复与 Uncertain 冻结，但不恢复 Native Agent 生命周期（M2 明确不自动唤醒模型）。
- **Headless Host 证据等级**：`dsh headless` 内置应用显式拒绝 preset 会话（上游 `assertAdoptable`），`fusion` preset 无法用它直接运行；M3～M5 的无 UI 证据使用 Web profile 的真实 Host 组合 + 公共 `ctx.sessionController` 驱动，未修改上游，也未把 Native Testkit 当作真实 Host。
- **`0.2.2-rc.1` 证据范围**：仅完成打包产物的安装、加载、禁用与卸载冒烟，未跑完整单测/原生行为矩阵。
- **尚未发布**：npm 包未发布，未创建 GitHub Release；版本保持 `v0.0.0`。
- **源码安装需要先构建**：`packages/bundle` 没有 `prepare` 脚本，`dsh plugin add` 前必须先在仓库执行 `pnpm build`；从 GitHub 直接安装源码的路径尚未支持。

## 贡献指南

1. 先读 [`AGENTS.md`](./AGENTS.md)（仓库级规则）与[路线图](./docs/roadmap/README.md)（当前里程碑与授权边界）。
2. 从 `main` 拉分支；提交信息遵循 conventional commits。
3. PR 前本地必须全部通过：`pnpm verify:all`、`pnpm compat:check`、`pnpm docs:check`。
4. 影响行为的变更需同批更新 `docs/` 下对应文档；README 保持中英双语同步；有取舍的工程决策请新增 ADR。
5. 硬约束：**不修改上游仓库（deepseek-harness）任何包**。

## 许可证

[MIT](./LICENSE)

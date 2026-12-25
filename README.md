<div align="center">

# dsh-fusion-preset

中文 | [English](./README.en.md)

</div>

## 项目简介

`dsh-fusion-preset` 是一个 out-of-tree 的 **DeepSeek Harness（DSH）插件**，目标是在单个用户可见的会话（Lead Session）内，让 **Lead**（高认知能力模型）与 **Sidekick**（效率导向模型）以异构方式协作：在保证可核验交付质量的前提下，降低高成本推理与上下文膨胀。

核心设计原则：

- **按认知能力分工，而非固定工种**：Lead 负责需求对齐、复杂决策、全局任务组织、验收与最终交付，也可直接执行或修复；Sidekick 在委派批次内自主规划、探索、实现、调试与测试。双方均受 DSH 原生权限约束。
- **上下文隔离与按需传递**：两个 Agent 使用独立的原生 Session 与上下文边界；日常通信进入按 Lead Session 永久隔离的通信池，模型可通过 Search/Query 按需检索通信记录与原始工具证据；交接时以作用域引用选择材料，Continuation 与 Lead 修复补充经确定性装配注入接收方，续接正文默认不进入 Lead 上下文。
- **确定性 Runtime 兜底**：不引入第三个监控/摘要模型，也不强加固定流水线；Runtime 只负责角色绑定、状态一致性、权限隔离、可靠交接与异常兜底。
- **原生能力优先**：复用 DSH 的 Agent、工具、权限、Compaction 与持久化能力，不修改上游任何包。

> **维护者已于 2026-12-03 正式签收 M1～M7。** M7 交付双角色工作台、知情审批、Recovery 和重连处理。版本维持未发布的 `v0.0.0`。[路线图与签收状态](./docs/roadmap/README.md)

## 当前边界

- **工程结构**：小型 pnpm workspace，分为 `packages/contracts`、`packages/host`、`packages/client` 与 `packages/bundle`；对外只发布一个包 `dsh-fusion-preset`（`packages/bundle`）。
- **DSH 基线**：支持 DSH `0.3.0-rc.1` 至 `0.3.0-rc.5` 五个精确版本，开发使用 rc.4。`0.2.2` 全线已退出支持。详见[版本兼容矩阵](./docs/reference/dsh-compatibility-matrix.md)与[Post-M8 兼容台账](./docs/reference/post-m8-dsh-compat.md)。
- **历史证据**：此前基于 `0.2.3-alpha.2` 的 P0 调研与 Spike 结论保留为历史技术证据，不代表当前基线上的验证结果，也不改变本仓库的 DSH 支持清单。
- **M1～M6 已验证状态**：独立 Fusion preset、仅原生 PTC 的工具面、Sidekick 审批（原生 `ask`）、整体 Stop、首次激活预绑定与两阶段 Handoff 终止已实测；M2 增加私有 SQLite 领域权威、迁移、作用域事务、可信 Actor、Handoff/Effect Journal、幂等、fail-closed 与跨进程恢复；M3 增加持久 Lead 生命周期、按 Batch 的 Sidekick 与多 Activation、五类 Handoff、带持久快照的独立路由、统一 Effect Dispatch、Schema v3 与加固的单写者锁；M4 增加 Schema v4 的 `tool_evidence` 权威、读取前校验的作用域引用、单一 UTF-8 字节预算、Continuation 联合提交与 Fresh/Continue 解析、Lead 修复补充与激活上下文快照、Artifact 存储、PF-01～04 修复与双角色原生 Compaction；M5 增加插件自有的 Global Plan、版本化 Criteria 与不可变修订快照、正式 Batch 定义与不可变委派快照、不唤醒 Lead 的 Task 进度、基于 Criteria 结果与真实原始工具证据的正式批次验收、Lead 自修复与修复补充及原 Sidekick 同批返工、独立于批次通过的全局整体验收、简单任务轻量路径，以及 Schema v5 与 PF-05/PF-06 修复。证据：[M6 验证报告](./docs/reference/m6-verification-report.md)、[M5 验证报告](./docs/reference/m5-verification-report.md)、[M4 验证报告](./docs/reference/m4-verification-report.md)、[M3 验证报告](./docs/reference/m3-verification-report.md)、[M2 验证报告](./docs/reference/m2-verification-report.md)。
- **明确排除**：用户编辑 Global Plan、跨 Lead Session 的通信池、第三个监控/摘要 Agent、多 Sidekick 并行等。完整清单见[需求基线](./docs/requirements/dsh-fusion-preset.md)。

## 环境要求

| 场景 | 要求 |
| --- | --- |
| 作为插件使用者 | DSH `0.3.0-rc.1`–`0.3.0-rc.5`，Host 使用 Node.js `>=24.22.3`；由 `dsh plugin` 安装 |
| 从源码开发 | Node.js `>=24.22.3`；pnpm `11.25.0`（建议经 corepack 启用） |

## 快速开始

```sh
git clone https://github.com/cherrchen/dsh-fusion-preset.git
cd dsh-fusion-preset
export CI=true
pnpm install
pnpm verify:all
```

`pnpm verify:all` 依次运行 lint、workspace typecheck、构建四个包、单测、组合/生命周期冒烟、打包门禁与打包冒烟；首次运行需要访问 npm registry。它验证的是**插件骨架与工程链**，不是尚未实现的协作功能。

本地 `pnpm install` 会通过仓库根 `prepare` 生命周期脚本（`node scripts/prepare-workspace.mjs`）自动执行 `pnpm build`；只有 `GITHUB_ACTIONS=true` 时默认跳过，设置 `DSH_FUSION_PREPARE=1` 可强制运行（`CI=true` 不会跳过本地构建）。

## 安装与验证组合

包名现为 `dsh-fusion-preset`。已有安装应先备份数据、停止 Host 并移除旧包，再安装新包。插件服务名改为 `dshFusionPreset` 和 `dshFusionPresetCompat`，依赖这些服务的集成需同步更新。默认数据库位置和已有工件的路径派生规则保持不变。

本地 `pnpm install` 已通过根 `prepare` 构建 workspace，无需额外手动构建，即可把**发布包目录**（不是仓库根）装进 DSH：

```sh
pnpm install
dsh plugin --profile web add /path/to/repo/packages/bundle
dsh --profile web --dump-config | grep -A4 'dsh-fusion-preset'
```

修改源码后，请重新执行 `pnpm build`（或 `pnpm run prepare`），再重新执行 `dsh plugin add`。

预期输出：

```text
# == dsh-fusion-preset
- id: dsh-fusion-preset-compat
  name: 'dsh-fusion-preset/compat'
- id: dsh-fusion-preset-service
  name: 'dsh-fusion-preset/service'
- id: dsh-fusion-preset-client
  name: 'dsh-fusion-preset'
```

四行各司其职：`-compat` 是启动门禁（宿主版本不在 allowlist 或被判定为混装时，后续行不启动）；`-service` 是宿主服务半部（持久化协作域、Effect Journal 与原生接线，inject `dshFusionPresetCompat`）；`-mode` 注册 `fusion` / `fusion-sidekick` 两个原生 agent preset；`-client` 挂在**裸包名**上，是 web 客户端图读取 `dsh.client` 声明的唯一锚点。

组合冒烟还会验证：从 profile 的 `dsh.profile.bundles` 移除本包后不再出现插件行（禁用），`dsh plugin remove dsh-fusion-preset` 后依赖、bundle 注册与插件行全部消失（卸载）。

> [!TIP]
> `dsh` 不在 PATH 里时（例如用源码仓库跑 DSH），把命令里的 `dsh` 换成 `pnpm dsh`。

## 升级与数据迁移（DSH `0.3.0-rc.1`–`0.3.0-rc.5`）

宿主与插件必须一起升级，且 `0.2.2` 全线已退出支持、不可混装：

1. **停止 Host**，确认没有正在运行的会话写入。
2. **保存一致备份**：DSH profile 与会话历史，以及 Fusion 私有 SQLite（含 WAL 文件）——两者属于同一状态，必须成对备份。
3. **同步升级** Host 与插件到支持清单中的对应版本。
4. **升级后先核对再发送**：在发出新消息前，确认旧路由、会话归属（owner）与历史记录完好。
5. **不要删除或重放**任何会话数据；迁移不改写既有历史。
6. 若需**回退**，恢复与回退版本配套的那份备份，不要混用不同版本的状态目录。

## 插件标识

| 项目 | 值 |
| --- | --- |
| npm 包名 | `dsh-fusion-preset` |
| 发布目录 | [`packages/bundle`](./packages/bundle) |
| bundle patch | [`packages/bundle/cordis.patch.yml`](./packages/bundle/cordis.patch.yml) |
| patch 行 id | `dsh-fusion-preset-compat` / `dsh-fusion-preset-service` / `dsh-fusion-preset-mode` / `dsh-fusion-preset-client` |
| 兼容性门禁服务 | `dshFusionPresetCompat` |
| 宿主服务 | `dshFusionPreset` |
| 升级车道开关 | `DSH_FUSION_PRESET_COMPAT=warn`（仅升级车道使用） |
| Connection 通道 | `/dsh-fusion-preset` |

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
pnpm --filter @dsh-fusion-preset/contracts run typecheck
pnpm --filter @dsh-fusion-preset/host run build
pnpm --filter dsh-fusion-preset run build
```

## 文档

- [版本变更记录（CHANGELOG）](./CHANGELOG.md)
- [项目文档总览](./docs/README.md)
- [路线图与进度总账](./docs/roadmap/README.md) — M1～M9、G1～G9、当前阶段
- [需求基线](./docs/requirements/dsh-fusion-preset.md) — REQ / BR / NFR / OQ / ASM / RSK / DEP
- [验收标准](./docs/requirements/dsh-fusion-preset-acceptance.md) — AC-01～18、S-01～08
- [系统架构与接口设计](./docs/architecture/dsh-fusion-preset.md)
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
- [追踪矩阵](./docs/reference/dsh-fusion-preset-traceability.md)
- [实施与验证工作流](./docs/development/implementation-workflow.md)

Coding Agent 的仓库级规则定义于 [`AGENTS.md`](./AGENTS.md)。

## 已知限制

- **发布级验证** — M8 涵盖集成回归、跨平台 Sandbox 覆盖和发布验收。[路线图](./docs/roadmap/README.md#m8--集成回归与安全发布验收)
- **E4 真实 Provider 未授权未运行**：M4 与 M5 的模型请求全部由脚本化 Provider 响应，只证明检索、引用、装配、压缩与 Plan/Batch/验收机制；模型自主选择通信/证据/计划并判断验收的能力、缓存收益与真实成本尚未验证，在获得 Provider、模型、预算与数据边界授权前保持阻塞。
- **验证平台边界** — 原生 Sandbox 强制执行在非嵌套 macOS arm64 验证；M8-D/M8-E 已补充 macOS/Linux/Windows 平台、安全与覆盖率证据（详见[兼容矩阵](./docs/reference/dsh-compatibility-matrix.md) 与 [M8-E 报告](./docs/reference/m8-e-final-report.md)）。SSH、WSL、远端与多根工作区及真实模型仍待验证。
- **跨进程恢复证据等级**：`pnpm e2e:m2` 在两个真实 OS 进程上验证生产持久化核心的恢复与 Uncertain 冻结，但不恢复 Native Agent 生命周期（M2 明确不自动唤醒模型）。
- **Headless Host 证据等级**：`dsh headless` 内置应用显式拒绝 preset 会话（上游 `assertAdoptable`），`fusion` preset 无法用它直接运行；M3～M5 的无 UI 证据使用 Web profile 的真实 Host 组合 + 公共 `ctx.sessionController` 驱动，未修改上游，也未把 Native Testkit 当作真实 Host。
- **退役版本证据边界**：`0.2.2` 全线（rc.1～rc.5）已退出正式支持；其中 `0.2.2-rc.1` 仅有历史打包产物安装/加载/禁用/卸载与部分工程记录，`0.3.0` 其余 RC（rc.1～rc.3、rc.5）未逐版实测。
- **尚未发布**：npm 包未发布，未创建 GitHub Release；版本保持 `v0.0.0`。
- **源码安装边界**：本地源码目录安装在 `pnpm install` 时由仓库根 `prepare` 自动构建；`packages/bundle` 自身仍没有 `prepare`。从 GitHub 等 git 源直接安装源码仍不支持——请使用 npm 包或打包后的 tarball：git 托管的安装不会在已检出仓库中触发根 workspace 构建，且 pnpm 默认会拦截依赖构建脚本（`allowBuilds`/`onlyBuiltDependencies`）。

## 贡献指南

1. 先读 [`AGENTS.md`](./AGENTS.md)（仓库级规则）与[路线图](./docs/roadmap/README.md)（当前里程碑与授权边界）。
2. 从 `main` 拉分支；提交信息遵循 conventional commits。
3. PR 前本地必须全部通过：`pnpm verify:all`、`pnpm compat:check`、`pnpm docs:check`。
4. 影响行为的变更需同批更新 `docs/` 下对应文档；README 保持中英双语同步；有取舍的工程决策请新增 ADR。
5. 硬约束：**不修改上游仓库（deepseek-harness）任何包**。

## 许可证

[MIT](./LICENSE)

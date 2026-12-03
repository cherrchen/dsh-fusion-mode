# M8-A — 基础与能力审计（Foundation & Capability Audit）

## 目标

在不提前实施任何 M8 正式产品功能的前提下，为 M8-B～G 提供可信、可执行的工程基线：

1. 同步 M1～M7 最终维护者签收，并建立重新规划后的七阶段 M8 路线；
2. 以实际安装的 DSH `0.2.2-rc.5` 为唯一能力基线，建立原生 UI 能力矩阵与真实原生/融合对照基线；
3. 用最小隔离 PoC 消除「原生模型选择器能否被合法复用或扩展」等关键不确定性；
4. 为 Evidence Index 与 Projection 建立可重复的性能基线；
5. 建立全仓库覆盖率基础设施，取得真实 Product / Engineering 覆盖率基线、缺口分类与防退化机制；
6. 完成平台、数据生命周期与发布工程审计；
7. 冻结 M8-B～G 的技术设计、实施范围、阶段退出与 G8 分组。

## 背景

M1～M7 已于 2026-12-03 由维护者签收（`4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f`，CI SUCCESS）。M7 的产品与安全合同保持有效。维护者同时指出 M7 交付的 Fusion Client 在原生视觉一致性上仍有明显成熟度缺口，并把 M8 重新划分为七个实施阶段（M8-A～G）。

本轮（M8-A）是该序列的第一个内部实施阶段，定位为调查、PoC、Benchmark、Coverage Experiment 与架构设计，不是新增正式 Milestone。

## 当前状态（本轮启动实测）

| 项 | 实测值 |
| --- | --- |
| HEAD / origin/main | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`（一致） |
| 分支 | `main` |
| 工作树 | 启动时干净（无未提交用户改动） |
| M7 接受提交 | `4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f` |
| 自接受提交后的前进 | 1 个文档提交（`docs: record final M1–M7 maintainer acceptance`），不触及生产源码、测试或构建输入 |
| 版本 / DSH / Schema / Wire | `v0.0.0` / 精确 `0.2.2-rc.5` / SQLite v12 / Projection wire v2 |
| 环境 | macOS Darwin arm64、Node v24.18.0、pnpm 11.25.0、vitest 4.1.12 |
| 外层 Sandbox | DSH `workspace-write`、enforcement full；`sandbox-exec` 与 `/bin/ps` 均返回 `Operation not permitted` |

## 范围

### 本轮授权范围（A-01～A-09）

| 编号 | 工作包 | 本轮产出 |
| --- | --- | --- |
| A-01 | M7 签收同步与 M8 立项 | 签收核实、七阶段路线、本计划 |
| A-02 | DSH 原生 UI 能力审计 | 能力矩阵（Installation Tree 实测） |
| A-03 | 原生视觉基线与差异分析 | 真实 Host + Chromium 采集：43 张截图、截图索引、D-01～D-11 差异矩阵 |
| A-04 | 高风险原生 UI Spike | SP-01～05，SP-01 为强制 |
| A-05 | Evidence Index 性能基线 | 可重复 Benchmark 与根因 |
| A-06 | Projection 性能基线 | 实际 SQL/调用链与量化瓶颈 |
| A-07 | 测试覆盖率基线与质量审计 | 覆盖率基础设施、真实基线、缺口分类、合并合同、质量审计 |
| A-08 | 平台与发布工程审计 | 平台矩阵、数据生命周期、唯一 Artifact、供应链 |
| A-09 | M8 技术设计与 Gate 冻结 | M8-B～G 设计、G8-01～09、追踪矩阵 |

### 授权例外（仅限本轮）

- 新增 Coverage devDependency（`@vitest/coverage-v8`）及对应 Lockfile 更新；
- 增加 Coverage 配置、Scope Manifest、Report/Merge/Check 脚本与 Baseline；
- 增加必要的 Benchmark 与隔离 PoC 脚本；
- 建立不阻塞存量覆盖率缺口的 Coverage CI 基线机制。

### 非目标（明确不授权）

- M8-B～G 的正式产品实施（不得提前修改正式 Fusion UI、运行时、平台或发布工程）；
- 修改 DSH 生产依赖、扩大 DSH 支持版本、修改生产 Schema / Wire；
- 在正式发布包中植入任何测试后门或覆盖率插桩；
- 未经维护者批准新增生产代码 Coverage Ignore；
- git commit / push / tag / GitHub Release / npm publish；
- 自行提升 Sandbox 权限；
- 真实付费 Provider 请求（M9 边界）。

## 设计

### 证据层级

延续仓库既有分层，本轮只使用 E0～E3：

| 层 | 本轮用途 |
| --- | --- |
| E0 | 精确 rc.5 安装树源码与类型核实 |
| E1 | 单元 / 真实 SQLite / jsdom |
| E2 | Native Testkit（真实 Agent / 工具 / 审批管线，脚本化 Provider） |
| E2P | 独立操作系统进程 |
| E3 | 真实 Web Host + 真实 Chromium（仅原生参考与必要 Spike） |

E4（真实 Provider）本轮不执行。

### 源码身份

本轮所有测量、报告与截图都必须绑定同一源码身份：

- 生产源码指纹（`packages/*/src` 全量内容 SHA-256）；
- 测试 Harness 指纹；
- Coverage Scope Manifest 与配置指纹；
- Lockfile SHA-256；
- 如实际构建：Artifact SHA-256 / 大小 / 成员数。

不同候选之间不得混用性能或覆盖率数据。

### 覆盖率双域

- **Product**：`packages/{contracts,host,client,bundle}/src` 全部手写可执行代码；
- **Engineering**：`scripts/` 中承担构建、打包、兼容、发布、进程与资源治理职责的手写可执行逻辑。场景脚本与纯 fixture 以明确理由排除，但脚本化工程库不得整体排除。

两域分别统计，不合并、不平均。

## 实施

### 批次 1 — 初始化与方法冻结

1. 核实基线（HEAD / origin / 分支 / 工作树 / 日志）；
2. 核实 M7 签收记录已在权威文档同步（`cmrr-verification-report.md#104`、Roadmap、AGENTS、证据索引、Knowledge Notes）；
3. 建立本计划并把 M8 路线改写为七阶段；
4. 盘点现有覆盖率基础设施（Vitest 版本、测试组织、CI、资源纪律）。

### 批次 2 — 原生 UI

1. 只读安装树，建立 SlotMap / FactoryMap / 导出面清单；
2. 针对 `conversation.input.model` 系列接缝做精确语义分析；
3. 以真实 Slot Registry 运行语义做 SP-01 最小 PoC；
4. 取得原生与 Fusion 参考场景（真实 Chromium，隔离 Profile，脚本化 Provider）。

### 批次 3 — 性能

1. Evidence Index：确定性合成事件 + 真实 SQLite，逐档测量；
2. Projection：真实 Host 状态迁移 + 真实 SQL 计划；
3. 两者都记录环境、预热、GC 策略、重复次数与插桩开销。

### 批次 4 — 覆盖率

1. 安装 `@vitest/coverage-v8@4.1.12`（与已安装 vitest 精确匹配）；
2. 建立 Scope Manifest、Collect、Check、Merge 与 Baseline；
3. 正负对照验证「未加载源码进入分母」；
4. 采集真实基线并逐文件列出缺口；
5. 多层采集（Node 子进程 / Chromium CDP）可行性与合并合同实验；
6. 高风险模块测试质量审计与 Mutation Testing 可行性。

### 批次 5 — 平台与发布

只读审计平台矩阵、原生 Sandbox 证据边界、数据生命周期与发布/供应链现状。

### 批次 6 — 设计冻结

冻结 M8-B～G 设计、G8-01～09、追踪矩阵、性能与覆盖率验收合同、维护者决策清单。

## 验证

| 检查 | 命令 | 期望 |
| --- | --- | --- |
| 兼容性 | `pnpm compat:check` | exit 0 |
| 文档 | `pnpm docs:check` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| 类型 | `pnpm typecheck` | exit 0 |
| 覆盖率采集 | `pnpm test:coverage` | 生成报告，范围完整 |
| 覆盖率检查 | `pnpm coverage:check` | 基线比对结论 |
| 范围完整 | `pnpm coverage:scope` | 无 scope problem |
| 工程门禁 | `CI=true pnpm verify:all` | exit 0（或如实记录环境阻塞） |
| 工作树 | `git diff --check`、`git status --short` | 干净或已如实列明 |

## 风险

| 风险 | 影响 | 处置 |
| --- | --- | --- |
| 外层 Sandbox 阻断进程实例身份与 Chrome/CDP | 部分 E2/E3 证据缺失 | 如实记录为环境阻塞，转 External Validation |
| 原生业务组件未从包入口导出 | 只能做视觉复刻 | 以 P3 记录并说明原因，不冒充复用 |
| 存量覆盖率较低 | 不影响 A-07 完成 | 只要求基线可信、范围完整、缺口可分类 |
| 覆盖率插桩抬高内存 | 低内存纪律风险 | 已实测 Peak RSS 并记录；不在 `verify:all` 默认链路强制 100% |
| 类型/构建回归 | 门禁失败 | 每次改动后跑受影响的 lint/typecheck/build |

## 文档影响

新增：

- `docs/architecture/m8-technical-design.md`
- `docs/requirements/m8-native-ui-conformance.md`
- `docs/requirements/m8-test-coverage-quality.md`
- `docs/reference/m8-native-ui-capability-matrix.md`
- `docs/reference/m8-native-ui-visual-baseline.md`
- `docs/reference/m8-performance-baseline.md`
- `docs/reference/m8-coverage-baseline.md`
- `docs/reference/m8-coverage-scope-and-methodology.md`
- `docs/reference/m8-test-quality-audit.md`
- `docs/reference/m8-platform-release-audit.md`
- `docs/reference/m8-foundation-verification-report.md`
- `docs/reference/m8-evidence-index.md`

同步：`docs/roadmap/README.md` / `README.en.md`、`docs/README.md` / `README.en.md`、`AGENTS.md`、`.agent/note/m8-foundation.md` / `.en.md`。

## 完成判据

1. A-01～A-09 各自取得本计划「范围」列出的产出；
2. 覆盖率基础设施可用、范围完整、基线可重复、正负对照成立；
3. SP-01 取得真实运行证据并得出 VERIFIED / VERIFIED WITH LIMITATIONS / BLOCKED 之一；
4. Evidence Index 与 Projection 基线可重复且记录了环境；
5. M8-B～G 设计与 G8-01～09 冻结，追踪矩阵覆盖 AC / S / UI / UI-C / M8-DEBT / Coverage；
6. 工程门禁结果如实记录，未完成项明确标注为环境阻塞或阶段延后；
7. 本轮不进入 M8-B，不自行签收 M8-A。

## 执行结果（2026-12-03）

本计划已执行完毕并归档。A-01～A-09 的交付、判定与历史缺口见[初始审计验证报告](../../reference/m8-foundation-verification-report.md)与[M8-A 综合交付报告](../../reference/m8-a-final-report.md)。初始审计之后的 Foundation Closure（FC-01～09 + FC-Final）与最终独立验证由 [Foundation Closure 计划](../completed/2026-12-03-m8-a-foundation-closure.md) 及其[报告](../../reference/m8-a-foundation-closure-report.md)负责；SP-01 隔离 PoC、多层采集、V-10 截图等当时缺口已在 Closure 中补齐或如实保留限制。计划归档不等于 M8-A Maintainer Acceptance；后者已于 2026-12-03 以 **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS** 完成，见[综合交付报告 §12](../../reference/m8-a-final-report.md#12-维护者最终签收记录md-01md-06)。

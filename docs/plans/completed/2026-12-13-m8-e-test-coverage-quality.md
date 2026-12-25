# M8-E — Test Coverage & Quality Engineering（实施计划）

> **归档注记（2026-12-21）**：本计划已执行完成并获维护者最终签收。M8-E = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；证据 revision `576f602`，三平台 15 lanes 联合 verify 十门全 PASS / verdict PASS / eligibility ELIGIBLE。签发与证据见 [m8-e-final-report.md](../../reference/m8-e-final-report.md)、[m8-e-acceptance-ledger.md](../../reference/m8-e-acceptance-ledger.md) 与 `evidence/m8-e/e8/`。本文保留执行时的原始计划与合同，不随后续决策改写。

## Goal

在 `cherrchen/dsh-fusion-preset` 当前 `main`（入口 `3da2a296714273a3f12dd11de0462d65e5c205a8`）上完成 M8-E：

1. Product 四项指标逐文件精确 100%（Statement / Branch / Function / Line）。
2. Engineering 按冻结的语言合同精确 100%。
3. Incremental / Cumulative 精确 100% × 4。
4. Historical Regression PASS（0 regressions / 0 unverified / 0 anomalies / 0 unresolved）。
5. 高风险安全谓词具备独立 Oracle 与 Mutation / 负向对照证据。
6. 建立 100% 强制 Coverage 门禁并验证失败时不能静默放行。
7. M8-D-FC delta 获得正式 Coverage 身份；承接 FC-07 登记的 M8-E 义务。

不进入 M8-F / M8-G / M9，不扩大产品功能，不重设 Accepted Baseline，不新增历史豁免。

## Background

- 方法权威：[M8 覆盖率范围与统计方法](../../reference/m8-coverage-scope-and-methodology.md)、[ADR-0040](../../decisions/ADR-0040-federated-formal-coverage.md)。
- 数值历史：[M8 覆盖率基线](../../reference/m8-coverage-baseline.md)、[M8-D-CG](../../reference/m8-d-coverage-governance.md)。
- 质量基线：[M8 测试质量审计](../../reference/m8-test-quality-audit.md)、[M8-A Finding Ledger](../../reference/m8-a-foundation-closure-finding-ledger.md)。
- M8-D-FC 遗留：[M8-D-FC 收尾报告](../../reference/m8-d-fc-closeout-report.md) §7。

## Current State（E0，2026-12-13）

正式 sealed run `bc26271c-9eff-413e-ab9d-3441ddc1a679`（commit `3da2a29…`，clean，141 files / 1464 tests / 1463 passed / 1 skipped / 0 failed，四门 PASS）。证据：`evidence/m8-e/e0/`。

| 域 | 文件 | Statements | Branches | Functions | Lines |
| --- | ---: | --- | --- | --- | --- |
| Product | 103 | 9,281 / 10,995（缺口 1,714） | 7,394 / 9,264（缺口 1,870） | 1,744 / 2,012（缺口 268） | 8,139 / 9,161（缺口 1,022） |
| Engineering | 70 | 6,156 / 10,329（缺口 4,173） | 4,724 / 8,031（缺口 3,307） | 881 / 1,434（缺口 553） | 5,418 / 8,832（缺口 3,414） |

主要缺口集中在：`host/src/coordinator.ts`（548 st / 709 br）、`host/src/service.ts`（351 / 433）、`scripts/e2e/browser.mjs`（385 / 488）、`scripts/install-lefthook.mjs`（402 / 311，整体未执行）、未在 Vitest 内执行的工程脚本（构建、打包、兼容、发布、进程与场景驱动）。

逐文件缺口账本：`evidence/m8-e/e0/deficits.txt`（由正式 run 的 `coverage-final.json` 与范围清单重新计算）。

## Scope

- 覆盖范围内全部 Product 与 Engineering 可执行文件。
- 新增/整改测试与必要的覆盖率工程设施（E-01）；不修改产品语义，除非发现真实缺陷并按最小整改流程记录。
- M8-D-FC delta（`windows-private-acl.ts`、`artifact-store.ts`、`browser.mjs` 与对应测试）的正式三平台联合 Coverage。
- FC-07 登记的 M8-E 义务：Python 工程脚本合同、PID 精度、F03/F04 边界评估、F34 工具卫生、平台义务。

## Non-goals

- 不进入 M8-F 的发布/供应链整改；不新增产品功能；不改变 M8-B 已签收 UI/视觉合同；不降低 M8-C 性能合同；不重开 M8-D 已裁决边界。
- 不重设 Accepted Baseline、不新增历史例外、不扩大排除、不删除防御性逻辑、不以 Mock 替换目标实现。

## Design

### 1. 职责分离

- **Lead（Supervisor）**：合同、计划、任务依赖、文件所有权、审查、集成、账本、最终验收。不直接编写生产代码、测试代码、Coverage 工具或工程脚本。
- **Worker**：各自模块的实际变更、局部验证、证据与 Handoff Report；不得修改全局 Coverage 政策、Accepted Baseline、共享配置或其他 Worker 的模块。

### 2. E-01 公共接口（先行冻结）

- 单次 sealed Run 合同保持；Formal Evidence Set（ADR-0040）扩展为里程碑无关：输入索引、lane 类型、平台矩阵、对象合并、门禁判定均参数化。
- 新增通用 `node-command` L2 lane：在隔离目录以 `NODE_V8_COVERAGE` 执行一个真实入口命令，只接纳启动器直接观察到的 Node PID 的 raw 报告；TS/生成代码/后代进程仍为诊断；未映射或范围外对象拒绝。
- 保留 `vitest`、`m7-stop`、`m6-sandbox`、`m2-cross-process`、`m3-lock` 既有 lane；平台义务仍独立判定。
- 新增 `coverage:check --require-complete`：Product / Engineering 四指标逐文件精确相等，任何缺口非零退出；与测试执行门禁分开报告。
- 正式 consumer（`inspect/build/verify`）同时判定：inputExecution、evidenceIntegrity、sourceIdentity、mappingCompatibility、mergeIntegrity、matrix、platformObligations、changedCode、historical、**complete**。

### 3. 覆盖补齐策略

- 优先真实执行路径：工程脚本通过真实 subprocess lane 取得计数；Product 通过真实行为测试（E1/E2/E3）补齐。
- 拒绝路径必须断言“没有发生任何未授权状态变化 / 模型调用 / 执行副作用”。
- 稳定错误码断言；禁止消息文本断言替代。
- 不可达分支分类：真正死代码 / 防御性分支 / 平台专属 / 测试设施能力不足；删除必须经独立审查。

### 4. 验证层级

- 每个 Worker 只运行自己文件的定向测试（`npx vitest run <files>`），禁止并行跑全量套件。
- Lead 在集成点运行正式 sealed run、Scope 审计、Gate、`verify:all`。
- 平台：macOS 本机 + Linux/Windows 真实环境（按既有 M8-D 交接合同）；平台义务与全局覆盖率分开验收。

## Implementation

### Phase 0 — Preflight（Lead，完成）

- 入口身份、工作树、工具链、Accepted Baseline 核实。
- 正式 sealed baseline run、逐文件缺口账本、测试/质量审计刷新、所有权与任务板。
- Active Plan / Acceptance Ledger / Finding Ledger / Evidence Index 建立。

### Phase 1 — E-01 治理合同冻结 + 并行缺口整改

- WG-01（E-01）：公共接口、lane 泛化、100% gate、工具自覆盖与负向矩阵。
- WG-02（E-02）：Contracts / Domain / Persistence。
- WG-03A（E-03）：`coordinator.ts`。
- WG-03B（E-03）：`service.ts` + Host 支撑模块。
- WG-04（E-04）：Client / UI。
- WG-05（E-05）：Engineering / Platform。
- WG-06（E-06）：独立质量审查 / Mutation / 负向对照（持续）。

### Phase 2 — 集成与二次测量

- Lead 集成 Worker 交付，运行定向与全量 sealed run，重建缺口账本，派发返工。

### Phase 3 — 正式联合验收

- 冻结候选（program fingerprint），生成 Formal Evidence Set；Product/Engineering 精确 100%、Incremental/Cumulative 精确 100%×4、Historical PASS。
- `verify:all`、compat、scope、docs、diff、packed gates、平台义务与 CI 强制门禁。
- 独立 Integration/Verification Worker 复算；最终报告与 README/路线图/CHANGELOG 之外的治理文档同步。

## Worker Task Board

| Task | 负责人 | 文件所有权 | 交付 | 状态 |
| --- | --- | --- | --- | --- |
| E0-BASE | Lead | 只读 + 治理文档 | sealed baseline、缺口账本、四份账本 | DONE |
| WG-01 | E-01 Worker | `scripts/coverage/**`、`tests/engineering/coverage-*.spec.ts`、方法论文档 | 泛化 policy/lane、100% gate、自覆盖、负向矩阵 | IN PROGRESS |
| WG-02 | E-02 Worker | `packages/contracts/src/**`（除 domain 已列）、`packages/host/src/domain/**`、`packages/host/src/infrastructure/persistence/**`、`packages/host/src/infrastructure/artifacts/**` | 真实 SQLite/迁移/事务/不变量测试 | IN PROGRESS |
| WG-03A | E-03 Worker | `packages/host/src/coordinator.ts`、`coordinator-types.ts` | 协调器分支与安全 Oracle | IN PROGRESS |
| WG-03B | E-03 Worker | `packages/host/src/service.ts` 及其余 Host 支撑模块（除 WG-02/03A） | 服务/控制/审批/恢复/证据 | IN PROGRESS |
| WG-04 | E-04 Worker | `packages/client/src/**` | Client 全模块 jsdom/真实组件 Oracle | IN PROGRESS |
| WG-05 | E-05 Worker | `scripts/**`（除 `scripts/coverage/**`）、`tests/engineering/**`（除 coverage-*） | 工程 lane、平台分支、工具卫生 | IN PROGRESS |
| WG-06 | E-06 Worker | 只读；可新增独立审查测试文件（需 Lead 批准前缀） | 质量审计、Mutation/负向对照、返工判定 | IN PROGRESS |
| WG-01B | E-01 Worker | `scripts/coverage/layers/**`、layer specs | v8-node/chromium-cdp/source-map/ranges 精确 100% | IN PROGRESS |
| WG-03B-2 | E-03 Worker | new `tests/unit/m8e-service-native-*.spec.ts` | service.ts native delegation/activation/delivery | IN PROGRESS |
| WG-03B-3 | E-03 Worker | new `tests/unit/m8e-service-queue-*.spec.ts`、`m8e-service-teardown-*.spec.ts` | service.ts approval/queue/teardown | IN PROGRESS |
| WG-03C | E-03 Worker | new `tests/unit/m8e-host-guards-*.spec.ts`、`m8e-host-compat-*.spec.ts` | host support 小残余 + compat resolver 100% | IN PROGRESS |
| E7-INT | Lead + 独立 Integration Worker | 只读 + 治理文档 | 统一候选验收、Evidence Set、最终报告 | PENDING |

## Validation

- `pnpm coverage:run`（正式 sealed）→ `pnpm coverage:collect` → `pnpm coverage:baseline`（仅候选）→ `pnpm coverage:check --require-complete`。
- `pnpm verify:all`、`pnpm compat:check`、`pnpm coverage:scope`、`pnpm docs:check`、`git diff --check`。
- 真实平台 lane：macOS 本机；Linux/Windows 采用真实 VM/交接包并按 ADR-0040 联合重算。
- 关键安全谓词：E-06 独立审查 + Mutation/受控错误对照。

## Risks

- 大文件（`coordinator.ts`、`service.ts`、`browser.mjs`）分支密集，易出现“执行即覆盖”的弱测试；由 E-06 独立审查与 Mutation 对照约束。
- 工程脚本的覆盖率依赖真实 subprocess 采集；后代进程与生成代码仍可能不可精确映射，必须保留 UNVERIFIED 而非推测。
- 三平台平台分支必须真实执行；不可用其他平台或模拟替代。
- 并发测试可能引发 SQLite/端口/Chromium 竞争；Worker 仅跑定向测试，Lead 串行化全量与平台 lane。

## Documentation Impact

- 更新覆盖率方法与基线、测试质量审计、M8-D-CG 的 M8-E 承接节。
- 新增 M8-E 验收账本、Finding 账本、证据索引与最终报告。
- README / Roadmap / CHANGELOG 仅在最终签收与版本发布授权时更新。

## Completion Criteria

- 第 1～7 项 Goal 全部满足；E-01～E-06 与全部 Worker Task 有交付、独立审查与返工记录。
- 同一冻结源码身份、正式制品、真实环境证据；无未解决/未验证/异常对象。
- 最终报告给出 Technical Validation、Product Coverage、Engineering Coverage、Test Quality Acceptance、G8-07 Evidence Readiness、Commit/Push Readiness、M8-F Readiness 判定。
- 只有全部义务满足才可 `READY FOR MAINTAINER REVIEW`；否则明确 `BLOCKED`。停止并等待维护者审查，不 commit/push/归档/改版本/发版。

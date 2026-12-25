# M8-G — Integrated Acceptance & G8（实施计划）

> **状态（2026-12-24）：COMPLETED / MAINTAINER ACCEPTED。** 维护者于 2026-12-24 完成 M8-G 最终签收（**G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF**；**G8 总体 = PASS WITH RECORDED LIMITATIONS**）；本计划已归档至 `docs/plans/completed/`，最终候选冻结与 G8-01～09 集成验收完成。真实 tag / npm publish / GitHub Release 与 M9 仍 **DEFERRED / NOT AUTHORIZED**（不在本轮范围）；E4 全部 NOT RUN；G8 其余记录边界与历史证据标注见 [m8-g-final-report.md](../../reference/m8-g-final-report.md) 与 [m8-g-acceptance-ledger.md](../../reference/m8-g-acceptance-ledger.md)。
>
> **归档说明（2026-12-24）**：G8-03 视觉矩阵 109/109 checks PASS（0 failed / 0 NOT RUN），24 张截图，索引 `evidence/m8-g/visual-review/index.html`；维护者视觉签收 2026-12-24。M8-G = **COMPLETED / MAINTAINER ACCEPTED**；真实 tag / Release / publish 与 M9 延期且未授权（不在本轮）；E4 NOT RUN。
>
> **实施进度（2026-12-24，最终）**：Phase 0～4 全部完成——最终候选 `3fd5789ef1ff9533862b916408001f3e9aa90c1c`，CI `51511918894` / evidence `51511918993` SUCCESS，15-lane 联合证据集 `cca82be5…` PASS/ELIGIBLE，覆盖率精确 100%（Product 103/103、Engineering 92/92）；Phase 3 证据索引/账本/报告/追踪矩阵与文档漂移修复完成；Phase 4 维护者于 2026-12-24 视觉签收 G8-03 并验收 M8-G（带记录限制），计划归档；真实 tag / Release / publish 与 M9 延期且未授权，E4 全部 NOT RUN。

## Goal

在 `cherrchen/dsh-fusion-preset` 当前 `main`（入口 `eac33f296d95afae4b81c28fde2b6e595fb4b150`，M8-F 签收前收尾提交）上完成 M8-G：

1. 冻结唯一最终候选（commit + 源码/工程/测试/锁文件身份 + packed artifact 多层身份）。
2. 在同一最终候选上重新采集或核实 G8-01～09 的可信联合证据，逐项给出 PASS / PASS WITH RECORDED LIMITATIONS / BLOCKED 判定。
3. 建立覆盖 AC-01～24、S-01～10、UI-01～31、UI-C01～07、M8-DEBT-01～04、Coverage Requirements 的固定追踪矩阵；每条记录 Evidence Level（E0～E4）、Runtime Environment、Fresh / Historical、M9-only 标记。
4. 产出 M8-G 实施计划、证据索引、验收账本、最终报告，并修复 G8-09 发现的文档状态漂移（M8-F 签收状态、M8-DEBT-03 登记、M8-E 账本过时数字、UI-C02 过时标签、技术设计阶段表）。
5. 提交维护者审查；`G8-03` 的最终视觉签收与 M8-G 最终签收保留给维护者。真实首发授权仍保留在 M8-G 之后。

## Background

- 合同权威：[M8 技术设计 §G](../../architecture/m8-technical-design.md#g-integrated-verification--g8-0109)。
- 覆盖率要求：[M8 测试覆盖率与质量工程需求 §3/§7](../../requirements/m8-test-coverage-quality.md)，M8-G 行要求"对最终候选重新采集或核实同一源码身份的可信联合证据，执行 G8-07"。
- 功能/安全验收：[验收标准 AC-01～24 / S-01～10](../../requirements/dsh-fusion-preset-acceptance.md)。
- UI 合同与原生一致性：[M7 UI/UX 设计规范](../../requirements/m7-client-ui-design.md)、[M8 Native UI Conformance](../../requirements/m8-native-ui-conformance.md)。
- 技术债追踪：[CMRR Finding Ledger](../../reference/cmrr-finding-ledger.md) `M8-DEBT-01～04`。
- M8-A～F 均已获得维护者签收（M8-A/B/C/D/E：COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS；M8-F：COMPLETED / MAINTAINER ACCEPTED，2026-12-24）。
- 发布纪律：[发布流程](../../development/release-process.md) 规定真实首发在 M8-G 之后另行授权；`E4` 真实 npmjs.com / github.com mutation 仍 NOT RUN。

## Current State（2026-12-24，入口核实）

- 仓库：`main @ eac33f2`（clean，与 `origin/main` 同步）；生产 `packages/*` 最后变更于 `7276f24`（2026-12-14）；`062965a` 增加 SC-19 本地源码安装 `prepare`；`eac33f2` 为 M8-F 文档收尾。
- 已接受覆盖率基线：`scripts/coverage/baseline.accepted.json`，SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（MD-01，2026-12-03，保持不变）。
- M8-F 收尾证据：commit `062965a` 的 final-main CI `51502997383` SUCCESS（verify×3 / releases / coverage lane clean-checkout sealed run + exact-100% gate / gate）与 evidence `51502997259` SUCCESS（linux-lanes + windows-lanes）；本地 dirty sealed run `d82db14e…` 仅作补充，不能冒充 clean 证据。
- M8-E 三平台 15-lane 联合证据绑定 `576f602`；M8-D 最终测量 `9b9c064`；M8-B 最终视觉签收绑定 packed `2656ad2c…`（2026-12-07）。这些均早于最终 M8-G 候选，对 G8 默认列为 **Historical**，除非在最终候选上重新取证。
- 自 M8-B 视觉签收以来发生真实 UI/产品变更：`3ff3d30`（`control.tsx`、`index.ts`、`model-options.tsx` 真实 UI 修复）、`7276f24`（行为保持的 testability 提取/导出）及 M8-C/D/D-FC/E 的 runtime/storage/security/win32 修复；因此 G8-03 不能直接复用历史签收作为最终候选通过。
- 尚无 M8-G 计划、证据索引、验收账本、最终报告或 G8 专用 runner；`G8 = NOT RUN`、`G8-03 = NOT PASSED`。

## Scope

1. **最终候选冻结（Phase 0）**：确定唯一候选 commit 与 source/engineering/test/lockfile 指纹；只允许为 G8 验收所需的证据/验收脚本参数化做最小变更；任何真实缺陷修复必须记录理由并重新冻结候选。
2. **G8-01 功能完整性**：AC-01～24 逐项映射；最终候选运行完整工程套件与真实 packed E3 回归；M9-only 项（AC-11、AC-16 及 AC-01/02/03/04/10 的真实模型质量面）显式标注。
3. **G8-02 安全与执行权威**：S-01～10 逐项映射；最终候选/三平台证据；记录已批准等效安全边界与 NOT RUN 项，不伪造 PASS。
4. **G8-03 Native UI Conformance**：UI-01～31 + UI-C01～07 逐项映射；最终候选真实 packed Host + Chromium 视觉矩阵与截图索引；提请维护者 G8-03 视觉签收。
5. **G8-04 性能与资源稳定性**：最终候选运行 `pnpm bench:m8`（同口径）与资源稳定性证据；引用 M8-C M8-DEBT-01/02 关闭证据并保留诊断接口限制。
6. **G8-05 平台及执行环境兼容性**：最终候选三平台证据（本地 macOS lanes + GitHub Actions evidence workflow Linux/Windows lanes）；联合 `coverage:federated inspect/build/verify --policy m8-e` 用同一候选 tarball；WSL/SSH/multi-root 保持 OUT OF SCOPE。
7. **G8-06 持久化、迁移与生命周期**：schema v12 迁移、pre-migration backup/restore、orphan-artifact cleanup、uninstall/archive/reinstall 生命周期在最终候选的三平台证据或明确 Historical 绑定；保留 D-RDR-02/03 边界。
8. **G8-07 覆盖率与测试质量**：最终候选 clean sealed full-suite + `coverage:gate` 精确 100%×4（Product + Engineering）、逐文件、Historical 11 项精确映射、Scope Audit、Changed-code；测试质量审计与 M8-E Mutation 结论按 Fresh/Historical 标注；不得新增未批准 Ignore。
9. **G8-08 发布包与供应链**：最终候选打包一次并计算多层 artifact 身份；`pack:check` / `types:packed` / `smoke:packed`；`release:rehearse` 恢复矩阵；SBOM/NOTICE/audit/workflow checker；E4 NOT RUN；记录 SC-01～20 残余与运营前置。
10. **G8-09 最终证据、CI 与文档一致性**：M8-G 证据索引、验收账本、最终报告；修复 M8-F 签收状态、M8-DEBT-03 登记、M8-E 账本数字、UI-C02 标签、技术设计阶段表、roadmap/README/AGENTS 状态；最终候选 CI 绿；`docs:check` / `workflow:check` / `compat:check`。

## Non-goals

- 不执行真实 npm publish、真实 GitHub Release、不向远端推送 `v*` tag（包括 `v0.0.0` bootstrap）；真实首发授权保留到 M8-G 签收之后另行授予。
- 不启动 M9（真实模型基准、Provider/预算/阈值校准）；不把 E4 真实模型或真实发布行为标为已运行。
- 不做无边界重构或新功能；不修改已冻结的 M8-B UI 产品合同、M8-C 性能合同、M8-D 平台裁决、M8-E 覆盖率合同、M8-F 发布决策。
- 不重设 Accepted Baseline、不新增历史例外、不扩大 coverage exclude、不降低任何 AC/S/UI/Coverage 门槛。
- 不把历史阶段证据冒充最终候选 Fresh 证据；不能在证据缺失时报告 G8 全 PASS。

## Design

### 1. 候选冻结与证据身份

- 最终候选 = 固定 commit `C`（clean checkout）；记录 `git rev-parse HEAD`、tree、Node/pnpm/DSH、Product/Engineering/Coverage/Test Harness/Scope/Lockfile 指纹与唯一 packed artifact 的 compressed/uncompressed/member/key-member SHA-256。
- 所有 G8 Fresh 证据绑定 `C` 或 `C` 的 packed artifact；docs-only 收尾提交 `D` 可晚于 `C`，必须明确标注不影响程序/测试指纹，类似 M8-E `576f602` → `cfb2d9e` 的收尾模式。
- 历史证据保留阶段身份与 runtime，用于追踪矩阵的 Historical 行，不冒充 Fresh。

### 2. G8 证据策略

| Gate | Fresh 证据（候选 C） | 可引用 Historical（须标注） | 判定规则 |
| --- | --- | --- | --- |
| G8-01 | 完整测试套件、packed E3/关键回归、AC 逐项映射 | M1～M7 / M8-B～F 阶段验证 | 覆盖 AC-01～24；M9-only 不冒充通过 |
| G8-02 | 完整安全/authority 测试、platform 证据、三平台 lanes | M8-D 安全矩阵与等效安全边界 | S-01～10 逐项；NOT RUN/等效项明确 |
| G8-03 | 最终候选 packed Host + Chromium 视觉矩阵与截图 | M8-B 历史视觉签收（仅历史） | 需维护者 G8-03 视觉签收才可 PASS |
| G8-04 | `pnpm bench:m8` 同口径基准、压力/资源证据 | M8-C 基准与 M8-DEBT-01/02 关闭证据 | 不把诊断 snapshot 当高频路径 |
| G8-05 | 本地 macOS lanes + CI Linux/Windows lanes；联合 evidence set | M8-D/E 平台矩阵 | 同候选 source identity；平台 skip 登记 |
| G8-06 | 迁移/备份恢复/清理/卸载归档可执行测试与平台 lanes | M8-D 生命周期/存储证据 | 记录 D-RDR-02/03 边界 |
| G8-07 | clean sealed run + `coverage:gate` + scope + changed-code | M8-E Mutation/质量审计 | 四项精确 100%；无未批准 ignore |
| G8-08 | 最终 artifact、三 packed gates、release rehearsal、audit/SBOM/NOTICE/checker | M8-F 机制证据与 15/15 矩阵 | E4 NOT RUN；无真实 mutation |
| G8-09 | CI 绿、证据索引/账本/报告/追踪矩阵、docs/workflow/compat 检查 | 阶段索引/报告 | 文档状态一致，所有编号无缺项 |

### 3. 固定追踪矩阵（G8 §G.1）

建立单一 M8-G 追踪矩阵文件，逐行覆盖：

- `AC-01～24`（权威：`docs/requirements/dsh-fusion-preset-acceptance.md`）
- `S-01～10`（同上）
- `UI-01～31`（权威：`docs/requirements/m7-client-ui-design.md`）
- `UI-C01～07`（权威：`docs/requirements/m8-native-ui-conformance.md`）
- `M8-DEBT-01～04`（权威：`docs/reference/cmrr-finding-ledger.md`）
- `Coverage Requirements`（权威：`docs/requirements/m8-test-coverage-quality.md`）

每行固定列：ID、判定、权威依据/主要证据、Evidence Level（E0～E4）、Runtime Environment、Fresh / Historical、M9-only、限制/说明。缺失任何编号不得无条件 PASS。

### 4. 角色与评审

- Lead：候选冻结、计划、证据集成、G8 账本与最终报告、文档一致性、最终验证。
- 证据执行切片可并行：最终候选工程/覆盖率/性能/发布矩阵、三平台 lanes、视觉矩阵、文档一致性修复与追踪矩阵；共享文件单 owner，避免并发冲突。
- G8-03 视觉签收、M8-G 最终签收、真实发布授权仅为维护者决定，实施方只能提交 `READY FOR MAINTAINER REVIEW` 或如实 `BLOCKED`。

## Implementation

### Phase 0 — M8-F 签收入档与 M8-G 启动（当天）

- 记录 M8-F = COMPLETED / MAINTAINER ACCEPTED（2026-12-24）；归档 M8-F plan；更新 roadmap/README/AGENTS/技术设计阶段状态。
- 创建本 active plan；将 M8-G 标记为 AUTHORIZED / IN PROGRESS；修正已知状态漂移（M8-DEBT-03 登记、UI-C02 过时标签等留待 G8-09 收口，不阻塞启动）。
- 确认 G8 证据脚本入口；仅做必要的证据脚本参数化（如视觉矩阵接受最终候选 identity）；不引入产品行为变更。

### Phase 1 — 最终候选冻结与基础验证（C）

- 完成 Phase 0 变更并提交（候选 C），推送 `origin/main`。
- 在 clean `C` 上执行：`pnpm verify:all`、`pnpm test:coverage` + `pnpm coverage:gate`、`pnpm coverage:scope`、`pnpm bench:m8`、`pnpm compat:check`、`pnpm docs:check`、`pnpm workflow:check`、`node scripts/security-audit.mjs`；记录输出与 artifact 身份。
- 等待 `C` 的 final-main CI（verify×3 / coverage / releases / gate）与 evidence workflow（Linux/Windows lanes）结果；若失败，定位真实缺陷并按需重新冻结。

### Phase 2 — G8 分项证据采集（候选 C）

- G8-01/02/06：候选完整测试、packed E3/生命周期/安全 lanes、平台证据；建立 AC/S 映射。
- G8-03：候选 packed Host + Chromium 视觉矩阵（真实截图 + 索引）；提交维护者 G8-03 视觉签收请求。
- G8-04：候选 `bench:m8` 与资源稳定性；对照 M8-C 基准记录。
- G8-05：采集/下载最终候选三平台 lanes；用候选 tarball 与同候选 input index 执行 `coverage:federated inspect/build/verify --policy m8-e`；记录 Evidence Set ID 与 gate 结果。
- G8-07：候选 clean sealed run 与 exact-100% 结果；Historical 11 映射、changed-code、质量审计与 Mutation 结论 Fresh/Historical 标注。
- G8-08：候选唯一 artifact 身份、packed gates、`release:rehearse` 矩阵、SBOM/NOTICE/audit/workflow checker；E4 NOT RUN。
- 任何缺失/失败项如实记为 BLOCKED / NOT RUN / PASS WITH RECORDED LIMITATION，不得用历史证据替代同候选 Fresh 要求。

### Phase 3 — 集成追踪、账本与文档收口

- 编写 `m8-g-tracking-matrix.md`（或等价单一权威）、证据索引、验收账本、最终报告；逐项判定 G8-01～09。
- 修复文档漂移：M8-F 签收状态、M8-DEBT-03 登记、M8-E 账本过时数字/run id、UI-C02 标签、技术设计阶段表、roadmap（zh/en）、README（zh/en）、reference indexes、AGENTS。
- 核对无未批准 Ignore、无未登记 skip、无 M9/E4 误报、无真实发布副作用。
- 运行 `docs:check` / `verify:all`（如仍有源码/脚本改动）并记录最终候选 CI。

### Phase 4 — 维护者审查与签收

- 交付 M8-G 最终报告与追踪矩阵；G8-03 需维护者查看最终候选截图索引后签收；G8 总体与 M8-G 验收由维护者决定。
- 若全部证据满足：提交 `READY FOR MAINTAINER REVIEW`；否则列出阻塞项与可执行的下一步，不伪造 PASS。
- 签收后按维护者授权提交/推送最终文档（docs-only，如有）、归档计划；真实 tag / npm publish / GitHub Release 另行授权，不由 M8-G 自动执行。

## Validation

- 最终候选 `pnpm verify:all` EXIT 0；`pnpm test:coverage` + `pnpm coverage:gate` EXIT 0（clean，四门分离报告）；`pnpm coverage:scope --audit` PASS；`pnpm bench:m8` PASS；`pnpm compat:check` / `docs:check` / `workflow:check` / `security-audit` PASS。
- 三平台联合证据：同候选 source identity、matrix 全 lanes、platformObligations PASS、ten-gate `verify --policy m8-e` PASS/ELIGIBLE。
- G8-03 视觉矩阵：候选 packed artifact identity 一致、真实 Chromium 检查通过、截图索引可审阅、清理 VERIFIED_CLEAN；维护者视觉签收单独记录。
- G8-08：唯一 artifact 多层身份、`pack:check` / `types:packed` / `smoke:packed`、release rehearsal 15/15（或同口径完整矩阵）、audit shipped clean；E4 明确 NOT RUN。
- 文档：`docs:check` 0 errors / 0 warnings；追踪矩阵覆盖全部编号；无 M8-F/M8-G 状态漂移。

## Risks

- 最终候选若需要修改产品/脚手架脚本，所有 Fresh 证据必须针对新候选重跑或重新绑定；避免在证据采集后修改源码/测试。
- 三平台 evidence workflow 依赖 GitHub Actions 与 Linux/Windows runner；若某平台 lane 失败需按真实缺陷/环境问题分类，不能静默 skip。
- G8-03 依赖维护者视觉签收；在获得签收前 G8-03 只能为 `PENDING MAINTAINER VISUAL SIGN-OFF`，不能报告 G8 全 PASS。
- M8-E 历史证据（Mutation、平台矩阵）与最终候选身份不同；须在追踪矩阵标注 Historical，并尽可能用最终候选 Fresh 运行补齐关键门禁。
- E4 真实发布/真实模型行为在 M8-G 不可达（授权边界）；报告中必须保持 NOT RUN，不能把本地 Verdaccio / GitHub double / scripted provider 冒充 E4。

## Documentation Impact

- 更新 M8-F 文档为 MAINTAINER ACCEPTED（2026-12-24），归档 M8-F plan。
- 新增 M8-G plan、证据索引、追踪矩阵、验收账本、最终报告（`docs/reference/m8-g-*`）。
- 更新 `docs/roadmap/README.md` / `.en.md`、`docs/README.md` / `.en.md`、`docs/plans/README.md`、`docs/reference/README.md` / `.en.md`、`docs/reference/m8-evidence-index.md`、`docs/architecture/m8-technical-design.md`（状态表）、`AGENTS.md`、`docs/reference/cmrr-finding-ledger.md`（M8-DEBT-03）、`docs/reference/m8-e-acceptance-ledger.md`（过时数字）、`docs/requirements/m8-native-ui-conformance.md`（过时 UI-C02 标签）等在适用时同步。
- `docs:check` 必须通过；双语 README/roadmap 同步。

## Completion Criteria

1. M8-F 签收记录与 plan 归档完成；M8-G 状态正确标记。
2. 最终候选 commit / source 指纹 / packed artifact 身份唯一冻结；G8-01～09 Fresh 证据按计划采集或明确记录 Historical/限制/阻塞。
3. 固定追踪矩阵覆盖 AC-01～24、S-01～10、UI-01～31、UI-C01～07、M8-DEBT-01～04、Coverage Requirements；每行包含 Evidence Level、Runtime Environment、Fresh/Historical、M9-only。
4. 最终候选验证全部门禁与三平台联合证据满足要求（或如实报告未满足项）。
5. G8-03 视觉矩阵与截图索引交付，等待/获得维护者视觉签收；G8 总体由维护者签收。
6. 最终报告给出 G8-01～09 判定、M8-G readiness、诚实边界（E4 NOT RUN、真实发布未授权、M9 未授权）；无未登记漂移；docs/CI 一致。

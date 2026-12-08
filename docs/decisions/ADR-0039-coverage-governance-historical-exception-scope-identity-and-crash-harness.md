# ADR-0039 — Coverage Governance：历史例外、Scope 身份与 Crash Harness 工程

| 文档属性 | 内容 |
| :--- | :--- |
| 状态 | **Accepted / Effective**：R4 工程实现完成；11 项精确历史例外已随 M8-B-FR-Closeout 维护者最终签收生效（2026-12-07），M8-C 继续以同一 Accepted Baseline 与精确例外执行 |
| 日期 | 2026-12-07 |
| 决策者 | 项目维护者（R4 有限实施授权）；Agent 完成逐项调查与实现 |
| 决策 | DEC-B3-15 / DEC-B3-16 / DEC-B3-17 |
| 关联需求 | R4E-18～21、R4E-23、R4E-24；M8 Coverage Scope & Methodology |
| 关联决策 | DEC-B3-10～14（ADR-0038）；Coverage Accepted Baseline MD-01 保持有效 |
| 取代 | 无；本 ADR 不取代 Accepted Baseline，不改变 Bootstrap Exception |

## 1. Context

M8-B3-R3 留下三项 Coverage 治理阻塞：

1. Historical comparison 报告 11 个 unverified 对象，R3 将其归类为“无效 provider anchor（Type D）”，但该结论未经维护者授权的独立复核。
2. Accepted Baseline 的 scope fingerprint 与当前 resolved scope manifest 不一致（IDENTITY-FAIL）；R3 未区分“合法的文件集合变化”与“Scope Policy 变化”。
3. 两个 R3 crash harness 脚本（655 行）在 Vitest provider 之外，占 Changed-code 缺口的绝大部分；R3 未完成工程重构。

维护者 R4 Prompt 授权在逐项证明成立的前提下实施有限治理：一次性精确历史例外、Scope 身份区分与 Crash Harness 工程重构，并明确这些授权不等于预先认定结论成立。

## 2. Decision

### DEC-B3-15 — Exact historical invalid-anchor exception

Status：**R4 HISTORICAL RECORD / SUPERSEDED BY FR MAPPING FIRST**。R4 记录保留，不是对历史例外的最终签收。

独立复核结论（与 R3 报告不同，且不沿用其前提）：11 个 unverified tuple 不是 baseline provider anchor，而是**当前候选坐标下由历史 comparison 层翻译产生的锚点**；对应的 baseline 对象本身是合法且有覆盖的对象。真实缺陷位于历史比较层：

- branch 的 `locationIndex` 未随插入的兄弟操作数平移（index 8→12 等）；
- statement 的零计数插入位于对象结束行时，真实 provider span 延长而翻译结束行停留在插入前。

因此本决策不是把“畸形 baseline anchor”合法化，而是对**精确的 11 个翻译锚点 tuple** 建立一次性、可独立复核的例外：

- 例外身份绑定 Accepted Baseline（路径、SHA-256、runId）、base revision、source/scope 指纹、per-file source digest 与 historical object universe 指纹；
- 每个 tuple 必须能由当前 hunks 从 baseline 对象精确翻译得到，且该 baseline 对象确实有覆盖；wildcard、近邻、函数名、模糊 span 一律拒绝；
- raw 比较结果保持不变：`regressions` / `unverified` / `anomalies` 按实际计数报告，另记 `acceptedInvalidHistoricalAnchors` 与 `unresolvedHistoricalObjects`；
- Formal Historical verdict 为 **PASS WITH EXPLICIT HISTORICAL EXCEPTION**（exit 0）；新增 unverified / regression / anomaly 一律不获豁免；
- 例外 ledger 独立文件 `scripts/coverage/historical-exceptions.json`，逐项记录 baseline anchor、classification、current provider key 与证据。

### DEC-B3-15 — FR 修订：Precise Historical Mapping First

Status：**APPROVED**。首先尝试可证明的确定性坐标校正；若需要大范围 AST 编辑匹配，允许精确对象映射绑定 Accepted Baseline、源文件、历史宇宙和真实 provider map。映射不是豁免：每次检查真实目标，零计数仍为 regression，无法证明同一对象时为 unverified。不得重置 Baseline、缩减 Scope 或激活未签收例外。

FR 选择 `EXACT_OBJECT_MAPPING`，依据与 11 项对账见 [FR Historical Object Mapping](../reference/m8-b3-fr-historical-object-ledger.md)。R4 机器账本保留为历史数据，不参与当前判定。DEC-B3-16/17 不变。

### DEC-B3-16 — Scope Policy / Resolved Manifest / Historical Object Universe 身份

Status：**IMPLEMENTED**。

Coverage 身份拆分为三个独立维度：

- **Scope Policy Identity**：分类与选择规则（roots、include/exclude 规则、out-of-language / non-source 类别、approved ignores）。Policy 改变必须被检测，不能伪装为普通文件增减。
- **Resolved Scope Manifest Identity**：当前候选实际纳入的完整文件集合，用于 sealed evidence integrity；新增合法文件必须进入当前 Coverage 义务。
- **Historical Object Universe Identity**：历史 baseline 的受测文件与原始源码集合，决定必须比较的历史覆盖义务。

历史比较不再以 resolved manifest 字节哈希作为必要条件，而是从 base revision 重建 baseline-era manifest（其摘要必须等于 baseline 记录的指纹），并给出三项身份与以下判定：

- 合法新增文件/全增量 policy 变化：允许比较，记录 `scope-policy-additive-change`；
- 移除仍覆盖现存历史文件的 include 规则、新增 hidden exclude、policy 丢弃历史文件：FAIL；
- 历史文件被合法删除：记录为删除义务，不拒绝比较；
- baseline manifest 不可重建或指纹被篡改：FAIL。

### DEC-B3-17 — Crash Harness engineering architecture

Status：**IMPLEMENTED**。

可复用工程逻辑与实际独立进程执行入口分离：

- `scripts/lib/m8-b3-task-crash-*.mjs` 承担 scenario/case 定义、marker 身份与校验、PID/存活验证、进程编排与 SIGKILL、SQLite 证据快照、recovery oracle、证据 schema、cleanup 与失败分类；
- 两个 tracked driver（`scripts/e2e/m8-b3-task-crash-child.mjs`、`scripts/e2e/m8-b3-task-crash-recovery.mjs`）只保留 CLI 入口（各 1 条语句）；
- Vitest 以真实行为测试库逻辑（含真实 SIGKILL 矩阵），driver 的残余执行路径由 Vitest 采集覆盖；
- 真实 SIGKILL 证据与 Coverage 证据严格分离：SIGKILL 仍由真实独立进程产生，不因 Coverage 采集改为 graceful shutdown；
- 不通过 ignore、缩 Scope、重设 Baseline 或伪造命中获得覆盖。

## 3. Alternatives Considered

| 候选 | 结论 |
| --- | --- |
| 按 R3 结论把 11 项写成 Type D 并静默归零 | 拒绝：结论错误且会伪造历史身份 |
| 最近行/函数名/链序 index 的模糊 remap | 拒绝：制造身份证据，可能掩盖真实回归 |
| 新建 Accepted Baseline 取代历史义务 | 拒绝：绕过历史防退化，需要维护者单独授权 |
| 关闭 scope fingerprint 校验 | 拒绝：会把真实 policy drift 一起放过 |
| 对 crash harness 直接给 Coverage exemption | 拒绝：未经 Scope Policy 治理授权，且先用工程重构解决 |
| 用同名测试/Crash PASS 推断覆盖率 | 拒绝：provider counts 不能由 PASS 次数替代 |

## 4. Consequences

- Historical comparison 能区分“合法新增/删除文件”和“Scope Policy 改变”，同时保留历史删除义务与对象级 anti-regression。
- 11 个精确 tuple 的例外可独立复核；维护者最终签收前，Formal Historical verdict 只能以“带明确例外”的状态报告。
- Engineering Changed-code 由真实 Vitest 执行覆盖；driver 保持薄入口，真实 SIGKILL 证据继续独立成立。
- 本 ADR 不改变 SQLite Schema v12、Projection Wire v2、Handoff Contract v1、DSH exact `0.2.2-rc.5` 或 M8-B 已冻结架构。

## 5. Implementation & Verification

- `scripts/coverage/check.mjs`：exception ledger loader/validator/applier、`analyzeHistoricalScope`、`PASS WITH EXPLICIT HISTORICAL EXCEPTION` verdict、raw/settled 计数。
- `scripts/coverage/run-manifest.mjs`：`scopePolicyFingerprint` / `scopeResolvedFingerprint` / `historicalObjectUniverseFingerprint` 的身份计算与 strict field 校验；`collect.mjs` / `baseline.mjs` 记录同一身份。
- `scripts/coverage/historical-exceptions.json`：11 个精确 tuple 的机器可读 ledger。
- `scripts/lib/m8-b3-task-crash-*.mjs` + 薄 driver + `tests/engineering/m8-b3-task-crash-*.spec.ts`。
- 负向测试覆盖：同名 key 他文件不豁免、新增 invalid anchor 不豁免、真实 uncovered 不豁免、错误 baseline/base/metric 不豁免、tampered ledger 不豁免、changed-code 不受影响；合法新增文件允许、合法删除记录义务、include 规则修改检测、新 exclude 不绕过、历史文件移出 FAIL、manifest 缺失/篡改 FAIL。
- 精确 tuple 的逐项复核记录见 [R4 historical object ledger](../reference/m8-b3-r4-historical-object-ledger.md)。

# M8-A 综合交付报告 — Foundation & Capability Audit / Foundation Closure

<div align="right">

**阶段**：M8-A（Foundation & Capability Audit，含 Foundation Closure；M8 内部实施阶段，不是新增 Milestone）
**初始基线**：`4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0`
**Review Checkpoint**：`d0ccc4750a27a80aa724f6faaf31edbfb566ccfc`
**验证源码候选**：`21d0272fd6a2beeba0c150e9f38083a86e1f9590`
**证据集成提交**：`e06cc4a46c18830445ff630486f9cbf5fe19b288`
**正式 Coverage Run**：`caa03602-b465-453f-a352-ac8f347dba6a`
**日期**：2026-12-03
**状态**：M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；External Validation = **PASS WITH LIMITATIONS**；Implementation Review = **ACCEPTED**；Documentation Consolidation = **ACCEPTED**；Coverage Accepted Baseline = **ACCEPTED**；Plan = **ARCHIVED**；M8-B～G = **NOT STARTED / NOT AUTHORIZED**

</div>

> 本文件是 M8-A 的**唯一综合交付入口**：面向没有经历 M8-A 开发过程的读者，说明目标、实际交付、最终身份、门禁结果、剩余风险与维护者待决事项。它不是新的 Requirements、ADR、Roadmap 或验收权威；每项事实的权威来源在 §11 与附录 A 中链接。历史结论均标注所属阶段与身份，不以当前时态重述。

## 1. 目标与边界

M8-A 的目标是为 M8-B～G 建立**可信、可审计、可复现**的工程基线，而不是提前实施正式产品功能：

1. 以实际安装的 DSH `0.2.2-rc.5` 为唯一能力基线，冻结原生 UI 能力矩阵、真实视觉参考与差异矩阵；
2. 用隔离 PoC 消除「原生模型选择器能否合法扩展」等关键不确定性；
3. 为 Evidence Index 与 Projection 建立可重复性能基线；
4. 建立全仓库 Coverage 基础设施、真实双域基线、对象级防退化与 Changed-code Coverage；
5. 完成平台、数据生命周期、发布工程与供应链审计；
6. 冻结 M8-B～G 技术设计、阶段边界与 G8-01～09。

边界：

- 不修改 `packages/*/src` 生产源码、DSH 依赖、SQLite Schema v12、Projection Wire v2、Handoff Contract v1；
- 不执行 M8-B～G 正式产品实施；
- 不发送真实付费模型请求（E4/M9 边界）；
- M8-A 执行阶段不接受 Coverage Baseline、不批准 SP-01 最终菜单架构、不执行 commit/push/tag/release。上述事项已由维护者在 2026-12-03 最终签收中裁决：MD-01 接受正式基线；MD-02 以 **Fusion Composer — Selective Native Fork** 取代原菜单架构路线；MD-03 将视觉参考与最终 UI 验收分离。见 §12。

M8-A 分两段执行：**初始 Foundation & Capability Audit**（A-01～A-09，产出能力、视觉、性能、覆盖率、平台与设计基线）与 **Foundation Closure**（FC-01～09 + FC-Final，处理 Review Checkpoint 的 M8A-R01～R11 并完成最终独立验证）。

## 2. 初始审计实际交付（A-01～A-09）

初始审计在 `4c6e9ea` 的 M8-A 工作树上完成，交付时判定为 **COMPLETED WITH RECORDED GAPS**：9 个工作包全部交付，其中 5 个 PASS、2 个 PASS WITH LIMITATIONS（A-04、A-06）、2 个 PASS WITH RECORDED GAPS（A-03、A-07）。历史计数与证据保留在[初始审计验证报告](./m8-foundation-verification-report.md)与[证据索引](./m8-evidence-index.md) §2～§8。

| 工作包 | 交付 |
| --- | --- |
| A-01 签收同步与 M8 立项 | M1～M7 签收核实；M8 七阶段路线；A-01～09 计划 |
| A-02 原生 UI 能力审计 | 116 个 SlotMap 键、13 个 SlotFactory；与随包 `slot-catalog.ts` 交叉校验 0 diffs；rc.5 关键接缝逐项核实 |
| A-03 原生视觉基线 | 真实 DSH Web Host + Chrome 158 CDP；**43 条编目截图 + 8 张探索帧 = 磁盘 51 张**；D-01～D-11 差异矩阵；全部 `VERIFIED_CLEAN`，零真实 Provider 请求 |
| A-04 高风险原生 UI Spike | SP-01～05 能力核实；SP-01 当时仅到能力与现状证据，后续由 FC-06 补齐隔离 PoC |
| A-05 Evidence Index 性能 | 4 档可重复基线；根因：无界扁平 Map、单会话读取 O(全局条目数) |
| A-06 Projection 性能 | 23 类全历史读取；`listBatches`×4、`listPlans`×3；缺 `EXPLAIN QUERY PLAN` |
| A-07 覆盖率与质量审计 | 双域真实基线、分母正负对照、8 项合并 Oracle、36 项工具自测、测试质量审计与 Mutation 可行性 |
| A-08 平台与发布工程审计 | 平台矩阵、数据生命周期、唯一 Artifact、20 条供应链缺口 |
| A-09 技术设计与 Gate 冻结 | M8-B～G 设计、G8-01～09、追踪矩阵、维护者待决清单 |

**历史边界**：初始审计的 Coverage 报告没有 run manifest / report digest；`report-identity.json` 由 Collection 阶段写出，旧报告可被赋予新身份（M8A-R01）。该机制随后由 Foundation Closure 替换，见 §3 与 §6。初始审计中 SP-01 的 `Fusion Integration PoC = PARTIALLY VERIFIED`、多层采集未接入、`smoke`/`types:packed`/`smoke:packed` 未执行，都是**该阶段的事实**，不是当前状态。

## 3. Foundation Closure 整改（FC-01～09 + FC-Final）

Foundation Closure 的完整实施与证据见[Closure 报告](./m8-a-foundation-closure-report.md)；本节只给结论。9 个工作包全部完成，其中 FC-02/03/06/08/09 带明示限制。

| 工作包 | 结论 | 关键交付 |
| --- | --- | --- |
| FC-01 Coverage Run Identity | DONE | `run-manifest.mjs` + `run.mjs`；start → execute → seal → consume；报告摘要逐字节校验；Coverage Gate 与 Test Execution Gate 分离 |
| FC-02 对象级防退化与基线治理 | DONE | Statement / Branch location / Function / Line 四类源码位置对象；candidate / accepted 生命周期；历史 `baseline.json` 原样保留 |
| FC-03 Merge 与多层采集 | DONE | 目标身份 + 映射合同 + 路径归一化 + 原子发布；真实 Node 子进程 19/19、Chromium 15/15 |
| FC-04 全仓库 Scope 审计 | DONE | 505 文件 / 291 可执行 / 0 unclassified；Approved Ignore = 0；注释感知 ignore 扫描 |
| FC-05 Changed-code Coverage | DONE WITH LIMITATIONS | 四类对象独立判定；默认拒绝非 formal 证据；本轮自身缺口登记为一次性 Bootstrap Exception |
| FC-06 SP-01 补充 PoC | DONE（含负面发现） | 真实 Host + Chromium 隔离 PoC 75/75；四维度分开；Configuration Authority 负面发现 |
| FC-07 文档、证据与交接 | DONE | 定向修正、十维证据身份治理、外部验证 Prompt 重写、可重建实验程序入库 |
| FC-08 H07 专项调查 | DONE（根因未确立） | 分类 NON-DETERMINISTIC；失败路径 ESTABLISHED；225 次有界重复；诊断增强；合同未改 |
| FC-09 集成验证与退出验收 | DONE WITH LIMITATIONS | FCE-01～18 逐项；工程门禁、Artifact、资源与证据归档 |

M8A-R01～R11 与新增 M8A-V10-F1 的逐条状态见 [Finding Ledger](./m8-a-foundation-closure-finding-ledger.md)；最终签收决定见 §12。

## 4. 最终身份与独立验证

### 4.1 身份链

| 项 | 值 | 说明 |
| --- | --- | --- |
| 初始基线 | `4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0` | M8-A 初始审计起点；生产源码指纹即此树 |
| Review Checkpoint | `d0ccc4750a27a80aa724f6faaf31edbfb566ccfc` | 维护者审查 R01～R11 的快照 |
| 验证源码候选 | `21d0272fd6a2beeba0c150e9f38083a86e1f9590` | 最终独立验证与正式 run 的测量对象 |
| 证据集成提交 | `e06cc4a46c18830445ff630486f9cbf5fe19b288` | 只新增文档、候选基线与快照，不改变七项内容指纹，不是新的测量对象 |
| 正式 Coverage Run | `caa03602-b465-453f-a352-ac8f347dba6a` | `status=sealed`、`dirty=false`、四门全 PASS |
| 正式候选基线 | `scripts/coverage/baseline.candidate.json` | 1,307,754 B；SHA-256 `792d120b4eb5ce8cdc3d87652d7b968ebe8e3c469c5e206cf042b84b8f6ecb37`；`diagnosticOnly=false` |
| 正式 Accepted Baseline | `scripts/coverage/baseline.accepted.json` | 1,308,202 B；SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`；run `caa03602…`；维护者批准引用记录在 `approval` 字段 |
| 正式 Artifact | SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e` | 476,306 B / 114 members；与 M8-A 参考逐字节一致 |

### 4.2 七项内容指纹（与验证源码候选一致）

| 字段 | 值 |
| --- | --- |
| Product Source | `6ddc96eb9610cb521ad4d47165566b405c83d867c8004afc86e93e6d77bb9314`（92 文件） |
| Engineering Source | `cb1c956ab619f4d4386d5968f07e39ac8edfee1ab700f433e177944ab9c76260`（54 文件） |
| Coverage Source | `57c7b3752ed42e3c3923505b9b00c22f4dddae2792f4e14572fb0b9ba80ac913`（146 文件） |
| Test Harness | `92b286ca30cb108ed6e2487c034064da8487f488907e6e8510d483538150fc7c` |
| Scope Manifest | `f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69` |
| Coverage Configuration | `6b3f79d3e7e9c4860d34ec13d1e9fe0c71023de6a4ab99e2ef52f5b06bfb7b8e` |
| Lockfile | `162afdf1e4cf26a609b69b05d27b171a63ce828bfdaf5d857c159f8c284b6153` |

### 4.3 独立验证结论

| 项 | 结果 |
| --- | --- |
| External Validation | **PASS WITH LIMITATIONS** |
| Independent Checkout | **VERIFIED**（独立 clean checkout；HEAD 等于验证源码候选） |
| Non-nested Host | **VERIFIED**（`ps` / `sandbox-exec` 可用；`pnpm e2e:m6:sandbox` 46/46） |
| Separate Physical Machine | **NOT USED**（同一物理宿主上的独立实例） |
| Maintainer Environment Waiver | **APPROVED**（仅适用于本次 Foundation Closure 独立复验，不替代 M8-D） |
| 完整测试 | **83 文件 / 775 用例：774 passed、0 failed、1 skipped** |
| 正式基线四门 | Test Execution / Test Suite Completeness / Coverage Evidence Integrity / Formal Baseline Eligibility 全部 **PASS** |
| `coverage:check` | **PASS-CANDIDATE（exit 0）**：0 regressions / deletions / anomalies |
| `CI=true pnpm verify:all` | **exit 0** |
| Cross-platform CI | 验证源码候选：`47101821771`（5 Job SUCCESS，三环境均为 83 files / 774 passed / 1 skipped / 0 failed）；证据集成提交：`47110620454`（5 Job SUCCESS） |

V-01～V-12 的逐项判定见[最终独立验证报告](./m8-a-final-independent-validation-report.md) §2；原始报告摘要、命令退出码与截图清单见[最终验证证据附件](./m8-a-final-independent-validation-evidence-index.md)。

## 5. 工程门禁结果

最终独立验证实际执行（不是从历史继承）：

| 检查 | 结果 |
| --- | --- |
| `pnpm compat:check` | exit 0 |
| `pnpm lint` | 0 warnings / 0 errors |
| `pnpm typecheck` | 4/4 packages |
| `pnpm build` | exit 0 |
| `pnpm test` | 83 files / 775 tests / 774 passed / 1 skipped / 0 failed |
| `pnpm smoke:compose` | 32/32 |
| `pnpm pack:check` | 114 members，声明闭包完整 |
| `pnpm types:packed` | 严格通过（`skipLibCheck` 关闭） |
| `pnpm smoke:packed` | 32/32 |
| `pnpm docs:check` | 0 errors / 0 warnings |
| `git diff --check` | clean |
| `pnpm e2e:m6:sandbox` | 46/46（非嵌套 macOS） |

M8-A 初始审计阶段**未执行** `smoke` / `types:packed` / `smoke:packed`，因此当时不得宣称 `verify:all` 通过；该缺口已由最终独立验证补齐。历史口径保留在[初始审计验证报告](./m8-foundation-verification-report.md) §9。

## 6. Coverage 基础设施、候选基线与 Changed-code

### 6.1 已交付能力

- **Run Identity**：真实采集运行产生并 seal；消费者只接受通过校验的 manifest；报告摘要逐字节校验；事后重新赋予身份被拒绝。
- **对象级防退化**：Statement / Branch location / Function / Line 四类对象按源码位置比较；同源码严格比较；跨源码用 Git hunk 映射，不可映射为 `UNVERIFIED`。
- **基线生命周期**：历史初始测量（`baseline.json`）→ CANDIDATE（`baseline.candidate.json`）→ 维护者批准 → ACCEPTED；候选默认不覆写已接受基线。
- **Verified Merge / 多层采集**：目标身份、映射合同、路径归一化、结构校验、原子发布；真实 Node 子进程与 Chromium 实验通过。
- **全仓库 Scope 审计**：0 unclassified；Approved Ignore = 0；Product 92 文件范围未缩减。
- **Changed-code Coverage**：四类对象独立判定；默认拒绝非 formal 证据；退出码 0/1/2/3 明确区分。

方法与范围权威：[覆盖率范围与统计方法](./m8-coverage-scope-and-methodology.md)（§14 为最终合同，§15 为 Formal Run Eligibility）。数值权威：[覆盖率基线](./m8-coverage-baseline.md)。

### 6.2 正式候选基线

| 项 | 状态 |
| --- | --- |
| Coverage Candidate Baseline | **FORMAL CANDIDATE COMMITTED**（run `caa03602…`；`diagnosticOnly=false`；SHA-256 `792d120b…`） |
| Coverage Accepted Baseline | **ACCEPTED（2026-12-03，MD-01）**：真实 CLI `node scripts/coverage/baseline.mjs accept` 接受；`scripts/coverage/baseline.accepted.json`、1,308,202 B、SHA-256 `38f2d170…`；与正式候选的 coverage 对象、统计范围、计数与测量身份逐项一致（`baseline.mjs diff` 0 gained / 0 lost、0 计数差） |
| 历史诊断候选 | run `3c5ff8ea…`、`diagnosticOnly=true`、SHA-256 `e1e1b52e…`；保留在 Git 历史 |
| 初始历史测量 | `scripts/coverage/baseline.json`；保留为历史材料，不是接受基线；**未修改** |
| Bootstrap Exception 缺口快照 | `scripts/coverage/bootstrap-exception-gaps.json`；**未修改**；Changed-code Gate 仍为 UNCOVERED |

正式候选与历史诊断候选的逐对象差异为 **132 lost / 134 gained**：`diff-coverage.mjs` 89/89（源码与映射变化）、`run-manifest.mjs` 1 lost（执行上下文差异）、`e2e/browser.mjs` 42 lost / 45 gained（失败与清理路径）。Product 域无变化。源码不变的 43 个 lost objects 已逐项核查：未发现 Run Identity、拒绝路径、资源所有权、安全清理、Lease、Sandbox 或异常恢复的关键合同失去独立 Oracle 验证（S01–S33、T01–T15 在最终完整测试中通过）。该差异保留为 **M8-E E-01** 覆盖率闭合义务。**PASS-CANDIDATE 不代表相对历史基线零退化。**

### 6.3 Changed-code Gate 与 Bootstrap Exception

正式 run 的 Changed-code 判定：

| 对象 | 覆盖 | 百分比 |
| --- | ---: | ---: |
| Statements | 2,636 / 3,726 | 70.75% |
| Branches | 1,783 / 2,961 | 60.22% |
| Functions | 327 / 402 | 81.34% |
| Lines | 2,335 / 3,128 | 74.65% |

判定 **UNCOVERED / exit 1**，不是 PASS。新缺口快照 `scripts/coverage/bootstrap-exception-gaps.json`：62,020 B、SHA-256 `ec0084962fb6365b74941369137e8bd700fa5700109b1c184401b5a5dec5d206`，来源正式 run `caa03602…`。

维护者 2026-12-03 有限收尾授权把本轮新增 Coverage 工具尚未闭合的缺口登记为**一次性 Coverage Bootstrap Exception**：仅适用 M8-A Foundation Closure，不延续至 M8-B～G，不新增 Ignore，不降低 M8-E 四项 100% 目标，**不等于 Changed-code Gate PASS**。关键正确性拒绝路径已有独立 Oracle。权威记录：[Bootstrap Exception](./m8-coverage-bootstrap-exception.md)。

## 7. SP-01 四维度判定

SP-01 是 M8-B1 的前置调查。四个维度必须分开，不得合并为单一 PASS：

| 维度 | 判定 | 依据 |
| --- | --- | --- |
| Native Capability | **VERIFIED** | `conversation.input.model.options` 真实、公开、上游 Agent Team 已在用；`ModelDirectory` 公开；`ModelSelect` 未导出；整槽遮蔽会丢失 `.label`/`.options` 并破坏其他插件 |
| Fusion Integration PoC | **VERIFIED（隔离 PoC）** | 真实 DSH `0.2.2-rc.5` Web Host + 真实 Chromium + 隔离 `DSH_HOME`/Profile + 脚本化 Provider；75/75；`VERIFIED_CLEAN`；三阶段 `capturedRequests=0` |
| Configuration Authority | **NOT SINGLE AUTHORITY（负面发现）** | 原生 Model 行 → `agent.model.select` + `agentDefaultModel.saveSelection`；Fusion 行 → SQLite `route_overrides` + `applyRouteToLiveAgent`。PoC 实测原生 Model 行改变实时 Lead 模型后 Fusion 路由快照未跟随 |
| Final Menu Architecture | **SUPERSEDED BY MD-02，后由 ADR-0037 Mapping A 取代**（历史状态：PENDING MAINTAINER APPROVAL） | MD-02 先将 M8-B1 路线调整为 **Fusion Composer — Selective Native Fork**；2026-12-04 维护者最终选择 **Mapping A — Native Lead Authority + Fusion Sidekick Authority + Original Native Model Selector**（ADR-0037）。原「options 追加 + Fusion 二级面板」与 Composer Fork 均成为历史候选。PoC 只证明历史布局技术可运行，不证明产品可接受；SP-01-B 在 rc.5 仍无法合法实现 |

权威记录：[SP-01 隔离 PoC 报告](./m8-sp01-native-model-selector-poc.md)；能力与接缝见[原生 UI 能力矩阵](./m8-native-ui-capability-matrix.md) §4；新目标架构见 [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)。Composer Chain Capability = **VERIFIED**；Selective Fork Target = **APPROVED**；Feasibility = **PENDING M8-B1 PREFLIGHT**；Implementation = **NOT STARTED**；Configuration Authority = **TARGET APPROVED / IMPLEMENTATION PENDING**，SP-01 的 **NOT SINGLE AUTHORITY** 负面发现保留。

## 8. 剩余风险与视觉参考

### 8.1 H07 非确定性失败

| 项 | 结论 |
| --- | --- |
| Failure Classification | **NON-DETERMINISTIC** |
| Failure Path | **ESTABLISHED**：`#releaseHost` listener 枚举分支可在约 411ms 产生 `RESIDUAL` |
| Root Cause | **NOT ESTABLISHED**（225 次有界重复 0 次再现；CI 工件无 release report） |
| Regression | **NOT CONFIRMED** |
| Contract | **UNCHANGED**：H07 保留，`VERIFIED_CLEAN` 未弱化，未用 retry/sleep 掩盖，未按进程名清理 |
| 剩余风险 | 同类瞬时监听器冲突仍可能让任意依赖 `#releaseHost` 严格 clean 的 H0x 失败；下次失败可直接从诊断报告判定残余 pid 归属 |

权威记录：[H07 专项调查](./m8-h07-investigation.md)。

### 8.2 M8A-V10-F1 — Pause-to-Resume Trusted Click Failure

| 项 | 结论 |
| --- | --- |
| 现象 | Pause 成功；点击 Resume 时 Chromium 未向 `data-fusion-action="resume"` 投递可信点击；`tc-pause` 连续两次复现 |
| 观察事实 | Pause 后 `phase=paused`、`resume.disabled=false`；失败点击 `trusted=true` 但 `target=null`、`inControls=false`，坐标 `(550,538)` |
| Root Cause | **NOT ESTABLISHED** |
| Product Defect | **NOT CONFIRMED** |
| Harness Defect | **NOT CONFIRMED** |
| 状态 | **OPEN / TRACKED**；纳入 M8-B2 前置调查与回归验收；本轮不修复生产 UI |

### 8.3 V-10 视觉参考

最终独立验证已取得 5 类真实截图：原生 Agent Team / Team Board（NUI-08）、原生 Plugins / Fusion 配置页（NUI-10）、Fusion Pause、Recovery、Sidekick 历史。**Visual Reference Delivery = ACCEPTED AS FOUNDATION（MD-03）；Final UI Acceptance = DEFERRED TO M8-B**。该决定不代表维护者已逐张查看或批准最终截图效果，也不代表任何 UI 功能失败已被接受为正常；G8-03 仍未通过。

保留限制：原生无插件 Plugins 页面在空 Session 中点击后未离开 composer（两次尝试）；Team Board 截图中子智能体最终响应为 `scripted: no remaining steps`（脚本队列耗尽，不是产品 verdict）。截图清单见[最终验证证据附件](./m8-a-final-independent-validation-evidence-index.md) §6。

### 8.4 其他明示限制

- Windows / WSL / SSH 无运行证据；Linux 仅有 CI 门禁，不构成原生 Host/Sandbox 验证。
- 数据保留、清理与配额策略未定（OQ-010 / NFR-08）。
- Projection 的 `EXPLAIN QUERY PLAN` 未取证；Mutation Testing 未运行。
- 完整分批（shard / project）运行的正式 Coverage 合同未实现，分批结果只能作非正式证据。
- 真实模型行为、成本与阈值校准属于 M9/OQ-025，M8-A 不提供结论。

## 9. M8-B～G 前置条件与后续义务

| 项 | 状态 / 义务 |
| --- | --- |
| M8-B 授权 | **NOT AUTHORIZED**；不得自动启动 |
| M8-B1 | 架构已由 MD-02 批准为 **Selective Native Fork**；B1-PRE 必须先完成许可、依赖闭包、接管与行为等价性调查，且不复制源码 |
| M8-B2 | 动工前必须调查并回归 **M8A-V10-F1** |
| Changed-code 前置 | 能力已建立；正式 Gate = UNCOVERED，一次性例外仅限 M8-A；M8-B 新增代码不得引用该例外 |
| Coverage Accepted Baseline | **ACCEPTED（MD-01）**；M8-B 起点与 M8-E 基线使用 `baseline.accepted.json`（run `caa03602…`） |
| Coverage 闭合 | 132/134 对象差异与 Bootstrap 缺口全部纳入 **M8-E E-01** |
| M8-C | M8-DEBT-01/02 仍开放；`EXPLAIN QUERY PLAN` 是否提前取证待决定 |
| M8-D | 平台范围、数据保留、跨平台 Sandbox 与生命周期验证 |
| M8-E | 四项 100% + Engineering 100%；Python 覆盖率合同、Mutation Testing、正式分批合同待决定 |
| M8-F | 唯一发布 Artifact、部分发布恢复、供应链缺口（M8-DEBT-03/04） |
| M8-G | G8-01～09；G8-03 需维护者视觉签收；G8-07 需四项精确计数 100% |
| G8 / Release / Version | **NOT RUN / NOT READY / `v0.0.0`** |

## 10. 维护者决策清单

### 10.1 已在最终签收中裁决（MD-01～03）

| # | 决策项 | 结论 | 权威 |
| ---: | --- | --- | --- |
| 1 | SP-01 最终菜单架构 | 由 **Fusion Composer — Selective Native Fork** 取代；原 options 追加布局成为历史候选 | [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) |
| 2 | 配置权威映射 A/B/C/D | 方向冻结：Deployment Defaults 只经 `plugins.bundle.config`；Session Routing 以 Fusion Host / `route_overrides` 为权威；实现待 B1-PRE 第 8 项 | ADR-0036 §2.5 |
| 3 | 原生 `agentDefaultModel` 全局写入冲突 | 必须在 B1-PRE 验证隔离，不得默认忽略；SP-01 负面发现保留 | ADR-0036 §2.5 / §6 |
| 4 | Coverage Accepted Baseline（`792d120b…`） | **ACCEPTED**；真实 CLI 接受，accepted 文件与候选对象/计数/身份一致 | [覆盖率基线](./m8-coverage-baseline.md) §12 |
| 6 | 视觉参考是否接受（V-10 五类截图） | **ACCEPTED AS FOUNDATION**；Final UI Acceptance = **DEFERRED TO M8-B** | 本文件 §12 |

### 10.2 仍待维护者裁决

| # | 决策项 | 权威来源 | 最迟决策点 |
| ---: | --- | --- | --- |
| 5 | Changed-code 自身缺口如何在 M8-E E-01 预算内闭合 | [Bootstrap Exception](./m8-coverage-bootstrap-exception.md) | M8-E 规划前 |
| 7 | M8A-V10-F1 的调查归属与回归验收 | [Finding Ledger](./m8-a-foundation-closure-finding-ledger.md) | M8-B2 动工前 |
| 8 | Global Plan 依 `TodoPanel` 做 P3 复刻是否接受 | [技术设计](../architecture/m8-technical-design.md) §H.2 | M8-B2 设计冻结前 |
| 9 | Fusion 统计改用原生 pill + 聚合入口是否接受 | [技术设计](../architecture/m8-technical-design.md) §H.2 | M8-B2 设计冻结前 |
| 10 | Python 工程脚本覆盖率合同 | [覆盖率方法](./m8-coverage-scope-and-methodology.md) §7；技术设计 §H.2 | M8-E 规划前 |
| 11 | 是否提前补 `EXPLAIN QUERY PLAN` | [性能基线](./m8-performance-baseline.md)；技术设计 §H.2 | M8-C 起点 |
| 12 | Windows / WSL / SSH 是否进入 M8-D 正式支持范围 | [平台与发布审计](./m8-platform-release-audit.md)；技术设计 §H.2 | M8-D 规划前 |
| 13 | 数据保留与清理策略（OQ-010 / NFR-08） | [平台与发布审计](./m8-platform-release-audit.md) §2；技术设计 §H.2 | M8-D 设计冻结前 |
| 14 | M8-E 是否引入 Mutation Testing 工具依赖 | [测试质量审计](./m8-test-quality-audit.md) §6；技术设计 §H.2 | M8-E 规划前 |
| 15 | 是否在 M8-B3 消除 `as never` 类型逃逸 | [技术设计](../architecture/m8-technical-design.md) §H.2 | M8-B3 设计冻结前 |

## 11. 文档与证据入口

### 11.1 综合与验证

| 角色 | 文档 | 时间范围 / 说明 |
| --- | --- | --- |
| **M8-A 综合交付入口** | 本文件 | 覆盖初始审计 + Closure + 最终验证；不另立事实定义 |
| 初始审计验证（历史） | [m8-foundation-verification-report.md](./m8-foundation-verification-report.md) | A-01～A-09 在 `4c6e9ea` 的逐项验证与门禁；其中未完成项后被 Closure 覆盖 |
| Closure 实施与整改 | [m8-a-foundation-closure-report.md](./m8-a-foundation-closure-report.md) | FC-01～09 执行、FCE-01～18、历史诊断与正式 run 的过渡记录 |
| 最终独立验证 | [m8-a-final-independent-validation-report.md](./m8-a-final-independent-validation-report.md) | 候选 `21d0272`、正式 run `caa03602`、V-01～V-12、四门与剩余义务 |
| 最终验证证据附件 | [m8-a-final-independent-validation-evidence-index.md](./m8-a-final-independent-validation-evidence-index.md) | 正式 run 摘要、候选/历史身份、命令退出码、截图清单；从属于统一证据导航 |
| **统一证据导航** | [m8-evidence-index.md](./m8-evidence-index.md) | M8-A 全量证据路径、十维身份治理、78/79 与 601/637 对账、43/51/8 截图对账、正式 run §9 |
| Finding 权威 | [m8-a-foundation-closure-finding-ledger.md](./m8-a-foundation-closure-finding-ledger.md) | M8A-R01～R11、R01-F1、V10-F1 的独立核实、修复、Oracle 与关闭状态 |
| 例外记录 | [m8-coverage-bootstrap-exception.md](./m8-coverage-bootstrap-exception.md) | 一次性 Changed-code 缺口、逐文件清单、解除条件 |
| 外部验证程序 | [m8-external-validation-prompt.md](./m8-external-validation-prompt.md) | **已执行**的固定候选复验合同；保留 `CANDIDATE_SHA` 与命令合同 |

### 11.2 专题权威（保持独立，不被本报告吞并）

| 主题 | 权威文档 |
| --- | --- |
| 原生 UI 能力矩阵 | [m8-native-ui-capability-matrix.md](./m8-native-ui-capability-matrix.md) |
| 原生视觉基线与差异矩阵 | [m8-native-ui-visual-baseline.md](./m8-native-ui-visual-baseline.md) |
| 覆盖率数值基线 | [m8-coverage-baseline.md](./m8-coverage-baseline.md) |
| 覆盖率范围与方法 | [m8-coverage-scope-and-methodology.md](./m8-coverage-scope-and-methodology.md) |
| 覆盖率 Bootstrap Exception | [m8-coverage-bootstrap-exception.md](./m8-coverage-bootstrap-exception.md) |
| 测试质量审计 | [m8-test-quality-audit.md](./m8-test-quality-audit.md) |
| 性能基线 | [m8-performance-baseline.md](./m8-performance-baseline.md) |
| 平台与发布工程审计 | [m8-platform-release-audit.md](./m8-platform-release-audit.md) |
| SP-01 隔离 PoC | [m8-sp01-native-model-selector-poc.md](./m8-sp01-native-model-selector-poc.md) |
| H07 调查 | [m8-h07-investigation.md](./m8-h07-investigation.md) |
| M8-B～G 技术设计 | [m8-technical-design.md](../architecture/m8-technical-design.md) |
| M8 UI Conformance 需求 | [m8-native-ui-conformance.md](../requirements/m8-native-ui-conformance.md) |
| M8 覆盖率与质量需求 | [m8-test-coverage-quality.md](../requirements/m8-test-coverage-quality.md) |

### 11.3 原始证据

- M8-A 初始审计原始材料：gitignored `evidence/m8-a/`（按运行组织，不提交）；
- Foundation Closure 原始材料：gitignored `evidence/m8-a-foundation-closure/`；
- 最终独立验证原始归档：由维护者控制的独立验证目录（原始日志、Coverage 报告、截图、Profile、数据库不进入 Git）；
- 可重建程序：`scripts/coverage/experiments/`、`scripts/poc/sp01/`、`tests/fixtures/e2e-chrome/h07-repetition.mjs`。

## 12. 维护者最终签收记录（MD-01～MD-06）

2026-12-03，维护者完成 M8-A 最终签收。本节记录签收决定与可核对依据；状态总账仍在[路线图](../roadmap/README.md)，Coverage 数值权威仍在[覆盖率基线](./m8-coverage-baseline.md)。

| 决策 | 结论 | 依据 / 产物 |
| --- | --- | --- |
| MD-01 Coverage Accepted Baseline | **ACCEPTED**：正式候选基线（run `caa03602…`、Candidate SHA-256 `792d120b…`、1,307,754 B、`diagnosticOnly=false`、四门 PASS）由真实 CLI `baseline.mjs accept` 接受；批准引用写入 accepted 文件 | `scripts/coverage/baseline.accepted.json`（1,308,202 B，SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`）；`baseline.mjs diff` = 0 gained / 0 lost / 0 计数差；coverage 对象、统计范围、真实计数与测量身份与正式候选一致 |
| MD-02 M8-B1 Composer 架构 | **Selective Native Fork**：以精确 rc.5 为派生基线，经 `conversation.composer` Chain Slot 仅接管 Fusion Lead；普通 Session 保留真正原生 Composer；Sidekick 保留只读 Composer；不采用全局遮蔽、DOM/CSS/Monkey Patch 或修改上游 | [ADR-0036](../decisions/ADR-0036-fusion-composer-selective-native-fork.md)；[技术设计 §B.2](../architecture/m8-technical-design.md#b2-m8-b1--native-composer-fork--fusion-composition) |
| MD-03 视觉参考验收边界 | **Visual Reference Delivery = ACCEPTED AS FOUNDATION**；**Final UI Acceptance = DEFERRED TO M8-B**；G8-03 仍未通过；V-10 限制与 M8A-V10-F1 保留 | 本文件 §8.3；[视觉基线](./m8-native-ui-visual-baseline.md) |
| MD-04 文档与 ADR | 新增 ADR-0036，同步 M8 需求、技术设计、M7 继承、追踪矩阵、覆盖率、视觉基线、Roadmap、AGENTS.md 与知识笔记 | 本文件 §11；[Documentation Skill](../../.agent/skills/documentation/SKILL.md) |
| MD-05 M8-B1 计划 | 技术路线调整为 **Native Composer Fork & Fusion Composition**，分解为 B1-PRE / B1-A～E；本次不执行 | [技术设计 §B.2](../architecture/m8-technical-design.md#b2-m8-b1--native-composer-fork--fusion-composition) |
| MD-06 M8-A 签收与归档 | M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；Foundation Closure Plan 迁入 `docs/plans/completed/` | [已归档计划](../plans/completed/2026-12-03-m8-a-foundation-closure.md) |

**签收边界**：M8-A 签收不等于 G8 通过，也不等于整个 M8 完成。保留义务：

- H07 根因 **NOT ESTABLISHED**（风险保留）。
- **M8A-V10-F1 = OPEN / TRACKED**（M8-B2 前置调查与回归验收）。
- **M8-E E-01** 闭合覆盖率缺口；Changed-code Gate = **UNCOVERED / exit 1**，Bootstrap Exception 仅限 M8-A。
- **Composer Fork** 完整可行性待 M8-B1 Preflight；实现 **NOT STARTED**。
- M8-C～G 与 M9 的既有待决事项保持不变；G8 = **NOT RUN**；Release Readiness = **NOT READY**；Project Version = `v0.0.0`。

## 附录 A：M8-A 文档盘点与职责映射（DOC-01）

操作：KEEP / CONSOLIDATE / REVISE / MOVE / SUPERSEDE / REMOVE-DUPLICATE。历史报告不删除；合并只消除重复维护。

| 原文档 | 整理前职责 | 整理后职责 | 操作 | 权威来源 | 历史保留方式 |
| --- | --- | --- | --- | --- | --- |
| `m8-a-final-report.md` | M8-A 初始审计汇总（已过期） | **唯一综合交付入口**（审计 + Closure + 最终验证） | REVISE | 本文件 | 原初始审计细节由验证报告与专题文档保留 |
| `m8-foundation-verification-report.md` | 初始审计验证报告 | 初始审计阶段验证（历史） | REVISE | 本文件 / 本报告 §2 | 保留 A-01～A-09 原始判定与计数 |
| `m8-a-foundation-closure-report.md` | Closure 报告 + 最终验证摘要 | Closure 实施与整改证据 | REVISE | 本报告 §3 | 保留 FC/FCE 与历史诊断记录 |
| `m8-a-final-independent-validation-report.md` | 最终验证报告 | 最终独立验证权威 | KEEP | 本报告 §4 | 原文保留；仅修正绝对路径 |
| `m8-a-final-independent-validation-evidence-index.md` | 最终验证证据索引 | 最终验证证据附件（从属统一导航） | CONSOLIDATE | `m8-evidence-index.md` | 保留 run 摘要、退出码、截图清单 |
| `m8-evidence-index.md` | M8-A 证据索引 | **统一证据导航 + 身份治理** | REVISE | 本文件 | 保留历史数字与 UNCONFIRMED 项 |
| `m8-a-foundation-closure-finding-ledger.md` | Finding 台账 | **Finding 状态权威** | KEEP | 本文件 | 保留逐条核实与负向证据 |
| `m8-coverage-bootstrap-exception.md` | 一次性例外 | 例外权威 | KEEP | 本文件 | 保留正式/历史快照身份 |
| `m8-coverage-baseline.md` | 覆盖率数值 | 数值权威 | KEEP | 本文件 | 保留历史测量与迁移说明 |
| `m8-coverage-scope-and-methodology.md` | 方法权威 | 方法权威 | REVISE | §14/§15 | 旧合同保留，标注由 §14 替代 |
| `m8-native-ui-capability-matrix.md` | 能力权威 | 能力权威 | KEEP | 本文件 | 四维度分开 |
| `m8-native-ui-visual-baseline.md` | 视觉基线 | 视觉权威 | REVISE | 本文件 | A-03 历史缺口保留，FC-Final 补采标注 |
| `m8-test-quality-audit.md` | 质量审计 | 初始质量基线（历史） | REVISE | 本文件 | 保留 78/602 快照与 UNCONFIRMED |
| `m8-performance-baseline.md` | 性能基线 | 初始性能基线（历史） | REVISE | 本文件 | 保留测量与开放债务 |
| `m8-platform-release-audit.md` | 平台/发布审计 | 初始审计（历史） | REVISE | 本文件 | 保留平台矩阵与供应链缺口 |
| `m8-sp01-native-model-selector-poc.md` | SP-01 报告 | SP-01 权威 | KEEP | 本文件 | 四维度与负面发现保留 |
| `m8-h07-investigation.md` | H07 调查 | H07 权威 | KEEP | 本文件 | 根因未确立保留 |
| `m8-external-validation-prompt.md` | 外部验证 Prompt | 已执行的复验合同 | REVISE | 本文件 | 固定候选与命令合同保留 |
| `m8-technical-design.md` | M8-B～G 设计 | 设计权威 | KEEP | 本文件 | 维护者决策清单更新入口 |
| `m8-native-ui-conformance.md` / `m8-test-coverage-quality.md` | M8 需求 | 需求权威 | REVISE | 两文件 | 状态口径与最终验证同步 |
| `2026-12-03-m8-a-foundation-capability-audit.md` | 初始审计计划 | 已完成计划 | MOVE | `plans/completed/` | 原文保留，新增完成注记 |
| `2026-12-03-m8-a-foundation-closure.md` | Closure 计划 | 已最终签收 | MOVE → `plans/completed/` | 本文件 | 原文保留，新增签收注记 |
| `AGENTS.md` | 含大量 M8-A 阶段细节 | 约束 / 不变量 / 门禁 / 入口 | REVISE | 本报告 / 路线图 | 细节迁移到 Reference，不删除合同 |
| `.agent/note/m8-foundation.md` / `.en.md` | 状态 + 技术事实混写 | 可复用 M8 工程知识 | CONSOLIDATE | 本报告 / 专题 | 状态总账迁移到 Roadmap，事实保留 |
| `docs/README.md` / `.en.md` | 文档首页 | 导航 | REVISE | Reference README | 不重复 M8-A 细节 |
| `docs/reference/README.md` / `.en.md` | Reference 索引 | M8-A 完整导航 | REVISE | 本文件 | 区分综合/专题/历史 |
| `docs/roadmap/README.md` / `.en.md` | 状态总账 | 状态总账 | REVISE | 本文件 | 只同步状态，不复制证据细节 |

---

**本报告是 M8-A 的综合交付入口；事实权威仍在 §11 列出的专题文档、验证报告与证据导航中。任何冲突以对应权威文档为准，不以本报告另立第二套定义。**

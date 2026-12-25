# M8-B1-PRE — Native Lead Authority 最终架构调查与工程预检（已归档）

## Goal

在 DSH 精确 `0.2.2-rc.5` 上，以只读源码调查、许可证核实、静态依赖分析与真实 Host + Chromium 隔离 PoC 为手段，回答 [ADR-0036](../../decisions/ADR-0036-fusion-composer-selective-native-fork.md) §6 的 11 项前置问题，并给出可复核的 B1-A Readiness 裁决与 B1-A～E 实施合同。

本轮**不复制原生 Composer 源码、不实现正式派生 Composer、不修改任何生产代码**。

## Background

- M1～M7 = MAINTAINER ACCEPTED；M8-A = MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-03）；Coverage Accepted Baseline = ACCEPTED（run `caa03602…`）；M8-A Plan = ARCHIVED。
- MD-02 已批准 M8-B1 目标架构为 **Fusion Composer — Selective Native Fork**；完整可行性 = **PENDING M8-B1 PREFLIGHT**；实现 = **NOT STARTED**。
- 已审查基线：`d95eeeb7cafad116b347c3b7c18b31c626252df6`；进入条件 CI run `47142138718` = **completed / success**（releases、3×verify、gate 全绿，headSha 与基线一致，2026-12-03T15:58Z）。
- 现有能力先例：Fusion Sidekick `ReadOnlyComposer` 已通过公开 `conversation.composer` Chain Slot 按 Session 条件接管；SP-01 已证明 `conversation.input.model.options` 追加式扩展与 **Configuration Authority = NOT SINGLE AUTHORITY** 负面发现。

## Current State

- 工作树：clean；HEAD = `d95eeeb7cafad116b347c3b7c18b31c626252df6`。
- DSH：`node_modules/@deepseek-ai/*` 全部 `0.2.2-rc.5`；真实 Web Host + Chromium 证据链（E2E / Managed Browser / Scripted Provider）可复用。
- 覆盖率：Accepted Baseline 已接受，不得修改；Changed-code Gate 仍为 UNCOVERED（M8-A-only Bootstrap Exception，不适用于本轮）。
- 本轮预期变更：仅文档（含中文为主、必要英文同步）与 gitignored 的 `evidence/` / `.work/` 证据；无生产代码、无依赖变更、无基线变更。

## Scope

| 工作包 | 内容 | 主要证据 |
| --- | --- | --- |
| PRE-01 | rc.5 源码/安装产物身份；许可证矩阵与再分发资格 | 安装树清单、上游 tag/commit 文件哈希对账、LICENSE/NOTICE/第三方资源 |
| PRE-02 | 原生 Composer 最小完整依赖闭包；R1/R2/F1/F2/A1/X1/B1/U1 分类；构建/单例可行性 | 逐文件清单、行数/CSS/资源统计、exports/types、最小公开接口编译实验 |
| PRE-03 | Composer Chain 合同；Fusion Lead 条件接管最小 PoC；Hero 初次创建；生命周期（reload/reconnect/uninstall） | 真实 Host + Chromium 检查、截图、run.json |
| PRE-04 | 原生子 Slot 所有权与生命周期；第三方插件贡献兼容；Pending Interaction 优先级与可达性 | Slot ledger / DOM / 真实待决交互运行证据 |
| PRE-05 | 原生 Composer 行为基线（编辑、草稿、附件、文件引用、命令、发送/Steering、权限、键盘/IME）；B1-A/B 差分测试合同 | 真实 Host + Chromium 行为矩阵、CDP 观测、session log、截图 |
| PRE-06 | 模型路由/配置权威、Send/Steering、Permission Authority、生命周期合同 | 源码调用链 + 真实观测；保留 SP-01 负面发现 |
| PRE-07 | Fork 工程结构、上游来源治理、Coverage Scope / Changed-code 合同、新增实验工具边界 | 目录设计、UPSTREAM 方案、scope manifest 与 baseline 身份核对 |
| PRE-08 | 综合裁决、B1-A～E 实施合同、文档交付与退出验收 | 主报告 + 独立矩阵/闭包附件 + B1PE-01～22 |

## Non-goals

- 不进入 B1-A～E、M8-B2～G；不实现正式派生 Composer、Fusion Model Selector、Approval/Recovery/Plan/Statistics 重构。
- 不复制原生 Composer 源码进插件仓库；不建立正式 `packages/*/src` 派生代码。
- 不修改 SQLite Schema v12 / Projection Wire v2 / Handoff Contract v1 / DSH 依赖基线 / 用户真实环境。
- 不发送真实付费 Provider 请求；不接受新 Coverage Baseline；不新增 Coverage Ignore；不修改 M8-A 基线或 Bootstrap Exception。
- 不 commit / push / tag / Release / npm publish。

## Design

### 工作包依赖

```text
PRE-01 ──┬──────────────────────────────┐
         ├── PRE-02 ── PRE-07            │
         │                                 ▼
PRE-03 (需 PRE-02 的 chain/entry 结论) ── PRE-04
         │                                 │
         ├── PRE-06 (可并行，源码为主)      │
         │                                 │
PRE-05 (独立运行基线，供 B1-B 合同) ───────┘
                        ▼
                     PRE-08
```

- PRE-01 与 PRE-02 为其他工作包的许可证/边界输入；PRE-02 给出必须 Fork 的文件集合。
- PRE-03 的 PoC 装置是 PRE-04 与 PRE-06 运行观察的载体；PRE-04 的 Slot 调查可先静态完成，再在 PoC 中验证。
- PRE-05 与 PRE-03/04 使用独立的隔离 `DSH_HOME`、独立 Profile、独立浏览器实例；共享 `scripts/e2e/browser.mjs` 与 Scripted Provider。
- 所有运行证据写入 gitignored `evidence/m8-b1-preflight/`；临时装置写入 gitignored `.work/m8-b1-preflight/`，不进覆盖率 Scope。

### 执行阶段

1. **P0 — 进入条件与基线**：HEAD、工作树、CI `47142138718`、DSH rc.5 安装树、Coverage 身份快照（只读）。
2. **P1 — 静态调查**：PRE-01 身份/许可证；PRE-02 依赖闭包与构建可行性；PRE-06/PRE-07 源码合同。
3. **P2 — 运行调查**：PRE-03 接管 PoC（standard / fusion / hero / lifecycle）；PRE-04 子 Slot 与待决交互；PRE-05 原生行为基线。
4. **P3 — 综合与交付**：PRE-08 裁决、主报告与附件、文档更新（Reference/Plans/Roadmap/M8 Technical Design/Traceability/Knowledge Note）、门禁与退出验收。

## Validation

- 每项判定必须区分 `VERIFIED` / `VERIFIED WITH LIMITATIONS` / `NOT VERIFIED` / `BLOCKED`，不得把源码存在当公开导出，也不得把目标架构已批准当实现可行。
- 真实运行证据必须记录：DSH 版本、Git/Artifact 身份、隔离 `DSH_HOME`、场景、命令、退出码、Oracle、实际观察、截图、Provider 请求数（须为 0）、CleanupOutcome。
- Native Behavioral Parity 本轮为 NOT VERIFIED（完整 Fork 未实现），不得因 PoC 成功而升级。
- 退出验收：B1PE-01～22 逐项 Verdict / Evidence / Limitations / Remaining Action / 是否阻塞 B1-A。
- 工程门禁（按真实变更范围）：`git status --short`、`git diff --stat`、`git diff --check`、`pnpm docs:check`、`pnpm compat:check`、`node scripts/coverage/run-manifest.mjs --print-identity`；并核对 Accepted Baseline / Candidate / Bootstrap Exception 快照原样。

## Risks

| 风险 | 应对 |
| --- | --- |
| 许可证无法确认导致 Fork 阻塞 | 只完成只读调查与公开接口实验；LICENSE 结论如实 NOT ESTABLISHED / BLOCKED |
| 依赖闭包过大或含未导出内部依赖 | 逐文件静态追踪 + 最小公开接口编译实验；区分「可公开复用」与「必须纳入 Fork」 |
| 接管 PoC 受真实 Host/浏览器环境限制 | 复用 M7/SP-01 装置；若受限则保留可重复程序并如实记录阻塞 |
| Hero 未绑定 Session 无合法选择条件 | 单独记录并设计合法接缝；不得用 DOM/CSS 推断身份 |
| 文档治理检查失败 | 更新 Reference/Plans/README、链接与双语配对后再跑 docs:check |
| 覆盖率身份被误改 | 只读核对指纹；不运行 accept / --replace，不修改任何 baseline 文件 |

## Documentation Impact

- 新增 `docs/plans/completed/2026-12-04-m8-b1-preflight.md`（本计划，最终归档）。
- 新增主报告 `docs/reference/m8-b1-preflight-report.md`。
- 视独立职责新增 `docs/reference/m8-b1-preflight-license-matrix.md`、`docs/reference/m8-b1-preflight-dependency-closure.md`。
- 更新 `docs/reference/README.md` / `README.en.md`、`docs/plans/README.md` / `README.en.md`、`docs/roadmap/README.md` / `README.en.md`、`docs/architecture/m8-technical-design.md`、`docs/reference/dsh-fusion-preset-traceability.md`、`.agent/note/m8-foundation.md`（及相关英文）。
- 不重写 ADR-0036；如验证导致架构变化，仅提出补充 ADR 建议。

## Completion Criteria

- B1PE-01～22 全部有真实结论与证据引用；未执行项不得标 PASS。
- 总体裁决、B1-A Readiness 与 B1-A～E 实施合同完成。
- 文档交付完成且 `pnpm docs:check` 通过；`git diff --check` 通过；基线身份原样。
- 无源码复制、无生产实现、无基线篡改、无越权（本轮不 commit/push）。

## 执行结果（2026-12-04）

本计划已执行完毕（未 commit；等待维护者审查）：

- **M8-B1-PRE = PASS WITH LIMITATIONS**；Source License = **PERMITTED WITH OBLIGATIONS**；B1-A Readiness = **READY WITH CONDITIONS**；B1-A～E / M8-B2～G = **NOT STARTED**。
- 权威交付：[m8-b1-preflight-report.md](../../reference/m8-b1-preflight-report.md) + 独立附件 [许可证矩阵](../../reference/m8-b1-preflight-license-matrix.md) / [依赖闭包审计](../../reference/m8-b1-preflight-dependency-closure.md)。
- 退出验收 B1PE-01～22 逐项结论见报告 §13；三项架构裁决（ARCH-01 子槽所有权 / ARCH-02 输入权威 / ARCH-03 配置权威残留）与六项实施前置条件见报告 §1.2/§11。
- 运行证据位于 gitignored `evidence/m8-b1-preflight/`；实验装置副本位于 gitignored `.work/m8-b1-preflight/`；零真实付费 Provider 请求，全部运行 CleanupOutcome = VERIFIED_CLEAN。
- 门禁：`docs:check` PASS、`compat:check` PASS、`git diff --check` exit 0、Coverage 七项指纹未变、baseline/scope manifest 字节未变、scope audit 0 问题。

---

## 补充调查（2026-12-04）— ARCH-02 / ARCH-03 输入权威与配置权威架构专项（AUTH round）

> 维护者决定：暂不提交上一轮 B1-PRE 交付物，在现有工作树基础上对 ARCH-02（Native Composer Overlay 与双输入权威）与 ARCH-03（原生模型选择与残留配置权威）开展专项补充调查。本补充调查仍属 M8-B1-PRE，不新增 Milestone，不进入 B1-A～E，不实现正式产品功能；不复制原生 Composer 源码；不推翻已 Accepted 的 ADR-0036。

### 本轮目标（用自己的话复述）

上一轮证明了“在 `conversation.composer` chain 上条件接管 Composer View”可运行，但留下两个架构悬案：(1) 原生输入 Runtime 在接管后仍挂载且拿不到公开输入面，自包含 Fork 会形成第二套输入权威；(2) 替换 Composer 内模型选择器不能消除 `/model` 与 owner RPC 对原生模型状态/全局默认的写入。本轮不是为既定方案找背书，而是从精确 rc.5 源码与真实运行出发，重新寻找**符合 DSH 原生架构、具有清晰单一权威边界、维护成本合理**的解决方式，并允许对“接管层级 / 运行时所有权 / 依赖闭包”提出调整建议；若 rc.5 确无合法接缝，则给出最小通用上游扩展合同。

### 授权边界（本轮实际执行）

- **允许**：只读源码/安装产物分析、静态依赖与调用图、公开接口隔离 PoC、真实 DSH rc.5 Host + 真实 Chromium + Scripted Provider、截图/结构化证据、计划与报告文档更新、gitignored 证据归档。
- **禁止且未发生**：复制原生 Composer 源码进仓库；实现正式派生 Composer/Fusion Model Selector；修改 `packages/*/src` 生产代码；修改 DSH 依赖基线/锁文件/Schema v12/Projection Wire v2/Handoff Contract v1；修改用户环境；真实付费 Provider 请求；接受或修改 Coverage 基线/Bootstrap Exception；新增 Coverage Ignore；commit / push / tag / Release / publish；修改已 Accepted 的 ADR-0036。

### 新增工作包

| 工作包 | 内容 | 主证据 |
| --- | --- | --- |
| AUTH-IA-01 | 原生 Composer 全生命周期与所有权矩阵（Runtime 创建/所有者/View 分离/Provider 生命周期/InputHub/InputState/SubmitMachine/附件/焦点/粘贴/键盘/草稿） | 源码行号 + 运行观测 |
| AUTH-IA-02 | `overlay:true` 真实语义、消费点、官方先例（Approval/UserQuestions/Subagent/CUA 等）；是否可经公开配置改变 fallback 挂载 | 源码 + 运行 DOM/ledger |
| AUTH-IA-03 | 候选架构 IA-A～IA-E 调查（Native Runtime+Forked View；条件互斥 Runtime；严格非活动；更佳组合层；最小上游扩展） | 源码结论 + PoC 或明确不可行证据 |
| AUTH-IA-04 | 最有希望输入权威方案的真实运行 PoC（正向/负向 Oracle、生命周期与 Session 隔离） | 新 run 证据 |
| AUTH-IA-05 | ARCH-02 候选比较与裁决（推荐/次选/排除/上游/待裁决） | 报告章节 |
| AUTH-CA-01 | 模型选择写入权威穷举（入口/调用者/作用域/写入对象/全局默认/前置校验/条件分派/证据） | Write Authority Matrix |
| AUTH-CA-02 | `/model` 命令的 Session/Preset 归属、命令注册与冲突合同、是否存在合法条件分派/替换/装饰接缝 | 源码 + 运行 |
| AUTH-CA-03 | owner RPC / Host 侧授权与写入前接缝（`session.selectModel`、`agent.model.select`、`agentDefaultModel.saveSelection`、请求解析、重绑定） | 源码调用图 |
| AUTH-CA-04 | 候选配置权威架构 CA-A～CA-E 调查（写入前授权 / 模式化能力组合 / 请求期最终配置 / 显式拒绝 / 最小上游扩展） | 源码 + PoC/否定证据 |
| AUTH-CA-05 | 配置权威 PoC（正向、绕过、原子性/竞态 Oracle；真实写入顺序与 Profile/route_overrides/最终请求配置） | 新 run 证据 |
| AUTH-JA-01 | 统一 Mode-specific Runtime Composition 机制调查（Agent Preset 组合、Host/Client scope、Session Service/Capability、跨 Host/Client 成对能力替换） | 源码结论 |
| AUTH-JA-02 | 重新评价 Fork 边界（是否可只 Fork View、可共享 Runtime、闭包规模/实例数/维护成本） | 源码 + 结论表 |
| AUTH-JA-03 | 联合架构决策包（ARCH-02/03 最终判定、推荐+备选整体架构、ADR-0036 影响） | 报告章节 |
| AUTH-DOC-01 | 交付文档：新增 `m8-b1-preflight-authority-investigation.md`；更新主报告/依赖闭包/计划/相关导航与 note | docs |
| AUTH-E-01 | 退出验收 AUTH-E01～20 逐项 Verdict/Evidence/Limitations/Remaining Action/阻塞 B1-A/阻塞 B1-C/需维护者决策 | 报告 |

### 本轮退出验收（AUTH-E01～20）

逐项给出 Verdict / Evidence / Limitations / Remaining Action / 是否阻塞 B1-A / 是否阻塞 B1-C / 是否需维护者决策：

1. AUTH-E01 原生 Composer Runtime 创建与所有权完整追踪
2. AUTH-E02 `overlay:true` 真实生命周期语义确认
3. AUTH-E03 已观察冲突与潜在风险明确区分
4. AUTH-E04 Native Runtime + Forked View 方案实质调查
5. AUTH-E05 条件互斥 Runtime Takeover 实质调查
6. AUTH-E06 更适当原生组合层与官方先例调查
7. AUTH-E07 最有希望输入权威方案具有真实运行证据
8. AUTH-E08 Draft/Submit/Attachment/Keyboard 单一权威 Oracle 完成
9. AUTH-E09 普通 Session/Hero/Sidekick/Pending Interaction 隔离明确
10. AUTH-E10 原生模型配置写入路径与授权边界完整
11. AUTH-E11 `/model` 命令 Session/Preset 接缝明确
12. AUTH-E12 Owner RPC 写入前授权或分派接缝明确
13. AUTH-E13 Native Model State 与全局默认写入路径明确
14. AUTH-E14 最有希望配置权威方案具有真实运行证据
15. AUTH-E15 双写者、并发与模型请求配置 Oracle 完成
16. AUTH-E16 统一 Mode-specific Runtime Composition 可能性调查
17. AUTH-E17 Fork 依赖闭包与维护成本重新评价
18. AUTH-E18 推荐/备选/不可行方案具有证据
19. AUTH-E19 无现成合法接缝时提出最小上游扩展合同
20. AUTH-E20 无生产实现、无大规模源码复制、无基线变更、无越权

### 判定纪律（本轮）

- 区分：已观察的双挂载 / 已观察的真实状态冲突 / 源码推导的潜在风险 / 尚未验证的假设；不得把潜在风险写成已发生的产品缺陷。
- 配置权威：区分用户意图、配置事务、Native State 写入、模型请求解析；不得把所有原生 Model State 写入都视为非法（路由执行/恢复是合法内部写入）。
- `/model` 与 owner RPC 的处理必须发生在状态修改前；事后监听/延迟覆盖只能记录为防护手段，不能关闭“单一配置权威”。
- 即使 PoC 成功也不得把未正式实施的产品问题标为 CLOSED；允许 `SOLUTION VERIFIED` / `SOLUTION VERIFIED WITH LIMITATIONS` / `CANDIDATE IDENTIFIED / NOT VERIFIED` / `BLOCKED BY UPSTREAM` / `BLOCKED BY ARCHITECTURE` / `OPEN / MAINTAINER DECISION REQUIRED`。
- 本轮最终判定格式：M8-B1-PRE / Authority Investigation / ARCH-01～03 / Input Authority / Native Runtime Reuse / Native Runtime Exclusivity / Configuration Authority / Global Default Isolation / Native Command Integration / Owner RPC Integration / Recommended Architecture / Upstream Change Required / ADR-0036 Impact / B1-A Source Fork Readiness / B1-C Readiness。
- 工程门禁按真实变更范围执行；若仍只有文档与 gitignored 临时 PoC，不重跑完整 `verify:all` 并说明依据。

### 证据归档（本轮）

- 原始证据：`evidence/m8-b1-preflight/authority-investigation/<workpackage>/<runId>/`（gitignored）。
- 装置：`.work/m8-b1-preflight/authority-investigation/`（gitignored；含可复现 runner/driver/probe bundle 副本与命令）。
- 每份运行证据记录：DSH 精确版本、上游源码身份、仓库 HEAD/工作树、装置摘要、Chrome 版本、DSH_HOME/Profile、命令、Oracle、结果、失败路径、Provider 请求配置、CleanupOutcome；零真实付费请求。

### 停止条件

完成 ARCH-02/ARCH-03 专项调查、真实 PoC、联合架构评估、文档更新与 AUTH-E01～20 后停止；不进入 B1-A、不开始正式 Composer Fork、不实现 Model Selector、不修改 ADR-0036 决策、不 commit/push/tag/release/publish，等待维护者审查。


### AUTH round 执行结果（2026-12-04，未 commit；等待维护者审查）

- 本轮补充调查已执行完毕：源码审计（334 包，含两个只读交叉子审计）、真实 Host + Chromium AUTH PoC（prep + authority 两阶段，真实 Fusion Lead Session、真实 `/fusion route`、真实 `/model` UI、owner RPC、paste/block 对照）、联合架构评估与最小上游合同。
- 结论：**Authority Investigation = COMPLETED — PASS WITH LIMITATIONS**；ARCH-02 = 完整解 BLOCKED BY ARCHITECTURE（rc.5 回退 R1+R2 = VERIFIED WITH LIMITATIONS）；ARCH-03 = 完整解 BLOCKED BY UPSTREAM（rc.5 NOT SINGLE AUTHORITY）；推荐 R4+R5+CA-E（需上游），rc.5-only 用 R1+R2；B1-A Readiness 仍为 READY WITH CONDITIONS，B1-C Readiness = NOT READY。
- 交付：[专项报告](../../reference/m8-b1-preflight-authority-investigation.md)（含 AUTH-E01～20 与上游合同）；主报告新增 §16；依赖闭包附件新增 §10（JA-02）；ADR-0036 新增 §9 修订记录；技术设计 §B.2、Conformance UI-C04、AGENTS、note、README/roadmap/traceability/evidence-index 同步。
- 证据：`evidence/m8-b1-preflight/authority-investigation/poc/<runId>/`（run.json、checks、observations、capture.jsonl、patch-timeline.json、截图、apparatus/）；装置 `.work/m8-b1-preflight/authority-investigation/poc/`；子审计 `.work/m8-b1-preflight/authority-investigation/subagents/`。
- 运行卫生：DSH 精确 `0.2.2-rc.5`、隔离 `DSH_HOME`、真实 Chrome、Scripted Provider（mock）；**零真实付费 Provider 请求**；CleanupOutcome = VERIFIED_CLEAN。
- 工程状态：本轮仍仅文档与 gitignored PoC；未 commit/push/tag/release；不进入 B1-A。

---

## MSF round（2026-12-04）— Selective Native Model Selector Fork 再评估

> 维护者决定：**不能将推动 DSH 上游修改作为本插件正式开发的前置条件**。因此不再以「完整 Composer Fork + 上游扩展」为前提，改为重新评估范围更小的 **Selective Native Model Selector Fork**：保留真正原生 Composer、原生输入运行时、Editor、Draft、Attachment、SubmitMachine、Keyboard、Focus、Permission Selector；仅对 Model Selector 及其必要依赖闭包做选择性 Fork。本轮仍属 M8-B1-PRE，不新增 Milestone，不进入 B1-A～E，不实现正式产品功能。

### 本轮目标（用自己的话复述）

AUTH round 已证明：完整 Composer 接管的代价是 ≈10.2–10.9k 行自包含 Fork 与双运行时/残余风险，完整解依赖上游 R4+R5+CA-E。维护者不接受「上游修改作为正式开发前置条件」，故把接管面收缩到模型选择器席位，回答：

1. 能否只对原生 Model Selector 做选择性 Fork（保留普通 Session 的原生行为、复用原生 ModelDirectory、不重建模型目录/Provider Catalog/Effort 能力判断）；
2. 公开 Slot 合同下是否存在**按 Session 合法委托/替换**原生 Model Selector 的接缝，还是只能「全局派生 + Session 内分派」；
3. 子 Slot（`conversation.input.model.label` / `.options`）与第三方贡献（Agent Team 等）在派生后是否仍可合法消费；
4. 普通 Session 的真实组件身份与行为等价性（真正的原生 vs `NATIVE-DERIVED`）；
5. 该范围收缩是否真正规避 ARCH-02（不新增第二套输入运行时），以及 ARCH-01 缩小到什么范围；
6. ARCH-03 的残余写入权威（`/model`、owner RPC、全局默认）在新架构下是否变化，能否区分 Fusion-owned UI Authority 与 Strict Single Configuration Authority。

### 本轮工作包（MSF-01～13）

| 工作包 | 内容 | 主证据 |
| --- | --- | --- |
| MSF-01 | 精确 rc.5 原生 Model Selector 架构审计（注册、组件、Directory、Trigger/Menu/Model/Effort pane、label/options、MenuSurface、Portal、CSS anchor、键盘、焦点、dismiss、theme/locale、错误、locked/loading） | 源码行号 + 组件/服务/Slot/Runtime 关系图 |
| MSF-02 | 最小完整依赖闭包（Closure A/B/C/D；R1/R2/F1/F2/A1/X1/B1/U1 分类；文件/摘要/LOC/CSS/许可证/构建/打包/Coverage） | 逐文件清单 + 统计 |
| MSF-03 | 原生 Entry 注册/销毁生命周期与合法替换、委托、组合、重新装配机制；官方 Single Slot 接管先例 | 源码 + 真实运行 |
| MSF-04 | 候选架构 MSF-A～F 调查与排除理由（含「单 Slot 无 Session 谓词」既有结论的复核，不做无意义重复实验） | 候选表 + 证据 |
| MSF-05 | 子 Slot 所有权矩阵与第三方贡献盘点；普通 Session 兼容性（Standard/PTC/Minimal/原生 Subagent/Agent Team） | ledger/DOM/运行证据 |
| MSF-06 | 原生 Model Selector 行为基线（Trigger/Root Menu/Model Pane/Effort Pane/交互/主题/locale/生命周期） | 真实 Host + Chromium |
| MSF-07 | 选择性 Fork PoC（隔离装置内最小派生；普通 Session 分支 → Fusion 分支；同 Host 共存矩阵；NATIVE-DERIVED / ORIGINAL NATIVE 标记；构建与 packed install） | 新 run 证据 |
| MSF-08 | Composer 非干扰验证（InputHub/SessionInputShell/Editor/Draft/Submit/Attachment/键盘/权限数量与行为不变；ARCH-02 = AVOIDED BY SCOPE REDUCTION） | 运行观测 |
| MSF-09 | Fusion 定向差异设计与 Patch Manifest（可信 Session 分派、Lead/Sidekick 独立配置、Projection 读取、`/fusion route` 写入、Reset、扩展兼容） | Manifest |
| MSF-10 | ARCH-03 残余配置权威（可达写入路径、`/model`、owner RPC、请求期配置、Fusion-owned UI Authority vs Strict Single Authority） | 源码 + 运行 |
| MSF-11 | Fork 工程、上游来源治理（UPSTREAM/vendoring/patch）、许可证、构建/Coverage 合同与规模 | 工程合同 |
| MSF-12 | Model Selector Fork vs Composer Fork 完整比较（一致闭包口径） | 比较表 |
| MSF-13 | 架构决策包（A 候选比较 / B 推荐 / C ADR-0036 影响 / D 后续 Roadmap） | 报告章节 |

### 本轮退出验收（MSFE-01～22）

沿用维护者定义：MSFE-01～22，每项给出 Verdict / Evidence / Limitations / Remaining Action / 是否阻塞正式 Model Selector Fork / 是否需要维护者决策；不可行方案调查完成不得标为该方案 VERIFIED。

### MSF-10 补充（优先执行）— Native `/model` Session-aware Presentation

维护者在 MSF round 中追加的定向调查：在 Fusion Lead Session 中，原生 `/model` 是否能够显示 Fusion 专属模型选择界面并把选择动作路由至 Fusion Route Command；普通 Session 则完全保持原生 `/model` 行为。已确认 rc.5 原生 `ui-model-selection/src/client/index.ts` 分别注册 `/model` popupSelect Contribution 与 `conversation.input.model` Slot，两者共享 ModelDirectory，但渲染与选择回调独立。

重点问题：`commandUi.register` 的 `available(session)` 是否存在合法扩展/过滤/装饰/委托；`CommandDecoration` / `CommandContribution` / `CommandUiContract` 是否支持按 Session 调整原生命令；能否仅在 Fusion Session 替换 `/model` 的 PopupSelect 内容与 onSelect；能否仅在 Fusion Session 隐藏/禁用原生 `/model`；若只能新增 Fusion 专属命令，其可见性条件与原生 `/model` 残留问题；`conversation.input.overlay` 的 `command-popup` 合法组合与 `PopupSelectController` 复用；原生 `/model` 经键盘/补全/直接选择/popup 提交的真实行为；Fusion 专属命令能否进入 `/fusion route` 且不写原生全局默认。

补充工作包：

| 工作包 | 内容 |
| --- | --- |
| MSF10B-01 | 客户端命令系统合同审计（`CommandUiContract.register/decorate/dismiss/popupFor`、`CommandContribution`、`CommandDecoration`、`PopupSelectSpec`、`CommandDirectory`、per-session `PopupSelectController`） |
| MSF10B-02 | `conversation.input.overlay` 的 `command-popup` 注册/所有权/可复用面（`PopupSelectView` 公开性、controller 复用、覆盖/组合边界） |
| MSF10B-03 | 真实 Host + Chromium 验证原生 `/model`（键盘输入、补全、popup 打开与提交、直接选择、写入后果、普通/Fusion 两态） |
| MSF10B-04 | Fusion 专属 Session-aware 命令可行性 PoC（`available(session)` 条件、原生 popupSelect shell 复用、onSelect → `/fusion route`、不写全局默认；普通 Session 不可见） |
| MSF10B-05 | Owner RPC / 全局默认残余权威复验与结论分层 |

补充退出验收 MSF10B-E01～E07：

1. `available(session)` 合法能力与限制明确
2. Decoration / Contribution / Contract 能否按 Session 调整原生命令明确
3. 仅 Fusion Session 替换 `/model` 内容/回调的可行性明确
4. 仅 Fusion Session 隐藏/禁用原生 `/model` 的可行性明确
5. Fusion 专属命令的可见性、原生 `/model` 残留与普通 Session 兼容性明确
6. 原生 `/model` 真实交互路径（键盘/补全/popup/写入）具有真实运行证据
7. Fusion 专属命令写路由与全局默认隔离具有真实运行证据，且 Owner RPC 残余权威如实登记

### 判定纪律

- 区分「源码存在 / 公开导出 / 可合法复用 / 运行可行」；不得把 Single Slot 的 priority 遮蔽当作 Session 条件接管。
- 全局派生必须明确标注普通 Session 的真实组件身份（`NATIVE-DERIVED`），不得因外观一致宣称未被替换。
- ARCH-03：`Fusion-owned UI Authority` 与 `Strict Single Configuration Authority` 必须分开判定；不得以事后监听/覆盖宣称单一权威。
- 所有真实运行记录：DSH 精确版本、上游源码身份、HEAD/工作树、装置身份、Host/浏览器版本、隔离 `DSH_HOME`、命令、Oracle、原始结果、失败分类、截图、RPC/命令证据、Provider 请求数（须为 0 真实付费）、CleanupOutcome。
- 临时派生源码只允许出现在 gitignored 装置内；不得进入 `packages/*/src`，不得复制进正式产品目录，不得提交。

### 证据与装置（本轮）

- 原始证据：`evidence/m8-b1-preflight/model-selector-fork/poc/<runId>/`（gitignored）。
- 装置：`.work/m8-b1-preflight/model-selector-fork/poc/`（gitignored；runner/driver/probe bundle/派生源码副本与运行命令）。
- 不覆盖 SP-01、B1-PRE、AUTH round 的既有证据；AUTH 的 Oracle 缺陷（`/fusion status` 文本误判）本轮不复用。

### 停止条件



### MSF-10b 执行结果（2026-12-04，未 commit；等待维护者审查）

- **范围**：维护者追加的 MSF-10 定向补充（Native `/model` Session-aware Presentation）；仍属 MSF round / M8-B1-PRE，不扩大至整个 Composer 或命令系统重构，不进入正式实施。
- **已执行**：
  1. 只读源码审计：`ui-commands`（`CommandUiContract.register/decorate/dismiss/popupFor`、`CommandContribution.available(session)`、`CommandDecoration`、candidate/dispatch/enter 决策表、per-session `PopupSelectController`、`conversation.input.overlay` 的 `command-popup` 注册）与原生 `/model` contribution / 写入链；输出 `.work/m8-b1-preflight/model-selector-fork/poc/source-audit-msf10b.md`。
  2. 隔离 PoC 装置：复用 AUTH round Host/Chromium 装置，新增 `dsh-fusion-m8b1-msf10b-probe`（Fusion-only `popupSelect` contribution + 诊断面），真实 `dsh plugin add` 安装；真实 Fusion Lead Session（owner RPC 创建 + scripted setup turn）与 Standard Session 同 Host。
  3. 真实运行：`evidence/m8-b1-preflight/model-selector-fork/poc/2026-12-04T10-30-07-240Z/`，**51 checks / 0 failures**（driver 30 + runner 21），包括命令合同探测、重复注册/decoration 负向 Oracle、Fusion-only 可见性、native popup shell 复用、Fusion 命令写 `/fusion route`、原生 `/model` 双写者、Standard Session 键盘路径、owner RPC 残留、final request capture、global-default patch timeline、5 张截图；CleanupOutcome = **VERIFIED_CLEAN**；零真实付费 Provider 请求（3 次 mock）。
- **结论**：
  - Native `/model` Session-aware Visibility = **NOT SUPPORTED**；Presentation = **NOT REPLACEABLE**；Write Authority = **NOT INTEGRABLE**（原生仍是第二写者）。
  - **Fusion-specific Session-aware Command = SUPPORTED — VERIFIED WITH LIMITATIONS**（新 contribution + `available(session)` + 复用 native shell + 写 `/fusion route`，且该路径不写全局默认）。
  - Ordinary Session Compatibility = **VERIFIED**；Owner RPC Residual Authority = **UNCHANGED / NOT REDUCED**；**Strict Single Configuration Authority 仍未达成**。
- **交付**：authority report 新增 §1.4 + §12（五维判定、8 问回答、MSF10B-E01～E07）、技术设计 §B.2 补充、UI-C04 边界、evidence index §12、traceability 补充、AGENTS 与中英文 note（item 34）。
- **工程状态**：本轮仅文档 + gitignored 装置/证据；未 commit/push/tag/release；不进入 B1-A。
- **待维护者审查的取舍**：是否接受“原生 `/model` 保持可见/可用 + 新增 Fusion 专属命令”作为 Session-aware 模型入口方案，以及在 UI-C04/B1-C 中如何登记该残余写者（见 authority report §12.7 MSF10B-E05/E07）。

### MSF round 执行结果（2026-12-04，未 commit；等待维护者审查）

- **MSF round = COMPLETED — PASS WITH LIMITATIONS**：MSF-01～13 全部有结论，MSFE-01～22 逐项判定；综合报告 = [m8-b1-preflight-model-selector-fork.md](../../reference/m8-b1-preflight-model-selector-fork.md)。
- **MSF-10b 补充 = COMPLETED（PASS WITH LIMITATIONS）**：见上节与 authority report §1.4/§12；MSF10B-E01～E07 全部有结论。
- **真实运行（选择性 Fork）**：`evidence/m8-b1-preflight/model-selector-fork/fork/2026-12-04T11-15-15-799Z/`，**55 checks / 0 failures**（driver 35 + runner 20；36 observations；CleanupOutcome VERIFIED_CLEAN；零真实付费 Provider 请求）；装置 `.work/m8-b1-preflight/model-selector-fork/fork-probe/` + `fork-poc/`。
- **结论**：按 Session 接管/委托 = **NOT SUPPORTED / NOT AVAILABLE**；**MSF-B（全局派生 + Session 分派）= SUPPORTED — VERIFIED WITH LIMITATIONS**；普通 Session = **NATIVE-DERIVED（全局）**；`.label`/`.options` 第三方贡献 = **回归（需维护者接受）**；原生 Input Runtime = **单一且未变（ARCH-02 AVOIDED BY SCOPE REDUCTION）**；ARCH-03 = **NOT SINGLE AUTHORITY（不变）**；推荐 **MSF-B**，次选 **MSF-F**；**NO FULLY CONFORMING SOLUTION ON RC.5**。
- **需维护者裁决**：见报告 §15.5 D1～D8（路线、NATIVE-DERIVED 身份、子槽回归、构建依赖、Coverage、Fusion 扩展、B1-C 口径、ADR 处理）。
- **工程状态**：仅文档 + gitignored 装置/证据；未 commit/push/tag/release；不进入 B1-A。

---

## MSF-14 专项调查（2026-12-04）— Virtual Fusion Model & Native Slot Composition

> 维护者提出新的候选架构：**不再 Fork 原生 Model Selector**，改为注册名为 Fusion 的虚拟模型、完整保留原生 Composer 与 Selector，并通过原生 `conversation.input.model.options` 插入 Lead / Sidekick 配置；Fusion Mode 只允许选择虚拟模型，普通 Mode 不显示虚拟模型，原生 `/model` 尽量遵循同一 Session-aware 可用性合同。本调查仍属 **M8-B1-PRE**，不新增 Milestone、不进入 B1-A～E、不实现正式产品功能、不依赖上游修改、不 commit/push/tag/release/publish。

### 本轮需求复述（用自己的话）

1. **首要目标**：核实 rc.5 是否存在**合法、公开、具有稳定所有权合同**的 Session-aware 模型目录过滤接缝；如果 VM-G1 硬门禁失败，及时停止完整虚拟 Adapter / 角色路由工程，只保留低成本虚拟模型注册 smoke test 与完整负面结论。
2. **次级目标**（仅在 VM-G1 通过或存在值得继续验证的合法候选中）：用公开 `ctx.llm.registerAdapter()` 注册 `fusion/fusion` 虚拟 Provider；验证原生 Selector / `/model` / 部署默认 / Subagent 目录的可见性；评估 `.options` 插槽追加 Lead/Sidekick 配置；评估虚拟模型的实际执行、可信 Session 身份、模型元数据与 Provider 委托合同。
3. **必须分开判定**：数据技术上可修改 / 接口公开可访问 / 具有明确扩展合同 / 可稳定控制原生两个模型入口；**不得**把可写 SnapshotStore、私有实例修改、订阅覆盖、全局注册切换、UI 隐藏或请求期报错冒充 Session 过滤。
4. **边界**：本次调查是候选架构可行性调查，不是证明维护者想法一定可行；允许结论为 NOT SUPPORTED。

### 已知事实（来自 rc.5 源码与既有证据）

- Host Model Catalog 是 **Host-generation 级共享目录**：`buildModelCatalog(ctx)` 只接收 Host Context 与部署默认 selection，不接收 Session ID；`session/modelCatalog` Remote 方法无 Session 参数。
- `ModelDirectory` 按 Session 创建，但 `groups` / `failures` 直接来自共享 `ModelCatalogDirectory`；仅 `current` / `pending` 来自 Session 的 `modelSelection` projection。
- 原生 ModelSelect 的模型行 **disabled 条件只有 busy**；`ModelCatalogModel` 不含 disabled / availability 字段。`/model` popup 与 Composer seat 共用同一 `ModelDirectory` 实例与同一 `optionsOf` / `selectionOf` 数据。
- 原生选择写入链为 `session.selectModel` → `requireModel`（仅全局 `llm.listProviders/listModels` 可用性）→ `ctx.llm.resolveCallConfig` → `agent.model.select` → `agentDefaultModel.saveSelection`；**没有按 Session 的写前策略或 pre-write hook**。
- `ctx.llm.registerAdapter()` 是全局注册；Provider 目录、`listModels`、`resolveModelInfo`、`resolveCallConfig` 均无 Session 参数；只有 `stream` 的 `GenerateOptions` 携带 `sessionId`。
- 既有 MSF round 已证明：按 Session 接管/委托原生 Model Selector **NOT SUPPORTED / NOT AVAILABLE**；全局派生是唯一合法路线但导致普通 Session NATIVE-DERIVED 与第三方子槽回归。MSF-10b 已证明原生 `/model` **NOT REPLACEABLE / NOT FILTERABLE**。
- Cordis / DSH 原生插件源码中**没有** `ctx.isolate()` 使用先例；原生 `ctx.modelDirectories` Service 无过滤注册 API，Cordis `internal/service` 只允许提供者 fiber 覆盖服务值。
- 原生 Subagent 存在 `subagent/model-selection-policy`（`allowedModels`），但它只被 `list_subagent_models` 工具消费，**不被原生 Model Selector 消费**，不能作为 Composer / `/model` 过滤接缝。
- 原生 Agent Preset 不拥有模型目录可用性；Preset 只决定工具/提示词组合，不能按 Preset 过滤 Host Catalog。

### 本轮关键假设（待验证）

- **H1**：原生 Catalog / ModelDirectory / 两个选择入口之间不存在公开的 Session-aware 过滤、disable 或 pre-write reject 合同；可写的 SnapshotStore / 私有 resolver 实例不属于合法扩展点。
- **H2**：即使虚拟 Provider 注册成功，它也**全局可见**（普通 Session 同样出现），不能只对 Fusion Mode 显示；普通 Session 选择它还会写入 Session Native State 与部署默认。
- **H3**：即使不实现完整执行层，虚拟 Adapter 的 `stream(options)` 能看到 `sessionId`，但 `resolveModel()` / `prepareCall()` / `resolveCallConfig()` 不接收 Session ID，因此无法按 Session / Role 提供真实模型元数据；透明委托会引入第二套执行/计量/错误语义，不能假定语义等价。
- **H4**：若 H1 成立，本轮唯一允许的额外实验是虚拟 Provider 注册 smoke test；VM-05～09 的完整角色路由/执行调查应标记 **NOT RUN — BLOCKED BY VM-G1**，不得伪造完整 PASS。

### 工作包

| 工作包 | 内容 | 主证据 |
| --- | --- | --- |
| VM-01 | rc.5 Native Model Catalog 架构复核（llm registry、buildModelCatalog、session.modelCatalog、ModelCatalogDirectory、ModelDirectoryResolver、ModelDirectory.syncInputs、ModelSelect、/model optionsOf/selectionOf） | 源码行号 |
| VM-02 | Session-level Catalog Filtering 十项候选接缝逐一调查（resolver、service 装饰/注入、Cordis scope、Facade、Projection/Derived Store、Catalog API、Provider Availability、Preset、原生先例、/model 共用 Directory） | 源码 + 所有权判定 |
| VM-03 | HIDDEN / DISABLED / REJECTED 三态分别判定；目标 Session 矩阵 | 源码 + 运行 |
| VM-04 | 公开 `ctx.llm.registerAdapter()` 虚拟 Provider 注册 smoke test；ProviderInfo / listModels / resolveModel / resolution / stream / disposal / catalog refresh / identity conflict / restart / 可见范围 | 真实 Host 源码/日志 |
| VM-05 | Native Slot Composition（`.options` Lead/Sidekick 配置）静态与既有 SP-01/MSF-10b 证据复核；是否可满足目标 | 源码 + 既有运行 |
| VM-06 | Virtual Route vs Actual Role Route 双层配置合同审查 | 源码；VM-G1 失败则 NOT RUN |
| VM-07 | Trusted Session / Role Identity 传播（GenerateOptions.sessionId 与各阶段） | 源码；VM-G1 失败则 NOT RUN |
| VM-08 | Model Metadata / Native Execution 限制（context/effort/tool/usage/retry/abort 等） | 源码 + smoke test 限制 |
| VM-09 | Native Provider Delegation 合同（递归、middleware、计量、证据、取消） | 源码分析；NOT RUN |
| VM-10 | Native Model Selection Authority 副作用（Session State / Global Default / 新普通 Session / Subagent / 卸载残留） | 源码 + 真实运行 |
| VM-11 | Mode Isolation 真实矩阵（Standard/Fusion 选择、/model、owner RPC、切换、新建、卸载、restart） | 真实运行（受 VM-G1 限制） |
| VM-12 | ARCH-03 分项判定与最终架构比较（MSF-A～E + Virtual B/C/D） | 报告 |

### 退出验收 VME-01～16

沿用维护者定义：VME-01～16 每项给出 Verdict / Evidence / Limitations / Remaining Action / 是否阻塞正式实施 / 是否需维护者决策。VM-G1 未通过时未执行项标记 `NOT RUN — BLOCKED BY VM-G1`。

### 证据与装置（本轮）

- 原始证据：`evidence/m8-b1-preflight/virtual-model/<runId>/`（gitignored）。
- 装置：`.work/m8-b1-preflight/virtual-model/`（gitignored；host probe、client diagnostic、runner/driver 副本）。
- 真实 Host + 真实 Chromium + Scripted / virtual adapter；隔离 `DSH_HOME`；零真实付费 Provider 请求；CleanupOutcome 必须记录。

### 停止条件

完成 VM-01～04 / VM-10～12 的可行部分与 VME-01～16 判定后停止；若 VM-G1 失败，保留完整负面结论并只做注册 smoke test；不进入正式 Model Selector Fork、不进入正式 Virtual Adapter 实施、不修改生产源码/依赖/基线、不 commit/push/tag/release/publish。

### MSF-14 执行结果（2026-12-04，未 commit；等待维护者审查）

- **MSF-14 = COMPLETED — NEGATIVE GATE（VM-G1 FAILED）**：rc.5 无合法 Session-aware 模型目录过滤接缝；虚拟模型路线不满足 Fusion-only 可见/可选、普通 Session 隐藏、`/model` 同规则过滤。
- **真实运行**：`evidence/m8-b1-preflight/virtual-model/2026-12-04T12-15-46-879Z/`，**48 checks / 0 failures**（driver 23 + runner 25；30 observations）；隔离 `DSH_HOME`、真实 Host + Chromium、Scripted mock + isolated virtual adapter；**零真实付费 Provider 请求**；browser/host CleanupOutcome = VERIFIED_CLEAN。
- **已证事实**：`fusion/fusion` 经公开 `ctx.llm.registerAdapter()` 注册成功并在 Standard/Fusion 原生 Model Pane 与 `/model` 全局可见；真实模型在 Fusion 仍可选；选择 Fusion 写入 Session Native State，并把部署默认 patch 从 `mock/mock-lead` 改为 `fusion/fusion`，新建 Standard Session 继承 Fusion；owner RPC 仍写 native state。
- **未执行项**：VM-05（完整 role slot composition）、VM-06～09（route/identity/metadata/delegation）、VM-11 的卸载/restart/多 Lead 并发标记 **NOT RUN — BLOCKED BY VM-G1**。
- **交付**：[m8-b1-preflight-virtual-model.md](../../reference/m8-b1-preflight-virtual-model.md)（VM-01～12、VME-01～16、10 问回答、最终否决裁决、D9～D12）；主报告新增 §18；evidence index 新增 §14；reference README 中英文同步。
- **推荐**：**不改变当前候选架构**；保留 **MSF-B**，次选 MSF-F；虚拟模型路线不推荐。维护者新增裁决 D9～D12（是否正式关闭虚拟路线、是否要求上游 per-Session catalog 合同、MSF-B 是否进入 B1-A 条件式准备、负面结论是否写入 ADR）。
- **工程状态**：仅文档 + gitignored 装置/证据；无生产源码/依赖/基线变更；未 commit/push/tag/release。


---

## Mapping A 专项调查（2026-12-04）— Native Lead Authority + Fusion Sidekick Authority / Original Native Model Selector

> 维护者决定重新尝试 SP-01 §6.3 的 **Mapping A**，并进一步收缩 UI 接管范围：**完整保留原生 Composer 与原生 Model Selector；原生 Model/Effort 直接承担 Lead 配置；仅通过原生 `conversation.input.model.options` 插入 Sidekick Model/Effort；原生 `/model` 保持原生行为；原生 Model Selection 成为 Lead 的唯一 Session 配置权威；Fusion Host 继续作为 Sidekick 的唯一配置权威**。本轮仍属 **M8-B1-PRE**，只做可行性调查与隔离 PoC，不新增 Milestone、不进入 B1-A～E、不实现正式产品功能、不修改生产源码/依赖/基线、不依赖上游修改、不 commit/push/tag/release/publish。

### 本轮需求复述（用自己的话）

1. 不再尝试接管或 Fork 原生 Composer/Model Selector，也不再注册虚拟模型；改为**按角色重新划分配置权威**：Lead 的 Provider/Model/Effort 由原生 Session Model Selection 唯一决定，Sidekick 仍由 Fusion Host 的 `route_overrides.sidekick` 决定。
2. 原生 Model Selector 与 `/model` 从「残余写者/绕过者」变成 **Lead 的合法唯一入口**；Fusion 的 Lead 路由快照只能降级为派生显示或历史证据，不能继续在 rebind/restart 时覆盖原生选择。
3. 通过原生 `conversation.input.model.options` 只追加 Sidekick Model/Effort/Reset，不占用 `.label` 单槽，不遮蔽原生/第三方贡献；普通 Session 不出现 Fusion Contribution。
4. 必须区分 Deployment Default、Current Configured Route、Native Pending/Next、Current Active Request、Last Used、Frozen Batch Route、Historical Evidence 七类概念；不得把原生合法生命周期差异误判为双配置权威。
5. 本轮最终要判断：**是否可以通过按角色重新划分配置权威，而不是接管 DSH 原生 UI 和模型选择系统，获得维护成本更低、原生兼容性更完整的 Fusion 架构**。允许结论为不可行或净收益为负。

### 授权边界（本轮实际执行）

- **允许**：只读源码/安装产物审计；隔离 DSH_HOME + 真实 Host + 真实 Chromium + Scripted Provider；临时实验插件；在 gitignored 装置内对**当前已构建 Fusion 产物**制作最小 Mapping A 实验补丁并保留 Diff；最小 Native State Reader / Routing Projection 实验；真实 `/fusion` 命令与原生菜单交互；证据归档；计划与文档更新。
- **禁止且未发生**：修改 `packages/*/src` 生产源码；修改依赖/锁文件/DSH pin/SQLite Schema v12/Projection Wire v2/Handoff Contract v1；修改 Accepted/Candidate/Bootstrap/Scope 基线；新增 Coverage Ignore；真实付费 Provider 请求；commit/push/tag/release/publish；自行批准原生全局默认副作用或冻结合同变更；重新开展 Composer Chain、全局 Model Selector Fork、虚拟 Adapter 或 `/model` 替换调查。

### 已知事实与本轮关键假设

- 原生 `AgentModel.select()` 是公开、同步、无校验、**不写原生全局默认**的 Session 状态写入口；`session.selectModel` 额外 fire-and-forget 写 `agentDefaultModel.saveSelection`；`model/selection` 事件无 source/reason，无法区分写者（MA-02）。
- Host 可经 `ctx.on('session/event')` 观察原生选择、经 `agent.model.current()` / `sessionProjections.snapshot()` / `sessionProjectionCache.cachedSnapshot()` 读取（MA-02）。
- 当前生产代码中 `route_overrides.lead` 被 `ensureExistingSessionRouting`（rebind/restart）与 `projectedRoute` 当作当前配置权威；`freezeNewSessionRouting` 在创建时写 Lead 默认并应用；`/fusion route lead` 与 `route-reset lead` 可写 Lead 快照；Sidekick 路由冻结/激活/恢复合同基本独立（MA-01）。
- **H1**：删除 Lead 的独立配置权威只需改动少量 Host 路径，Sidekick 事务与 Batch 执行合同可保持不变。
- **H2**：原生选择必然写原生全局默认，rc.5 无合法接缝阻止；**GD-A（零写入）不可实现**，只能选择 GD-B（接受原生副作用并明确其不属于 Fusion 配置权威）或放弃 Mapping A。
- **H3**：Deployment Default 可在新 Session 首次绑定（`agent/created`）时通过 `agent.model.select()` 一次性初始化 Lead；但 Hero 用户显式选择与自动默认的区分、旧 Session 的迁移语义需真实运行验证。
- **H4**：历史 Lead 快照可保留在 SQLite/Projection 中作为派生/历史证据，不修改 Schema v12 或 Wire v2；但字段语义变化必须记录并需维护者批准。

### 冻结合同冲突（摘要，权威清单见交付报告）

Mapping A **必然改变**以下冻结合同，需维护者新裁决/ADR 补充，不得由本轮自行批准：

1. **配置权威方向**：`Session Routing 以 Fusion Host 与 route_overrides 为权威`、`route authority is the dsh-fusion-preset-service row only`、`native Session route stays authoritative` 的旧表述（ADR-0036 §2.5、M8 Technical Design §B.2、UI-C04、AGENTS 不变量 39/40）。
2. **原生全局默认隔离**：`Fusion 模型选择不得通过 agentDefaultModel.saveSelection 意外写入原生全局默认`（ADR-0036、UI-C04、AGENTS 不变量 39）；GD-A 无合法实现，只能 GD-B。
3. **创建时冻结/Reset**：Lead 配置由创建时冻结改为原生会话内动态权威；`/fusion route-reset lead` 与两层 Lead 菜单不再成立（M7-IRF、G7-03、UI-03/15/26/29）。
4. **Batch 路由冻结**：`per-role routes ... never switched mid-batch` 对 Lead 不再成立；需明确「冻结的是 Sidekick 激活快照与历史证据，不是 Lead 当前配置」。
5. **菜单合同**：UI-C04「唯一模型入口 + Lead/Sidekick 两层菜单 + Reset」被替换为「原生单 Session 菜单 + Sidekick options 行」。
6. **Projection 语义**：`routing.lead` 从冻结配置变为原生派生/未知；Wire 字段可保留（null 合法）但语义需重新冻结。
7. **SQLite 语义**：`route_overrides.lead` 从配置权威降级为历史/派生；表结构与 Schema v12 不变，旧行不删除。
8. **B1-A 前置条件**：ARCH-01/02/03 的现有裁决口径需要重新评估；Composer Fork 目标与 Mapping A 不同源，需维护者决定是否取代 MD-02/ADR-0036。

### 工作包 MA-01～09

| 工作包 | 内容 | 主证据 |
| --- | --- | --- |
| MA-01 | 现有 Fusion Lead/Sidekick 路由读写合同完整盘点（read/write matrix、rebind 覆盖链、联合事务、Batch 耦合） | 源码行号矩阵 |
| MA-02 | rc.5 原生 Lead Selection 权威语义（AgentModel.select、model/selection、modelSelection projection、pending/next/lastUsed、bind/restart、读取接缝） | rc.5 源码行号 |
| MA-03 | Fusion Lead 快照降级为派生/历史证据的可行性与边界 | MA-01/02 + PoC |
| MA-04 | Hero 与 Fusion Deployment Default 初始化合同及真实初始化 Oracle | 真实运行 |
| MA-05 | Native Global Default 副作用独立归因实验（模型/Effort/普通/Fusion/Sidekick/Reset/新建/restart） | patch timeline |
| MA-06 | `/fusion route lead|sidekick|reset` 与 SQLite/Projection/Handoff 兼容影响 | 源码 + 真实运行 |
| MA-07 | Batch Freeze / 运行中模型变化 / 历史证据 / Continuation 合同 | 源码 + 真实运行 |
| MA-08 | 真实 Native Lead Selection 写入与执行、Sidekick 路由独立性、旧快照恢复负向 Oracle、并发/多 Session 限制 | 真实运行 |
| MA-09 | 原生 Selector + Sidekick Slot 组合与卸载恢复；Agent Team 兼容性 | 真实运行 |
| MA-10 | 与 MSF-B 的完整架构/成本比较、推荐方案、维护者决策包 | 报告 |

### 退出验收 MAE-01～16

逐项给出 Verdict / Evidence / Limitations / Remaining Action / 是否阻塞 Mapping A / 是否需要维护者决定；MA-G1 失败时未执行项标记 `NOT RUN — BLOCKED BY MA-G1`：

1. MAE-01 现有 Lead/Sidekick 路由读写合同完整盘点
2. MAE-02 原生 Lead Selection 权威与 Projection 语义明确
3. MAE-03 Lead 快照降级为派生或历史证据的可行性明确
4. MAE-04 Hero 与 Deployment Default 初始化合同明确
5. MAE-05 Native Global Default 写入副作用独立验证
6. MAE-06 Lead Route Command 与持久化合同影响明确
7. MAE-07 SQLite / Projection / Handoff 兼容影响明确
8. MAE-08 Batch Freeze 与运行中模型变化合同明确
9. MAE-09 真实 Native Lead Selection 写入与执行验证
10. MAE-10 Sidekick 路由独立性验证
11. MAE-11 旧 Lead 快照不覆盖原生权威的恢复 Oracle
12. MAE-12 并发及多 Session 隔离验证
13. MAE-13 Native Selector + Sidekick Slot 实际组合验证
14. MAE-14 与 MSF-B 的完整架构及成本比较
15. MAE-15 推荐方案和维护者决策包明确
16. MAE-16 无越权、无生产实现、无基线修改、零真实付费请求

### 判定纪律

- 区分「源码存在 / 公开可读 / 合法可写 / 真实运行可行」；不得把临时 Dist Patch 的结果冒充正式生产实现。
- 必须区分「在真实原始 Fusion Host 上观察」「在临时 Mapping A 实验实现上观察」「仅源码推导」三类证据。
- 不得用事后恢复原生全局默认冒充隔离；GD-A 无合法实现时必须明确报告。
- 不得因 PoC 通过而自行批准冻结合同变更；所有合同变化进入维护者决策包。
- 未执行项不得标 PASS；失败/负向 Oracle 必须保留原始证据。

### 证据与装置（本轮）

- 原始证据：`evidence/m8-b1-preflight/mapping-a/<runId>/`（gitignored）。
- 装置：`.work/m8-b1-preflight/mapping-a/`（gitignored；含 patched Dist、patch Diff、client probe、runner/driver 副本与运行命令）。
- 真实 Host + 真实 Chromium + Scripted Provider；隔离 `DSH_HOME`；零真实付费 Provider 请求；CleanupOutcome 必须记录。
- 临时 Fusion 补丁只作用于已构建产物的副本，保留 Diff；不进入 `packages/*/src`、不进入发布产物、不 commit。

### 停止条件

完成 MA-01～10、MA-G1、隔离 PoC、架构比较与 MAE-01～16 后停止；不进入 B1-A、不修改正式 Host 路由实现、不自行批准原生全局默认副作用或 M7/M8 冻结合同变更、不 commit/push/tag/release/publish，等待维护者审查。

### Mapping A 执行结果（2026-12-04，未 commit；等待维护者审查）

- **Mapping A Investigation = COMPLETED — FEASIBLE WITH LIMITATIONS**；**MA-G1 = PASS WITH CONDITIONS**；正式实现 **NOT STARTED**。
- **真实隔离 PoC**：`evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/`，**82 checks / 0 failures**（driver mapping 37 + mapping-restart 5 + mapping-after-remove 5，runner 35；capture 4 次请求 = 3 次主请求 + 1 次 title）；隔离 `DSH_HOME`、真实 Host + Chromium、Scripted Provider；**零真实付费 Provider 请求**；browser/host CleanupOutcome = VERIFIED_CLEAN。
- **已证事实**：原生 Model Selector 与原生 Composer 完整保留；Lead 原生选择成为唯一 Session 配置权威；Fusion 仅派生 routing.lead；新 Fusion Session 首次绑定用 Deployment Default 初始化 Lead（不写原生全局默认）；用户 Hero 选择、页面 reload、真实 Host restart 后原生 mock-lead 均保留；旧 `route_overrides.lead=mock-sidekick` 与原生/实际请求 mock-lead 共存；三次主请求均捕获 mock/mock-lead；Sidekick Model/Effort/Reset 行只改 Fusion Sidekick；`/fusion route lead` 被拒绝且不改原生状态；probe 真实 remove 后原生菜单恢复。
- **合同结论**：Mapping A **必然改变** Lead 创建时冻结、UI-C04 两层菜单/Reset、AGENTS 不变量 39/40、ADR-0036 §2.5 的权威方向；Native Global Default 的 **GD-A 不可实现**，只能 GD-B；SQLite Schema v12 / Projection Wire v2 / Handoff Contract v1 不需要版本变更，但语义需 ADR/验收更新；Batch 的 Lead per-batch freeze 需要合同修订，真实 Sidekick activation/continuation/并发未执行。
- **交付**：[m8-b1-preflight-mapping-a.md](../../reference/m8-b1-preflight-mapping-a.md)（MA-01～10、MA-G1、MAE-01～16、10 问回答、MD-A1～A7、最终状态与限制）；主报告新增 §19；evidence index 新增 §15；技术设计 §B.2 与 UI-C04 增加 Mapping A 边界；Reference README 中英文、AGENTS、note 同步。
- **推荐**：**Mapping A 作为条件式优先候选**（若 MD-A1～A7 获批）；**MSF-B 保留为已验证回退**；Virtual Fusion Model 维持 REJECTED。未改变 ADR-0036 已接受正文。
- **工程状态**：仅文档 + gitignored 装置/证据；无生产源码/依赖/基线变更；未 commit/push/tag/release。



---

## 正式收尾（2026-12-04，维护者最终裁决）

- **状态**：M8-B1-PRE = **COMPLETED**；Preflight Verdict = **PASS WITH LIMITATIONS**；Architecture Decision = **ACCEPTED**；Selected Architecture = **MAPPING A**；B1-A Readiness = **READY WITH CONDITIONS**。
- **维护者裁决**：DEC-A1～DEC-A7 已入库 [ADR-0037](../../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)：接受 Mapping A；GD-B 接受；Lead 初始化、路由命令、Persistence/Projection、Batch/Recovery、Architecture Rebaseline 合同冻结。Composer Fork = **SUPERSEDED**；MSF-B = **VERIFIED FALLBACK**；Virtual Fusion Model = **REJECTED**；MSF-F = 历史候选保留。
- **权威证据**：`evidence/m8-b1-preflight/mapping-a/2026-12-04T13-36-56-233Z/`（82 checks / 0 failures；3 次主请求全部 mock/mock-lead；页面 reload 与真实 Host restart；旧 `route_overrides.lead=mock-sidekick` 未覆盖原生选择；Fusion 初始化窗口未写原生全局默认；Sidekick 行独立；probe 卸载恢复；CleanupOutcome VERIFIED_CLEAN；零真实付费请求）。
- **正式实现**：B1-A～E = **NOT STARTED**；M8-B2～G = **NOT STARTED**；G8 = **NOT RUN**；Project Version = `v0.0.0`。本轮只完成架构决策、需求/设计/Roadmap 基线同步、证据归档核查与 M8-B1-PRE 收尾，不实施正式 Host 路由调整。
- **未验证事项**：真实 Sidekick Activation/Continuation/Handoff、并发/多 Lead、多 Session 恢复、Agent Team 专项、冷 Session 派生缓存、GD-B 全行为矩阵、legacy Session 迁移、生产构建与 Coverage；全部转入 B1-A/B1-B/B1-C 正式实施硬门禁。
- **历史保留**：Composer Fork、AUTH、MSF、MSF-10b、MSF-14 的负面发现、失败记录与未执行项全部保留，未删除、未改写为已解决。

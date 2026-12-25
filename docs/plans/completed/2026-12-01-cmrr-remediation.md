# CMRR — Cross-Milestone Review Remediation

## Goal

关闭两份独立全仓库审查中需要在 M8 前解决的全部实际问题，修复跨模块不变量而不是局部症状，
建立可长期保留的正式回归测试，并取得当前最终候选的必要真实运行证据，供维护者签收 M1～M7
与批准 M8 准入。

本计划是 M1～M7 已有实现的统一整改，不是新功能开发，不新增正式 Milestone，不修改项目版本，
不扩大 DSH 正式支持范围。

## Background

项目已依次完成 M1～M6、M7 产品设计与 Foundation、FND-R / FND-RF、M7 Implementation、
M7-IRF、M7 Final Closeout 与非嵌套原生 Sandbox 验证。随后两份独立审查均得出
`REQUEST CHANGES`：

- **Astra**：本地独立全仓库审查（基线 `23e5d8a5`），20 项 Finding。
- **ChatGPT**：远端独立全仓库静态审查（同基线），8 项 Finding。

维护者接受总体架构，并授权 CMRR 作为本轮统一整改。原始来源记录见
[ChatGPT 独立审查 Finding 原始记录](../../reference/cross-review/chatgpt-independent-findings.md)
与 Astra 原始报告 `evidence/full-review-23e5d8a5/report.md`；唯一实施追踪表是
[CMRR Finding Ledger](../../reference/cmrr-finding-ledger.md)。

合并结果为 25 项 Finding：三组直接重复，21 项进入本轮，4 项形成 M8 Backlog。

## Current State

- 仓库基线：`352c550958a7085694a236d4e5b413a301f248bf`（`main` 与 `origin/main` 一致，
  工作树干净）。审查基线 `23e5d8a5` 与之相差 8 个文档文件，产品源码、测试与构建输入未变，
  已核实。
- 工程基线：四包 pnpm Monorepo，单一发布包 `dsh-fusion-preset@0.0.0`，精确 DSH
  `0.2.2-rc.5`，Node `>=24.9.0`，SQLite Schema v10，Projection Wire v2。
- 九份 Astra 原始反例在当前候选上 9/9 复现（复现即观察到错误行为，不是产品正确）。
- 未提交工作树；本轮不 commit、不 push、不 tag、不 release、不 publish。

## Scope

| 工作包 | 范围 | Finding |
|---|---|---|
| WP-00 | 基线、证据、复现与整改计划 | 前置 |
| WP-01 | Execution Authority & Recovery | AUTH-01～04 |
| WP-02 | Approval Integrity | APR-01 |
| WP-03 | Evidence Integrity | EVD-01 |
| WP-04 | Plan & Acceptance Integrity | PLAN-01～05 |
| WP-05 | Client Product Correctness | UI-DEF-01～05 |
| WP-06 | Session Isolation & Data Minimization | ISO-01～02 |
| WP-07 | E2E Resource Ownership | RES-01～03 |
| WP-08 | 最终集成复验与交付 | 综合 |

## Non-goals

- 不重新证明已被接受的总体架构（独立 Fusion Mode、原生 PTC、Lead/Sidekick、SQLite 权威、
  Owner/Epoch、Effect Journal、Communication Pool、Fresh/Continue、原生审批与 Sandbox、
  Native-first Client、UI-01～31、`plugins.bundle.config`、Session-only 模型菜单、FC-07
  总体架构）。
- 不实施 M8 四项延期事项（M8-DEBT-01～04）。
- 不进行 E4 真实付费 Provider 验证。
- 不新增产品功能，不开始 M8/M9，不修改上游 DSH。
- 不为每个小修复创建 ADR。

## Design

### 共同原则

1. **权威优先**：维护者授权 > 正式需求与 Accepted ADR > 原始验收与工程不变量 > 精确 rc.5
   实际接口 > 当前实现 > 历史验证报告 > 审查建议实现方式。
2. **失败关闭**：无法证明的事实一律拒绝，而不是猜一个看起来合理的值。
3. **一份事实一个归属**：权威、归属、计数都必须唯一；不新增平行状态机。
4. **最小必要修复**：优先复用既有数据模型与事务边界；确需迁移时使用正式单调迁移。
5. **反例驱动**：每个 Finding 先取得最小反例或合同反证，再写失败回归，再实现修复。

### 数据模型决策

| 事实 | v10 能否表达 | 决策 |
|---|---|---|
| 用户已确认但客观结果仍未知的原生效果 | 否 | `EffectState` 增加 `acknowledged`（客观未知，决策已解决） |
| 旧操作 replay 的原始返回（task progress 的 revision） | 否 | 迁移 v11：`task_progress.task_revision`（历史行为 NULL，不猜） |
| 证据结果事件身份去重 | 是 | 复用既有无重复索引查询，无需新约束 |
| Lead 自身分工的正式验收 | 否 | 复用 `acceptances` 事务，新增 `kind = 'task'` 结论 |
| 进程实例身份 / 清理结果 | 否（测试基础设施） | E2E 侧新增身份与结果类型，不进入 SQLite |

### 权威关系

```text
Native Session 事件  →  原始证据 occurrence（唯一因果身份）
SQLite 域            →  业务状态、角色身份、执行代际、验收结论
Process-local 状态   →  只做本进程内的运行期撤权，跨重启依赖启动恢复
```

## Implementation

### CMRR-A：基线与测试安全基础

- WP-00：核实基线、复现九份反例、建立 Ledger 与本计划。
- WP-07：进程实例身份、清理结果类型、Host 就绪前所有权。

退出条件：全部 Finding 登记；原始反例定位；Browser/Host 所有权基础通过。

### CMRR-B：安全执行链

- WP-01：启动恢复的未决事实、首次绑定失败关闭、卸载围栏、统一运行期撤权。
- WP-02：知情审批的真实操作事实。

退出条件：失败关闭、未决 Effect 恢复、运行时撤权、卸载围栏、知情审批。

### CMRR-C：业务正确性

- WP-03：结果事件先去重、未匹配结果不伪造归属。
- WP-04：内容身份验收、Lead 分工验收、planned Batch 自修订、来源版本一致、精确 replay。

退出条件：原始证据归属可信；Plan/Batch/Task/Criterion/Acceptance 版本一致；Lead 可验收；
幂等操作返回真实原结果。

### CMRR-D：客户端与会话隔离

- WP-05：权威 legal actions、逐 Session 计数、真实 Token Wire、实际模型、Handoff 卡片。
- WP-06：普通 Mode 不进 Fusion 缓存、日志最小化。

退出条件：Host 权威资格正确呈现；统计逐 Session 对账；缓存隔离成立。

### CMRR-E：最终验收

- WP-08：跨工作包不变量、工程门禁、候选身份、验证报告与证据索引。

## Validation

分层证据：

- **E1**：真实 SQLite / 单元回归，覆盖每项 Finding 的最小反例与状态序列。
- **E2**：Native Testkit（真实原生 Agent、脚本化 Provider、真实审批服务与工具管线）。
- **E2P**：真实跨进程（保留既有 19/19 与 33/33，并按需增加）。
- **E3**：正式 Packed Artifact + 真实 Web Host + 真实 Chromium。
- **Native OS Sandbox**：非嵌套 macOS `workspace-write` 正负例。

工程门禁：`CI=true pnpm verify:all`、`pnpm compat:check`、`pnpm docs:check`、
`git diff --check`、`git status --short`。

Oracle 要求：真实执行计数、原生事件、持久化事实与独立账本；禁止"组件存在即通过"。

## Risks

| 风险 | 应对 |
|---|---|
| 外层 Sandbox 禁止可靠进程枚举 | 用确定性 fixture 完成后，把真实进程验证列入 External Validation |
| 共享关键文件（`service.ts`、`coordinator.ts`、SQLite Store）并发修改 | 单一写者按工作包顺序修改，子 Agent 只写互斥文件 |
| 修复范围蔓延 | 以 21 项 Finding 为固定范围；延期项只登记 |
| 历史证据被误当新鲜证据 | 报告中明确区分历史判定、审查判定、本轮修复、新鲜证据 |
| 迁移破坏历史数据 | 只追加、不重写；无法确定的历史事实保守标记 |

## Documentation Impact

- 新增：本计划、Finding Ledger、CMRR 验证报告、CMRR 证据索引、跨模块不变量矩阵、
  跨审查来源文档。
- 更新：`AGENTS.md`（Schema v11、不变量）、`docs/reference/m7-state-schema.md`、
  traceability、compatibility matrix、native capability matrix、E2E 资源治理、
  M7 client technical design、Roadmap 中英、双语 Agent Knowledge Note。
- 不删除历史 M1～M7 验收报告。

## Completion Criteria

1. 21 项本轮 Finding 全部进入允许的关闭状态，且证据可核验。
2. 4 项 M8 延期事项只登记、不实施。
3. 九份原始反例全部转化为正式正确性测试，且不再以"错误发生即 PASS"作为 oracle。
4. 跨工作包不变量矩阵通过。
5. 工程门禁通过；正式候选身份记录完整。
6. 明确区分实施方推荐判定与维护者最终签收。

## 外部专项复验与整改结果（2026-12-01）

外部专项复验已证明候选三指纹与 Tarball 字节一致，非嵌套 Sandbox 46/46、E2P、生命周期与 WP-07
资源专项通过；其发现的 **EXTV-01**（恢复确认后仅剩 uncertain Activation 时
`convergence=settled`）已在 `confirmRecoveryTx` 修复——未决事实继续合计 uncertain Effect 与
uncertain Activation——并新增 E1 回归（修复前稳定失败、修复后通过），packed E3 recovery 由 35/36
变为 **36/36**。**EXTV-02**（主场景模型菜单驱动的过时选择器）已改用驱动已有的前缀/鼠标路径，
断言未改动，主场景由 70/71 变为 **71/71**（deny 52/52、stop 53/53、dual 57/57）。

Completion Criteria 全部满足：`CI=true pnpm verify:all` exit 0（77 files / 541 passed / 1 skipped）、
E1+E2 73 files / 487 passed、packed E3 全部场景通过、候选身份与 Tarball 已重算记录。本计划转为
完成态，最终签收仍归维护者。详见
[CMRR 验证报告](../../reference/cmrr-verification-report.md) §4/§7/§8 与
[CMRR 外部专项复验报告](../../reference/cmrr-external-validation-report.md) §7。

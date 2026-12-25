# M8-D — Cross-platform Security & Compatibility 实施计划

> 唯一 M8-D implementation plan（现已归档）。跨版本里程碑状态仍以 [Roadmap](../../roadmap/README.md) 为唯一真源；逐项验收状态以 [M8-D Acceptance Ledger](../../reference/m8-d-acceptance-ledger.md) 为准；M8-D 已于 2026-12-13 按 COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS 关闭（裁决记录见 [FC 收尾报告](../../reference/m8-d-fc-closeout-report.md) §8）。

## Goal

在不改变 M8-B 已接受产品合同、不破坏 M8-C 性能成果、不修改上游 DSH、不新增协作模式、不开发第二套 Sandbox 或远程执行系统的前提下：

1. 完成 Fusion Storage、Writer Lock、文件系统与 Runtime 安全治理审计和必要整改；
2. 解决 OQ-010 / NFR-08 的数据生命周期、保留策略、引用保护、用户授权清理与 M8-C 遗留 occurrence/evidence retention 问题；
3. 补齐迁移前备份、迁移失败恢复、Restore Safety、卸载/重装/授权清除生命周期合同；
4. 在 macOS、Linux、Windows 三个平台取得真实运行证据，并形成 OQ-015 平台支持范围决策输入；
5. 为 G8-02、G8-05、G8-06 建立正式候选证据；
6. 交付具备最终维护者验收与提交资格、但未提交的 M8-D 统一候选。

本轮不是 Fusion 架构重写，不重开已签收 UI，不改变 Schema v12 / Wire v2 / Handoff v1，除非维护者通过 D-RDR-03 显式批准。

## Entry baseline（2026-12-08 实测）

| 项 | 实际值 |
| --- | --- |
| Repository | `cherrchen/dsh-fusion-preset` |
| Branch | `main` |
| Entry HEAD | `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| `origin/main` | `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| Working tree at entry | clean（`git status --porcelain` 无变更；`git diff --check` exit 0） |
| Project version | `v0.0.0` |
| DSH pin / allowlist / installed tree | exact `0.2.2-rc.5`（`pnpm compat:check` PASS） |
| SQLite schema / Projection wire / Handoff | v12 / v2 / v1（migration versions 1～12，max 12） |
| Local OS / arch | macOS 15.8 (24H23), Darwin 24.6.0, arm64 |
| Node / pnpm | v24.18.0 / 11.25.0 |
| Remote CI | run `48006303187` / workflow `CI` / conclusion `success` / headSha `905b5fb9…` |
| M8-C implementation commit | `e43e5f149aac1b0ee1edbfc440e87b8b2856880d` |
| M8-C formal sealed run | `1043009e-9e70-4b22-a570-d4a013100e12` |
| Accepted Coverage Baseline file SHA-256 | `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`（核实一致） |
| M8-C packed candidate documented | SHA-256 `844e6bef634d75033d470384b3861e345d9d6decb0889bb04278eb7f520ed901`，548,338 B / 122 members |
| Root tarball currently present | `dsh-fusion-preset-0.0.0.tgz` = 534,275 B / SHA-256 `f1675d7c15fd3435a9903ec0fa57bb4a3acaa4a4a0cb968a4f0013871677c8e5`；**不是** M8-C 最终候选，不能作为本轮证据使用 |
| Incremental base | `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| Cumulative base | `01ebeae7924aa33a8c16e87595fe7bbb72c41403` |

入口核查已执行：`pnpm compat:check` PASS、`pnpm docs:check` PASS（0 errors / 0 warnings）、`git diff --check` PASS、`gh run view 48006303187` 核实 SUCCESS。上述结果只是入口身份核查，不构成 M8-D 正式验证。

## Frozen contracts

### M8-B 产品合同（不得回退）

Mapping A；Native Lead Model/Effort 唯一配置权威；Native Composer；Native Queue；Native Approval；FALLBACK_EXPLICIT_FUSION_STOP；Statistics FALLBACK_C；Native-style Fusion Status Dock；Sidekick Handoff DisclosureRow；Native Resize parity；Seven Handoff；Global Plan / Batch / Task / Acceptance；UserTask Continue A / New B；Native Queue FIFO；新可信 Native Send 统一授权 pending occurrences；Stop 后旧 generation 永久撤回；Native Queue restart parity；独立审批与保守 Recovery；Lead 永久禁止 Native Subagent；Sidekick 当前禁止 Native Subagent；Fusion Host-owned Sidekick creation；普通 Native Session / Agent Team 非干扰。

### M8-C 技术成果（不得回退）

Domain-scoped Evidence Index；Session-local lookup；Pending evidence protection；Durable facts 唯一验收权威；Narrow Projection；Audit high-water decision memo；Projection semantic deduplication；Native Subagent restriction per-Agent lifecycle；SQLite 唯一业务权威。

### M8-D  scope boundary

不进入 M8-E / M8-F / M8-G / M9；不关闭 M8-DEBT-03/04；不执行 tag、release、npm publish、真实付费 Provider 请求；不修改上游 `deepseek-harness`；不降低 S-01～10 或 AC/UI 合同。

## Multi-agent execution governance

### Lead / worker ownership

Local Lead（本机 macOS）唯一负责：全局实施计划、安全与数据生命周期架构、共享生产源码修改、macOS 本地验证、远端任务 Handoff、远端缺陷审查与补丁集成、最终候选冻结、Coverage 汇总、最终验收报告。

两个授权 Cloud Worker：

| Worker | 目标环境 | 成本约束 | 状态 |
| --- | --- | --- | --- |
| M8-D-LINUX | Linux Native Cloud | 必须选择 Free / no-cost execution | Wave 1 prompt 已准备，等待维护者转发或合法 Handoff |
| M8-D-WINDOWS | Windows Native Cloud | 必须选择 Free / no-cost execution | Wave 1 prompt 已准备，等待维护者转发或合法 Handoff |

维护者在 2026-12-08 会话中明确说明：如果 Local Lead 找不到对应 Cloud Free 入口，可以把对应任务和 Prompt 交给维护者，由维护者转交给 Devin Cloud。当前 Devin CLI 已登录账号为 Pro，交互式 Cloud model picker 未暴露明确 `Free` 项；因此本轮采用**维护者转发 Prompt**作为 Handoff 启动路径。不得把这种转交本身记录为 Cloud execution 已完成；只有取得实际 session identity、Free mode 记录和平台证据后才可更新 M8DE-03～05。

### Worker 限制

Cloud Worker 只能做平台能力调查、平台专属缺陷复现、真实 Native Host 测试、文件系统与锁安全测试、Native Sandbox 强制验证、平台 Coverage 采集、有限平台适配补丁建议与结构化证据报告。

Cloud Worker 不得独立决定数据保留政策、改变 Schema/Wire/Handoff、修改产品合同、重构 Writer Lock、建立新的 Storage Authority、修改 Coverage Policy、commit/push 到正式分支、发布插件或使用真实付费 Provider。允许的隔离补丁必须连同实际 diff、测试和理由交回 Lead 统一审查。

### Two-wave verification

1. **Wave 1 — Entry Audit**：在 M8-C 已提交基线 `905b5fb9…` 上尽早并行调查平台可运行性、真实 Host 安装/启动、Sandbox 能力、Writer Lock/Storage/路径/权限、平台专属缺陷与测试设施适配。
2. **Wave 2 — Final Candidate Revalidation**：Local Lead 冻结最终候选后，将实际源码身份、必要测试设施及 packed candidate 交给同一 Worker 复验；必须记录 source revision、tree fingerprints、artifact SHA-256、DSH exact version、lockfile identity、实际 OS、test harness identity 与安装 identity。未获维护者授权，不为同步未提交源码擅自 push 临时分支。

## Work packages

### D0 — Security & Platform Audit

- 完成强制阅读与入口身份核实。
- 建立唯一 M8-D active plan 与 M8DE-01～50 acceptance ledger。
- 建立平台能力 inventory：Host OS、Client OS、Execution Environment、Sandbox Backend、Storage Location、Transport、Profile Lifecycle；区分 macOS Native Host、Linux Native Host、Windows Native Host、WSL、SSH Remote、Web Client、多 root Workspace。
- 建立威胁模型：Native User、Lead/Sidekick、模型输入、PTC、Native Tool Execution、Native Approval、Fusion Host、Client Projection、Remote RPC、SQLite、Artifact Storage、本地文件系统、插件 loader、Backup/Cleanup tooling。
- 建立真实 SQLite / Artifact / Lock / Evidence / Communication / Continuation / UserTask / Plan / Batch / Acceptance / Approval / Recovery / Effect Journal / operation receipt / Stop/Queue occurrence / derived cache / log / backup inventory。
- 汇总 Wave 1 平台发现并提交 D-RDR-01/02/03。

### D1 — Storage & Runtime Security

- 完整审计 PID lock、lock acquisition、takeover marker、witness hardlink、writer ownership、durable transaction guard、lock revocation、crash recovery。
- 在三平台真实进程/文件系统验证并发接管、活跃 Writer 保护、失效 Writer fencing、stale/malformed/unreadable/partial lock、permission denied、PID reuse、host crash during takeover、旧 generation 不复活、不同 Profile/DB 隔离。
- 审计 POSIX ownership/mode、symlink/hardlink/atomic create/rename/parent trust；Windows 当前用户、ACL/DACL、NTFS 继承、Reparse Point/Junction/Hardlink、文件占用/共享、大小写与路径规范化。
- 审计所有 Storage/Artifact/Backup/Cleanup 路径入口的穿越、别名、父目录替换、文件身份变化、drive/UNC/case collision、跨卷和不可信文件系统。
- 复验 S-01～10，尤其跨域隔离、角色权限、PTC evidence 不可伪造、Stop/Queue admission、Approval replay、Handoff generation fence、Unknown Effect no replay、Recovery、writer revoked、archive/unload。
- 审计日志与诊断工件脱敏；区分日志脱敏、诊断脱敏、业务事实原始内容、用户授权清理。

### D2 — Data Lifecycle & Retention

- 形成 D-RDR-02 决策包：Policy A Conservative Retention、Policy B Configurable Retention、Policy C Tiered Retention；维护者批准前不得实施生产数据删除规则。
- 建立引用保护判定：未决 Recovery、pending Approval、intended/sent/uncertain Effect、活动 UserTask/Batch、合法 Continuation、正式 Acceptance 依赖事实、未结算 operation receipt、防重放 occurrence identity、用户要求保留历史。
- 承接 M8-C Stop/Queue occurrence retention：`knownLeadUserMessages`、`preStopLeadUserMessages`、`stoppedQueueUserMessages` 及其他 Queue admission/Stop/replay protection 状态；分析哪些可安全释放、哪些有 durable authority、哪些可重建、哪些缺失必须 fail closed。
- 承接跨 Batch matched evidence retention：长期复用同一 Sidekick 时区分当前 Activation 所需证据、历史 Batch durable 证据、迟到匹配、可释放派生索引和 Acceptance/Continuation 义务。
- 根据批准的 D-RDR-02 实现最小用户授权清理：作用域、dry run/preview、受影响对象清单、保护拒绝原因、活动执行拒绝、Writer authority、可信用户授权、事务一致性、可审计结果、幂等、失败保守恢复。
- 验证清理并发、崩溃、重放、权限、磁盘满、备份失败与跨域保护。

### D3 — Migration, Backup & Recovery

- 审计 v1～v12 迁移顺序、事务边界、schema version、migration record、partial migration、foreign key/integrity、forward compatibility 与旧 binary 打开新 schema。
- 设计并验证迁移前备份：一致 SQLite backup、WAL 处理、schema/version 身份绑定、安全权限、完整性校验、backup failure 拒绝危险迁移、恢复适用条件、不覆盖已有用户备份。
- 如需新增字段、索引、迁移版本或恢复记录，提交 D-RDR-03；本轮不预先批准 Schema v13。
- 建立 Restore Safety：防止已撤销 Epoch、已结算 Approval、Unknown Effect、旧 Writer ownership、旧 Queue authorization、旧 Client Projection、缺失 Native Session 被恢复为当前权威。
- 区分迁移失败且尚未恢复业务写入时的受控恢复，与已继续业务执行后恢复更早备份；后者无充分安全依据时保持不支持。
- 验证 disable/uninstall/reinstall/archive/user-authorized purge、活动执行卸载、pending approval/held queue 卸载、resource teardown、capability restriction release、重装/重启 no replay、普通 Session 恢复。

### D4 — Platform Compatibility

- macOS arm64：保持支持，复验 Native Host、real packed plugin、Chromium、Seatbelt、权限、Writer Lock、SQLite、Backup、Migration、数据生命周期、Stop/Approval/Recovery、真实进程崩溃、卸载/重装和 M8-C 性能回归。
- Linux：通过授权 Cloud Free Worker 调查并验证真实 Native Host、Sandbox backend、POSIX 权限、锁、SQLite WAL、备份迁移、进程崩溃、Host restart、审批、Stop/Handoff/Queue、卸载重装和平台 Coverage。
- Windows：通过授权 Cloud Free Worker 证明真实 Windows Native OS，调查路径、drive/UNC/case、ACL/DACL、NTFS、Reparse/Junction/Hardlink、文件占用、atomic creation、PID reuse、Writer Lock、SQLite WAL、备份迁移、强制终止、Recovery、approval、Sandbox enforcement、Host/Chromium、Stop/Handoff/Queue、卸载重装和平台 Coverage。
- WSL / SSH / multi-root：仅调查精确 rc.5 能力；无授权额外环境时如实标记 NOT RUN / NOT VERIFIED / OUT OF SUPPORTED SCOPE。
- 平台分类只能是：SUPPORTED — VERIFIED、SUPPORTED WITH RECORDED LIMITATIONS、CANDIDATE — NOT FULLY VERIFIED、NOT VERIFIED、UNSUPPORTED、OUT OF SCOPE。

### D5 — Integration & Formal Acceptance

- 核实两个 Worker 的 Handoff 来源、Free/no-cost 记录、OS/DSH/candidate identity、原始证据与 diff；统一审查和合并最小修复。
- 保持正式 Coverage 合同：Incremental exact 100%×4、Cumulative exact 100%×4、Historical Regression PASS、0 regressions / 0 unverified / 0 anomalies / 0 unresolved / 0 新增未授权例外。
- 调查跨平台 Coverage 采集与合并；只合并同一生产源码与兼容 instrumentation 的报告，不伪造平台分支。
- 执行 `pnpm verify:all`、`pnpm compat:check`、`pnpm coverage:scope --audit`、正式 Coverage collect/merge/diff、`pnpm coverage:check --json`、`pnpm docs:check`、`git diff --check`。
- 复验 M8-B 安全合同和 M8-C 性能成果，重点覆盖 Evidence Causality、Writer Lock、Seven Handoff、Stop/Queue、UserTask、Approval、Recovery、Global Acceptance、Continuation、Native Subagent restriction、Agent Team、普通 Session、Statistics、Narrow Projection、Archive、Uninstall/reinstall、Crash recovery。
- 冻结统一候选，双 pack，记录 SHA-256/bytes/members，真实 `dsh plugin add`、隔离 DSH_HOME、Scripted Provider、三平台最终验证。
- 停在 READY FOR MAINTAINER REVIEW 或真实阻断状态；不自动 commit/push。

## Initial threat model boundary

威胁模型将覆盖：模型自行扩权、跨域访问、伪造 Session/Epoch/Activation/Approval/Handoff、迟到/重复/乱序/重放、失效 Writer 持续写入、路径穿越、Symlink/Junction/Reparse Point 替换、恶意或损坏 Lock、PID reuse、Storage 权限过宽、SQLite 迁移途中崩溃、数据清理与执行交错、恢复旧数据库导致旧执行资格复活、敏感信息进入日志/诊断工件、远端身份与本地身份混淆、过期 Client Projection。

明确不承诺抵御已经完全控制当前用户账户、管理员权限或 Host 进程的攻击者；此类场景没有独立安全边界。任何平台缺少可靠进程身份或文件系统原子原语时必须保守拒绝，不得静默绕过。

## Initial storage/data inventory frame

D0 将逐类核实并记录 ownership、authoritative source、sensitivity、当前保留期限、引用关系、删除风险、防重放义务、可否安全重建、与 native Session 历史的关系。初始对象包括：SQLite tables、WAL/SHM/journal、Writer Lock/takeover marker/witness、Artifact Store、Tool Evidence、Communication Pool、Continuation、UserTask、Plan/Batch/Task、Acceptance、Approval、Recovery Case、Effect Journal、operation idempotency receipts、Stop/Queue occurrence references、Evidence Index 派生缓存、日志与诊断工件、Backup。

只使用合成 fixture；不得读取无关真实用户数据。

## Maintainer decision gates

| Gate | 问题 | 当前状态 |
| --- | --- | --- |
| D-RDR-01 | 最终正式支持哪些 Host/OS/Execution Environment | DECIDED C：macOS/Linux/Windows 均为支持目标；final same-candidate 三平台技术验证已完成，维护者对剩余边界仍需裁决 |
| D-RDR-02 | 历史数据保留、自动清理、容量配额及敏感数据删除政策 | DECIDED B：默认保守可配置；Phase 1 仅手动预览+用户授权，无自动删除 |
| D-RDR-03 | 是否需要 Schema 迁移、新持久化字段、新恢复合同或降级支持 | DECIDED A/C hybrid：保持 v12；批准迁移前一致备份与静态恢复合同 |

额外必须升级维护者裁决的情况：必须降低既有安全保证、修改上游 DSH、引入新的用户数据删除权限、改变 SQLite 唯一业务权威、建立新的加密/密钥管理架构、扩大 Cloud 成本或使用付费环境、改变已接受产品合同。等待决策时只暂停依赖该决策的工作，继续进行独立审计与非破坏性整改。

## Acceptance and evidence structure

- 固定账本：[M8-D Acceptance Ledger](../../reference/m8-d-acceptance-ledger.md)（M8DE-01～50）。
- M8-D evidence index、threat model、platform capability matrix、storage/data inventory、cleanup contract、migration/backup/restore contract、三平台报告、cross-platform coverage report 与 [final verification report](../../reference/m8-d-final-verification-report.md) 已在实际证据形成后建立；未形成前的计划文本不作为证据。
- Cloud Worker 报告是本计划的输入，不是独立正式架构计划。
- 证据必须可关联实际 run、命令、身份、平台与候选；不得仅凭总结文本宣称 PASS。

## Risks

1. Cloud Free mode 可用性或并发不可控 → 如实记录，不擅自改用付费环境。
2. Windows Native Host 或 Sandbox 能力在 rc.5 不存在 → 用上游源码与运行证据支持范围决策，不修改上游、不开发第二套 Sandbox。
3. 数据保留策略未获批准 → 只能完成只读 inventory、预览和非破坏性缓存治理，不能实施生产删除。
4. 跨平台 Coverage 合并身份不兼容 → 先提交最小工程治理设计，不放宽门禁。
5. Writer Lock 在某平台无可靠原子原语 → 保守拒绝并记录平台限制。
6. 本地 Devin 嵌套 Sandbox 影响 OS-level enforcement 观测 → 使用既有非嵌套外部验证设施或交接包；未执行项目不得标 PASS。

## Validation

- 入口：`pnpm compat:check`、`pnpm docs:check`、`git diff --check`（已执行）；正式阶段另执行 `pnpm verify:all`、Coverage、Historical Regression 与 packed gates。
- 平台验证必须绑定实际 packed candidate、DSH exact `0.2.2-rc.5`、隔离 DSH_HOME、Scripted Provider、真实进程/文件系统；禁止用 mock 放宽安全义务。
- 所有清理必须只清理本轮拥有的测试进程、数据库、workspace、端口和 fixture；不得触碰真实用户数据或无关系统资源。

## Documentation impact

本轮会影响 roadmap、technical design、reference evidence、finding ledger、traceability、AGENTS.md、必要时 ADR 与 user-facing guide。所有文档变更遵循 `.agent/skills/documentation/SKILL.md`；完成前必须运行 `pnpm docs:check`。M8-D active plan 未最终签收前不得归档。

## Progress

- 2026-12-08：维护者授权进入 M8-D；强制阅读开始；入口 HEAD/remote/worktree/CI/DSH/schema/coverage baseline 核实完成；唯一 active plan 建立。
- 2026-12-08：Devin CLI Cloud 交互检查确认账号为 Pro，platform 可选 Ubuntu/macOS/Windows，但 model picker 未暴露明确 `Free` 项；维护者授权由用户代为转交两个 Cloud Free 任务。Linux/Windows Wave 1 prompt 已生成并由维护者转交。Linux session：`https://app.devin.ai/sessions/7387a3dafb24421d94172a63de644864`（Lead SSH probe：Ubuntu kernel `6.8.0-1060-aws` / x86_64）；Windows session：`https://app.devin.ai/sessions/897df11bd13a47c3a5aa71c5a1a34360`（Lead SSH probe：Windows Server 2022 build 20348 / x64 / Node `win32`）。Worker 自身 Free/no-cost、repo identity、执行证据尚未回传，当前不得视为正式平台证据。
- 2026-12-08：Wave 2 local remediation已在未提交工作树实施第一批：Windows process ownership backend、Windows-safe npm/tsc/pnpm invocation、M5 quoting、M6 terminate oracle、pre-migration backup/static restore、artifact cleanup primitive、writer process-instance identity、SQLite storage alias hardening、normalized packed artifact identity。 macOS evidence：sqlite 22/22、artifact 13/13、lock 33/33、process/browser/Host lifecycle 64/64、m6 crash 11/11、`pnpm verify:all` PASS（full suite 1220 passed/1 skipped）。尚未 freeze candidate，尚未 Linux/Windows Wave 2 revalidation。
- 后续进度按实际执行追加；不得预填结果。
- 2026-12-08：维护者已裁决 D-RDR-01=C（三平台均支持）、D-RDR-02=B（默认保守可配置，Phase 1 手动授权清理、无自动删除）、D-RDR-03=A/C hybrid（暂不 v13，批准迁移前一致备份与静态恢复合同）。决策已记录于 consolidated decision package §9；后续实现必须严格受这些边界约束。
- 2026-12-08：Linux/Windows 两份 Wave 1 最终结构化报告均已整合；Windows 推荐 `CANDIDATE — NOT FULLY VERIFIED`，finding F14～F25 已入库；三平台 Wave 1 consolidation 与 D-RDR-01/02/03 决策包已建立于 `docs/reference/m8-d-wave1-consolidated-decision-package.md`。维护者尚未裁决；在裁决前只允许非合同性工程/测试设施修复与审计，不允许生产数据删除、Schema v13 或支持声明。
- 2026-12-08：Lead 已建立 D0 初版威胁模型与存储/数据清单；本地 macOS 复跑 `e2e:m5:lock` 33/33 PASS、`e2e:m4:headless` 118/118 PASS、`tests/unit/sqlite.spec.ts` 14/14 PASS、`tests/unit/m4-artifact-store.spec.ts` 9/9 PASS、fail-closed/recovery 3/3 PASS。Cloud VM 只读观察：Linux session 已在 entry HEAD 产生 m6/m7/sandbox/uninstall 等 evidence；Windows session 已在 entry HEAD 产生 m4 headless、m5 headless、m6 crash evidence。上述仅是进行中的原始痕迹，尚未收到 Worker 结构化最终报告，不作为正式验收。
- 2026-12-08：维护者说明当前本机封锁 SSH；Lead 停止主动 SSH probe，不再把 SSH 可达性当作 Worker 状态依据。等待 Cloud Worker 最终结构化报告后再做证据整合。
- 2026-12-08：M8-D-LINUX Wave 1 最终报告已收到并完成 Lead 初步整合：Linux 推荐 `SUPPORTED WITH RECORDED LIMITATIONS`；`m8-d-linux-wave1-report.md`、`m8-d-evidence-index.md`、`m8-d-finding-ledger.md` 已建立，21 个验收账本行已按 Linux/macOS 部分证据更新。raw evidence bundle/attachment bytes 尚未本地 hash/spot-verify；Windows 报告仍等待。

## M8-D-CG — Cross-platform Coverage Governance

2026-12-11，维护者批准进入 F30 Coverage 工程专项。决策见 [ADR-0040](../../decisions/ADR-0040-federated-formal-coverage.md)。依次完成 CG-0 原始缺口审计、CG-1 治理合同、CG-2 执行层、CG-3 正式合并、CG-4 本地门禁及三平台 Pilot、CG-5 剩余缺口整改、CG-6 统一候选和正式联合采集。CGE-01～44 随专项证据独立关闭。完整采集须等待三平台 Pilot；整个 M8-D 的其余平台安全和数据生命周期义务继续按原账本验收。

补充复核确认 macOS、Linux、Windows 同源码 Pilot 均为 PASS / PILOT_ONLY。继续整改跨平台共同零命中并验证 Linux full Sandbox 环境，正式矩阵在候选冻结后启动。详情见 [M8-D-CG](../../reference/m8-d-coverage-governance.md)。
- 2026-12-12：final candidate `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27` 的 macOS/Linux/Windows 同候选证据已整合。15 条 federated lanes 全部准入，`inspect/build/verify` 均 exit 0，Evidence Set ID `d619cad82e9306c19824257ff70e4e77d235c5c53026a4b1a4b7d85e8e9ba19b`，九项门禁 PASS，Incremental/Cumulative exact 100%×4，Historical PASS。Linux archive `201b58d7…` 与 Windows archive `c43e7ad9…` 已独立 hash/extract/spot-check；Windows 内部 SHA256SUMS 796/796 通过。AppleDouble transport defect 已作为 M8D-F33 记录并纠正，canonical clean handoff `e61de0dd…` reconstruction 精确重建同一 program。M8-D 当日状态是 **TECHNICAL VALIDATION COMPLETE / READY FOR MAINTAINER REVIEW WITH RECORDED OPEN ADJUDICATIONS**，仍未授权 commit/push；maintainer acceptance、final-main CI 与 release 是后续独立门禁。详见 [final verification report](../../reference/m8-d-final-verification-report.md)。post-closeout `pnpm docs:check` 已 exit 0（0 errors / 0 warnings），日志保留在 final evidence directory。
- 2026-12-13：维护者在 pre-commit whitespace hook 阻断后明确裁决：接受 `tests/unit/m8-d-orphan-cleanup.spec.ts` 与 `tests/unit/service-coverage.spec.ts` 各删除一个 EOF 多余空行所造成的 whitespace-only / test-only / non-semantic 差异，并命令 commit/push。measured final evidence 仍严格绑定 `9b9c064…`；commit-tree hygiene fingerprint 为 `c4712d74…`；final-main CI verification 是 push 后的独立门禁。
- 2026-12-13（M8-D-FC）：维护者批准的有限 Final Closeout 完成。FC-01（icacls `/reset`→`/grant` 暴露窗口，真实 Windows 复现）与 FC-02（cleanup dev/ino 身份 + hardened 路径缓存失效）已最小修复：原子 `icacls /restore` SDDL + System32 `whoami.exe`/`icacls.exe` 钉死；orphan 删除前以 (dev,ino) 复核并 always-reharden。FC-03 补齐 M8D-F11 独立真实浏览器 Queue lane（`scripts/e2e/m8-d-fc-queue-fifo.mjs`，Linux run `2026-12-13T11-25-58-860Z`，22/22 PASS）→ F11 RESOLVED。FC-04 真实测量 F26 残余（open 76–161 ms、migrate ~195 ms、restore 68 ms；主因 MSYS `whoami` 遮蔽 → PowerShell fallback）→ F26 RESOLVED。FC-05 裁决建议、FC-07 M8-E 待办与三项 readiness 判定见 [FC 收尾报告](../../reference/m8-d-fc-closeout-report.md)；FC delta 不继承 measured `9b9c064…` PASS，commit 前需维护者裁决处置。本计划不随 FC 归档（归档权在维护者）。
- 2026-12-13：implementation/closeout commit `4ae1ce2ce934526ed259dd2c086d12f1388ff975`（tree `e68a1340a727fec3ccda0ad91327ac3281250eab`）已通过 hooks 提交并推送到 `origin/main`；post-commit target identity 为 revision `4ae1ce2…`、program `c4712d74…`、DSH `0.2.2-rc.5`。final-main CI run `49071709770` 对该 SHA 完成且 conclusion `success`（releases、ubuntu-22.04、ubuntu-latest、macos-latest verify 与 aggregate gate 全部 success）。该 CI 是 pushed commit 的 remote engineering gate，不产生新的三平台 measured coverage evidence；维护者最终签收与 release/publish 仍为独立门禁。

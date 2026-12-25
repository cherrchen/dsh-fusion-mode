# M8-D Security Threat Model（D0 审计快照）

> 状态：**FINAL-CANDIDATE THREE-PLATFORM EVIDENCE INTEGRATED**。§1～§8 保留 entry HEAD `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` 及 Wave 1/2 审计快照；§9 是最终候选 `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27` 的当前控制状态。macOS/Linux/Windows 同候选证据均已整合；本文仍不是维护者最终签收，剩余开放边界必须按 §9.4 单独裁决。

## 1. 范围

对象：`dsh-fusion-preset` Host 插件、私有 SQLite 数据库、Writer Lock、Artifact Store、Native Host/Client 交互、Approval/Stop/Queue/Recovery/Handoff 生命周期，以及 macOS/Linux/Windows 文件系统语义。

不在本 threat model 的防护目标内：

- 已完全控制当前用户账户、Host 进程内存或 OS 管理员的攻击者；
- 上游 DSH、浏览器、模型 Provider 自身被攻破后的端到端保证；
- 对 SQLite 文件做物理安全擦除或加密-at-rest 的现有承诺；
- 对真实付费 Provider、外部网络服务或 Cloud 控制面安全性的验证。

这些非目标不等于无风险；它们必须在用户文档和平台限制中显式呈现。

## 2. Trust boundaries

| Boundary | 一侧 | 另一侧 | 当前关键事实 |
| --- | --- | --- | --- |
| TB-01 User/Client → Native Host | 浏览器 UI、用户输入、native inbox | DSH Native Host | Fusion 只能依赖上游公开事件和 header/provenance，不能把 inbox 中的任意 user-kind 消息自动视为真实用户发送。 |
| TB-02 Native Host → Fusion service | 上游事件、Agent/inbox/approval/steering seams | plugin service | Fusion 通过 durable state 与 runtime fences 防止旧世代复活；运行时内存 Map/Set 不是持久权威。 |
| TB-03 Fusion service → SQLite | domain coordinator | private SQLite database | SQLite 是唯一 Fusion business-state authority；打开失败必须 fail closed，禁止内存降级。 |
| TB-04 Writer process → filesystem | one Host writer process | database directory, lock, WAL/SHM | pid+nonce JSON lock、takeover marker、witness hardlink；跨平台语义尚待验证。 |
| TB-05 Fusion service → artifact filesystem | database artifact references | content-addressed object tree | artifact implementation存在，但当前源码搜索未发现生产 wiring；路径与 symlink/reparse 防护须单独审计。 |
| TB-06 Plugin → upstream model/tools | Lead/Sidekick prompts and tool results | upstream model/provider/tool runtime | tool evidence 可含用户内容、命令、路径、secret-shaped strings；不能默认写入普通日志。 |
| TB-07 Plugin → OS user data | plugin code | `$DSH_HOME` / profile-private storage | 数据库默认在 `$DSH_HOME/fusion-mode/<profile>/state.sqlite`；显式 `databasePath` 可指向任意绝对路径。 |
| TB-08 Devin Cloud test boundary | local Lead | Linux/Windows Cloud Workers | Cloud Worker 只能调查/测试/报告，不是架构权威；真实 Free/no-cost 与 Native OS 证据必须分开记录。 |

## 3. Assets

1. SQLite durable collaboration state：LeadSession、UserTask、Plan/Batch、Handoff、Approval、Recovery、ControlCommand、Steering、Acceptance、ToolEvidence、Continuation、Artifact references。
2. Native Session identity、activation/epoch、operation key、message/occurrence identity。
3. 用户任务文本、Steering 文本、tool arguments/results/error text、approval operation facts、artifact bytes。
4. Writer ownership 与锁完整性。
5. Stop/Queue occurrence 语义：真实用户 occurrence 不得丢失、重放或被伪造。
6. 跨 Batch / 跨 domain matched evidence 的完整性和可追溯性。
7. 用户私有路径、workspace 名称、命令、密钥形态字符串与本地环境事实。
8. 插件 artifact、packed tarball、测试/coverage 证据身份。

## 4. Existing controls observed in entry HEAD

### 4.1 Storage authority and transaction boundary

- `FusionDatabase.open()` 使用 WAL、`synchronous = FULL`、`foreign_keys = ON`、`busy_timeout = 5000`；数据库和 WAL/SHM 尝试 `0600`，目录尝试 `0700`。
- 打不开、损坏、非 Fusion application id、schema too new、迁移失败或锁冲突均抛出 `StorageUnavailableError`；service 在不可用时不建立 coordinator，Fusion business operations disabled。
- `transaction()` 是同步 `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`；native effects 按设计在 DB 事务外执行。
- schema migrations 1–12 逐步向前执行；未知更新 schema 拒绝。

### 4.2 Writer Lock

- lock record 原入口包含 `pid`、随机 `nonce`、`startedAt`、`databasePath`；Wave 2 local implementation新增 `processInstanceId`（Linux boot-id+startTicks、Windows creation ticks、macOS one-second `ps lstart`）；仍通过 private temp file + fsync + hardlink 原子发布。
- stale cleanup 使用 takeover marker，要求清理者独占 marker；witness hardlink 固定待判定 inode，重新验证 pid/nonce/inode 后才 unlink。
- unreadable/malformed/partial lock 不视为 owner exited，不自动删除。
- `process.kill(pid, 0)` 对 EPERM/未知错误保守视为 alive。

### 4.3 Queue / Stop / occurrence fencing

- Stop 时快照 `preStopLeadUserMessages` 与 `stoppedQueueUserMessages`；replayed consumed pre-Stop occurrence 不得重新进入新 generation。
- `pendingUserOccurrences()` 只接受 native request identity 或 Stop 时实际观察到的 pending occurrence。
- durable admission 先提交，之后才 release stopped Lead hold；失败会 revoke runtime。
- 这些关键 occurrence sets 当前是**进程内存**，不是跨 restart durable authority；M8-C 已记录该限制，M8-D 必须做生命周期/遗留风险评估。

### 4.4 Approval/redaction

- approval facts 使用 bounded rendering 与 `redactSecretText` / `redactOperation`：Bearer token、`sk-...`、key/token/secret/password/credential/authorization/env 字段会被替换。
- Host 内部失败诊断和执行权撤回拒绝原因在保存或记入告警前，复用自由文本中的 Bearer 和 `sk-...` 凭据脱敏。拒绝 Sidekick 直接输入后的回收异常仅保留固定事件描述，避免异常正文回带被拒输入。两条路径均有合成 canary 回归。
- redaction 主要保护展示/诊断，不是 durable evidence 的普遍加密或通用日志 pipeline。

## 5. Abuse cases / threat scenarios

| ID | Abuse case | 当前关注点 |
| --- | --- | --- |
| TM-01 | 两个 Host 进程同时打开同一数据库并尝试写入 | 必须拒绝第二 writer；不能用 SQLite busy error 替代 Fusion ownership。 |
| TM-02 | stale lock owner pid 被 OS 复用 | pid 生存性不足以证明同一原始 writer；需要 nonce/inode/启动身份或保守拒绝。 |
| TM-03 | lock/takeover/witness 被替换、硬链接或部分写入 | POSIX 已有协议，但 Windows hardlink/reparse/ACL 原子性未验证。 |
| TM-04 | 数据库/WAL/artifact 所在目录被 symlink、junction、reparse point 或父目录替换 | 当前未形成统一跨平台 path-identity 防护证据。 |
| TM-05 | path traversal / absolute path / drive / UNC / case collision | Artifact Store 拒绝 `\`、`..` 和 absolute path，但 Windows 路径矩阵仍未测试。 |
| TM-06 | 攻击者或故障造成 lock 文件不可读 | 当前 fail closed，要求人工确认无 Host 后删除；该行为正确但可用性/恢复路径需文档化。 |
| TM-07 | Host crash during migration/cleanup/recovery | SQLite 事务可回滚，但外部文件副作用与恢复权威需要逐场景验证。 |
| TM-08 | Stop 后旧用户输入复活或 replay | 现有 in-memory fence 在单进程内有效；跨 restart、异常时序和 Batch carryover 仍需补齐/证明。 |
| TM-09 | Queue occurrence 被 unsafe TTL/LRU/capacity 删除 | 尚未实现保留策略；未来不得用简单容量策略破坏安全语义。 |
| TM-10 | Tool evidence 或 artifact 中含 token/private content | 原始 durable evidence 保留是审计需要，但默认日志/UI/导出必须 redacted/bounded；清理决策须区分 authoritative evidence 与 derived cache。 |
| TM-11 | Cleanup 误删 active/recovery/approval/evidence/continuation 引用对象 | 保护引用矩阵尚未实现；必须 D-RDR-02 后才能生产实现。 |
| TM-12 | Windows ACL 与 POSIX chmod 语义差异 | `chmodSync` 成功不代表 Windows ACL 最小权限；需要 ACL/DACL 实测。 |
| TM-13 | Artifact Store root 或祖先为 attacker-controlled symlink/reparse | 当前只验证 persisted relative path，未看到 root canonicalization/no-follow 证据。 |
| TM-14 | 数据库备份/restore 导致 epoch、approval、effect、writer、queue authority 回滚复活 | 尚无正式 pre-migration backup/restore contract。 |
| TM-15 | Cloud Worker 环境不是 Free/native 或证据被误归属 | 必须记录 session/mode/OS/source/candidate identity；不得用 handoff 完成代替测试证据。 |

## 6. Initial gap register

| Gap | Severity | Initial assessment |
| --- | --- | --- |
| G-TM-01 Windows hardlink/ACL/path semantics unverified | HIGH | 现有锁协议以 POSIX 语义设计；不能假定 Windows 等价。 |
| G-TM-02 PID reuse / process identity | HIGH | 已保守，但缺少跨平台 start-time/identity 强化或正式残余风险裁决。 |
| G-TM-03 Root/ancestor symlink-reparse protection | HIGH | 私有目录权限降低风险，但未证明 path identity。 |
| G-TM-04 Artifact Store production wiring unclear | MEDIUM | `ArtifactStore` 存在且 schema 有 artifact rows，但源码搜索未发现 service/coordinator 实例化；需确认是否 dormant/dead code。 |
| G-TM-05 In-memory Stop/Queue occurrence retention | HIGH | 单进程 fence 有证据；跨进程生命周期和内存增长/删除策略未决。 |
| G-TM-06 No retention/cleanup authority | HIGH | OQ-010/NFR-08 未实现，且不能在 D-RDR-02 前实现删除。 |
| G-TM-07 No pre-migration backup/restore contract | HIGH | 迁移只向前；恢复语义可能影响 epoch/effect/approval。 |
| G-TM-08 Logging redaction incomplete | MEDIUM | 审批展示和两条 Host 失败路径已有 canary；全局 logger/audit/evidence export 尚缺跨入口覆盖。 |
| G-TM-09 Explicit `databasePath` boundary | MEDIUM | config 可指定任意绝对路径；这是部署能力还是风险接受需文档/验证。 |

## 6.1 Linux Wave 1 corroboration / new facts

Linux Worker final report（Lead integration: [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md)）确认以下 threat-model 事实：

- Landlock ABI4 的常规 workspace-write enforcement 是真实 OS-level enforcement，但 launcher 明确为 partial；不能把它记为 full sandbox。
- workspace 内 symlink write-through 被拒绝；但**预先存在**的 hardlink alias 可写入 outside inode，因为这是同 inode 语义而非普通路径逃逸。
- symlinked parent 会被 follow；当前没有 canonical parent trust anchor。
- `/proc` boot id/startTicks/cmdline 可用于更强 Linux process identity，但当前 Writer Lock 未使用。

这些事实强化而不是关闭 G-TM-01～G-TM-03；Windows Junction/Reparse/ACL 仍未验证。

## 6.2 Windows Wave 1 corroboration / new facts

Windows Worker final report（Lead integration: [m8-d-windows-wave1-report.md](./m8-d-windows-wave1-report.md)）确认：

- Windows Native Server 2022 / NTFS 上 writer-lock lane 33/33 PASS，真实 Host force-kill/restart 能完成 stale takeover + WAL recovery。
- 上游 rc.5 Windows ACL runner 的 direct workspace-write/read-only 写边界可用，但上游自己声明 Windows ACL enforcement 是 partial；Fusion integrated workspace-write sandbox/approval 尚未验证。
- NTFS hardlink/inode/nlink、directory symlink、junction、delete-pending、rename-over-open EPERM 均表现不同于 POSIX 简单模型；不得把 POSIX 语义直接移植为 Windows 证明。
- `chmod 0600` 在 Windows 不等于 DACL privacy enforcement；storage privacy 需要独立 ACL contract。
- browser/CDP harness 当前缺 Windows process identity/listener ownership backend，所以视觉/集成 approval sandbox 证据是 BLOCKED，而不是 PASS/FAIL。

这些事实强化 G-TM-01～G-TM-03，并新增最高优先级工程阻断：Windows process ownership backend。

## 7. Security invariants for M8-D implementation

1. SQLite 仍是唯一 business-state authority；任何内存结构不得成为跨 restart 权威。
2. 无法证明安全时必须 refuse/freeze/withdraw，不得猜测成功。
3. 不自动删除 unreadable/partial/foreign ownership record。
4. 清理不得删除 active execution、pending approval、uncertain recovery、formal acceptance、legal evidence、仍被引用 continuation/artifact 或用户明确要求保留的历史。
5. 用户授权是永久删除的必要条件；Model/Lead/Sidekick 不得自行授权。
6. 平台不能提供可靠进程/文件系统原语时，该平台必须保守拒绝并记录 limitation。
7. Windows 不得用 WSL 证据代替；POSIX chmod 不得当作 ACL 证据。
8. 迁移/恢复不得复活旧 epoch、approval、effect、queue 或 writer authority。

## 8. Wave 2 control-implementation snapshot（uncommitted）

1. Writer Lock pid-reuse exposure已降低：mismatched process-instance identity 可被识别为 stale，identity unavailable/legacy record 仍保守视为 live。macOS 一秒级 `lstart` 有同秒复用残余，必须文档化。
2. SQLite durable path identity已加强：final private directory symlink、database/WAL/SHM symlink（含 dangling）和 hardlinked database file 被拒绝。祖先路径 canonical trust 仍未强制，workspace sandbox hardlink boundary 不受影响。
3. Migration/restore abuse surface已有低层控制：pre-migration consistent backup、manifest identity、explicit static restore token、live-writer refusal、current-state quarantine。restore 之后继续业务执行是否安全仍未被证明。
4. Cleanup abuse surface已有低层控制：dry-run/hash-bound preview/explicit token/unchanged-file execution。用户授权 UI、writer-level transactional integration、durable audit 和 authoritative-history retention 尚未实现。

## 9. Final-candidate control update（program `9b9c064…`）

本节是当前候选的控制事实，不 retroactively 改写上面的 entry/Wave 快照。

### 9.1 Gap disposition snapshot

| Gap | Final-candidate status | Current evidence / remaining boundary |
| --- | --- | --- |
| G-TM-01 Windows hardlink/ACL/path semantics | PARTIALLY RESOLVED — DACL control verified; hardlink/ancestor boundaries remain | Final native Windows strict-standard-user suite passed the real PowerShell owner-only/non-inherited DACL artifact verification. SQLite/private artifact storage hardening is therefore not merely theoretical. Workspace pre-existing hardlink aliases and ancestor canonical trust remain recorded boundaries. |
| G-TM-02 PID reuse / process identity | RESOLVED WITH RECORDED MACOS RESIDUAL | Linux boot-id+startTicks、Windows creation ticks、macOS one-second `ps lstart` are part of lock identity. Exact takeover-window SIGKILL fault injection passed 41/41 on macOS, Linux and Windows in the final same-candidate lanes. macOS same-second reuse remains the documented residual. |
| G-TM-03 Root/ancestor symlink-reparse protection | OPEN WITH RECORDED BOUNDARY | Final private directory and database/WAL/SHM symlink/hardlink aliases are refused. Ancestor canonical trust and workspace pre-existing hardlink aliases remain explicit deployment/security boundaries. |
| G-TM-04 Artifact Store production wiring unclear | PARTIALLY RESOLVED / SCOPED | Production composes per-domain artifact roots for manual orphan cleanup. There is still no automatic production artifact publication path and no automatic retention; cleanup scope is orphan artifact bytes only. |
| G-TM-05 In-memory Stop/Queue occurrence retention | RESOLVED FOR PROCESS-LIFETIME FENCE / RESTART BOUNDARY RECORDED | `QueueOccurrenceFence` is bounded at 4096 ordinary identities with no TTL/LRU/capacity eviction; saturation fails closed. Stop snapshots physically queued identities independently. Process exit/teardown releases the fence; restart relies on durable SQLite admission plus DEC-B3-14 native queue-loss parity. |
| G-TM-06 No retention/cleanup authority | RESOLVED FOR PHASE-1 ORPHAN ARTIFACTS / BROADER PURGE NOT SHIPPED | `/fusion cleanup-preview` + exact digest/token confirm implement durable preview, intent, per-candidate revalidation, terminal audit and crash recovery for orphan artifact bytes. Automatic deletion, quota enforcement and authoritative SQLite history purge remain unauthorized/not implemented. |
| G-TM-07 No pre-migration backup/restore contract | CONTROLS IMPLEMENTED AND THREE-PLATFORM VALIDATED | Pre-migration serialize backup, atomic manifest, static restore token, live-writer refusal and quarantine exist; final macOS/Linux/Windows suites pass. Restore is a recovery primitive, not proof that post-restore business continuation is safe. |
| G-TM-08 Logging redaction incomplete | CONTROLS IMPLEMENTED FOR CURRENT OPERATOR SURFACES | Approval rendering, default logger buffer, diagnostic export, `/fusion status`, Host failure/route/storage/final-flush diagnostics redact secret-shaped strings; incomplete approval rendering removes Allow. Authoritative durable evidence intentionally remains raw. |
| G-TM-09 Explicit `databasePath` boundary | OPEN / DEPLOYMENT BOUNDARY | Arbitrary absolute path remains a deployment capability; private storage hardening does not make an attacker-controlled ancestor trusted. |

### 9.2 Cleanup / crash interleaving invariant

The implementation does not pretend that filesystem unlink can participate in SQLite rollback. The safety contract is instead:

1. exact preview facts are durable before authorization;
2. exact trusted user confirmation and execution intent are durable before deletion;
3. deletion occurs in domain queue order but outside SQLite;
4. references/quiescence are re-read before each remaining unlink;
5. partial outcomes and terminal failure/completion are durable facts;
6. crash recovery re-evaluates current state and never widens the digest-bound candidate set.

This design was exercised in the final same-candidate suites on macOS, Linux and Windows by the real coordinator/SQLite/artifact-store matrix, including concurrent reference drift, permission failure, controlled ENOSPC execution-intent failure, truncating preview boundary, cross-domain digest rejection, trusted-command replay/tamper evidence, deletion crash and terminal-audit crash recovery. Orphan purge has no backup step by design; backup-failure evidence belongs to the migration-backup boundary and remains part of the maintainer scope adjudication.

### 9.3 Evidence/redaction invariant

Canonical durable evidence remains raw for causality, audit and idempotence. Secret-shaped strings are redacted only at operator-facing boundaries. If redaction makes an approval view incomplete, the user is not offered Allow. This deliberately favors fail-closed usability loss over hidden approval scope.


### 9.5 Final three-platform evidence snapshot

Final same-candidate evidence is integrated for program `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27`:

- macOS/Linux/Windows formal vitest, packed Stop, packed Sandbox, m2 cross-process and m3 lock lanes all pass.
- Behavior lanes pass on all three platforms: m4 118/118, m5 54/54, crash recovery 11/11, uninstall/archive lifecycle PASS, bench 7/7.
- The 15-input federated Evidence Set `d619cad82e9306c19824257ff70e4e77d235c5c53026a4b1a4b7d85e8e9ba19b` is PASS/ELIGIBLE with all nine gates PASS and exact Incremental/Cumulative 100%×4 coverage.
- Windows evidence came from a native Windows Server 2022 NTFS VM under strict standard user `DEVINBOX\dshfinal` with Medium integrity; Linux evidence came from a native Ubuntu KVM VM with real bubblewrap full enforcement.
- AppleDouble-contaminated first bootstraps are diagnostics only. The canonical handoff transport has been corrected without changing candidate payload bytes.

This closes the technical validation dimension of the threat-model update. It does not by itself constitute maintainer acceptance of the remaining recorded boundaries.

### 9.4 Boundaries not closed by this candidate

- Linux hosts without the validated bubblewrap/native prerequisite cannot claim the final full-enforcement result; Landlock ABI4 remains partial in such environments. The final Linux evidence itself used real bubblewrap and reached `full` enforcement.
- Linux pre-existing hardlink aliases inside a writable workspace can write the same outside inode; symlink write-through is not equivalent to hardlink same-inode semantics.
- Windows graceful process signal semantics differ from POSIX SIGTERM/SIGKILL; tests may record platform skips rather than simulate impossible semantics.
- Windows DACL effectiveness was proven on native Windows for the validated artifact-storage paths; POSIX `chmod` output is still not evidence for other paths or deployments.
- Ancestor canonical trust, arbitrary explicit `databasePath`, remote SMB/UNC filesystems and pre-existing workspace hardlink aliases remain recorded boundaries pending maintainer acceptance or future remediation.

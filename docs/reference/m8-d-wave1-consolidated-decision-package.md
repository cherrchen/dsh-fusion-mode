# M8-D Wave 1 Consolidated Findings & Maintainer Decision Package

> 状态：**WAVE 1 COMPLETE / DECISIONS PENDING**。本文汇总 macOS 本地审计、M8-D-LINUX 与 M8-D-WINDOWS entry audit，形成 D-RDR-01/02/03 维护者决策包。本文不代表维护者已经批准任何选项；在批准前不得实施生产数据删除、Schema v13、Writer Lock 架构重构或平台支持声明。

## 1. Wave 1 evidence provenance

| Lane | Identity | Result |
| --- | --- | --- |
| Entry baseline | HEAD `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e`; DSH exact `0.2.2-rc.5`; Schema/Wire/Handoff v12/v2/v1 | VERIFIED |
| Linux Worker | `devin-7387a3dafb24421d94172a63de644864`; Ubuntu 22.04.5 / kernel `6.8.0-1060-aws` / x86_64 | final report received; recommendation `SUPPORTED WITH RECORDED LIMITATIONS` |
| Windows Worker | `devin-897df11bd13a47c3a5aa71c5a1a34360`; Windows Server 2022 build `20348` / x64 / NTFS | final report received; recommendation `CANDIDATE — NOT FULLY VERIFIED` |
| macOS Lead | macOS 15.8 / Darwin 24.6.0 / arm64; Node v24.18.0; pnpm 11.25.0 | local baseline lanes rerun; no new platform blocker found in these lanes |
| Free/no-cost | both Workers report `free-for-teams`, ACU 0.0, no child session, no paid Provider | acceptable Wave 1 picker evidence; not runtime billing-enforcement proof |

Detailed integration records：

- [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md)
- [m8-d-windows-wave1-report.md](./m8-d-windows-wave1-report.md)
- [m8-d-evidence-index.md](./m8-d-evidence-index.md)
- [m8-d-finding-ledger.md](./m8-d-finding-ledger.md)

Raw evidence bundle/zip attachments are not yet locally hash-verified. This does not invalidate Wave 1 triage, but final evidence closure remains blocked by M8D-F13/F25.

## 2. Cross-platform artifact identity finding

| Source | compressed SHA-256 | bytes / members |
| --- | --- | --- |
| M8-C reference | `844e6bef634d75033d470384b3861e345d9d6decb0889bb04278eb7f520ed901` | 548,338 / 122 |
| Linux Wave 1 | `cbada8481d3024c1f2b9b3685db7c8b1de0776799247131d4b402558bfbd10c3` | 548,338 / 122 |
| Windows Wave 1 | `0ddc7bcaddccebf977bb226054b5183c0d4c0760c1ded037c16470bbb69340c3` | 548,338 / 122 |

Conclusion：compressed tarballs are repeatedly reproducible on the same platform, but compressed SHA differs across platform/reference while bytes/member count match. Because M8-C did not preserve uncompressed tar/member/payload digests, the difference is currently unexplained. Wave 2 candidate identity must include:

1. compressed tarball SHA-256;
2. uncompressed tar SHA-256 and bytes;
3. sorted member manifest digest including path/mode/size/mtime or normalized metadata policy;
4. sorted payload-content manifest digest independent of tar metadata;
5. key member SHA-256 values;
6. exact Node/pnpm/platform/toolchain identities.

Compressed SHA alone must not be treated as portable artifact identity.

## 3. Wave 1 platform matrix

| Platform | Wave 1 recommendation | Positive evidence | Blocking/major limitations |
| --- | --- | --- | --- |
| macOS arm64 Native Host | `SUPPORTED — BASELINE RE-VALIDATED LOCALLY`（not final M8-D candidate verdict） | local M4 headless 118/118; lock 33/33; sqlite 14/14; artifact store 9/9; fail-closed/recovery 3/3; prior M8-A/M8-C real Host/Sandbox evidence remains baseline | M8-D unified candidate not yet built; nested local sandbox limitations must be separately classified; final candidate revalidation absent |
| Linux Native Host | `SUPPORTED WITH RECORDED LIMITATIONS`（worker recommendation, Lead-endorsed as Wave 1 recommendation） | verify:all/full suite PASS; real packed install; M4 headless 118/118; crash 11/11; recovery 43/43; lock 33/33; real Landlock enforcement; coverage collectable | Landlock ABI4 partial, no bwrap; symlink parent trust; hardlink alias boundary; stop/uninstall browser oracle failures; independent browser Queue lane NOT RUN; takeover-window crash NOT RUN |
| Windows Native Host | `CANDIDATE — NOT FULLY VERIFIED`（worker recommendation, Lead-endorsed） | real packed Web Host HTTP 200; force-kill/restart HTTP 200; direct Chromium headless PASS; lock 33/33; targeted control/approval lanes 35/35; uninstall/reinstall PASS; ACL direct runner PASS | full suite 45 failed; browser/CDP ownership backend missing; integrated workspace-write sandbox/approval not verified; NTFS ACL privacy not enforced by chmod; visual approval/stop/recovery NOT RUN; coverage test gate FAIL |
| WSL | `OUT OF SCOPE / NOT VERIFIED` | none | no authorized worker or evidence; must not infer from Linux or Windows |
| SSH remote | `OUT OF SCOPE / NOT VERIFIED` | none | no authorized remote evidence |
| multi-root remote/workspace combinations | `OUT OF SCOPE / NOT VERIFIED` | none | requires separate scope decision |

## 4. Security findings that shape implementation order

### 4.1 Highest-priority platform/test infrastructure blocker

**M8D-F14 — Windows process ownership backend missing.** Browser/Host lifecycle harness cannot prove process identity or listener ownership on Windows. This blocks visual approval/stop/recovery, integrated sandbox validation, cleanup proof, and meaningful Windows CI. It must be fixed before Windows can progress beyond candidate evidence.

Minimum acceptable direction：

- identify processes by PID plus creation/start identity, not PID alone;
- read command line and parentage through Win32/CIM or equivalent;
- identify TCP listener owner through Windows TCP table/API;
- fail closed when identity is unverifiable;
- no silent skip.

### 4.2 Shared filesystem/security gaps

1. Writer Lock uses PID liveness, not process-instance identity. Safe direction is conservative, but PID reuse is an availability false positive and identity cannot prove same original writer.
2. Symlinked/reparse parent paths can redirect storage identity. No canonical parent trust anchor exists.
3. Hardlink aliases are a real boundary on Linux and NTFS: path-confinement does not automatically confine inode aliases that already exist.
4. Windows `chmod` mode bits do not enforce NTFS DACL privacy. Windows storage privacy needs a distinct ACL contract.
5. POSIX signal/exit metadata, delete-pending, rename-over-open, case-insensitive aliases, drive/UNC/extended paths all require platform-specific oracles.

### 4.3 Data lifecycle/storage gaps

1. No pre-migration backup/restore contract.
2. No production retention/cleanup implementation.
3. Raw authoritative evidence can contain sensitive payloads; UI/log redaction exists in selected approval paths but is not a global deletion/redaction policy.
4. Artifact Store implementation exists but no production wiring was found in `packages/host/src`; artifact rows/schema are present.
5. Stop/Queue occurrence fences are process-local memory and cannot be naively TTL/LRU evicted.
6. Cross-Batch evidence retention must distinguish durable authoritative evidence from rebuildable derived indexes.

## 5. D-RDR-01 — Platform support scope decision

### Evidence summary

- macOS is the only historically verified platform and local baseline lanes still pass on entry HEAD.
- Linux has strong real runtime evidence but partial sandbox enforcement and harness adaptation gaps.
- Windows has real storage/lock/Host evidence but is not close to a support claim because browser/process ownership and full gates fail.
- WSL/SSH/multi-root have no evidence and were not part of the two authorized workers.

### Options

| Option | Scope decision | Benefits | Costs/risks |
| --- | --- | --- | --- |
| D-RDR-01-A Conservative | Declare only macOS arm64 Native Host supported for current candidate; Linux and Windows remain experimental/candidate | smallest release scope, honest support boundary | does not use strong Linux evidence as support; platform goal partially deferred |
| D-RDR-01-B Evidence-based scoped support（Lead recommendation） | macOS = supported subject to final candidate revalidation; Linux = supported with recorded limitations if Wave 2 fixes/harness evidence pass; Windows = candidate/not supported; WSL/SSH/multi-root out of scope/not verified | matches actual evidence; keeps Linux value; prevents false Windows claim | requires explicit Linux limitations and final gates; Windows work remains substantial |
| D-RDR-01-C Ambitious three-platform support | Require macOS/Linux/Windows all supported before M8-D completion | maximum platform coverage | high risk/effort; Windows blocker may dominate milestone; could force unsafe simplifications |
| D-RDR-01-D Defer platform decision | Do not decide scope now; complete remediation first | more evidence before decision | leaves implementation without a clear release target and may expand scope uncontrolled |

### Lead recommendation

**D-RDR-01-B**, with the following exact constraints：

- Windows remains `CANDIDATE — NOT FULLY VERIFIED` until full suite, browser/visual, integrated sandbox/approval, ACL privacy and coverage gates pass; it must not become a required CI lane now.
- Linux may only be `SUPPORTED WITH RECORDED LIMITATIONS` if the final documentation names Landlock ABI4/partial enforcement, hardlink alias boundary, and any NOT RUN lanes truthfully.
- macOS support remains conditional on unified final candidate revalidation, not merely historical evidence.
- WSL/SSH/multi-root remain `OUT OF SCOPE / NOT VERIFIED` unless separately authorized.

## 6. D-RDR-02 — Retention / cleanup policy decision

### Non-negotiable invariants independent of option

1. No automatic deletion of active execution, pending approval, uncertain recovery, unresolved effect, formal acceptance, legal/audit evidence, valid continuation, or referenced artifact.
2. Missing/pruned data must be explicitly represented as missing/incomplete; never fake a complete history.
3. Cross-Session/domain sharing remains forbidden.
4. Model/Lead/Sidekick cannot authorize permanent deletion; only trusted user action can.
5. Queue occurrence and matched-evidence retention must be causal/lifecycle based, never simple TTL/LRU/capacity eviction.
6. Cleanup requires dry-run/preview, protected-object refusal reasons, writer authority, transaction consistency, audit record, idempotence and conservative crash behavior.
7. SQLite `DELETE` is not physical secure erasure and must not be marketed as such.
8. Redaction for display/logging is not deletion of authoritative evidence unless the user explicitly authorizes that scope.

### Options

| Option | Policy | Benefits | Costs/risks |
| --- | --- | --- | --- |
| D-RDR-02-A Conservative Retention | Default indefinite retention of all authoritative data; no automatic deletion; only explicitly user-authorized cleanup of a previewed scope may delete anything | safest audit/evidence posture; simplest policy; minimal accidental deletion risk | storage growth remains; may not satisfy quota-sensitive deployments; cleanup implementation still required |
| D-RDR-02-B Conservative-by-default Configurable Retention（Lead recommendation） | Default indefinite/no automatic deletion; deployment/user may configure retention only for explicitly classified derived/expired data; authoritative evidence remains protected unless user explicitly purges a previewed scope | balances safety and lifecycle needs; supports quotas later; default remains safe | requires precise data classification and more implementation/tests; misclassification risk |
| D-RDR-02-C Tiered/Automatic Retention | hot/active, warm/completed, cold/archive tiers with automated aging/quota enforcement | strongest long-term storage control | highest complexity/risk; automatic deletion can break causality/audit; not advisable without mature classification |
| D-RDR-02-D Status quo | No retention policy; everything accumulates | no implementation cost | fails OQ-010/NFR-08 mission and leaves sensitive-data lifecycle unresolved |

### Lead recommendation

**D-RDR-02-B**, but implemented conservatively in phases：

1. Phase 1：classification, protected-reference graph, dry-run/preview, audit, manual user-authorized cleanup only; no automatic deletion.
2. Phase 2：optional retention controls for rebuildable derived caches and expired non-authoritative artifacts only after invariants are proven.
3. No automatic deletion of authoritative business/audit/evidence rows in M8-D unless the maintainer explicitly approves a narrower final contract.

### Queue/occurrence and evidence carryover constraints for the approved policy

- `knownLeadUserMessages`, `preStopLeadUserMessages`, `stoppedQueueUserMessages` are safety fences, not ordinary cache. Their release must be tied to domain/stop-generation lifecycle and durable admission facts.
- durable `tool_evidence`, acceptance, continuation, handoff, audit and recovery rows are authoritative and cannot be treated as disposable indexes.
- `PtcEvidenceIndex` or similar derived indexes may be released only when pending matches are impossible or terminal boundaries make them rebuildable; this was already the M8-C direction and must not be weakened.

## 7. D-RDR-03 — Schema / backup / restore decision

### Current facts

- Schema v12 is the current authority; no v13 is pre-approved.
- Migrations are forward-only and transactional; no downgrade exists.
- `node:sqlite` has `serialize`/`deserialize`, no `backup` property in the observed runtime.
- Production open/migration currently performs no pre-migration backup.
- Writer Lock process identity, file permissions and external backup manifests do not inherently require schema changes.
- Cleanup authorization/audit may fit existing `control_commands`/`audit_events`, but a detailed design may reveal a hard need for new durable fields.

### Options

| Option | Decision | Benefits | Costs/risks |
| --- | --- | --- | --- |
| D-RDR-03-A No Schema v13 / external manifests（Lead recommendation at current evidence） | Keep Schema v12; implement backup metadata, cleanup audit and restore instructions using existing tables plus external manifest files | lowest migration/compatibility risk; preserves baseline | may constrain cleanup metadata design; must prove existing audit/control tables are sufficient |
| D-RDR-03-B Approve additive Schema v13 now | Add purpose-built retention/cleanup/backup/restore durable records | cleaner explicit lifecycle authority | expands scope; requires migration chain/rollback/backup proof before implementation; not yet justified by completed design |
| D-RDR-03-C Defer schema decision | Implement non-schema hardening first; return for approval only if v12 is proven insufficient | avoids premature schema commitment | decision re-entry cost; possible rework if v13 becomes necessary |
| D-RDR-03-D No backup/restore contract | Keep forward-only migrations with no backup | no implementation cost | unacceptable for M8-D mission; migration failure cannot be safely recovered |

### Lead recommendation

**D-RDR-03-A/C hybrid**：

- Do **not** approve Schema v13 now.
- Approve the requirement for a pre-migration consistent backup contract using the single-writer boundary and SQLite-safe snapshot/serialize semantics.
- Require external backup manifests with source/schema/application identity, creation time, artifact hash, integrity check, and permissions.
- Restore is allowed only into a quiescent/no-live-writer state after explicit user confirmation; it must never be treated as a concurrent hot rollback or authority rewind.
- If implementation proves v12 cannot represent mandatory cleanup/backup audit facts, Lead must return with a concrete v13 additive proposal instead of silently migrating.

## 8. Immediate non-schema platform/engineering remediation queue

These items do not require D-RDR approval because they do not alter retention/schema/wire/handoff/product contracts; they are minimal engineering/test-infrastructure corrections:

1. inspect and integrate the Windows `types:packed` candidate diff if it is indeed limited to npm/TypeScript CLI invocation;
2. implement Windows process ownership backend (M8D-F14);
3. repair Windows-safe `pnpm`/`.cmd`/PowerShell invocation in engineering lanes;
4. repair locale/CHROME_PATH/stale oracle/platform-specific assertion issues without skipping coverage;
5. fix test handle leaks/path fixtures/cleanup ownership;
6. add deterministic takeover-window fault injection;
7. add independent Linux/Windows browser Queue lane after browser harness works.

Security/product-contract changes that do require explicit maintainer approval or at least explicit Wave 2 design review：

- Writer Lock process-instance identity format;
- canonical parent trust enforcement or documented trusted-parent contract;
- Windows storage ACL privacy hardening contract;
- retention/cleanup implementation;
- any Schema v13;
- final platform support statement.

## 9. Maintainer decisions — RECORDED 2026-12-08

The maintainer has explicitly decided：

1. **D-RDR-01 = C — 三平台均支持。** Windows cannot remain a permanently scoped-out candidate. macOS, Linux and Windows Native Host must all reach the final support bar before M8-D completion. WSL/SSH/multi-root remain outside the authorized evidence scope unless separately approved. This decision intentionally accepts the larger Windows remediation scope.
2. **D-RDR-02 = B — 默认保守可配置保留。** Default remains indefinite/no automatic deletion. Retention configuration may apply only to explicitly classified derived/expired non-authoritative data. Phase 1 implementation is manual-only: dry-run/preview, protected refusals, trusted user authorization, writer authority, transactional cleanup, audit and idempotence. No automatic deletion is authorized in Phase 1.
3. **D-RDR-03 = A/C hybrid — 暂不升级 Schema v13。** Schema remains v12. The maintainer approves the requirement for a consistent pre-migration backup contract and a quiescent/static restore contract using existing tables plus external manifests. If implementation proves Schema v12 cannot represent mandatory facts, Lead must return with a concrete additive v13 proposal; silent migration is forbidden.

These decisions authorize implementation design and production-code work within the boundaries above. They do **not** authorize automatic deletion, Schema v13, real paid Providers, commit/push/tag/release/publish, or unsupported WSL/SSH/multi-root claims.

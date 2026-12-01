<div align="center">

# Roadmap & Progress Ledger

[中文](./README.md) | English

</div>

This directory is the **single source of truth** for `dsh-fusion-mode`'s cross-version roadmap, milestone status, version numbering rules, and release state.

- Requirements live in the [requirements baseline](../requirements/dsh-fusion-mode.md), functional and security acceptance in the [acceptance criteria](../requirements/dsh-fusion-mode-acceptance.md), the system design in [system architecture and interface design](../architecture/dsh-fusion-mode.md), decisions in [ADR-0001](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md), the end-to-end mapping in the [traceability matrix](../reference/dsh-fusion-mode-traceability.md), and release evidence in the [DSH compatibility matrix](../reference/dsh-compatibility-matrix.md).
- Implementation plans for individual tasks live in [`docs/plans/`](../plans/README.md) (`active/` while in progress → moved to `completed/` once finished); never maintain a cross-version roadmap or progress ledger there.
- User-visible changes for each released version live in [`CHANGELOG.md`](../../CHANGELOG.md) (English counterpart: [`CHANGELOG.en.md`](../../CHANGELOG.en.md)).

## Current Status

- **Current stage**: the documentation baseline, engineering initialization, and **M1–M7** are complete (M7 Implementation is complete; G7 implementation verdict = PASS; the 2026-12-01 maintainer incremental review requested changes, M7-IRF fixed them with fresh full evidence, the final candidate passed the non-nested macOS native sandbox 46/46, and the changes are committed and pushed under maintainer authorization (no tag / release / publish); G7 maintainer acceptance = PENDING; the M7 milestone awaits final maintainer review). M6 delivered user control, independent approvals, Stop/Pause/steering, conservative recovery, the event-driven runtime fallback, the low-memory build, and non-nested macOS sandbox-security evidence; M6-Final narrowed the formal DSH support baseline to exact `0.2.2-rc.5` and passed final acceptance. **G6 = PASS WITH LIMITATIONS, M6 = COMPLETED, Commit Readiness = READY, and M7 Readiness = READY** at M6 closeout. The subsequent remote review conditioned M7 implementation on PF-09–13 and native seam validation (READY WITH CONDITIONS); the M7 Foundation Closeout (FND-R) closed those conditions on 2026-11-30. Remaining limitations have explicit owners: formal approval/recovery UI in M7, Windows/Linux/SSH/WSL sandbox coverage in M8, and real-model/runtime-threshold calibration in M9/OQ-025. M7 Implementation completed external validation on 2026-11-30: G7-12 non-nested `workspace-write` 46/46 and the uninstall lifecycle run 52/52; **G7 = PASS**. Real-provider E4 remains unauthorized and is not a G6 blocker. The repository version remains `v0.0.0` (unreleased).
- **M7 Foundation (2026-11-30, FND-RF)**: PF-09–13 and the review-found PF-14–18 are fixed; the production composition defaults to `approvalBridge: hold`; the exact-rc.5 native client seams, projection wire v2, same-Native-Session routing (schema v8), and production client modules are in place. **FND-RF closed the review blockers**: the formal `pnpm pack` tarball is installed into an isolated `DSH_HOME` outside the repository, and the real Web Host + Chromium E3 results are allow 43/43, simple 22/22, lead-approval 24/24, deny 41/41, stop 43/43, dual 45/45 (including a real disconnect/reconnect), and recovery 20/20; non-nested macOS sandbox 46/46; `verify:all` exit 0 (47 files, 298 passed / 1 skipped). **FND-RF = COMPLETED; M7 Foundation = PASS WITH LIMITATIONS; M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW.** The maintainer then authorized the second M7 round (Implementation Preflight + M7-B–G).
- **M7 Implementation (2026-11-30, M7-B–G)**: the formal dual-role workbench/history/lifecycle, independent Send and overall Stop, informed approvals and durable Recovery, seven-kind Handoff cards, the read-only Global Plan, the two-layer model menu with deployment defaults and Session overrides/reset (schema v10), overall and per-role statistics, connection and read-only liveness gating, prototype cleanup, and the production packed assembly were delivered. The three Implementation Preflight items (PRE-01 historical Sidekick input isolation, PRE-02 approval operation facts bounded to the Native Turn, PRE-03 Resource ownership from real domain facts) closed with E1/E2 evidence. The formal tarball (SHA-256 `102ac206…`, 364,594 B, 104 members) was installed into an isolated `DSH_HOME` outside the repository; real Web Host + Chromium E3 is **380/380** (allow 62, simple 23, lifecycle 58, deny 53, stop 54, dual 57, lead-approval 25, nonfusion-approval 28, recovery 20), and the M6 pause/steer/stop-active regressions are 43/38/40. **M7-B–F = COMPLETED; M7-G = COMPLETED (external validation, 2026-11-30); G7 = PASS (G7-01–12)**. M7 Implementation = COMPLETED, M7 Milestone = READY FOR FINAL MAINTAINER REVIEW, External Validation Required = NO (completed). External validation: G7-12 non-nested macOS `workspace-write` 46/46, deny/Stop/stale approval 40/40/41, uninstall lifecycle run 52/52; the rebuilt tarball is still SHA-256 `102ac206…` (364,594 B / 104 members). Evidence: [M7 verification report](../reference/m7-verification-report.md) and [evidence index](../reference/m7-evidence-index.md).
- **Technical baseline**: minimum supported release and development pin are both DSH `0.2.2-rc.5` (Node `>=24.9.0`, Cordis `4.1.0`). The native interfaces verified in M1 (agent-preset registration, PTC executor/SDK, approval-policy restoration, subagent interrupt, PTC dispatch events, client module, `node:sqlite`) are recorded in the [DSH compatibility matrix](../reference/dsh-compatibility-matrix.md) and the [M1 verification report](../reference/m1-verification-report.md); unverified items remain design targets.
- **First release number**: to be decided during M1 project confirmation; no `v0.x` number is assumed before then.

## Progress Ledger

| Stage | Goal | Status | Release | Exit evidence |
| --- | --- | --- | --- | --- |
| Documentation baseline | Requirements, architecture, acceptance, decision, and traceability documents migrated into the nine-part documentation system | Completed (2026-11-28) | Unreleased (`v0.0.0`) | [Migration record](../plans/completed/2026-11-28-docs-migration.md) |
| Engineering initialization | Four-package pnpm workspace, single published bundle, DSH `0.2.2` baseline (rc.5 dev pin / rc.1 floor), and lifecycle smoke | Completed (2026-11-28) | Unreleased (`v0.0.0`) | [Initialization plan](../plans/completed/2026-11-28-monorepo-and-dsh-baseline.md) |
| M1 | Native interface contracts, independent Fusion mode, PTC integration, and the M1-A–D risk spikes | Completed (2026-11-28; G1 passed with limitations) | Unreleased (`v0.0.0`) | [M1 verification report](../reference/m1-verification-report.md); [evidence index](../reference/m1-evidence-index.md); [plan](../plans/completed/2026-11-28-m1-native-integration.md) |
| M2 | Domain state and transactional persistence | Completed (2026-11-28; G2 passed with limitations) | Unreleased (`v0.0.0`) | [M2 verification report](../reference/m2-verification-report.md); [evidence index](../reference/m2-evidence-index.md); [plan](../plans/completed/2026-11-28-m2-domain-state-and-persistence.md) |
| M3 | Native dual-agent main path and control-handoff protocol | Completed (2026-11-28; G3 = PASS WITH LIMITATIONS) | Unreleased (`v0.0.0`) | G3 |
| M4 | Communication pool, tool evidence, and continuation assembly | Completed (2026-11-29; G4 = PASS WITH LIMITATIONS) | Unreleased (`v0.0.0`) | [M4 verification report](../reference/m4-verification-report.md); [evidence index](../reference/m4-evidence-index.md); [plan](../plans/completed/2026-11-29-m4-communication-evidence-continuation.md) |
| M5 | Global Plan, batches, and overall acceptance | Completed (2026-11-29; G5 = PASS WITH LIMITATIONS) | Unreleased (`v0.0.0`) | [M5 verification report](../reference/m5-verification-report.md); [evidence index](../reference/m5-evidence-index.md); [plan](../plans/completed/2026-11-29-m5-global-plan-batch-acceptance.md) |
| M6 | User control, independent approval, and runtime fallback | Completed (2026-11-29; G6 = PASS WITH LIMITATIONS) | Unreleased (`v0.0.0`) | [M6 verification report](../reference/m6-verification-report.md); [evidence index](../reference/m6-evidence-index.md); [plan](../plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md) |
| M7 | Client integration, role views, and release packaging | M7-B–G complete; M7-IRF incremental fix complete (2026-12-01); external OS-sandbox and uninstall validation done; final candidate passed non-nested macOS sandbox 46/46; committed and pushed under maintainer authorization (no tag / release / publish) (M7 Implementation = COMPLETED; G7 implementation verdict = PASS; G7 maintainer acceptance = PENDING) | Unreleased (`v0.0.0`) | G7 (G7-01–12); [M7 verification report](../reference/m7-verification-report.md) |
| M8 | Integration regression and security release acceptance | Not started | Unreleased (`v0.0.0`) | G8; full [AC / S](../requirements/dsh-fusion-mode-acceptance.md) check |
| M9 | Real-model benchmark and threshold calibration (separate authorization) | Not started (awaiting authorization) | Unreleased (`v0.0.0`) | G9 |

## Version, Milestone, and Release Discipline

- **Version rules**: milestone and release state are updated only here; `v0.0.0` means nothing has been released. The first usable version number is decided at M1 project confirmation; afterwards releases are tag-triggered (`pnpm release <kind> --tag`).
- **Sequencing**: milestones advance serially by dependency by default; M1 and M2 are complete, and M2's durable state core (scoped transactions, trusted identity, handoff/effect journal, idempotency and recovery) is the direct prerequisite of M3; M9 requires separate budget and provider authorization and may run in parallel with M7/M8, but no performance benefit or full release readiness may be claimed before the real-model smoke test passes.
- **Release synchronization**: before tagging, change the release state in this table from "Unreleased" to "Released in `vX.Y.Z`", update `CHANGELOG.md` / `CHANGELOG.en.md`, and re-check the AC and S gates in the [acceptance criteria](../requirements/dsh-fusion-mode-acceptance.md).
- **Plan boundary**: per-task construction and verification evidence belongs to `docs/plans/`; this table records milestone-level state only.

---

## Implementation Milestones and Dependencies (M1–M9)

```mermaid
flowchart TD
  R[Architecture review and project confirmation] --> M1[M1 Native interface contracts, skeleton, and risk spikes]
  M1 --> M2[M2 Domain state and transactional persistence]
  M2 --> M3[M3 Native dual-agent main path and control protocol]
  M3 --> M4[M4 Communication pool, tool evidence, and continuation assembly]
  M4 --> M5[M5 Global Plan, batches, and overall acceptance]
  M5 --> M6[M6 User control, independent approval, and runtime fallback]
  M6 --> M7[M7 Client role views and release packaging]
  M7 --> M8[M8 Integration regression and security release acceptance]
  M8 --> G[Release decision and formal authorization]
  M6 --> M9[M9 Real-model benchmark and threshold calibration - separate authorization]
  M9 --> G
```

> **Sequencing strategy**: the main line advances serially by dependency so the interface contracts stay clear and stable. **M1 is complete**: its base engineering tasks (independent Fusion mode registration + native PTC integration) and the M1-A–D interface contracts now form the baseline for later milestones. **M9 (real-model benchmark)** may start after M6 satisfies the applicable safety gates and separate budget authorization is granted, in parallel with M7/M8. Do not block independent engineering modules that send no billed requests while waiting for a real-model budget; but no performance benefit and no full release readiness may be claimed before the real-model smoke test and authorization are complete.

### M1 — Native interface contracts, independent Fusion mode, PTC integration, and risk spikes (completed)
- **Entry conditions**: architecture review completed; the DSH `0.2.2-rc.5` development baseline (floor `0.2.2-rc.1`) and repository location confirmed.
- **Core tasks**: lock Node/pnpm, peer dependencies, and licenses; set up the `contracts`/`host`/`client`/`bundle` workspaces and the test runner; complete the **base engineering tasks** below plus four minimal experiments (each must include source references, real assertions, and reproducible results). Base tasks do not consume the M1-A–D numbering.

| Base engineering task | Goal | Exit evidence |
| :--- | :--- | :--- |
| **Fusion mode registration** | Register a `Fusion` mode peer to Standard/PTC through the native agent-preset mechanism (own roles, preset, system prompt, tool visibility, and model route) | Selectable in the real Web host; Standard/PTC/Minimal unchanged; the headless profile degrades without breaking |
| **PTC base integration** | Reuse the native PTC executor/runtime/SDK so `collab_*` appears only as program-only SDK bindings | Only `run_code` is directly callable; native and plugin tools work in one program; inner-call events pair; mode isolation holds |

| Spike | Goal | Exit evidence |
| :--- | :--- | :--- |
| **M1-A** | **Independent Sidekick approval channel**: a delegated Sidekick issues a native tool request that requires approval; a real user allows/denies it without waking the Lead | Real permission-chain `pending`, decision settlement, and the original tool result; `allow-once` succeeds and `deny` has no side effect; if native auto-deny has no extension point, list the upstream blocker and a minimal ADR explicitly; never disable the Sandbox |
| **M1-B** | **Overall collaboration Stop wiring**: a real Web Stop control or native interrupt hook routes to the active Sidekick | Native operation cancellation, no completion marker, no substitute wake-up or false fallback; clarify Stop versus pending-approval cancellation priority |
| **M1-C** | **First-activation pre-binding and System Prompt assembly**: deterministic identity binding and context injection before a new Sidekick's first request | Each domain injects its own distinct identifier (canary) without crossing domains; `Continue` + delta appears in the real `source.sections`, while `Fresh` carries no old material; the target starts only after the source turn ends safely |
| **M1-D** | **Client integration and SQLite packaging**: a minimal `dsh.client` dual-sided module, Projection/Remote, and the `node:sqlite` driver | Role-state refresh issues no model request; the private DB opens, migrates, and survives restart; the packed artifact installs in a clean profile |

- **Exit gate (G1, judged 2026-11-28: passed with explicit limitations)**: target interface capabilities and limitations are explicit; the build and smoke tests pass; native permissions are not downgraded. `0.2.2-rc.1` keeps at least the composition/lifecycle smoke green, while the full native behavior matrix is measured on `0.2.2-rc.5`. Upstream findings are recorded honestly (`setApprovalPolicy` restores approval; an out-of-tree client cannot add Remote endpoints; the host sandbox nesting limit). M1-A–D results and evidence are in the [M1 verification report](../reference/m1-verification-report.md) and the [evidence index](../reference/m1-evidence-index.md).

### M2 — Domain state and transactional persistence
- **Entry conditions**: `contracts` and the storage-driver approach passed G1.
- **Core tasks**: implement Lead Session scoping, trusted actor resolution, `RoleBinding`, `GlobalPlan`/`PlanTask`/`Batch` schemas, the single-domain serial command queue, SQLite migrations, short transactions, `audit_events`/`effects` idempotency, and conservative recovery states.
- **Exit gate (G2)**: domain unit tests (E1) and database fault-injection tests pass; the same business ID in different domains never crosses; `owner`/`epoch`/Stop and handoff state commit atomically; the DB fails closed on error; at least one real cross-process restart positive case and one `uncertain` negative case pass; never replay blindly.

### M3 — Native dual-agent main path and control-handoff protocol
- **Entry conditions**: G2 passed and the M1-C pre-binding path is available.
- **Core tasks**: implement independent model routing and reasoning-effort configuration, persistent Lead across turns, per-Batch Sidekick creation, rework/escalation recovery, and logical identity termination after acceptance or abandonment; register the `collab_*` tools, admission guards, the handoff state machine, and activation at safe turn boundaries.
- **Exit gate (G3)**: shortest headless path first, then the real Web; verify independent request metadata, history isolation for unselected material, Lead dormancy, `concludeTurn` issuing no extra source request, failures not switching `owner`, and repeated handoffs not creating duplicate agents.

### M4 — Communication pool, tool evidence, and continuation assembly
- **Entry conditions**: G3 passed.
- **Core tasks**: implement the session-scoped `collab_communicate` tool with Search/Query, automatic pairing with native `session/event` records plus integrity and budget management, joint Completion and Continuation commits, fallback to `Fresh` on version invalidation, Lead repair delta supplements, and System Prompt assembly; rerun the dual-role native Compaction retention tests.
- **Exit gate (G4)**: semantic duplication is allowed while transactions deduplicate; ordinary tools plus `communicate` in the same response do not wake the Lead; queries across Lead Sessions (including the same workspace) are strictly rejected; `Continue` works, missing/expired refs fall back to `Fresh`, pending refs are rejected, unauthorized refs are rejected; rework produces a new Continuation and the Lead delta is really injected.

### M5 — Global Plan, batches, and overall acceptance (completed)
- **Entry conditions**: G3 and G4 passed.
- **Core tasks**: implement Lead creation/revision of the Global Plan, Batch delegation snapshots, Sidekick task progress and local adjustment, lightweight batch acceptance (direct repair or rework hand-back), overall acceptance, and the final delivery note; simple tasks must not be forced into a complex plan, and there must never be a user editing entry point.
- **Exit gate (G5, judged 2026-11-29: PASS WITH LIMITATIONS)**: on a real Git test repository, complete the loop "two batches with multiple Tasks + deliberately injected errors → acceptance rejected → test both original-Sidekick rework and Lead self-repair verification → overall integration acceptance"; progress updates do not wake the Lead; the Lead produces the final delivery note.
- **Implementation result (2026-11-29; G5 = PASS WITH LIMITATIONS)**: the plugin-owned Global Plan and formal batch workflow landed: criteria are versioned and every plan/batch revision writes an immutable snapshot; a batch is defined from an immutable delegation snapshot and renders a deterministic batch brief on first delegation; the Sidekick maintains task progress through `collab_task_progress` without waking the Lead; formal batch acceptance checks each criterion result against real raw tool evidence, persists an honest failure while keeping the batch repairable, and the Lead may self-repair with a recorded repair supplement or rework the original Sidekick in the same batch and re-verify; global acceptance is independent of batch passes and the Lead produces the final delivery note; a simple task without a plan uses the bounded lightweight path; schema v5 adds the monotonic plan/batch revision history, batch–task relations, and acceptance/repair binding, and the two engineering fixes PF-05 (conservative single-writer takeover) and PF-06 (repair-supplement base binding and full-payload idempotency) landed. Evidence: E2 `tests/native/m5-chain.spec.ts` covers the two-batch multi-task loop on a real Git worktree; E3 `pnpm e2e:m5:headless` 54/54 and `pnpm e2e:m5` 65/65 (zero model requests and zero new Sessions after refresh); E2P `pnpm e2e:m5:lock` 28/28 and the `pnpm e2e:m2` 19/19 regression pass; see the [M5 verification report](../reference/m5-verification-report.md) and the [evidence index](../reference/m5-evidence-index.md).
- **Implementation result (2026-11-29; G6 = PASS WITH LIMITATIONS)**: M6 user control, independent approvals, Stop/Pause/steering, recovery cases, and runtime fallback are complete; M6-R removed the low-memory declaration-build blocker; M6-S produced non-nested macOS `workspace-write` evidence (44/44) and Pause/Resume evidence (41/41); M6-Final narrowed the compatibility baseline to rc.5, proved approval-policy protection cannot override a newer user restriction, proved non-Fusion native approvals are not taken over, and proved stale approvals are explicitly non-settleable after restart. The final `verify:all` gate passed (37 test files, 252 passed / 1 skipped), with fresh allow/deny/restart evidence of 36/36, 38/38, and 39/39. See the [M6 verification report](../reference/m6-verification-report.md) and [evidence index](../reference/m6-evidence-index.md).

### M6 — User control, independent approval, and runtime fallback
- **Entry conditions**: G3/G4/G5 passed and the M1-A/B paths are available (if a path is blocked, independent modules may continue, but overall completion must not be claimed).
- **Core tasks**: implement the overall user Stop, pause, mid-flight correction (in-batch revision or abandonment and replacement), `epoch` invalidation and approval cancellation, Sidekick independent-approval Remote settlement, conservative-recovery confirmation, and event-driven runtime fallback (abnormal-exit handling, conservative equivalent-failure reminders, ping-pong protection, and objective `forced` handoffs).
- **Exit gate (G6, judged 2026-11-29: PASS WITH LIMITATIONS)**: core Web Stop, independent approval, mid-flight correction, and safety negative cases pass; stale approvals are explicitly non-settleable after restart, non-Fusion approvals remain native, and macOS native sandbox-enforcement evidence is valid. Limitations: M7 formal UI, M8 other-platform sandbox coverage, and M9 real-model calibration.

### M7 — Client integration, role views, and release packaging
- **Entry conditions**: retain the historical G6 result (PASS WITH LIMITATIONS). FND-RF closed PF-09–18, native seams, the formal packed vertical prototype, and the non-nested sandbox re-run: **FND-RF = COMPLETED, M7 Foundation = PASS WITH LIMITATIONS, M7 Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW**. The maintainer authorized the second M7 round (Implementation Preflight + M7-B–G).
- **Core tasks**: follow the [M7 UI/UX specification](../requirements/m7-client-ui-design.md) and [ADR-0034](../decisions/ADR-0034-m7-native-first-client-ui.md). M7-B–G delivered the formal visuals/history/lifecycle, run controls and approvals/Recovery, Handoff/Plan, model configuration/statistics, and the production assembly, with packed E3 evidence. The non-nested macOS `workspace-write` OS-enforcement run (46/46) and the uninstall-while-active lifecycle run (52/52) were completed by external validation on 2026-11-30; **G7 = PASS**, and commit/push/tag/release remain subject to maintainer review.
- **Exit gate (G7)**: in a real browser, role activity/awaiting-approval/stopped states match Host events exactly; refresh and reconnect issue no model requests; no hard-coded absolute source paths; an uninstalled plugin leaves no background process.
  Detailed criteria: [G7-01–12](../requirements/dsh-fusion-mode-acceptance.md) (executed; G7 = PASS).

- **M7-IRF (2026-12-01, incremental review fix)**: the maintainer's source-level review accepted the M7 design/architecture but returned REQUEST CHANGES on the implementation and corrected UI-26: plugin-global configuration must enter the native settings system through `plugins.bundle.config` and must not live in the Composer model menu. IRF-01–08 are complete: deployment defaults are now the plugin's native configuration (schemastery volatile fields on the `dsh-fusion-mode-service` row) with a `plugins.bundle.config` page; a Session's configuration freezes into `route_overrides` when the Lead Session is created and Reset copies the current defaults; the Recovery panel freezes the observed version and disables confirmation when stale or disconnected; the statistics store recomputes on real projection changes and covers every non-live Sidekick (Host-folded), so a reload keeps the totals and coverage stays honest; the connection gate is a plugin-level `FusionReadiness` (connection generation plus an authoritative `refreshProjections` proof); the workbench tracks the Native Session binding identity for subscriptions/preferences and disposes completely; and the Host registers native archive admission (plain archive refused, stop-and-archive withdraws through the durable Pause, Fusion control refused while archived, bounded republish after unarchive), with rc.5 confirmed to have no Session delete and the web profile's live `dsh plugin remove` confirmed to be an HMR recompose. Browser E3 also exposed and fixed four real product defects (empty model selects on the settings page, wrong effort parsing in the model menu, notice DOM hooks dropped by the native Tag primitive, stale archived projection after unarchive). **Dependency change**: one new runtime library dependency `@deepseek-ai/schemastery ~3.19.0` and eight type/host-seam peers; Schema v10, wire v2, exact `0.2.2-rc.5`, the single published package and the `approvalBridge: hold` production default are unchanged. Fresh evidence: `verify:all` exit 0; packed E3 571/571 (12 browser scenarios) + recovery 36/36; lifecycle special run 149/149 + 1 NOT APPLICABLE; M6 control regressions 280/280; M6 control regressions 38/40/40/43/38/40/41; the lifecycle special run is described in the verification report §14.5. **G7 reservations**: Session delete = NOT APPLICABLE (rc.5 has no such operation); the non-nested macOS OS-sandbox enforcement was re-run on the final candidate, 46/46 (`sandbox-exec` precheck exit 0; evidence `evidence/m6-s/sandbox-e2e/`). M7-IRF = COMPLETED; committed and pushed under the maintainer's 2026-12-01 authorization; awaiting the maintainer's final G7 re-judgement; no tag / release / publish.

### M8 — Integration regression and security release acceptance
- **Entry conditions**: G1–G7 required capabilities pass with no undisclosed blocker.
- **Core tasks**: run the full regression (unit / storage / native / host / browser / security) with the production build in a clean environment; verify AC-01–18 and security gates S-01–08 item by item; finish database migration and uninstall strategy, redacted diagnostic logs, license and dependency inventory, and publish the actually tested platform/provider support matrix.
- **Exit gate (G8)**: functional, security, reliability, and packaging gates all pass; submit a release-readiness report (clearly stating limitations before real-model verification).

### M9 — Real-model benchmark and threshold calibration (separate authorization)
- **Entry conditions**: a working native Stop and independent-approval safety boundary, an isolated test environment, and explicit user authorization for provider, model, budget, and data boundaries.
- **Core tasks**: implement real cost metering and hard budget limits; freeze the test list and run the standard set (T1 simple task, T2 two batches with multiple Tasks, T3 rework and Lead delta, T4 user correction), comparing single-model Lead (BASE-L), single-model Sidekick (BASE-S), and the dual-agent design (EXP); calibrate runtime fallback fingerprints and thresholds from real trajectories (OQ-025).
- **Exit gate (G9)**: submit a real-model evaluation report covering task pass rate, real cost, per-role and per-purpose token/cache read-write, end-to-end latency, repeated exploration, and miss rate; without authorization remain blocked and send no unauthorized billed requests.

---

## Architecture Decision (ADR) Plan and Project Confirmation

### ADR Plan

| ADR | Decision topic | Freeze gate |
| :--- | :--- | :--- |
| **ADR-001** (implementation ADR-0002) | Native dual-agent mechanism, pinned DSH release, and public-interface adaptation boundary | M1 |
| **ADR-002** (implementation ADR-0003) | Per-Lead-Session isolated transactional state service (SQLite driver and derived projections) | M1 / M2 |
| **ADR-003** (implementation ADR-0004) | Serial handoff protocol, effect journal, and first-activation pre-binding | M1-C / M3 |
| **ADR-004** (implementation ADR-0005) | Communication Pool permanent isolation, evidence references, budget, and retention | M2 / M4 |
| **ADR-005** (implementation ADR-0006) | Joint Continuation commit and deterministic System Prompt assembly | M3 / M4 |
| **ADR-006** (implementation ADR-0007) | Native user Stop, mid-flight correction, and conservative failure recovery | M1-B / M6 |
| **ADR-007** (implementation ADR-0008) | Independent Sidekick approval path (and whether a minimal upstream interface change is needed) | M1-A / M6 (upstream change requires approval) |
| **ADR-008** (implementation ADR-0009) | Client dual-role views, Slot/Projection/Remote architecture, and layout | M1-D / M7 |
| **ADR-009** (implementation ADR-0010) | Runtime deterministic fallback strategy and the real-model benchmark method | M6 / M9 |
| **ADR-010** (implementation ADR-0011) | Plugin packaging and release shape, platform support matrix, and data migration/uninstall | M7 / M8 |

### Open Project Confirmations

The following must be decided by the project owner and decision makers at the corresponding stage; do not assume or invent answers:
- Actual repository availability (`package.json` points at `github.com/cherrchen/dsh-fusion-mode`), stage owners, and stage-start authorization (the npm name availability in OQ-020 was verified and closed on 2026-11-28; governance items remain under DEP-005).
- M7 UI product layout and read-only Plan are agreed (OQ-011/027 closed at product level); native seams for OQ-028/029 remain open pending M7-A/G7.
- History retention period, quota, and cleanup strategy (OQ-010), and the continuation-reference scope for non-immediate predecessors (OQ-007).
- Provider authorization, budget, and quantitative thresholds for the real-model benchmark (OQ-014).

> **ADR numbering note**: this repository uses four-digit ADR filenames (`ADR-NNNN-*.md`). `ADR-0001` is already the [project decision baseline](../decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md); the ten implementation-phase ADRs above will be filed as implementation ADR-0002–0011 when frozen, while keeping their original planned labels ADR-001–010. The execution workflow for development and verification is in the [implementation workflow](../development/implementation-workflow.md).

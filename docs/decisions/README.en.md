<div align="center">

# Architecture Decision Records

[中文](./README.md) | English

</div>

## What Belongs Here

Architecture Decision Records (ADRs), capturing important architecture and engineering decisions:

- Context;
- Decision;
- Alternatives;
- Consequences.

## What Does Not Belong Here

- Discussions or proposals that have not become decisions;
- Day-to-day development plans (goes to `../plans/`).

## Current State

- [ADR-0001-dsh-fusion-mode-decision-baseline.md](./ADR-0001-dsh-fusion-mode-decision-baseline.md) — project decision baseline: fixes DEC-001–048 as a traceable decision record, separating accepted, candidate, and superseded options (Accepted; project approval pending).
- [ADR-0002-fusion-mode-as-native-agent-preset.md](./ADR-0002-fusion-mode-as-native-agent-preset.md) — the independent Fusion Mode is registered programmatically as native agent presets, including mode isolation and the headless degradation (frozen in M1).
- [ADR-0003-native-ptc-and-handoff-termination.md](./ADR-0003-native-ptc-and-handoff-termination.md) — reuse native PTC for the collaboration tools and freeze the two-phase handoff termination plus monotonic guard (frozen in M1).
- [ADR-0004-sidekick-independent-approval.md](./ADR-0004-sidekick-independent-approval.md) — Sidekick approval restores the native `ask` policy and uses the native UI; no auto-approval and no forwarding to the Lead (frozen in M1; productization in M6).
- [ADR-0005-ptc-evidence-and-sqlite.md](./ADR-0005-ptc-evidence-and-sqlite.md) — PTC raw evidence pairs the durable dispatch events, and the plugin-private SQLite store runs on `node:sqlite` (frozen in M1; full index in M4).
- [ADR-0006-client-extension-surface.md](./ADR-0006-client-extension-surface.md) — M1 ships only the client-module skeleton; the existing "no new Remote endpoints from an out-of-tree client" limit and the M7 prerequisites are recorded (frozen in M1).
- [ADR-0007-durable-session-scoped-state.md](./ADR-0007-durable-session-scoped-state.md) — a durable, Lead-Session-scoped transactional state service: SQLite is the sole business-state authority, production fails closed, and process-local handles never become business state (frozen in M2).
- [ADR-0008-storage-migration-and-lifecycle.md](./ADR-0008-storage-migration-and-lifecycle.md) — monotonic schema migrations, retained-but-unattributed M1 evidence, the private path/permissions/single-writer lock, and the close lifecycle (frozen in M2).
- [ADR-0009-handoff-effect-journal-and-recovery.md](./ADR-0009-handoff-effect-journal-and-recovery.md) — two-phase durable handoffs, write-ahead effect journal, operation-key idempotency, and conservative recovery/uncertainty (frozen in M2).
- [ADR-0010-native-session-multi-activation-lifecycle.md](./ADR-0010-native-session-multi-activation-lifecycle.md) — one native Session may hold several successive Activations in the same batch; schema v3 enforces at most one effective activation at a time (M3).
- [ADR-0011-formal-handoff-kinds-and-native-resume.md](./ADR-0011-formal-handoff-kinds-and-native-resume.md) — five model-autonomous handoff kinds share one two-phase state machine; same-batch escalation/rework resumes the original Sidekick Session through the native Agent resume seam; completion retains, terminal states end (M3).
- [ADR-0012-unified-native-effect-dispatch.md](./ADR-0012-unified-native-effect-dispatch.md) — unified effect dispatch: cancellable preparation, finalize+invoke in one synchronous block, cancellation handles registered first, receipts re-validated against the generation (M3).
- [ADR-0013-schema-v3-and-single-writer-lock.md](./ADR-0013-schema-v3-and-single-writer-lock.md) — monotonic schema v3 migration and the single-writer lock fix: atomic publication, refusal to take over unverifiable ownership, single-cleaner stale takeover, identity-checked release (M3).
- [ADR-0014-communication-pool-search-and-permanent-scope.md](./ADR-0014-communication-pool-search-and-permanent-scope.md) — communication-pool search/query with permanent domain isolation: `<scopeTag>~<rawId>` scope-bound references, authorization before any read, keyset cursors, UTF-8 byte budgets, and idempotent writes over allowed semantic duplication (frozen in M4).
- [ADR-0015-native-tool-evidence-identity-and-completeness.md](./ADR-0015-native-tool-evidence-identity-and-completeness.md) — occurrence identity and completeness of native tool evidence: schema v4 `tool_evidence` as the only authority, four-tuple occurrence identity, separate call/result event sequences, separate business status and content completeness, and control tools excluded from the index (frozen in M4).
- [ADR-0016-reference-authorization-budget-and-artifacts.md](./ADR-0016-reference-authorization-budget-and-artifacts.md) — reference authorization, one unified budget, and large-object artifact storage: scope comparison before reads, a single UTF-8 byte budget source, atomic publication/hash verification/orphan collection for content-addressed artifacts, and content addresses that never grant access (frozen in M4).
- [ADR-0017-continuation-joint-submission-and-resolution.md](./ADR-0017-continuation-joint-submission-and-resolution.md) — joint Continuation submission, version lifecycle, and Fresh/Continue resolution: publication only after the native safety boundary, a reference-only Lead report, an explicit resolution matrix plus the activation-context snapshot closing TOCTOU, and no silent degradation on storage failure (frozen in M4).
- [ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md](./ADR-0018-lead-repair-supplement-and-activation-context-snapshot.md) — the Lead repair supplement and activation context snapshot: an acceptance extension, idempotency by real operation identity, binding to a base Continuation version, deterministic assembly (Continuation first, newest repair last), and pre-start hash verification (frozen in M4).
- [ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md](./ADR-0019-m3-effect-uncertainty-resume-stop-and-lock-fixes.md) — the four M3 follow-up fixes: genuine uncertainty persistence with in-process fail-closed behavior, the final synchronous Stop check on resume, late-handle cleanup with diagnostics, and the rename-quarantine takeover-lock protocol (frozen in M4).
- [ADR-0020-global-plan-criteria-and-revision.md](./ADR-0020-global-plan-criteria-and-revision.md) — plugin-owned Global Plan and versioned Criteria: one plan per (Lead Session, UserTask) with a monotonic planRevision, Lead-only revision with optimistic concurrency, immutable plan_revisions snapshots with real-operation idempotency, and plan-scoped task identity/dependency validation plus content revisions (M5).
- [ADR-0021-batch-definition-and-delegation-snapshot.md](./ADR-0021-batch-definition-and-delegation-snapshot.md) — batch definition and immutable delegation snapshots: a batch is a slice of one plan revision and the default control-handoff unit; Lead-only collab_batch_define freezes the snapshot without starting any Agent, definition and delegation are separate, revision is limited to planned batches, and a bounded lightweight path remains for user tasks without a plan (M5).
- [ADR-0022-task-progress-and-local-planning-authority.md](./ADR-0022-task-progress-and-local-planning-authority.md) — task-progress state machine and local planning authority: collab_task_progress serves both roles passively and only moves pending/running/implemented/blocked, accepted comes solely from the acceptance transaction, idempotency uses the real operation plus the full payload hash, and progress never wakes, transfers control or bumps planRevision (M5).
- [ADR-0023-criteria-evidence-and-formal-acceptance.md](./ADR-0023-criteria-evidence-and-formal-acceptance.md) — criteria evidence eligibility and formal batch acceptance: the Lead answers every snapshot criterion, the runtime validates result coverage, same-domain work evidence and completeness, a fail is persisted while the Sidekick stays resumable, and a pass commits in one transaction bound to the plan and batch revisions (M5).
- [ADR-0024-lead-self-fix-rework-and-global-acceptance.md](./ADR-0024-lead-self-fix-rework-and-global-acceptance.md) — Lead self-fix, same-batch rework and global acceptance: an honest fail may be followed by a Lead fix or a rework on the original Sidekick Session, neither auto-accepts, collab_global_accept is independent of batch passes, collab_task_complete is converged, and the Lead delivers the final statement (M5).
- [ADR-0025-single-writer-takeover-and-repair-binding.md](./ADR-0025-single-writer-takeover-and-repair-binding.md) — conservative single-writer takeover and repair-supplement binding: under PF-05 an existing takeover marker is never auto-taken over and a stale lock is re-verified (pid and nonce) before removal; under PF-06 a repair supplement binds its batch, user task and current published continuation version and is idempotent over the complete payload; supersedes ADR-0019 Decisions 9–11 (M5).
- [ADR-0026-user-control-seam-and-approval-holding.md](./ADR-0026-user-control-seam-and-approval-holding.md) — user control reuses the native command registry (`ctx.commands` + `remote.commands.execute`); the Host holds Sidekick approvals on the `approval/request` waterfall and settles them with trusted decisions; no new Remote endpoint (M6).
- [ADR-0027-control-convergence-and-steering.md](./ADR-0027-control-convergence-and-steering.md) — Stop/Pause/Steering share one generation-withdrawal transaction; Stop is a permanent latch and Pause is reversible; native convergence is reported honestly as a separate dimension (M6).
- [ADR-0028-sidekick-approval-records-and-trusted-decisions.md](./ADR-0028-sidekick-approval-records-and-trusted-decisions.md) — approval association identity, two-phase trusted decisions (CAS, idempotency, wrong-domain rejection), native settlement, and no replay after a restart (M6).
- [ADR-0029-criterion-reverification-and-event-scoping.md](./ADR-0029-criterion-reverification-and-event-scoping.md) — criterion-level re-verification boundaries and call-occurrence freshness (PF-07); Fusion evidence and detection streams consume only trusted-scope events (PF-08).
- [ADR-0030-conservative-recovery-cases-and-confirmation.md](./ADR-0030-conservative-recovery-cases-and-confirmation.md) — startup recovery turns uncertain domains into cases confirmed through trusted control; old effects are never replayed, the Stop latch is never cleared, and unknown is never rewritten as confirmed (M6).
- [ADR-0031-runtime-fallback-and-recovery-wiring.md](./ADR-0031-runtime-fallback-and-recovery-wiring.md) — event-driven runtime fallback: fault classification, conservative equivalent-failure nudges injected into the next normal request, objective forced handoffs, ping-pong protection, and user control first (M6; threshold calibration left to M9).
- [ADR-0032-low-memory-modular-declarations.md](./ADR-0032-low-memory-modular-declarations.md) — low-memory build: JS bundling plus modular tsc declaration assembly replaces DTS bundling, with serial low-memory scheduling, the declaration-closure and packed-type consumer gates, and no declaration bundler or raised heap (M6-R).
- [ADR-0033-dsh-rc5-minimum-compatibility-baseline.md](./ADR-0033-dsh-rc5-minimum-compatibility-baseline.md) — the formal minimum compatibility baseline is raised to the exact version `0.2.2-rc.5`; rc.1–rc.4 leave formal support while historical evidence is retained, and the strict allowlist and upgrade lane keep failing closed (M6 closeout).
- [ADR-0034-m7-native-first-client-ui.md](./ADR-0034-m7-native-first-client-ui.md) — M7 native-first dual-role UI and trusted interaction boundary (product decision accepted; technical seams verified by FND-R).
- [ADR-0035-m7-foundation-client-architecture.md](./ADR-0035-m7-foundation-client-architecture.md) — M7 Foundation client projection, commands, right-column Sidekick pane, approval display, and same-Session routing.
- [ADR-0036-fusion-composer-selective-native-fork.md](./ADR-0036-fusion-composer-selective-native-fork.md) — M8-B1 adopts a selective native Composer fork, taking over only the Fusion Lead through the `conversation.composer` chain slot while ordinary Sessions keep the real native Composer; the configuration-authority direction is frozen and full feasibility awaits the M8-B1 preflight (target architecture approved by the maintainer on 2026-12-03).
- [ADR-0037-native-lead-authority-and-sidekick-slot-composition.md](./ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) — the final M8-B1 target architecture: native Lead authority + Fusion Sidekick authority with the original native Model Selector; the native Composer/Selector stay intact; the accepted GD-B scope; Lead route-command, SQLite/projection and Batch/Recovery contract adjustments; partially supersedes ADR-0036's Composer-fork implementation route (maintainer decision, 2026-12-04).
- The M7 client UI/UX product design is frozen by [ADR-0034](./ADR-0034-m7-native-first-client-ui.md) and the [UI/UX design specification](../requirements/m7-client-ui-design.md); the client role view and approval/recovery UI decisions are no longer pending. FND-R verified the technical seams with real-browser E3, non-nested sandbox, and same-Session routing evidence, and [ADR-0035](./ADR-0035-m7-foundation-client-architecture.md) freezes the architecture. M7 received maintainer acceptance on 2026-12-03 (G7 = PASS); ADR-0036 adjusts the M8-B1 Composer takeover, and the former “native model-selector options appending” route is no longer the main line. Plan and numbering mapping live in the [roadmap](../roadmap/README.md).

Do not create empty ADR files in advance; add one only when a real decision is made.

## Naming Convention

```text
ADR-0001-short-title.md
ADR-0002-short-title.md
```

Numbers increment; titles use lowercase kebab-case.
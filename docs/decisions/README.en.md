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
- The remaining implementation-phase architecture decisions (runtime fallback, client role views, packaging and release) are not frozen yet; the plan and numbering mapping are in the [roadmap](../roadmap/README.md).

Do not create empty ADR files in advance; add one only when a real decision is made.

## Naming Convention

```text
ADR-0001-short-title.md
ADR-0002-short-title.md
```

Numbers increment; titles use lowercase kebab-case.
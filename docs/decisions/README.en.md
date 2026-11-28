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
- The remaining implementation-phase architecture decisions (communication pool, continuation assembly, runtime fallback, packaging and release) are not frozen yet; the plan and numbering mapping are in the [roadmap](../roadmap/README.md).

Do not create empty ADR files in advance; add one only when a real decision is made.

## Naming Convention

```text
ADR-0001-short-title.md
ADR-0002-short-title.md
```

Numbers increment; titles use lowercase kebab-case.
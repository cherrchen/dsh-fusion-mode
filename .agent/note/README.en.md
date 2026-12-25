<div align="center">

# Agent Notes

[中文](./README.md) | English

</div>

This directory is where Coding Agents progressively deposit durable project knowledge.

## What Belongs Here

- Repository observations;
- Recurring implementation patterns;
- Compatibility notes;
- Upstream integration notes;
- Migration context;
- Important facts that Agents tend to rediscover repeatedly;
- Long-lived code archaeology results.

The core test:

> Only knowledge that future Agents are likely to need again, and that is costly to rediscover, belongs here.

## Current State

- [doc-system-boundaries.md](./doc-system-boundaries.md) — documentation system boundaries & Single Source of Truth: the distinct ownership and update lifecycle of Roadmap, Plan, ADR, and CHANGELOG.
- [dsh-compat-contract.md](./dsh-compat-contract.md) — the DSH compatibility contract: the allowlist's single source of truth, how the `dshFusionPresetCompat` gate affects tests, the `packages/host/src/compat/` adapter-layer rules, the upgrade lane, and the quiet pitfalls.
- [m2-durable-state-contracts.md](./m2-durable-state-contracts.md) — the invariants of the M2 durable state core: scope, transaction boundaries, the write-ahead effect journal, idempotency keys, Stop/recovery semantics, and the common verification entries.
- [m3-native-dual-agent-contracts.md](./m3-native-dual-agent-contracts.en.md) — non-negotiable facts of the M3 native dual-agent main chain: multi-Activation lifecycle, five handoff kinds, native resume, effect dispatch, route snapshots, schema v3 and real-Host evidence.
- [m4-communication-evidence-continuation.md](./m4-communication-evidence-continuation.en.md) — non-negotiable facts of the M4 communication pool, tool evidence and continuation assembly: the schema v4 authority switch, occurrence identity, scope references, the two evidence axes, continuation boundaries, repair supplements and activation snapshots.
- [m5-global-plan-batch-acceptance.md](./m5-global-plan-batch-acceptance.en.md) — non-negotiable facts of the M5 Global Plan, batch delegation snapshots, task progress, formal acceptance, Lead self-fix/same-batch rework, global acceptance, and the PF-05/PF-06 fixes: version separation, snapshot immutability, evidence qualification, idempotency, and the manual lock-cleanup boundary.
- [m6-user-control-approval-fallback.md](./m6-user-control-approval-fallback.en.md) — non-negotiable facts of M6 user control, independent approvals and the runtime fallback: the native command seam, generation withdrawal and honest convergence, approval records and two-phase decisions, recovery cases, PF-07/PF-08 event scoping, the low-memory build and the rc.5 compatibility baseline.

## What Does Not Belong Here

- Chat log backups;
- Scratchpads;
- Chain of Thought;
- Temporary TODOs;
- Per-task journals.

## Bilingual Requirement

Every formal document in this directory must be maintained bilingually:

```text
<name>.md       canonical Chinese version
<name>.en.md    English companion
```

For example, a future document might be:

```text
upstream-integration.md
upstream-integration.en.md
```

When updating either version, check whether the other needs to be synchronized; in case of conflict, the Chinese version prevails.

Do not create empty `.en.md` files automatically; create both files only when a document is established as formal knowledge.

## Naming Convention

Use lowercase kebab-case, for example:

```text
<topic>.md
```
- [m8-b2-native-ui-runtime-seams.en.md](./m8-b2-native-ui-runtime-seams.en.md) — durable rc.5 native-UI runtime seam facts from M8-B2: ApprovalCard Enter/Escape provenance, ordered-PTC approval serialization, projection publication boundaries, Todo/Stats semantics, and nested-sandbox limits.

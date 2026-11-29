<div align="center">

# Reference

[中文](./README.md) | English

</div>

## What Belongs Here

Stable reference material, such as:

- Configuration reference;
- API reference;
- Schemas;
- Protocols;
- File formats.

## What Does Not Belong Here

- Proposals or target designs;
- Brainstorming and scratch discussions;
- Development plans;
- Unsettled ideas.

Only established, relatively stable factual reference content belongs here.

## Current State

- [dsh-compatibility-matrix.md](./dsh-compatibility-matrix.md) — the current DSH `0.2.2-rc.5` support contract, retired rc.1–rc.4 history, actual verification results, and unverified scope.
- [dsh-fusion-mode-traceability.md](./dsh-fusion-mode-traceability.md) — end-to-end traceability across requirements (REQ), decisions (DEC), open questions (OQ), milestones (M1–M9), and acceptance (AC / S); the item bodies live in the requirements baseline, the decision baseline, and the acceptance criteria.
- [m1-verification-report.md](./m1-verification-report.md) — the verification report for M1 native integration and the independent Fusion mode: M1-A–D verdicts, gate results, evidence, and known limitations; the [evidence index](./m1-evidence-index.md) catalogues its reproduction commands and raw assertions.
- [m2-state-schema.md](./m2-state-schema.md) — the M2 domain state, SQLite v2 schema, identity/authorization contract, execution and handoff state machines, transaction boundaries, and recovery matrix.
- [m3-state-schema.md](./m3-state-schema.md) — M3 collaboration state and SQLite v3 schema: multi-Activation constraints, deterministic current Activation, effect states, lock format, and migration rules.
- [m3-verification-report.md](./m3-verification-report.md) — M3 native dual-agent main chain: pre-fixes, G3-01–13 matrix, real Web Host/UI-less Host/cross-process evidence, source-integrity audit, and commit readiness.
- [m3-evidence-index.md](./m3-evidence-index.md) — reproducible commands, run ids, assertion summaries, and limitations.
- [m2-verification-report.md](./m2-verification-report.md) — the verification report for M2 domain state and transactional persistence: the G2-01–11 acceptance matrix, migrations and fault injection, cross-process positive/negative recovery, gates, and known limitations; the [evidence index](./m2-evidence-index.md) catalogues its reproduction commands and raw assertions.
- [m4-state-schema.md](./m4-state-schema.md) — M4 collaboration state and SQLite v4 schema: the `tool_evidence` authority, the scope-bound reference contract, Continuation version relationships, activation context snapshots, and artifact storage.
- [m4-verification-report.md](./m4-verification-report.md) — the verification report for the M4 communication pool, tool evidence, and continuation assembly: the PF-01–04 fixes, the G4-01–14 acceptance matrix, E2/E3/E2P evidence, and known limitations; the [evidence index](./m4-evidence-index.md) catalogues its reproduction commands and raw assertions.
- [m4-evidence-index.md](./m4-evidence-index.md) — M4 reproducible commands, run ids, assertion summaries, and limitations.
- [m5-state-schema.md](./m5-state-schema.md) — M5 collaboration state and SQLite v5 schema: Global Plan revision snapshots and task progress, batch definitions with immutable delegation snapshots, criteria and formal acceptance results, repair-supplement base binding, and migration rules.
- [m5-verification-report.md](./m5-verification-report.md) — the verification report for the M5 Global Plan, batch workflow, and overall acceptance: the PF-05/PF-06 fixes, the G5 acceptance matrix, E2/E3/E2P evidence, and known limitations; the [evidence index](./m5-evidence-index.md) catalogues its reproduction commands and raw assertions.
- [m5-evidence-index.md](./m5-evidence-index.md) — M5 reproducible commands, run ids, assertion summaries, and limitations.
- [m6-state-schema.md](./m6-state-schema.md) — M6 collaboration state and SQLite v6 schema: control commands, approvals, steering, recovery cases, runtime interventions, and convergence contracts.
- [m6-verification-report.md](./m6-verification-report.md) — the final verification report for M6 user control, independent approvals, and runtime fallback: FC-01–06, the G6-01–15 acceptance matrix, M6/M6-R/M6-S/M6-Final evidence, and limitations; the [evidence index](./m6-evidence-index.md) catalogues reproduction commands and raw assertions.
- [m6-evidence-index.md](./m6-evidence-index.md) — reproducible commands, run ids, assertion summaries, and evidence boundaries for M6/M6-R/M6-S/M6-Final.

## Naming Convention

Use lowercase kebab-case, for example:

```text
<topic>.md
```

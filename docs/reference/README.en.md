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

- [dsh-compatibility-matrix.md](./dsh-compatibility-matrix.md) — actual verification results, environment baseline, and unverified scope for DSH `0.2.2-rc.1` / `0.2.2-rc.5`.
- [dsh-fusion-mode-traceability.md](./dsh-fusion-mode-traceability.md) — end-to-end traceability across requirements (REQ), decisions (DEC), open questions (OQ), milestones (M1–M9), and acceptance (AC / S); the item bodies live in the requirements baseline, the decision baseline, and the acceptance criteria.
- [m1-verification-report.md](./m1-verification-report.md) — the verification report for M1 native integration and the independent Fusion mode: M1-A–D verdicts, gate results, evidence, and known limitations; the [evidence index](./m1-evidence-index.md) catalogues its reproduction commands and raw assertions.
- [m2-state-schema.md](./m2-state-schema.md) — the M2 domain state, SQLite v2 schema, identity/authorization contract, execution and handoff state machines, transaction boundaries, and recovery matrix.
- [m2-verification-report.md](./m2-verification-report.md) — the verification report for M2 domain state and transactional persistence: the G2-01–11 acceptance matrix, migrations and fault injection, cross-process positive/negative recovery, gates, and known limitations; the [evidence index](./m2-evidence-index.md) catalogues its reproduction commands and raw assertions.

## Naming Convention

Use lowercase kebab-case, for example:

```text
<topic>.md
```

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

## M8-A Documentation Navigation

### Consolidated entry

- [m8-a-final-report.md](./m8-a-final-report.md) — the **single consolidated M8-A entry**: goals and boundaries, initial audit delivery, Foundation Closure remediation, final identities and seven fingerprints, engineering gates, coverage candidate/Accepted Baseline/changed-code/bootstrap exception, the four SP-01 dimensions, H07 and M8A-V10-F1, V-10 visual status, M8-B–G prerequisites, the maintainer decision list and the §12 final acceptance record, plus the document inventory and responsibility map. It is not a new Requirements, ADR, or Roadmap authority.

### Verification reports (by stage)

- [m8-foundation-verification-report.md](./m8-foundation-verification-report.md) — the **initial audit** (A-01–A-09, `4c6e9ea`) verification and gate record; items unfinished at that stage were later covered by Closure and remain historical.
- [m8-a-foundation-closure-report.md](./m8-a-foundation-closure-report.md) — the **Foundation Closure** (FC-01–09 + FC-Final) implementation, remediation and evidence record: run identity, object-level anti-regression, baseline lifecycle, merge/layered collection, scope audit, changed-code coverage, the SP-01 PoC, H07, evidence governance, and FCE-01–18.
- [m8-a-final-independent-validation-report.md](./m8-a-final-independent-validation-report.md) — the authoritative **final independent validation** summary: candidate `21d0272…`, formal run `caa03602…`, V-01–V-12, four PASS gates, formal candidate, historical object changes, V-10 limitations, and remaining obligations.

### Evidence and status

- [m8-evidence-index.md](./m8-evidence-index.md) — the **unified evidence navigation and identity reconciliation**: M8-A raw evidence paths, ten identity dimensions, the 78/79 and 601/637 reconciliations, the 43/51/8 screenshot reconciliation, and the formal run/candidate identities. Other reports do not keep a competing ledger.
- [m8-a-final-independent-validation-evidence-index.md](./m8-a-final-independent-validation-evidence-index.md) — the final-validation **evidence annex**: run digests, report SHA-256 values, candidate/historical baseline identities, command exit codes, screenshot inventory, and cleanup; subordinate to the unified evidence navigation.
- [m8-a-foundation-closure-finding-ledger.md](./m8-a-foundation-closure-finding-ledger.md) — the **authoritative finding status**: independent verification, root cause, remediation, positive/negative oracles, residual risk, and closure status for M8A-R01–R11, R01-F1, and M8A-V10-F1.
- [m8-coverage-bootstrap-exception.md](./m8-coverage-bootstrap-exception.md) — the one-time Coverage Bootstrap Exception: formal-run changed-code counts, the per-file/per-object gap snapshot, rejection-path oracles, and revocation conditions; it is not a changed-code gate PASS.

### Thematic authorities (kept independent)

- [m8-native-ui-capability-matrix.md](./m8-native-ui-capability-matrix.md) — native UI capability matrix: 116 SlotMap keys, 13 factories, rc.5 seams, the four-dimension verdict, and M8-B reuse priorities.
- [m8-native-ui-visual-baseline.md](./m8-native-ui-visual-baseline.md) — native visual baseline and the D-01–D-11 difference matrix; A-03 capture plus FC-Final additions and limits.
- [m8-performance-baseline.md](./m8-performance-baseline.md) — Evidence Index (M8-DEBT-01) and Projection (M8-DEBT-02) performance baselines and M8-C candidates; both debts remain open.
- [m8-coverage-baseline.md](./m8-coverage-baseline.md) — coverage numbers authority: initial measurement, formal run, formal candidate baseline, Accepted Baseline (MD-01), changed-code coverage, and historical migration.
- [m8-coverage-scope-and-methodology.md](./m8-coverage-scope-and-methodology.md) — coverage method and scope authority; §14 is the final contract and §15 is Formal Run Eligibility.
- [m8-test-quality-audit.md](./m8-test-quality-audit.md) — test-quality audit (initial snapshot) and M8-E remediation obligations.
- [m8-platform-release-audit.md](./m8-platform-release-audit.md) — platform, data-lifecycle, release-engineering, and supply-chain audit (input to M8-D/M8-F).
- [m8-sp01-native-model-selector-poc.md](./m8-sp01-native-model-selector-poc.md) — the SP-01 isolated PoC and four-dimension verdict, including the rc.5 menu structure, SP-01-A/B/C/D, the minimal upstream extension contract, and §13 MD-02 successor decision (Composer Selective Native Fork).
- [m8-h07-investigation.md](./m8-h07-investigation.md) — the H07 non-deterministic failure investigation: failure path, 225 repetitions, unestablished root cause, and residual risk.
- [m8-external-validation-prompt.md](./m8-external-validation-prompt.md) — the executed fixed-candidate revalidation contract (`CANDIDATE_SHA` + seven fingerprints + command contract).

### Plans and requirements

- [Initial audit plan](../plans/completed/2026-12-03-m8-a-foundation-capability-audit.md) — completed and archived.
- [Foundation Closure plan](../plans/completed/2026-12-03-m8-a-foundation-closure.md) — executed, finally validated and maintainer-accepted; archived.
- [ADR-0036 — Fusion Composer selective native fork](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) — M8-B1 target architecture and the B1-PRE questions; feasibility unverified.
- [M8 technical design](../architecture/m8-technical-design.md) — M8-B–G, G8-01–09, and the maintainer decision list.
- [M8 Native UI Conformance requirements](../requirements/m8-native-ui-conformance.md) / [M8 test coverage and quality requirements](../requirements/m8-test-coverage-quality.md) — acceptance requirements for M8-B and M8-E.

## Naming Convention

Use lowercase kebab-case, for example:

```text
<topic>.md
```

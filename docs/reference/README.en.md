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

- [dsh-compatibility-matrix.md](./dsh-compatibility-matrix.md) — the current DSH `0.3.0-rc.4` support contract, retired `0.2.2`-line history and unverified `0.3.0` RC history, actual verification results, and unverified scope.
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
- [m8-performance-baseline.md](./m8-performance-baseline.md) — M8-A historical performance baseline (historical identity preserved); current M8-C re-measurement and closure candidates are in [m8-c-performance-report.md](./m8-c-performance-report.md) and [m8-c-final-report.md](./m8-c-final-report.md).
- [m8-c-final-report.md](./m8-c-final-report.md) — M8-C Runtime & Resource Optimization final report (M8-DEBT-01/02 = CLOSED; M8-C = MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS).
- [m8-c-acceptance-ledger.md](./m8-c-acceptance-ledger.md) — M8-C acceptance ledger (M8CE-01–38).
- [m8-d-acceptance-ledger.md](./m8-d-acceptance-ledger.md) — M8-D fixed acceptance ledger (M8DE-01–50; execution state updated row by row, and incomplete platform evidence must not be marked PASS).
- [m8-d-security-threat-model.md](./m8-d-security-threat-model.md) — M8-D D0 security threat-model audit snapshot: trust boundaries, assets, existing controls, abuse cases, and initial gaps.
- [m8-d-storage-data-inventory.md](./m8-d-storage-data-inventory.md) — M8-D D0 storage/data inventory: storage locations, authority classes, sensitive data, Stop/Queue occurrence state, Schema v12 fields, and deletion-risk matrix.
- [m8-d-evidence-index.md](./m8-d-evidence-index.md) — M8-D unified evidence index: entry identity, Cloud Worker provenance, final-candidate three-platform evidence, federated input lanes, and remaining evidence limitations.
- [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md) — historical Lead integration record of the M8-D-LINUX Wave 1 final report; final acceptance is governed by the final-candidate three-platform evidence.
- [m8-d-finding-ledger.md](./m8-d-finding-ledger.md) — M8-D ledger of defects, platform limitations, test-infrastructure gaps, and evidence gaps (M8D-F01–F34, including final closures and maintainer-pending adjudications).
- [m8-d-windows-wave1-report.md](./m8-d-windows-wave1-report.md) — historical Lead integration record of the M8-D-WINDOWS Wave 1 final report; final acceptance is governed by the final-candidate three-platform evidence.
- [m8-d-wave1-consolidated-decision-package.md](./m8-d-wave1-consolidated-decision-package.md) — Wave 1 three-platform consolidation and D-RDR-01/02/03 maintainer decision package; all three maintainer decisions are recorded.
- [m8-d-wave2-implementation-log.md](./m8-d-wave2-implementation-log.md) — first Wave 2 implementation/engineering repair log after the D-RDR decisions; not a final candidate.
- [m8-d-coverage-governance.md](./m8-d-coverage-governance.md) — M8-D-CG coverage governance and the final three-platform federated Evidence Set verdict.
- [m8-d-final-verification-report.md](./m8-d-final-verification-report.md) — human-readable M8-D final-candidate closeout report: completed technical validation, evidence identities, the AppleDouble incident, remaining maintainer adjudications, and subsequent gates.
- [m8-e-final-report.md](./m8-e-final-report.md) — M8-E final report: macOS formal run `5c8a98d9…`, exact 100% Product/Engineering coverage, exact 100%×4 changed-code, Historical PASS; three-platform evidence BLOCKED, with the six readiness verdicts.
- [m8-e-acceptance-ledger.md](./m8-e-acceptance-ledger.md) — M8-E acceptance ledger (E-00–E-17, E-01–E-06 deliveries, final gates).
- [m8-e-finding-ledger.md](./m8-e-finding-ledger.md) — M8-E findings (F01–F25) and the M8E-RDR-01–06 decision record.
- [m8-e-evidence-index.md](./m8-e-evidence-index.md) — M8-E unified evidence index (E0/E-01–E-06/E7, candidate and platform handoff).
- [m8-coverage-baseline.md](./m8-coverage-baseline.md) — coverage numbers authority: initial measurement, formal run, formal candidate baseline, Accepted Baseline (MD-01), changed-code coverage, historical migration, and the final M8-E counts (§13).
- [m8-coverage-scope-and-methodology.md](./m8-coverage-scope-and-methodology.md) — coverage method and scope authority; §14 is the final contract, §15 is Formal Run Eligibility, and §17 is the M8-E final contract and results.
- [m8-test-quality-audit.md](./m8-test-quality-audit.md) — test-quality audit (initial snapshot) and the M8-E remediation/reverse-control results (§6).
- [m8-platform-release-audit.md](./m8-platform-release-audit.md) — platform, data-lifecycle, release-engineering, and supply-chain audit (input to M8-D/M8-F).
- [m8-f-release-decision-package.md](./m8-f-release-decision-package.md) — M8-F Release Engineering & Supply Chain maintainer decision package (M8F-RDR-01–08): verified release/supply-chain facts, per-decision option matrices, and Lead recommendations; **MAINTAINER RULED (2026-12-22)**: first release `v0.0.0` straight to `latest`, tag push as authorization, no GitHub platform hardening, remaining five items ACCEPTED; no real publishing. The companion implementation plan is the [completed plan](../plans/completed/2026-12-22-m8-f-release-engineering.md) (M8-F = **COMPLETED / MAINTAINER ACCEPTED (2026-12-24)**; archived).
- [m8-f-advisory-triage.md](./m8-f-advisory-triage.md) — Maintainer triage of the M8-F vulnerability audit (**RESOLVED, 2026-12-23**, Chinese canonical): three-tier attribution of the 21 advisories (0 shipped / 19 peer+host / 2 dev+test), per-item analysis and rulings for the 8 blocking items; all 8 exceptions are materialized in `security/audit-exceptions.json` (expiry `2027-06-30`) and the weekly audit runs via `.github/workflows/security-audit.yml`.
- [m8-f-final-report.md](./m8-f-final-report.md) — M8-F final report (Chinese canonical): release engineering and supply-chain closeout, mechanism/evidence/operational readiness verdicts, all E4 evidence NOT RUN; **COMPLETED / MAINTAINER ACCEPTED (2026-12-24)**.
- [m8-f-acceptance-ledger.md](./m8-f-acceptance-ledger.md) — M8-F acceptance ledger (Chinese canonical): the SC-01–SC-20 per-item reconciliation, the plan's completion criteria and the readiness verdicts.
- [m8-f-evidence-index.md](./m8-f-evidence-index.md) — M8-F evidence index (Chinese canonical): the E0–E4 level table, the sealed run, the recovery matrix, the artifact identity chain, the npm oracle probes and the honest evidence boundaries.
- [m8-sp01-native-model-selector-poc.md](./m8-sp01-native-model-selector-poc.md) — the SP-01 isolated PoC and four-dimension verdict, including the rc.5 menu structure, SP-01-A/B/C/D, the minimal upstream extension contract, and §13 MD-02 successor decision (Composer Selective Native Fork).
- [m8-h07-investigation.md](./m8-h07-investigation.md) — the H07 non-deterministic failure investigation: failure path, 225 repetitions, unestablished root cause, and residual risk.
- [m8-external-validation-prompt.md](./m8-external-validation-prompt.md) — the executed fixed-candidate revalidation contract (`CANDIDATE_SHA` + seven fingerprints + command contract).

### Plans and requirements

- [Initial audit plan](../plans/completed/2026-12-03-m8-a-foundation-capability-audit.md) — completed and archived.
- [Foundation Closure plan](../plans/completed/2026-12-03-m8-a-foundation-closure.md) — executed, finally validated and maintainer-accepted; archived.
- [ADR-0036 — Fusion Composer selective native fork](../decisions/ADR-0036-fusion-composer-selective-native-fork.md) — M8-B1 target architecture and the B1-PRE questions; feasibility unverified.
- [M8 technical design](../architecture/m8-technical-design.md) — M8-B–G, G8-01–09, and the maintainer decision list.
- [M8 Native UI Conformance requirements](../requirements/m8-native-ui-conformance.md) / [M8 test coverage and quality requirements](../requirements/m8-test-coverage-quality.md) — acceptance requirements for M8-B and M8-E.

## M8-G Documentation Navigation (2026-12-24, COMPLETED / MAINTAINER ACCEPTED)

- [m8-g-final-report.md](./m8-g-final-report.md) — M8-G final report (Chinese canonical): final candidate `3fd5789ef1ff9533862b916408001f3e9aa90c1c`, CI `51511918894` / evidence `51511918993` SUCCESS, 15-lane joint evidence set `cca82be5…` PASS/ELIGIBLE, exact 100% coverage (Product 103/103, Engineering 92/92), G8-01–09 verdicts and honest boundaries; **COMPLETED / MAINTAINER ACCEPTED (2026-12-24; G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF; G8 overall = PASS WITH RECORDED LIMITATIONS; E4 NOT RUN; real release and M9 deferred/not authorized)**.
- [m8-g-tracking-matrix.md](./m8-g-tracking-matrix.md) — M8-G fixed tracking matrix (Chinese canonical): per-item verdicts for AC-01–24 / S-01–10 / UI-01–31 / UI-C01–07 / M8-DEBT-01–04 / Coverage Requirements with Evidence Level (E0–E4), Runtime Environment, Fresh / Historical, and M9-only.
- [m8-g-evidence-index.md](./m8-g-evidence-index.md) — M8-G unified evidence index (Chinese canonical): final candidate identity, the 15-lane joint evidence set, coverage/test/performance/platform/release/visual evidence, and honest boundaries.
- [m8-g-acceptance-ledger.md](./m8-g-acceptance-ledger.md) — M8-G acceptance ledger (Chinese canonical): per-item verdicts for G8-01–09 and the plan acceptance items.
- [M8-G implementation plan](../plans/completed/2026-12-24-m8-g-integrated-acceptance.md) — M8-G: Integrated Acceptance & G8 (**COMPLETED / MAINTAINER ACCEPTED (2026-12-24)**; G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF (2026-12-24); G8 overall = PASS WITH RECORDED LIMITATIONS); final candidate freeze and G8-01–09 integrated acceptance; real tag / Release / publish and M9 remain DEFERRED / NOT AUTHORIZED, E4 NOT RUN; archived.

## Post-M8 DSH Compatibility Documentation Navigation (2026-12-24, IN PROGRESS)

- [post-m8-dsh-compat.md](./post-m8-dsh-compat.md) — Post-M8 DSH `0.3.0-rc` compatibility ledger (Chinese canonical): fixed inputs, upstream delta record, rc.4 measured status of the nine user seams (including PARTIAL rows), evidence and diagnostics index; the current support contract remains solely owned by [dsh-compatibility-matrix.md](./dsh-compatibility-matrix.md).
- [ADR-0041 — Post-M8 DSH compatibility](../decisions/ADR-0041-post-m8-dsh-compat.md) — the formal decision authorizing dev pin `0.3.0-rc.4` before first release, per-version evidence before promotion, and no dual maintenance of `0.2.2-rc.5`.
- [Implementation plan](../plans/active/2026-12-24-post-m8-dsh-compat.md) — Post-M8 DSH 0.3.0 compatibility plan (active).

## M8-B2 Documentation Navigation (2026-12-06)

- [m8-b2-verification-report.md](./m8-b2-verification-report.md) — the **canonical M8-B2 verification report**: implementation evidence for Approval / Recovery / Plan / Statistics, final artifact identity, the E3 matrix, visual matrix, coverage, the original B2E-01–40 acceptance reconciliation, DEC-B2-04/05 supplemental oracles, real limitations, and the final acceptance. Current state = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**.
- [m8-b2-design-decisions.md](./m8-b2-design-decisions.md) — the formal location for DEC-B2-01–06: Global Plan / Statistics pill boundaries, Native Todo Authority Separation, Projection Boundary, Approval Concurrency, and Statistics Deferred Remediation.
- [m8b2-d-f01-statistics-information-architecture.md](./m8b2-d-f01-statistics-information-architecture.md) — **M8B2-D-F01 = CLOSED (2026-12-07)**: the DEC-B3-11 FALLBACK_C architecture is implemented and passed the maintainer's final visual acceptance; the historical deferred obligation is preserved.
- Plan: [2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md](../plans/completed/2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md) (completed and archived).

## M8-B3 Documentation Navigation (2026-12-06)

- [ADR-0038 — Native Presentation and Stop Execution-generation Semantics](../decisions/ADR-0038-native-presentation-and-stop-generation-semantics.md) — the formal authority for DEC-B3-04–09: native presentation, native Composer, native activity, Lead Stop = Global Stop, execution-generation withdrawal, and independent queued user occurrences. It partially supersedes only ADR-0027’s identity-termination and permanent-domain-latch semantics.
- Plan: [2026-12-06-m8-b3-native-workbench-handoff-final-ui.md](../plans/completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) — the archived B3 plan; first-round, R, R2, R3, R4, FR and FR-Closeout records plus the R2E/R3E/R4E/COE ledgers live here. **M8-B3 = COMPLETED / MAINTAINER ACCEPTED (2026-12-07)**; Final M8-B UI Acceptance = ACCEPTED; M8B1-D-F01 / M8B2-D-F01 = CLOSED.
- [m8-b3-r2-native-architecture-decision-package.md](./m8-b3-r2-native-architecture-decision-package.md) — the **canonical R2 native-architecture decision package**: sentinel 33/33 activity-only plus the fallback-wake failure oracle, queue hold 16/16, strict Native Stop origin/durable-before-cancel BLOCKED, Lead pill suppression BLOCKED, ten-field blocker records, the minimum public seam, safety constraints, and effort recommendations. It is not a final-candidate PASS.
- [m8-b3-r2-final-report.md](./m8-b3-r2-final-report.md) — the **R2 final evidence report**: sections A Native Activity, B Global Stop, C UserTask Continuation, D Queue, E UI, F Engineering, G Remaining Decisions, and the current R2E-01–32 evidence table. It awaits root formal coverage/build/pack and Resize results; the overall verdict is currently BLOCKED / PARTIAL.
- [m8-b3-r3-final-architecture-decision.md](./m8-b3-r3-final-architecture-decision.md) — **R3 finite architecture decision**: Native Stop Primary REJECTED / FALLBACK_EXPLICIT_FUSION_STOP, Statistics FALLBACK_C, Native Resize parity, and sentinel NOT SHIPPED.
- [m8-b3-r3-historical-object-ledger.md](./m8-b3-r3-historical-object-ledger.md) — **R3 Historical 11-object ledger**: all Type D engineering provider-anchor defects, zero legal remaps, and the minimum governance decision. It is not a Historical PASS.
- [m8-b3-r3-final-report.md](./m8-b3-r3-final-report.md) - **R3 current evidence report**: real SIGKILL 8/8, packed stats 50/50, and a passing trusted Stop browser lane, with unresolved Queue FIFO/claim, Historical identity, and Engineering coverage gates. Overall BLOCKED / PARTIAL, not final acceptance.
- [m8-b3-r4-native-queue-send-audit.md](./m8-b3-r4-native-queue-send-audit.md) — **R4 native queue entry and lifecycle source audit** (exact rc.5): Send/steer paths, `session/updateQueue` edit/remove/steer, no send-now/reorder, claim and pre-step reject semantics, graceful/abnormal disposal differences; the public-seam basis for DEC-B3-13/14.
- [m8-b3-r4-historical-object-ledger.md](./m8-b3-r4-historical-object-ledger.md) — **R4 independent re-verification of the 11 historical objects (corrects R3)**: the tuples are translated candidate-coordinate anchors; the baseline objects are valid and covered; the real defect is in the historical comparison layer (branch locationIndex drift and statement end-line insertion boundary); exact exception identity and evidence.
- [m8-b3-r4-final-report.md](./m8-b3-r4-final-report.md) — **M8-B3-R4 final evidence report**: DEC-B3-13/14 contracts, Queue Release implementation and verification, coverage governance (DEC-B3-15/16/17), final packed candidate, unified engineering gates, visual matrix and remaining maintainer decisions.
- [m8-b3-fr-final-report.md](./m8-b3-fr-final-report.md) — **M8-B3-FR revalidation ledger (historical entry record)**: the FR round's unified candidate and formal coverage evidence; the final state is superseded by FR-Closeout.
- [m8-b3-fr-closeout-report.md](./m8-b3-fr-closeout-report.md) — **M8-B-FR-Closeout final report (current authority)**: the three UI closeouts (native Hero mode selector / Sidekick handoff block / Status Dock) = ACCEPTED; real Host crash/race plus the equivalent-safety strategy, capability 113/113, visual 109/109, the four-gate formal-7 run and exact 100%×4, the authoritative candidate identity, and m7-uninstall 159/159; Final M8-B UI Acceptance = **ACCEPTED**, Commit / Push = **EXECUTED** (authorized 2026-12-07).
- [m8-b3-fr-closeout-ledger.md](./m8-b3-fr-closeout-ledger.md) — **M8-B-FR-Closeout fixed acceptance ledger (current authority)**: COE-01–32, DEC-B3-19 role-scoped native subagent restriction, real Host/provider crash safety and equivalent-safety evidence, interrupt-contract supersession, the three UI closeouts (ACCEPTED), the unified candidate and the remaining open items; M8B1-D-F01 / M8B2-D-F01 = CLOSED.
- [m8-native-ui-capability-matrix.md](./m8-native-ui-capability-matrix.md) — rc.5 capabilities and current R2 decisions, with historical SP-04 and control-layout evidence retained.
- [m8b1-d-f01-native-control-placement.md](./m8b1-d-f01-native-control-placement.md) — the old strict-adjacency obligation is **SUPERSEDED BY DEC-B3-05**; the DEC-B3-10 replacement is implemented and passed the maintainer's final visual acceptance, so the **Finding = CLOSED (2026-12-07)**; it is not classified as an Unavoidable Upstream Limitation.

## M8-B1-A Documentation Navigation (2026-12-05)

- [m8-b1-a-verification-report.md](./m8-b1-a-verification-report.md) — the original B1-A consolidated verification and acceptance entry.
- [m8-b1-a-closeout-report.md](./m8-b1-a-closeout-report.md) — the **single consolidated B1-A-Closeout entry**: BA-R01–03, FR-01–03, durable initialization, the real Sidekick request, recovery matrix, coverage, and maintainer acceptance. Closeout = COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS.

## M8-B1-PRE Documentation Navigation (2026-12-04)

- [m8-b1-preflight-report.md](./m8-b1-preflight-report.md) — the **single consolidated M8-B1-PRE entry**: overall verdict, source/license, dependency closure, chain/hero, child slots/third-party compatibility/pending interactions, native behavioral baseline, configuration authority, fork engineering/coverage, findings, the B1-A–E implementation contract, and the B1PE-01–22 exit acceptance. B1-A–E = NOT STARTED.
- [m8-b1-preflight-authority-investigation.md](./m8-b1-preflight-authority-investigation.md) — the **ARCH-02/ARCH-03 supplementary investigation** (2026-12-04 AUTH round): composer runtime ownership, overlay semantics, candidates IA-A–E, the CA-A–E write-authority audit, real PoCs, the joint architecture decision package, the minimal upstream R4/R5/CA-E contract, and AUTH-E01–20.
- [m8-b1-preflight-model-selector-fork.md](./m8-b1-preflight-model-selector-fork.md) — the **MSF round consolidated report** (2026-12-04): the Selective Native Model Selector Fork reassessment — native Model Selector architecture/closure/lifecycle/child-slot ownership, candidates MSF-A–F, the real selective-fork PoC (55/55), ordinary Sessions as NATIVE-DERIVED with the child-slot regression, Fusion role selection, the MSF-B recommendation and D1–D8, and MSFE-01–22 exit acceptance.
- [m8-b1-preflight-virtual-model.md](./m8-b1-preflight-virtual-model.md) — the **MSF-14 specialised report** (2026-12-04): the Virtual Fusion Model + native Selector + slot-composition candidate; **VM-G1 FAILED** (no legal session-aware catalog filtering seam), real 48 checks/0 failures; the virtual model is globally visible, real models remain selectable, and the deployment default is polluted; 10 answers, VME-01–16, D9–D12, and the recommendation to retain MSF-B.
- [m8-b1-preflight-mapping-a.md](./m8-b1-preflight-mapping-a.md) — the **Mapping A specialised report** (2026-12-04): native Lead authority + Fusion Sidekick authority with the original native Selector; the isolated real run reached 82 checks/0 failures (including a page reload and a real Host restart); MA-G1 = PASS WITH CONDITIONS; native global-default isolation = NOT ACHIEVED (GD-A impossible; GD-B accepted by the maintainer); batch freeze = CONTRACT CHANGE REQUIRED; MAE-01–16 and MD-A1–A7; **Mapping A is the maintainer-accepted M8-B1 target architecture (ADR-0037)**, with MSF-B retained as the VERIFIED FALLBACK.
- [ADR-0037 — Native Lead Model Authority and Fusion Sidekick Slot Composition](../decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md) — the final M8-B1 target architecture and DEC-A1–A7; partially supersedes ADR-0036’s Composer-fork implementation route while preserving its history and negative findings.
- [m8-b1-preflight-license-matrix.md](./m8-b1-preflight-license-matrix.md) — the independent PRE-01 authority annex: full installed-artifact ↔ upstream-tag reconciliation, MIT/OFL/brand boundaries, the license matrix, and the LIC-01–09 obligation list (B1PE-02 = PERMITTED WITH OBLIGATIONS).
- [m8-b1-preflight-dependency-closure.md](./m8-b1-preflight-dependency-closure.md) — the independent PRE-02 authority annex: per-file classification of the minimal complete native Composer dependency closure (R1/R2/F1/F2/A1/X1/B1/U1), the public-export vs private-seam boundary, build-feasibility experiments, and size figures.
- Plan: [2026-12-04-m8-b1-preflight.md](../plans/completed/2026-12-04-m8-b1-preflight.md) (B1-PRE complete and archived; the architecture decision is recorded; B1-A not entered).

## Naming Convention

Use lowercase kebab-case, for example:

```text
<topic>.md
```

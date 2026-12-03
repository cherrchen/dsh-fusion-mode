<div align="center">

# M8 foundation and capability audit — knowledge note

[中文](./m8-foundation.md) | English

</div>

## Purpose

Records the facts and judgements established by M8-A that later milestones rely on, so the work is not re-investigated. Release state lives in the [roadmap](../../docs/roadmap/README.en.md); the capability authority is the [M8 native UI capability matrix](../../docs/reference/m8-native-ui-capability-matrix.md); the coverage authority is [coverage scope and methodology](../../docs/reference/m8-coverage-scope-and-methodology.md); the M8-A evidence-identity and final-validation authority is [evidence index §9](../../docs/reference/m8-evidence-index.md). After the M8-A Review Checkpoint (`d0ccc47`) the **Foundation Closure (FC-01–09 + FC-Final-01–07) has completed final independent validation**: External Validation = **PASS WITH LIMITATIONS**, Implementation Review = **ACCEPTED**, Maintainer Acceptance = **PENDING FINAL DECISIONS**. See the [Foundation Closure plan](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md), [report](../../docs/reference/m8-a-foundation-closure-report.md) and [final independent validation report](../../docs/reference/m8-a-final-independent-validation-report.md).

## rc.5 facts worth remembering

1. **rc.5 publishes its original source.** The installed tree contains `src/` under each `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*` package, so a capability audit never needs the upstream main branch.
2. **116 SlotMap keys plus 13 SlotFactories**, cross-checkable against the shipped `dsh-cordis-client-runner/src/client/slot-catalog.ts`.
3. **`conversation.input.model` is a single slot**: the lowest priority renders; a second registration at the same priority throws; a shadowed entry stays on the ledger and the native entry returns when the shadowing disposer runs.
4. **Shadowing loses child slots**: the native model seat declares `.label` and `.options`; another occupant cannot render them, which breaks existing extensions such as Agent Team. Do not take over the whole model seat.
5. **`conversation.input.model.options` (list) is the sanctioned extension point**; upstream `dsh-client-ui-agent-team` already uses it. An entry receives `{locked, dismiss, reportFailure}`, and `dismiss()` closes the native menu and restores trigger focus.
6. **`ModelSelect` is not exported**; `ModelDirectory` and `ModelDirectoryResolver` are exported and directly reusable. Always judge a native capability on three separate dimensions — source exists / publicly exported / directly reusable — and never treat one as another.
7. **`conversation.approval.card` is a SlotFactory** documented as "the caller owns authorization and persistence", which matches the Fusion approval authority split.
8. **A native `TodoPanel` exists**, but inside `dsh-client-ui-conversation` as the `conversation.input.dock` entry with `id: todo`; it is **not publicly exported and has no content-replacement interface, so it is not directly reusable** (the P3 replication reason is "exists but not directly reusable", never "upstream has no component"); `dsh-client-ui-plan` is Plan Mode and declares no slots.
9. **Native statistics pills** (`ActivityPill` / `UsagePill`) are `conversation.composer.dock` entries keyed by id, and the source comment supports replacing or adding a single pill by id; the components are not exported, so the id-keyed slot entry is a P2 extension point rather than component reuse. `ContextMeter` is hard-wired.
10. **rc.5 has no File Change Summary card** (UI-C06 classifies it as an `Unavoidable Upstream Limitation`); Handoff cards can only replicate the generic Action Card / `turnTail` visual conventions.
11. **`conversation.chat.node` is keyed by the closed `ChatNodeKind` union**; Fusion currently registers handoff nodes through an `as never` type escape and must remove it in M8-B3.

## Engineering facts worth remembering

12. **Tests import workspace source by relative path**, not built artifacts, so coverage measures source.
13. **The 52 invariants** in `AGENTS.md` remain in force throughout M8; no UI or performance work may weaken authorization, persistence or execution authority.
14. **Coverage must stay honest**: production files loaded by no test stay in the denominator at 0% (proven with a positive/negative control); 100% may not be reached by shrinking scope or adding unapproved ignores.
15. **The Engineering domain includes `scripts/e2e/browser.mjs` and the other resource-governance code**; `scripts/e2e/` may not be excluded wholesale.
16. **Evidence-index design fact**: `PtcEvidenceIndex` has no capacity bound and a per-session read costs O(global entries).
17. **Projection design fact**: `coordinator.snapshot()` performs 23 full-history reads per publication, including duplicate `listBatches` (4x) and `listPlans` (3x) calls.
18. **Release engineering facts**: one release run packs seven times, records no SHA-256, cannot recover a partial publish, and pins none of the 17 third-party action refs to a commit SHA.
19. **M8-A evidence-identity facts**: `vitest-plain.log` (14:50:55) is 78 files / 601 passed; `vitest-coverage.log` (15:55:12) is 79 files / 637 passed, and the difference is the added `tests/engineering/coverage-tooling.spec.ts` (+1 file / +36 tests). They are not the same test set and must never be reported as "same". Screenshots are **43 catalogued + 8 exploration frames = 51 files on disk**; 45 has no artifact source and stays UNCONFIRMED. Full reconciliation and the ten identity dimensions live in [evidence index §8](../../docs/reference/m8-evidence-index.md).
20. **Coverage identity facts**: the M8-A `report-identity.json` was written during Collection and has no run manifest; the documented `8ccb8ede…` and the machine-readable `5f012b84…` (134 files) are different source states, and the former is not reproducible, so it stays UNCONFIRMED. Foundation Closure FC-01 has moved identity into the capture run: the final formal sealed run `caa03602-b465-453f-a352-ac8f347dba6a` produces the manifest, and `baseline.candidate.json` is a formal candidate (`diagnosticOnly=false`, SHA-256 `792d120b…`); the historical diagnostic run `3c5ff8ea…` remains only in Git history. **Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL**; an old report must never be re-assigned a new identity.

## Final independent validation and formal baseline (2026-12-03, FC-Final)

- **Overall**: External Validation = **PASS WITH LIMITATIONS**; M8-A Implementation Review = **ACCEPTED**; Maintainer Acceptance = **PENDING FINAL DECISIONS**; M8-B–G = **NOT STARTED / NOT AUTHORIZED**; G8 = NOT RUN; Release Readiness = NOT READY; Project Version `v0.0.0`.
- **Candidate and environment**: verified source candidate `21d0272fd6a2beeba0c150e9f38083a86e1f9590`; independent clean checkout; non-nested host VERIFIED; Separate Physical Machine = NOT USED; Maintainer Environment Waiver = APPROVED (this Foundation Closure only, not a substitute for M8-D). Cross-platform GitHub CI = PASS (maintainer-provided CI Run `47101821771`, five jobs SUCCESS, three environments each 83 files / 774 passed / 1 skipped / 0 failed).
- **Formal coverage**: runId `caa03602-b465-453f-a352-ac8f347dba6a`; all four gates PASS; full test 83 files / 775 tests / 774 passed / 1 skipped / 0 failed. Product 6,993/9,170, 5,265/7,660, 1,308/1,702, 6,264/7,643; Engineering 4,173/8,744, 3,196/6,761, 558/1,144, 3,733/7,480.
- **Formal candidate baseline**: `scripts/coverage/baseline.candidate.json`, 1,307,754 B, SHA-256 `792d120b…`, `diagnosticOnly=false`; `coverage:check` = PASS-CANDIDATE. `baseline.mjs accept` was not run; **Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL**. The historical diagnostic candidate (run `3c5ff8ea…`, `diagnosticOnly=true`, SHA-256 `e1e1b52e…`) remains in Git history.
- **Changed-code**: formal verdict **UNCOVERED / exit 1** (2,636/3,726 statements, 1,783/2,961 branches, 327/402 functions, 2,335/3,128 lines); new snapshot `ec008496…`, 62,020 B; the one-time exception is M8-A-only, does not extend to M8-B–G, and closes under M8-E E-01.
- **SP-01**: 75/75, `VERIFIED_CLEAN`, zero real provider requests; Native Capability = VERIFIED; Fusion Integration PoC = VERIFIED (isolated PoC); Configuration Authority = NOT SINGLE AUTHORITY; Final Menu Architecture = PENDING MAINTAINER APPROVAL.
- **H07**: NON-DETERMINISTIC; failure path ESTABLISHED; root cause NOT ESTABLISHED; contract UNCHANGED; H07 RETAINED.
- **V-10**: adds **M8A-V10-F1 — Pause-to-Resume Trusted Click Failure** (two reproductions; Resume `disabled=false`; click `inControls=false`; root cause / product defect / harness defect not established; OPEN / M8-B2 prerequisite). Visual-reference acceptance = PENDING MAINTAINER REVIEW.
- **Artifact**: SHA-256 `9535513c…`, 476,306 B, 114 members, byte-identical to the M8-A reference.

## Independent-validation environment

23. Independent validation ran in a clean checkout on the **same physical host**; it is not a second physical machine. The maintainer accepts this instance as a valid independent re-verification (Environment Waiver) for this Foundation Closure only; it does not replace M8-D.
24. On that instance `/bin/ps` and `sandbox-exec` are available and the non-nested host is VERIFIED; `pnpm e2e:m6:sandbox` is 46/46; the full test gate is 83 files / 775 tests / 774 passed / 1 skipped / 0 failed. Never claim a second physical machine was used.

## Open items

See the maintainer decision list in [M8 technical design section H](../../docs/architecture/m8-technical-design.md) and the [Foundation Closure plan](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md). Still open: SP-01 Final Menu Architecture = PENDING MAINTAINER APPROVAL; the configuration-authority mapping A/B/C/D and the native `agentDefaultModel` global-write conflict need a maintainer decision; Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL; visual-reference acceptance = PENDING MAINTAINER REVIEW; the Python engineering-script coverage contract; Changed-code Gate = UNCOVERED (M8-E E-01); M8A-V10-F1 = OPEN / TRACKED (M8-B2 prerequisite). M8-A Maintainer Acceptance = **PENDING FINAL DECISIONS**.

**R01-F1 (2026-12-03 incremental review)**: the formal run eligibility contract is closed. **Test Execution Gate**, **Test Suite Completeness** (selector-free complete plan plus a real `vitest-results.json` with verified digest, parseable content and consistent counts), **Coverage Evidence Integrity** (sealed manifest plus REQUIRED report digests) and **Formal Baseline Eligibility** are reported separately. Partial, filtered, sharded, config-replaced or report-overridden runs remain diagnostic evidence only; `collect --write-baseline` and `baseline accept` refuse them with `not-formal-run`; `merge` records each input's eligibility and is itself permanently `NOT_ELIGIBLE`. The final formal run passes all four gates; a formal batched-run contract is not implemented (M8-E design). Regression: `tests/engineering` 170 passed; final full test 83 files / 775 tests.

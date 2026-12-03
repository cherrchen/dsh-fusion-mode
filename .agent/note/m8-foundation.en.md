<div align="center">

# M8 foundation and capability audit — knowledge note

[中文](./m8-foundation.md) | English

</div>

## Purpose

Records the facts and judgements established by M8-A that later milestones rely on, so the work is not re-investigated. Release state lives in the [roadmap](../../docs/roadmap/README.en.md); the capability authority is the [M8 native UI capability matrix](../../docs/reference/m8-native-ui-capability-matrix.md); the coverage authority is [coverage scope and methodology](../../docs/reference/m8-coverage-scope-and-methodology.md); the M8-A evidence-identity and historical-count reconciliation authority is [evidence index §8](../../docs/reference/m8-evidence-index.md). After the M8-A Review Checkpoint (`d0ccc47`) the **Foundation Closure (FC-01–09) is executed and its integration verification is complete**, judged **EXECUTED WITH LIMITATIONS (not accepted; results pending maintainer re-review)**; see the [Foundation Closure plan](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md), [Foundation Closure report](../../docs/reference/m8-a-foundation-closure-report.md), and [Finding Ledger](../../docs/reference/m8-a-foundation-closure-finding-ledger.md).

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
20. **Coverage identity facts**: the M8-A `report-identity.json` was written during Collection and has no run manifest; the documented `8ccb8ede…` and the machine-readable `5f012b84…` (134 files) are different source states, and the former is not reproducible, so it stays UNCONFIRMED. Foundation Closure FC-01 has moved identity into the capture run: the official sealed run (runId `3c5ff8ea-c6d6-437b-96b8-7289632d1f9d`) produces the manifest, `baseline.candidate.json` is diagnostic-only, and the **Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL**; after that, an old report must never be re-assigned a new identity.

## Foundation Closure execution results (2026-12-03)

- **Overall verdict**: FC-01–09 are executed and their integration verification is complete = **EXECUTED WITH LIMITATIONS (not accepted)**; M8-A Implementation Review = **PENDING RE-REVIEW**, Maintainer Acceptance = **PENDING REVIEW**; M8-B–G = **NOT STARTED / NOT AUTHORIZED**; G8 = NOT RUN; Release Readiness = NOT READY; Project Version `v0.0.0`. Report: [Foundation Closure report](../../docs/reference/m8-a-foundation-closure-report.md).
- **SP-01 (FC-06)**: real DSH `0.2.2-rc.5` Web Host + real Chromium + isolated `DSH_HOME`/profile + scripted provider, **75/75**, CleanupOutcome `VERIFIED_CLEAN`, zero real provider requests, Fusion reference artifact `9535513c…` byte-identical. Four separate dimensions: Native Capability = VERIFIED; Fusion Integration PoC = VERIFIED (isolated PoC); Configuration Authority = **NOT SINGLE AUTHORITY (negative finding)**; Final Menu Architecture = PENDING MAINTAINER APPROVAL. Authority: [SP-01 isolated PoC report](../../docs/reference/m8-sp01-native-model-selector-poc.md).
- **SP-01-B**: replacing the whole secondary panel is **not legally implementable in rc.5** — the trigger and popup live in the same unexported `ModelSelect` component, and shadowing the single seat removes the `.label`/`.options` child slots and breaks other plugin extensions; it needs an upstream popup content-extension contract (SP-01 report §7).
- **H07 (FC-08)**: classification **NON-DETERMINISTIC**; failure path **ESTABLISHED** (`#releaseHost` listener-enumeration branch); root cause **NOT ESTABLISHED** (0 reproductions in 225 bounded repetitions; the CI artifact kept only the assertion, no report); regression NOT CONFIRMED; contract UNCHANGED; H07 RETAINED. H02/H03/H07 failure messages now carry the full release report; the repeatable program is `tests/fixtures/e2e-chrome/h07-repetition.mjs` (`--iterations` / `--concurrency` / `--negative-oracle`). Never claim the flake is fixed or attributable to the environment. Authority: [H07 investigation](../../docs/reference/m8-h07-investigation.md).
- **Coverage infrastructure**: official sealed run (runId `3c5ff8ea-c6d6-437b-96b8-7289632d1f9d`); object-level anti-regression; candidate/accepted baseline; merge with real Node/Chromium layered-collection experiments; whole-repository scope audit with 0 unclassified and Approved Ignore = 0; this round's changed-code coverage self-check is **DIAGNOSTIC / exit 3**. **Test Execution Gate = FAIL (2 environment-blocked failures)** and **Coverage Gate = DIAGNOSTIC-ONLY**; never claim a full test pass or a coverage PASS. The self-gap is recorded under M8-E E-01.
- **Artifact**: rebuilt SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`, 476,306 B, 114 members, byte-identical to the M8-A reference.

## Environment limits (outside this repository)

21. This agent runs inside a DSH host with `workspace-write` and full enforcement: `/bin/ps` and `sandbox-exec` return `Operation not permitted`. Two process-identity tests therefore always fail here; that is not a product regression. Any macOS native sandbox re-verification must run on a non-nested host.
22. Chrome 158 launches here, the DevTools HTTP endpoints answer, and a CDP WebSocket command round-trip succeeds; a full Profiler sequence and a driven Host scenario were not completed in this round.

## Open items

See the maintainer decision list in [M8 technical design section H](../../docs/architecture/m8-technical-design.md) and the [Foundation Closure plan](../../docs/plans/active/2026-12-03-m8-a-foundation-closure.md). Still open: SP-01 Final Menu Architecture = PENDING MAINTAINER APPROVAL; the configuration-authority mapping A/B/C/D and the native `agentDefaultModel` global-write conflict need a maintainer decision; Coverage Accepted Baseline = PENDING MAINTAINER APPROVAL; the Python engineering-script coverage contract; the changed-code coverage self-gap under M8-E E-01. M8-A Foundation Closure = **EXECUTED WITH LIMITATIONS** (not accepted; results pending maintainer re-review).

**R01-F1 (2026-12-03 incremental review)**: the formal run eligibility contract is closed. **Test Execution Gate** (the executed tests passed), **Test Suite Completeness** (a selector-free complete plan plus a real `vitest-results.json` with a verified digest, parseable content and consistent counts), **Coverage Evidence Integrity** (sealed manifest plus REQUIRED report digests) and **Formal Baseline Eligibility** (all three PASS) are reported separately. Partial, filtered, sharded, config-replaced or report-overridden runs remain diagnostic evidence only; `collect --write-baseline` and `baseline accept` refuse them with `not-formal-run`; `merge` records each input's eligibility and is itself permanently `NOT_ELIGIBLE`. A formal batched-run contract is not implemented yet (future M8-E design). Regression: `tests/engineering` 170 passed; real counterexamples are in `evidence/m8-a-foundation-closure/r01-f1/` (gitignored); local coverage remains diagnostic-only and the formal baseline still requires an external non-nested host.

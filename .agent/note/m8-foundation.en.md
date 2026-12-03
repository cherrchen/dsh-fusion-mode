<div align="center">

# M8 Foundation and Capability Audit Knowledge Note

[中文](./m8-foundation.md) | English

</div>

## Purpose and authorities

This note records only **technical facts and engineering lessons** established by M8-A that are costly to re-investigate. It does not maintain a second progress ledger or acceptance report.

- Current state and release status: [roadmap](../../docs/roadmap/README.md)
- M8-A consolidated entry: [m8-a-final-report.md](../../docs/reference/m8-a-final-report.md)
- Native capability authority: [M8 native UI capability matrix](../../docs/reference/m8-native-ui-capability-matrix.md)
- Coverage method and numbers: [method and scope](../../docs/reference/m8-coverage-scope-and-methodology.md) / [baseline](../../docs/reference/m8-coverage-baseline.md)
- Evidence navigation: [m8-evidence-index.md](../../docs/reference/m8-evidence-index.md)
- Finding status: [m8-a-foundation-closure-finding-ledger.md](../../docs/reference/m8-a-foundation-closure-finding-ledger.md)

## rc.5 facts to remember

1. **The rc.5 release packages ship their original `src/`.** The installed tree `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*/…/src/` contains the real TypeScript, so upstream `main` is not required. This is the preferred evidence source for capability audits.
2. **116 SlotMap keys + 13 SlotFactories**, cross-checkable against the shipped `dsh-cordis-client-runner/src/client/slot-catalog.ts`.
3. **`conversation.input.model` is a single slot**: the lowest priority renders; duplicate registration at the same priority throws; a shadowed entry stays in the ledger and the native entry returns after dispose.
4. **Shadowing loses child slots**: the native model seat declares `.label` / `.options`; a replacement renderer loses both child slots and breaks other plugins' extensions (for example Agent Team). **Do not take over the whole model selector slot.**
5. **`conversation.input.model.options` (list) is the official extension point**, already used upstream by `dsh-client-ui-agent-team`; entries receive `{locked, dismiss, reportFailure}`, and `dismiss()` closes the native menu and refocuses the trigger.
6. **The `ModelSelect` component is not exported**; `ModelDirectory` / `ModelDirectoryResolver` are public and directly reusable. Always separate three dimensions: source exists / publicly exported / directly reusable. One never substitutes for another.
7. **`conversation.approval.card` is a SlotFactory** whose contract says "caller owns authorization and persistence" — a natural fit for Fusion's approval authority split.
8. **A native `TodoPanel` exists**, but it is the `id: 'todo'` entry of `conversation.input.dock` inside `dsh-client-ui-conversation`; it is **not publicly exported and has no content-replacement interface → not directly reusable**. P3 replication is justified by "exists but not reusable", not by "upstream has no component". `dsh-client-ui-plan` is Plan Mode and declares no new slot.
9. **Native statistics pills** (`ActivityPill` / `UsagePill`) are `id` entries of `conversation.composer.dock`; source comments support replacing or adding a single pill by id. The components are not exported, so the id-based slot entry is a P2 extension point, not component-level reuse. `ContextMeter` is hard-coded and not extendable.
10. **rc.5 has no "File Change Summary" card** (UI-C06 classifies it as an `Unavoidable Upstream Limitation`); Handoff cards can only follow the generic Action Card / `turnTail` visual convention.
11. **The `conversation.chat.node` key is a closed `ChatNodeKind` union**; Fusion currently registers its handoff node with `as never`, which M8-B3 must eliminate.
12. **SP-01's four dimensions must stay separate**: Native Capability = VERIFIED; Fusion Integration PoC = VERIFIED (isolated PoC 75/75); Configuration Authority = **NOT SINGLE AUTHORITY** (the native Model row and the Fusion rows are two writers; a live native model change does not follow the Fusion route snapshot); Final Menu Architecture = **PENDING MAINTAINER APPROVAL**. SP-01-B (replacing the second-level panel) cannot be implemented legally on rc.5 without an upstream popup extension contract.

## Engineering facts to remember

13. **Tests import `packages/*/src` by relative path**, not build output; coverage therefore measures source.
14. **The 52 invariants** in `AGENTS.md` remain binding throughout M8; M8-B–F must not weaken authorization, persistence or execution authority in the name of UI or performance.
15. **Coverage must stay honest**: an unloaded production file counts as 0% in the denominator (proven by positive/negative controls). Never reach 100% by shrinking the denominator or adding unapproved ignores.
16. **The Engineering domain includes `scripts/e2e/browser.mjs` and other resource-governance code**; do not exclude `scripts/e2e/` wholesale.
17. **Evidence Index design fact**: `PtcEvidenceIndex` has no capacity bound and a single-session read is O(global); M8-DEBT-01 remains open.
18. **Projection design fact**: `coordinator.snapshot()` performs 23 full-history reads per snapshot, including duplicate `listBatches`×4 and `listPlans`×3; M8-DEBT-02 remains open.
19. **Release-engineering fact**: one release run packs 7 times, records no SHA-256, cannot recover a partial release, and pins none of the 17 third-party actions; M8-DEBT-03/04 remain open.
20. **Coverage identity belongs to the measurement run, not to Collection.** Final contract: `run.mjs` start → execute → seal; consumers accept only a verified manifest; object-level comparison; candidate/accepted baseline lifecycle; whole-repository scope audit; four-object changed-code judgement. Formal eligibility requires a selector-free full plan + a real `vitest-results.json` + sealed identity + report digests; partial/filtered/sharded runs are diagnostic only. **Never reattach an old report to a new identity, never run `coverage:baseline:accept`, and never read PASS-CANDIDATE as historical zero regression.**
21. **The one-time Bootstrap Exception is M8-A-only**: Changed-code Gate = UNCOVERED / exit 1; M8-B–G code must not cite it; closure obligation is M8-E E-01.
22. **H07 = NON-DETERMINISTIC, root cause NOT ESTABLISHED**: the failure path is established, the contract is unchanged, and 225 repetitions did not reproduce it. Do not claim it is fixed or mask it with retry/sleep. **M8A-V10-F1 (Pause→Resume trusted click) = OPEN**; root cause, product defect and harness defect are all unconfirmed; it is an M8-B2 prerequisite.
23. **Independent validation is not a second physical machine**: it is an independent clean checkout on the same physical host under the maintainer Environment Waiver = APPROVED; it does not replace M8-D. Evidence identity is bound by seven content fingerprints, never by a movable `origin/main` or a later documentation commit instead of verified candidate `21d0272…`.

## Open items

The maintainer decision list (Coverage Accepted Baseline, SP-01 final menu/configuration authority, native `agentDefaultModel` global-write conflict, visual-reference acceptance, M8A-V10-F1, and M8-C–G scope/tooling/platform/retention items) is in [consolidated report §10](../../docs/reference/m8-a-final-report.md#10-维护者待决策清单). M8-A Maintainer Acceptance = **PENDING FINAL DECISIONS**; M8-B = **NOT AUTHORIZED**. Never accept a baseline, approve an architecture, close a finding, or start a later stage on your own.

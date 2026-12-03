<div align="center">

# M8 foundation and capability audit — knowledge note

[中文](./m8-foundation.md) | English

</div>

## Purpose

Records the facts and judgements established by M8-A that later milestones rely on, so the work is not re-investigated. Release state lives in the [roadmap](../../docs/roadmap/README.en.md); the capability authority is the [M8 native UI capability matrix](../../docs/reference/m8-native-ui-capability-matrix.md); the coverage authority is [coverage scope and methodology](../../docs/reference/m8-coverage-scope-and-methodology.md).

## rc.5 facts worth remembering

1. **rc.5 publishes its original source.** The installed tree contains `src/` under each `node_modules/.pnpm/@deepseek-ai+dsh-client-ui-*@0.2.2-rc.5_*` package, so a capability audit never needs the upstream main branch.
2. **116 SlotMap keys plus 13 SlotFactories**, cross-checkable against the shipped `dsh-cordis-client-runner/src/client/slot-catalog.ts`.
3. **`conversation.input.model` is a single slot**: the lowest priority renders; a second registration at the same priority throws; a shadowed entry stays on the ledger and the native entry returns when the shadowing disposer runs.
4. **Shadowing loses child slots**: the native model seat declares `.label` and `.options`; another occupant cannot render them, which breaks existing extensions such as Agent Team. Do not take over the whole model seat.
5. **`conversation.input.model.options` (list) is the sanctioned extension point**; upstream `dsh-client-ui-agent-team` already uses it. An entry receives `{locked, dismiss, reportFailure}`, and `dismiss()` closes the native menu and restores trigger focus.
6. **`ModelSelect` is not exported**; `ModelDirectory` and `ModelDirectoryResolver` are.
7. **`conversation.approval.card` is a SlotFactory** documented as "the caller owns authorization and persistence", which matches the Fusion approval authority split.
8. **A native `TodoPanel` exists**, but inside `dsh-client-ui-conversation` as the `conversation.input.dock` entry with `id: todo`; `dsh-client-ui-plan` is Plan Mode and declares no slots.
9. **Native statistics pills** (`ActivityPill` / `UsagePill`) are `conversation.composer.dock` entries keyed by id, and the source comment supports replacing or adding a single pill by id. `ContextMeter` is hard-wired.
10. **rc.5 has no File Change Summary card**; Handoff cards can only replicate the generic action-card visual language.
11. **`conversation.chat.node` is keyed by the closed `ChatNodeKind` union**; Fusion currently registers handoff nodes through an `as never` type escape and must remove it in M8-B3.

## Engineering facts worth remembering

12. **Tests import workspace source by relative path**, not built artifacts, so coverage measures source.
13. **The 52 invariants** in `AGENTS.md` remain in force throughout M8; no UI or performance work may weaken authorization, persistence or execution authority.
14. **Coverage must stay honest**: production files loaded by no test stay in the denominator at 0% (proven with a positive/negative control); 100% may not be reached by shrinking scope or adding unapproved ignores.
15. **The Engineering domain includes `scripts/e2e/browser.mjs` and the other resource-governance code**; `scripts/e2e/` may not be excluded wholesale.
16. **Evidence-index design fact**: `PtcEvidenceIndex` has no capacity bound and a per-session read costs O(global entries).
17. **Projection design fact**: `coordinator.snapshot()` performs 23 full-history reads per publication, including duplicate `listBatches` (4x) and `listPlans` (3x) calls.
18. **Release engineering facts**: one release run packs seven times, records no SHA-256, cannot recover a partial publish, and pins none of the 17 third-party action refs to a commit SHA.

## Environment limits (outside this repository)

19. This agent runs inside a DSH host with `workspace-write` and full enforcement: `/bin/ps` and `sandbox-exec` return `Operation not permitted`. Two process-identity tests therefore always fail here; that is not a product regression. Any macOS native sandbox re-verification must run on a non-nested host.
20. Chrome 158 launches here, the DevTools HTTP endpoints answer, and a CDP WebSocket command round-trip succeeds; a full Profiler sequence and a driven Host scenario were not completed in this round.

## Open items

See the maintainer decision list in [M8 technical design section H](../../docs/architecture/m8-technical-design.md).
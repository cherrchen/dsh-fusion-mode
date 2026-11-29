# AGENTS.md

## Purpose

This file defines repository-wide instructions for Coding Agents working on this project.

More specific instructions may later be introduced by nested `AGENTS.md` files inside individual modules.

## Before Making Changes

Before modifying the repository:

1. Read this file.
2. Read `docs/README.md`.
3. Read documentation relevant to the task.
4. Inspect the current repository state instead of assuming documentation is perfectly up to date.
5. Prefer extending existing conventions over introducing parallel structures.
6. Check `.agent/note/` for relevant project knowledge when applicable.

## Documentation

Documentation is part of the implementation.

When a change affects documented behavior, architecture, workflows, interfaces, engineering decisions, or development processes, update the corresponding documentation in the same change.

Do not keep important project knowledge only in chat history, issue comments, or temporary Agent context.

## Documentation Locations

- `docs/roadmap/` — cross-version roadmap, milestones, version numbering, and progress ledger (`docs/roadmap/README.md` is the single source of truth for release *state*)
- `docs/requirements/` — requirements
- `docs/architecture/` — architecture and system design
- `docs/decisions/` — Architecture Decision Records
- `docs/plans/` — active and completed single-task implementation plans (`active/` → `completed/`; never cross-version roadmaps or progress ledgers)
- `docs/development/` — development workflow and engineering practices
- `docs/guide/` — user-facing operational details and semantics omitted from the top-level README
- `docs/reference/` — stable technical reference
- `docs/troubleshooting/` — recurring problems and verified solutions
- `.agent/note/` — durable Agent-oriented project knowledge
- `.agent/templates/` — templates used by Coding Agents
- `.agent/skills/documentation/SKILL.md` — documentation maintenance rules
- `CHANGELOG.md` / `CHANGELOG.en.md` — the user-visible changes of every released version, one section per release. This is the only home for "what changed in version X": the roadmap progress ledger (`docs/roadmap/README.md`) owns release *state*, the CHANGELOG owns release *content*. Each release updates it before the tag is created.

## Documentation Maintenance

Documentation maintenance rules are defined in:

`.agent/skills/documentation/SKILL.md`

When creating, modifying, moving, or deleting project documentation, follow the Documentation Skill.

## Documentation Validation

Before completing changes that affect documentation, run the repository documentation check.

Use the canonical package script:

`docs:check`

The package manager adopted by this repository is pnpm, so the command is:

```bash
pnpm docs:check
```

A change with failing documentation checks is incomplete.

## Source of Truth

Avoid duplicating the same information across multiple documents.

Each important concept should have one canonical location.

Other documents should link to that source instead of copying its contents.

## Bilingual Documentation

Chinese is the primary documentation language.

For documents that require bilingual maintenance:

- `<name>.md` is the canonical Chinese version.
- `<name>.en.md` is the corresponding English version.

The two files are treated as one logical document: when you update one, check whether the other needs to be synchronized, and vice versa. If the two versions ever conflict, the Chinese version wins — fix the English version. Do not produce low-quality machine translation; the English version should read naturally and accurately express the meaning of the Chinese version.

All README documents and formal documents under `.agent/note/` must follow this convention. Do not create empty `.en.md` files for other document types unless bilingual maintenance is actually needed.

The changelog is maintained as a bilingual pair too (`CHANGELOG.md` / `CHANGELOG.en.md`): it is a user-facing document that ships inside the npm tarball alongside both READMEs, so an English reader must not hit a Chinese-only release history. Every paired bilingual document (`README`s, `.agent/note/` formal notes, and `CHANGELOG`) uses the unified centered title and language-switcher bar convention specified in `.agent/skills/documentation/SKILL.md`. Other types — ADRs, plans, reference, and troubleshooting entries — stay Chinese-only unless a real need appears.

## Current Project State

The project is `dsh-fusion-mode`, an out-of-tree DSH plugin for heterogeneous dual-agent collaboration (Lead + Sidekick). The repository is a four-package pnpm workspace — `packages/contracts`, `packages/host`, `packages/client`, and the single publishable `packages/bundle` (`dsh-fusion-mode`) — carrying the plugin bundle skeleton, the compatibility contract, and the build/test/smoke chain.

**M1 is complete (2026-11-28, G1 passed with explicit limitations).** The repository ships an independent `Fusion` mode registered as a native agent preset (peer of Standard/PTC), native PTC programmatic tool calling for both roles (`collab_*` exist only as program-only SDK bindings), the M1-A Sidekick approval path (native `ask` restored via `setApprovalPolicy`), the M1-B collaboration Stop latch and cancellation propagation, the M1-C activation prebinding plus two-phase handoff termination, and the M1-D client-module skeleton, PTC evidence index, private `node:sqlite` store, and packed-install verification.

**M2 was complete (2026-11-28, G2 passed with explicit limitations): ** Collaboration-domain state is now a Lead-Session-scoped private SQLite authority: v2 domain schema migrated from the M1 evidence v1 database, scoped repository and short synchronous transactions, per-domain serial command queue, trusted actor/RoleBinding resolution, durable execution state (`owner`/`phase`/`epoch`/Stop latch), prepared→committed→delivered handoff with a write-ahead effect journal, operation-key idempotency, and conservative startup recovery that freezes uncertain domains. Production fails closed when the database is unavailable; there is no in-memory fallback. Remaining collaboration behavior (dual-agent lifecycle, full communication pool, Global Plan/Batch, approval productization, runtime fallback, formal UI) stays in M3–M7. Evidence lives in `docs/reference/m2-verification-report.md`, the schema reference `docs/reference/m2-state-schema.md`, ADR-0007–0009, and the M2 plan in `docs/plans/completed/`.

**M3 is complete (2026-11-28, G3 passed with explicit limitations).** The plugin now runs a native dual-agent main chain: one durable Lead per user-visible Session, per-batch Sidekick Sessions with multiple Activations (escalate/return/rework resume the original Session), five model-autonomous handoff kinds over the shared two-phase state machine, independent per-role model routing with persisted snapshots, a unified native effect dispatch with a cancellable handle registry, schema v3 (multi-activation partial uniqueness), and a hardened single-writer lock. Verified by E2 `tests/native/m3-chain.spec.ts` (full native chain under the testkit), E3 `pnpm e2e:m3` (52/52 real Web Host + browser checks), E3 `pnpm e2e:m3:headless` (33/33 UI-less real Host checks), E2P `pnpm e2e:m3:lock` (12/12) and the M1/M2 regressions; see `docs/reference/m3-verification-report.md` and `docs/reference/m3-state-schema.md`. The shipped `dsh headless` app rejects preset sessions by design, so the UI-less evidence uses the real Web-profile Host composition through `ctx.sessionController` and never the Native Testkit as a stand-in.

**M4 is complete (2026-11-29, G4 = PASS WITH LIMITATIONS).** The collaboration surface is now queryable and reference-safe. Schema v4 adds the `tool_evidence` table as the single authority for raw native tool evidence (the M1 `ptc_tool_calls` history table is retained and never written again), byte/integrity/scope-tag columns on communications and continuations, handoff fields for selected evidence, requested/effective strategy with a fallback reason, the activation context snapshot id, and selected repairs, repair-supplement operation keys and base versions, and the new `activation_contexts` and `artifacts` tables. New program-only PTC SDK tools (`collab_search_communications`, `collab_query_communications`, `collab_search_tool_calls`, `collab_query_tool_calls`, `collab_query_continuation`) expose bounded search/query over scope-bound references (`<12-hex scopeTag>~<rawId>`, compared before any read); `collab_handoff` selects tool-call and continuation evidence; `collab_batch_accept` records the Lead repair supplement. Continuations are published `valid` only at the native safety boundary, Fresh/Continue resolves through a typed matrix, and the activation context snapshot is re-assembled and content-hash-checked before the native start. The four M3 follow-up fixes (PF-01 genuine uncertainty persistence, PF-02 resume Stop window, PF-03 late activation handles, PF-04 conservative takeover lock) landed, and dual-role native Compaction is composed and verified in the E2 testkit. Verified by E1 unit/real-SQLite tests (schema v4 migration, reference authorization, UTF-8 budgets, evidence occurrence identity, artifacts, PF regressions), E2 `tests/native/m4-chain.spec.ts` and `tests/native/m4-compaction.spec.ts`, E3 `pnpm e2e:m4` / `pnpm e2e:m4:headless`, and the M1–M3 regressions; see `docs/reference/m4-verification-report.md`, `docs/reference/m4-state-schema.md`, ADR-0014–0019, and the M4 plan under `docs/plans/completed/`. E4 (real provider) remains unauthorized and unrun.

**M5 is complete (2026-11-29, G5 = PASS WITH LIMITATIONS).** The plugin now owns a real Global Plan workflow. Schema v5 adds the plan revision history, the immutable batch delegation snapshots and batch–task relations, formal acceptance records bound to exact plan/batch revisions, idempotent task-progress transitions, and the repair-supplement base/payload binding. New program-only PTC SDK tools (`collab_plan_get`, `collab_plan_set`, `collab_batch_define`, `collab_task_progress`, `collab_global_accept`) sit beside an upgraded `collab_batch_accept`: a Lead creates or revises a plan with versioned criteria, defines a batch (which freezes a delegation snapshot but starts nothing), delegates it explicitly, and the Sidekick works the assigned tasks while task progress stays passive. Formal batch acceptance answers every criterion with real raw tool evidence, persists an honest fail without ending the Sidekick, and commits a pass atomically with task acceptance, Sidekick termination and an optional Lead repair supplement. A failed batch can be fixed by the Lead itself (recorded as a repair supplement bound to the current continuation version) or reworked in the same batch on the original Sidekick Session with a new activation and a new continuation version. Global acceptance is independent of batch passes and is the only path that closes a planned user task; `collab_task_complete` is converged onto it, while a task without a plan keeps a bounded lightweight close. PF-05 hardened the single-writer takeover (an existing takeover marker is never auto-reaped, and a stale main lock is re-verified before removal) and PF-06 bound repair supplements to their real batch/user-task/Sidekick continuation version with full-payload idempotency. Verified by E1 unit/real-SQLite tests (plan revision, batch snapshot, progress, acceptance evidence, repair binding, schema v5), E2 `tests/native/m5-chain.spec.ts` (real testkit, a real Git worktree, an independent oracle, two batches, two intentional defects, both repair strategies), E3 `pnpm e2e:m5:headless` (54/54) and `pnpm e2e:m5` (65/65 real Web Host + browser, zero model requests and zero new Sessions after refresh), E2P `pnpm e2e:m5:lock` (28/28) and the M1–M4 regressions; see `docs/reference/m5-verification-report.md`, `docs/reference/m5-state-schema.md`, `docs/reference/m5-evidence-index.md` and ADR-0020–0025.

**M6 is complete (2026-11-29, G6 = PASS WITH LIMITATIONS).** The milestone delivered user control through the native authenticated `/fusion` command path, independent Sidekick approval holding and two-phase trusted decisions, generation withdrawal for Stop/Pause/steering, explicit convergence state, conservative recovery cases, and deterministic event-driven runtime fallback. PF-07/PF-08 are part of the delivered baseline: criterion-level re-verification uses call occurrence after the criterion's own failure boundary, and non-Fusion session events never enter Fusion-derived state. Approval rows are audit associations, not authorization tokens. Approval-policy restoration is allowed only for a newly delegated Sidekick whose latest `approval/policy` event proves `never` came from `delegation`; newer user restrictions, missing source evidence, non-`never` state, and resumed Sessions are never rewritten. Ordinary non-Fusion approvals remain on the native answerer path. After a Host restart, stale pending/resolving approvals are durable `uncertain` and old decisions are explicitly refused. M6-R's low-memory build uses JS bundling plus modular `tsc` declaration assembly; do not reintroduce DTS bundling. M6-S proved non-nested macOS `workspace-write` enforcement (44/44). M6-Final narrowed formal DSH support to exact `0.2.2-rc.5` via ADR-0033 and passed final gates: `verify:all` exit 0, 37 test files, 252 passed / 1 skipped; fresh approval allow/deny/restart evidence is 36/36, 38/38, and 39/39. Remaining limitations are explicit: formal approval/recovery UI in M7, Windows/Linux/SSH/WSL sandbox coverage in M8, and real-model/runtime-threshold calibration in M9/OQ-025. Commit Readiness = READY and M7 Readiness = READY, but do not commit/push/tag/release or start M7 without maintainer authorization.

The repository is at `v0.0.0` (unreleased). The DSH development pin is `0.2.2-rc.5`, the minimum supported release is `0.2.2-rc.5`, and the Node floor is `>=24.9.0`. Progress, numbering and release state have exactly one home: the progress ledger in `docs/roadmap/README.md`. The user-visible changes of each released version have exactly one home as well: `CHANGELOG.md` / `CHANGELOG.en.md`, which every release updates in the same change.

Implementation follows `docs/roadmap/README.md`; M6 is complete and G6 is **PASS WITH LIMITATIONS** (see `docs/reference/m6-verification-report.md`). The remaining limitations are explicit rather than hidden blockers: formal approval/recovery UI belongs to M7, Windows/Linux/SSH/WSL sandbox coverage to M8, and real-model/runtime-threshold calibration to M9.

**M7 product design is agreed, not implemented.** Read `docs/requirements/m7-client-ui-design.md` and ADR-0034 before any M7 Client work. UI-01–30 are the product baseline; UI-31 inherits existing Host safety invariants. Remote review identified PF-09–13; M7 is READY WITH CONDITIONS as tracked in the Roadmap. Do not begin M7 implementation without maintainer authorization, or treat M7-A candidate seams as verified APIs.

Twenty-four invariants that must survive future changes:

1. **The client-graph anchor stays.** The web client-module scan reads this package's `dsh.client` only from a loader row mounted at the bare package name — subpath rows are never client rows. `packages/bundle/cordis.patch.yml` must keep the `dsh-fusion-mode-client` row (`name` = the bare package name, backed by the barrel's no-op `apply`), or `packages/bundle/lib/client.js` never reaches the browser and the sidebar contribution silently disappears.
2. **The compatibility gate is a precondition, not a diagnostic.** The `dsh-fusion-mode-compat` row provides `dshFusionModeCompat`, and cordis will not start a row whose injected service is missing — so an unsupported or mixed installation makes the gated rows simply not exist. Keep that injection on any new row that reads host services; a refused gate must degrade to "plugin not installed", never to a dead or half-mounted profile. Version-dependent code belongs only in `packages/host/src/compat/`, and it must probe *structure* (which export exists? is the return thenable?) rather than compare version strings; packages the plugin never loads at run time (host-mounted services, type-only peers) must not testify from a plugin-private copy — see `HOST_SERVICE_PACKAGES` vs `RUNTIME_OPTIONAL_PACKAGES` in `packages/host/src/compat/dsh-version.ts`.
3. **`DSH_FUSION_MODE_COMPAT=warn` has exactly one legitimate caller: the upgrade lane.** `mixed` and `incomplete` verdicts are refused even under `warn`; only a coherent-but-unlisted `unsupported` release is let through, loudly. Never set it in production, in docs aimed at users, or to make a red check go away. A renamed fork renames this variable together with the package.
4. **Promoting a release is a human act.** A green upgrade lane is evidence a release *could* be supported — it never edits `SUPPORTED_DSH_RELEASES` or `peerDependencies` on its own. The promotion diff is reviewed like any other change.
5. **peers and the allowlist move together.** `SUPPORTED_DSH_RELEASES`, every `@deepseek-ai/dsh*` entry in `peerDependencies`, the devDependency pin, and the installed tree must agree; `pnpm compat:check` fails when any pair drifts. Never widen one without the other.
6. **Optional peers load on demand, never at import time.** Any optional peer this plugin consumes must go through dynamic `import()` (or not be consumed at all); a static value import would turn an optional peer into a hard dependency and make an absent-but-legal installation look broken. "Package missing" and "package failed to evaluate" are different diagnoses and must not be collapsed.
7. **Fusion is a preset, not a toggle.** The independent mode is a programmatically registered native agent preset (`fusion`, plus the internal `fusion-sidekick`); it must never become a switch inside Standard/PTC, and collaboration tools must stay scoped to the Fusion presets. Sidekick sessions keep the prebound `parentSession`/`agentPreset`/route identity rather than inferring "the latest" activation.
8. **Native PTC is the only tool-calling surface, and evidence comes from events.** Both roles see `run_code` as the only directly callable tool; `collab_*` are program-only SDK bindings. Handoff termination must keep the two-phase commit plus monotonic tool guard, and inner-call evidence must be paired from `tool/ptc-dispatch-start`/`tool/ptc-dispatch` events — never from the `run_code` return value.
9. **A native Session is not an Activation, and a batch owns its Sidekick.** One Native Session may hold several successive Activations in the same batch, but schema v3 allows at most one effective activation (prepared/starting/started) at a time; a batch never changes its Sidekick Session, and a new batch never reuses one. Same-batch escalation/rework resumes the original Session through `ctx.agents.resume`; accepted/abandoned/cancelled identities are terminated forever.
10. **All native effects obey one dispatch contract, and Stop wins.** No native call runs inside a database transaction: the effect is journaled `intended`, finalized to `sent` with a synchronous state/owner/epoch/Stop check, and invoked in the same synchronous block; a `sent` effect without a receipt becomes `uncertain` and is never replayed. Cancellation handles are registered before invocation so Stop can cancel an in-flight start, and a late receipt never removes a newer Activation's handle.
11. **The communication pool, tool evidence, and continuations are permanently scoped to one Lead Session, and references are checked before any read.** Every model-visible reference is `<12-hex scopeTag>~<rawId>`; the host compares the tag with the current domain before reading any record, so a foreign reference is refused with `NOT_AUTHORIZED` without touching another domain or leaking whether the record exists. Legacy untagged M1–M3 identities are accepted only on an in-domain hit; a miss is a scope that cannot be proven and must be refused, never treated as an in-domain absence. No query, projection, or future Remote endpoint may search or export across Lead Sessions, even in the same workspace.
12. **Tool evidence comes from real native events, with separate call and result event sequences.** The schema v4 `tool_evidence` table is the only authority for raw evidence; the M1 `ptc_tool_calls` table is frozen history and is never written or backfilled. An occurrence is `(leadSessionId, nativeSessionId, nativeCallId, occurrenceSeq)`, never a global call or root id; call and result each keep their own event sequence number; business status and content completeness are independent dimensions; `collab_*` control tools stay out of the work index; the `run_code` return value never becomes evidence.
13. **A continuation is published only at the native safety boundary, and the Lead receives a reference.** Completion and Continuation commit in one transaction; the candidate becomes `valid` only inside the transaction that commits the outer program result at the safety boundary; a failed source program or a rejected handoff leaves it unpublished and unconsumable. Versions are monotonic per batch (`candidate → valid → superseded | expired | revoked`); the Lead report carries only the `continuationRef` plus version, and a revoked continuation is never re-admitted through any fallback.
14. **Fresh/Continue resolution is a typed matrix, never a silent fallback over an authorization failure.** A foreign, revoked, or unprovable reference is `NOT_AUTHORIZED`; `fresh` carrying a reference or `continue` without one is `INVALID_ARGUMENT`; a not-yet-published version is `CONTINUATION_PENDING` (pending is not missing); only a provable in-domain miss, a superseded version, or an expired version falls back to `fresh` with a recorded reason. A storage failure aborts the delegation instead of degrading to `fresh`.
15. **There is one budget source, and every limit is measured in real UTF-8 bytes.** `packages/contracts/src/budget.ts` is the single source of the search/query/communication/continuation/handoff budgets; every limit is measured with `utf8ByteLength`, never JavaScript string length; an over-budget request fails with `EVIDENCE_BUDGET_EXCEEDED` instead of being silently truncated and reported as full.
16. **A plan revision is not task progress, and acceptance binds the revision it judged.** `planRevision` changes only through a legal `collab_plan_set` revision with a matching `expectedRevision`; task progress advances only the task content revision and never the plan. Every acceptance record stores the exact `planRevision` and `batchRevision` it judged, so editing criteria or tasks later can never reinterpret an old pass as a pass of the new conditions. Accepted task content is frozen; a cancelled task cannot be revived; an omitted non-terminal task becomes `superseded`.
17. **Defining a batch is not starting one, and a delegated snapshot never follows the plan.** `collab_batch_define` freezes `batch_revisions` + `batch_tasks` and starts nothing; only a `collab_handoff` delegation starts the reserved Sidekick. Every later read of a delegated batch (start brief, acceptance criteria, resume materials) uses its snapshot, never the current plan content. A batch may only be revised while `planned`; a formal batch requires a plan, and the bounded lightweight (no-plan) path is limited to a user task that has no plan at all.
18. **Execution completion is not acceptance, and acceptance is not a model claim.** Only a Lead acceptance transaction writes `accepted` for a task or batch: it requires one honest result per criterion of the snapshot, refuses a required criterion marked not-applicable, refuses a pass without qualifying same-domain raw work evidence, and never treats a successful tool call as proof that a test passed. Evidence must belong to this batch/user task (or be Lead work produced after the user task opened). Re-verification is criterion-level: only criteria an earlier failed conclusion actually failed or left unverified owe fresh evidence of their own, freshness is the *call occurrence* (a call event was observed and first observed after the failed conclusion, never `updatedAt`), and evidence of another batch of the same user task cannot complete that criterion's re-verification. A fail verdict is persisted while the batch stays resumable. Global acceptance is a separate Lead decision that no batch pass implies; there is no third reviewer/summary agent, and no user-editable plan path exists.
19. **User control is a native, model-free path, and the Host resolves the trust.** Stop, pause, resume, steering, approval decisions and recovery confirmations arrive through the native human-command registry (or a trusted direct call), are journaled with a host-minted command identity, and are audited as user-sourced events; a model message can never become a control event, and the client-supplied Session id is a locator, never an authorization. Recovery confirmations and approval decisions require an exact aggregate/generation compare-and-set, while Stop must apply regardless of a newer state version and stay idempotent.
20. **A control latch is durable before any native call, and convergence is reported honestly.** Stop and Pause are persisted in one short transaction (latch, epoch bump, owner withdrawal, handoff/effect/approval settlement) before any native cancellation; the phase never claims more than `convergence` proves (`cancel-requested` is not `settled`, unknown becomes `uncertain`), no fixed sleep stands in for evidence, and a permanent Stop is never cleared by Pause, Resume, a recovery confirmation or a model tool. Pause keeps the user task, batch and Sidekick logical identity resumable; steering stays in the same user task and the same batch, and a same-batch revision resumes the original Sidekick Session with a new activation and generation.
21. **An approval record is not an authorization token.** The plugin records the native approval request identity, activation, epoch and operation fingerprint, but only the native ApprovalService/Sandbox may authorize and execute the tool; a user decision is applied in two phases (validate and journal, then settle natively outside the transaction, then record the native outcome), a decided or stale-generation approval is never settled twice, and a Host restart never replays an old `allowed` record.
22. **The runtime fallback is deterministic, model-free and subordinate to user control.** Detectors consume only trusted-scope native events (tool results, activation settlement, handoff history); user control (Stop/Pause/steering) and an approval wait are never treated as failure, external resource faults are classified separately, and only an unexplained abnormal end may produce a forced handoff. A forced handoff carries objective trigger facts and retrieval entries only — never a summary, a fabricated completion, a continuation or an acceptance — and the source Sidekick is never woken. A nudge rides the next normal request through a scoped system-prompt provider and never creates a request; every intervention is audited in `runtime_interventions`, detection state is bounded and scoped, and thresholds stay configuration until M9 calibration.
23. **Recovery freezes, then asks; it never replays.** Startup recovery may only verify durable facts and native state: it sets `convergence` honestly (uncertain stays uncertain, a settled cancellation is observed, never assumed), opens a recovery case per uncertain domain, and requires an explicit trusted confirmation with an exact state-version compare-and-set. No old effect, activation, approval or handoff is replayed, an unknown outcome is never rewritten as confirmed, and the permanent Stop latch outranks any recovery confirmation.
24. **Declarations are assembled from the compiler's own output, never bundled, and the published type closure is a release gate.** JS faces are bundled with `dts: false`; `scripts/assemble-declarations.mjs` copies the workspace `tsc` declarations, rewrites private workspace specifiers to package-relative paths by exact AST offset, and emits one re-export declaration per public entry. The build stays serial and low-memory (`DSH_FUSION_BUILD_HEAP_MB`, default 1536 MB) and must not reintroduce a full declaration bundler. `pack:check` proves the declaration closure, external type dependencies, and the absence of source extensions/private specifiers/absolute paths; `types:packed` installs the real tarball plus fixed peers outside the repository and strict-type-checks a consumer of all seven public entries with `skipLibCheck` disabled. The single published package `dsh-fusion-mode` remains the only artifact.

## Build, Test, and Verification

The canonical gate list, in CI order:

```bash
pnpm compat:check   # allowlist / peers / dev pin / installed tree agree
pnpm lint           # oxlint
pnpm typecheck      # pnpm -r run typecheck (four packages, each tsc --noEmit)
pnpm build          # contract/host/client declarations + the bundle (host ESM + browser client)
pnpm test           # vitest; asserts the BUILT bundle artifacts, so build first
pnpm smoke          # smoke:compose — real `dsh plugin add` into a scratch $DSH_HOME
pnpm pack:check     # tarball members, exports targets, patch-referenced modules, declaration closure
pnpm types:packed   # install the tarball in an independent project and type-check a consumer
pnpm smoke:packed   # the composition smoke against the packed tarball
pnpm docs:check     # documentation structure check
pnpm e2e:m4         # E3 evidence tier: real Web Host M4 main chain (scripted provider)
pnpm e2e:m4:headless # E3 evidence tier: UI-less real Host M4 main chain (same composition)
pnpm e2e:m5         # E3 evidence tier: real Web Host + browser M5 two-batch chain
pnpm e2e:m5:headless # E3 evidence tier: UI-less real Host M5 two-batch chain
pnpm e2e:m5:lock    # E2P evidence tier: single-writer lock (extended by PF-05)
pnpm e2e:m6         # E3 evidence tier: real Web Host + browser M6 approval (allow-once)
pnpm e2e:m6:stop    # E3 evidence tier: real Web Host + browser M6 Stop safety
pnpm e2e:m6:deny    # E3 evidence tier: real Web Host + browser M6 approval denial
pnpm e2e:m6:steer   # E3 evidence tier: real Web Host + browser M6 user correction (steering)
pnpm e2e:m6:pause   # E3 evidence tier: real Web Host + browser M6 Pause/Resume
pnpm e2e:m6:stop-active # E3 evidence tier: real Web Host + browser Stop during active PTC execution
pnpm e2e:m6:restart # E3 evidence tier: real Host restart; an old approval is never replayed
pnpm e2e:m6:abandon # E3 evidence tier: correction abandons a batch and a replacement Sidekick runs
pnpm e2e:m6:crash   # E2P evidence tier: real SIGKILL crash and recovery in independent OS processes
```

`pnpm verify:all` runs the build/test/pack gates of the same list minus `compat:check`, deliberately: the upgrade lane must run the full matrix on a candidate the allowlist does not yet contain; the `e2e:*` evidence tiers drive real Hosts (Web profile, browser) and are not part of that matrix. The workspace-aware `typecheck` and `build` scripts run in pnpm topological order; `packages/bundle` is the only tarball `pack:check` and the smokes inspect.

When this list and the package scripts disagree, the package scripts are the source of truth (and the document is stale — fix it in the same change).

## Upstream Coupling Constraints

- Never modify any package in the upstream repository (deepseek-harness). All deliverables are out-of-tree, installed through `dsh plugin add` or composed via the bundle patch.
- Import only through package entry points. Never deep-import `pkg/src/*`: the published tarballs do not ship those files.
- `@deepseek-ai/dsh*` packages are `peerDependencies` at exact allowlisted versions — the host provides the single copy the plugin runs against.
- The DSH development pin is `0.2.2-rc.5`; the minimum supported release is `0.2.2-rc.5`; the allowlist is `packages/host/src/compat/dsh-version.ts`'s `SUPPORTED_DSH_RELEASES`. The verified evidence and limits live in `docs/reference/dsh-compatibility-matrix.md`.

## Workspace Boundaries

- `packages/contracts` stays dependency-free (no Node, React, or DSH imports).
- `packages/host` and `packages/client` depend only on `contracts`, never on each other.
- `packages/bundle` is the only package that reaches both halves. Its workspace dependencies are build-only: tsdown inlines them, and `packages/bundle/package.json` must never list a `@dsh-fusion-mode/*` runtime dependency.
- Add no Monorepo framework beyond pnpm workspaces and the existing scripts; the `tests/workspace.spec.ts` suite pins these boundaries and the absence of cycles.
- `packages/contracts` owns the durable domain types and error codes; host-side SQL lives only under `packages/host/src/infrastructure/persistence/sqlite/`. Do not add SQL, ORM usage, or unscoped business queries elsewhere, and never add a model- or client-reachable cross-domain query.
- The private SQLite database is the only authority for Fusion business state. Production must fail closed (`STORAGE_UNAVAILABLE`) when it cannot be opened, migrated, or written; never restore an in-memory fallback. DSH Session logs remain authoritative for messages and native tool events.
- Native effects never run inside a database transaction. Effect state is written ahead (`intended` → `sent`) before the native call, and a `sent` effect without a receipt becomes `uncertain` on recovery — never replayed.
- M2 invariants that later milestones must keep: one owner per domain; Stop/Uncertain freeze all business tools; stale `epoch` is rejected; operation keys derive from the real native call occurrence (lead + source session + rootCall + PTC subCall), never a global root id; terminal batches never regain execution authority.
- M3 invariants that later milestones must keep: route authority is the `dsh-fusion-mode-service` row only (mode/collab-tools rows carry no routing); per-role routes and reasoning effort are captured as durable snapshots and never switched mid-batch; a Sidekick ending without a legal handoff is recorded as such (no host-faked completion, no wake-up); the shipped `dsh headless` rejection of preset sessions is an upstream limit, and any UI-less verification must use a real Host composition rather than the Native Testkit.
- M4 invariants that later milestones must keep: the `tool_evidence` table is the only raw-evidence authority; references are scope-tagged and checked before any read; continuations publish only at the native safety boundary and Fresh/Continue follows the typed matrix; the activation context snapshot is re-assembled and hash-checked before a start.
- M5 invariants that later milestones must keep: one Global Plan per user task with monotonic `planRevision`, immutable `plan_revisions` snapshots and frozen accepted-task content; a batch is defined (frozen `batch_revisions` + `batch_tasks`, no Agent started) before it is delegated, and a delegated snapshot never follows later plan revisions; task progress is passive and never writes `accepted`; formal acceptance covers every criterion with qualifying raw evidence and binds the plan/batch revisions it judged; a failed acceptance is persisted while the batch stays resumable; Lead self-fix records a repair supplement bound to the current continuation version; global acceptance is independent of batch passes; there is no user-editable plan path.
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

The repository is at `v0.0.0` (unreleased). The DSH development pin is `0.2.2-rc.5`, the minimum target is `0.2.2-rc.1`, and the Node floor is `>=24.9.0`. Progress, numbering and release state have exactly one home: the progress ledger in `docs/roadmap/README.md`. The user-visible changes of each released version have exactly one home as well: `CHANGELOG.md` / `CHANGELOG.en.md`, which every release updates in the same change.

Implementation follows `docs/roadmap/README.md`; M4 is the next milestone and starts only on explicit user instruction.

Ten invariants that must survive future changes:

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

## Build, Test, and Verification

The canonical gate list, in CI order:

```bash
pnpm compat:check   # allowlist / peers / dev pin / installed tree agree
pnpm lint           # oxlint
pnpm typecheck      # pnpm -r run typecheck (four packages, each tsc --noEmit)
pnpm build          # contract/host/client declarations + the bundle (host ESM + browser client)
pnpm test           # vitest; asserts the BUILT bundle artifacts, so build first
pnpm smoke          # smoke:compose — real `dsh plugin add` into a scratch $DSH_HOME
pnpm pack:check     # tarball members, exports targets, patch-referenced modules
pnpm smoke:packed   # the composition smoke against the packed tarball
pnpm docs:check     # documentation structure check
```

`pnpm verify:all` runs the same list minus `compat:check`, deliberately: the upgrade lane must run the full matrix on a candidate the allowlist does not yet contain. The workspace-aware `typecheck` and `build` scripts run in pnpm topological order; `packages/bundle` is the only tarball `pack:check` and the smokes inspect.

When this list and the package scripts disagree, the package scripts are the source of truth (and the document is stale — fix it in the same change).

## Upstream Coupling Constraints

- Never modify any package in the upstream repository (deepseek-harness). All deliverables are out-of-tree, installed through `dsh plugin add` or composed via the bundle patch.
- Import only through package entry points. Never deep-import `pkg/src/*`: the published tarballs do not ship those files.
- `@deepseek-ai/dsh*` packages are `peerDependencies` at exact allowlisted versions — the host provides the single copy the plugin runs against.
- The DSH development pin is `0.2.2-rc.5`; the minimum target is `0.2.2-rc.1`; the allowlist is `packages/host/src/compat/dsh-version.ts`'s `SUPPORTED_DSH_RELEASES`. The verified evidence and limits live in `docs/reference/dsh-compatibility-matrix.md`.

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
<div align="center">

# dsh-fusion-preset

[中文](./README.md) | English

</div>

## Overview

`dsh-fusion-preset` is an out-of-tree **DeepSeek Harness (DSH) plugin** that aims to let a **Lead** (high-capability model) and a **Sidekick** (efficiency-oriented model) collaborate heterogeneously inside one user-visible session (the Lead Session): reducing expensive reasoning and context bloat while keeping delivery verifiable.

Core design principles:

- **Divide work by cognitive capability, not fixed roles.** The Lead handles requirement alignment, complex decisions, global task organization, acceptance, and final delivery, and may also implement or repair directly. The Sidekick plans, explores, implements, debugs, and tests autonomously inside a delegated batch. Both remain bound by native DSH permissions.
- **Isolate context and pass it on demand.** The two agents use separate native Sessions and context boundaries. Routine communication goes into a communication pool permanently isolated per Lead Session, and the model can search/query communications and raw tool evidence on demand. At handoff, scope-bound references select the material, a Continuation plus Lead repair supplements are deterministically assembled into the receiver, and continuation bodies do not enter the Lead's context by default.
- **Deterministic runtime fallback.** No third monitoring/summarizing model and no forced pipeline. The runtime only owns role binding, state consistency, permission isolation, reliable handoff, and failure fallback.
- **Native capability first.** Reuse DSH agents, tools, permissions, Compaction, and persistence; never modify any upstream package.

> **M1–M7 received final maintainer acceptance on 2026-12-03.** M7 delivers the dual-role workbench, informed approvals, Recovery, and reconnect handling. The project remains unreleased at `v0.0.0`. [Roadmap and acceptance status](./docs/roadmap/README.en.md)

## Current Boundaries

- **Engineering layout**: a small pnpm workspace split into `packages/contracts`, `packages/host`, `packages/client`, and `packages/bundle`; exactly one package is published, `dsh-fusion-preset` (`packages/bundle`).
- **DSH baseline**: Fusion supports the five DSH releases from `0.3.0-rc.1` through `0.3.0-rc.5`. Development uses rc.4. Support for the `0.2.2` line has ended. See the [compatibility matrix](./docs/reference/dsh-compatibility-matrix.md) and the [Post-M8 compatibility ledger](./docs/reference/post-m8-dsh-compat.md).
- **Historical evidence**: the earlier P0 research and spikes against `0.2.3-alpha.2` remain historical technical evidence. They do not describe verification on the current baseline and do not change this repository's DSH support list.
- **M1–M6 verified state**: the independent Fusion preset, native PTC-only tool surface, Sidekick approval via native `ask`, overall Stop, activation prebinding, and two-phase handoff termination are verified; M2 added the private SQLite domain authority, migration, scoped transactions, trusted actors, handoff/effect journal, idempotency, fail-closed behavior, and cross-process recovery; M3 added the durable Lead lifecycle, per-batch Sidekick with multiple Activations, five handoff kinds, independent routing with persisted snapshots, unified effect dispatch, schema v3, and the hardened single-writer lock; M4 added schema v4 with the `tool_evidence` authority, scope-bound references checked before any read, the single UTF-8 byte budget, Continuation joint submission and Fresh/Continue resolution, the Lead repair supplement and activation context snapshot, artifact storage, the PF-01–04 fixes, and verified dual-role native Compaction; M5 added the plugin-owned Global Plan, versioned criteria with immutable revision snapshots, formal batch definitions with immutable delegation snapshots, task progress that never wakes the Lead, formal batch acceptance over criteria results and real raw tool evidence, Lead self-repair with a repair supplement and same-batch rework, global acceptance independent of batch passes, the bounded lightweight path for simple tasks, schema v5, and the PF-05/PF-06 fixes. Evidence: [M6 verification report](./docs/reference/m6-verification-report.md), [M5 verification report](./docs/reference/m5-verification-report.md), [M4 verification report](./docs/reference/m4-verification-report.md), [M3 verification report](./docs/reference/m3-verification-report.md), and [M2 verification report](./docs/reference/m2-verification-report.md).
- **Explicitly out of scope**: user editing of the Global Plan, communication pools crossing Lead Sessions, a third monitoring/summarizing agent, parallel Sidekicks, and more. The full exclusion list is in the [requirements baseline](./docs/requirements/dsh-fusion-preset.md).

## Requirements

| Scenario | Requirement |
| --- | --- |
| As a plugin user | DSH `0.3.0-rc.1`–`0.3.0-rc.5` with a Host running Node.js `>=24.22.3`; install via `dsh plugin` |
| From source | Node.js `>=24.22.3`; pnpm `11.25.0` (corepack recommended) |

## Quick Start

```sh
git clone https://github.com/cherrchen/dsh-fusion-preset.git
cd dsh-fusion-preset
export CI=true
pnpm install
pnpm verify:all
```

`pnpm verify:all` runs lint, workspace typecheck, all four package builds, unit tests, the composition/lifecycle smoke, the pack gate, and the packed smoke in order; the first run needs npm registry access. It verifies the **plugin skeleton and engineering chain**, not the collaboration behavior that does not exist yet.

A local `pnpm install` runs the root `prepare` lifecycle script (`node scripts/prepare-workspace.mjs`), which builds the workspace with `pnpm build`. It is skipped by default only when `GITHUB_ACTIONS=true`; set `DSH_FUSION_PREPARE=1` to force it (`CI=true` does not skip the local build).

## Install and Verify the Composition

The package is now named `dsh-fusion-preset`. For an existing installation, back up the data, stop the Host, and remove the old package before installing the new one. Integrations using the plugin services must update to `dshFusionPreset` and `dshFusionPresetCompat`. The default database location and existing artifact path derivation remain unchanged.

A local `pnpm install` has already built the workspace through the root `prepare`, so the **published package directory** (not the repository root) can be installed into DSH without a separate manual build:

```sh
pnpm install
dsh plugin --profile web add /path/to/repo/packages/bundle
dsh --profile web --dump-config | grep -A4 'dsh-fusion-preset'
```

After editing source, rerun `pnpm build` (or `pnpm run prepare`) before running `dsh plugin add` again.

Expected output:

```text
# == dsh-fusion-preset
- id: dsh-fusion-preset-compat
  name: 'dsh-fusion-preset/compat'
- id: dsh-fusion-preset-service
  name: 'dsh-fusion-preset/service'
- id: dsh-fusion-preset-client
  name: 'dsh-fusion-preset'
```

Each row has one job: `-compat` is the startup gate (if the host release is not on the allowlist, or the installation is judged mixed, the following rows do not start); `-service` is the host half (durable collaboration domain, effect journal, and native seams; it injects `dshFusionPresetCompat`); `-mode` registers the `fusion` / `fusion-sidekick` native agent presets; `-client` mounts at the **bare package name**, the only anchor from which the web client-module scan reads this package's `dsh.client` declaration.

The composition smoke also verifies lifecycle: removing this package from the profile's `dsh.profile.bundles` makes all plugin rows disappear (disable), and `dsh plugin remove dsh-fusion-preset` removes the dependency, the bundle registration, and every plugin row (uninstall).

> [!TIP]
> When `dsh` is not on PATH (for example, running DSH from a source checkout), replace `dsh` with `pnpm dsh`.

## Upgrade and Data Migration (DSH `0.3.0-rc.1`–`0.3.0-rc.5`)

The host and the plugin must be upgraded together — the entire `0.2.2` line is retired and cannot be mixed:

1. **Stop the Host** and confirm no session writes are in flight.
2. **Take a consistent backup**: the DSH profile and session history, plus the Fusion-private SQLite (including the WAL files) — they are one state and must be backed up as a pair.
3. **Upgrade together**: move the Host and the plugin to matching versions listed in the compatibility matrix.
4. **Verify before sending**: after upgrading, confirm the old route, session ownership, and history are intact before issuing a new message.
5. **Do not delete or replay** any session data; migration never rewrites existing history.
6. To **roll back**, restore the backup that matches the rollback version — never mix state directories across versions.

## Plugin Identifiers

| Item | Value |
| --- | --- |
| npm package | `dsh-fusion-preset` |
| publish directory | [`packages/bundle`](./packages/bundle) |
| bundle patch | [`packages/bundle/cordis.patch.yml`](./packages/bundle/cordis.patch.yml) |
| patch row ids | `dsh-fusion-preset-compat` / `dsh-fusion-preset-service` / `dsh-fusion-preset-mode` / `dsh-fusion-preset-client` |
| compatibility gate service | `dshFusionPresetCompat` |
| host service | `dshFusionPreset` |
| upgrade-lane switch | `DSH_FUSION_PRESET_COMPAT=warn` (upgrade lane only) |
| Connection channel | `/dsh-fusion-preset` |

## Project Layout

```text
.
├── packages/
│   ├── contracts/               shared types, Connection channel, public data structures (no runtime deps)
│   ├── host/                    compatibility gate, host service, and DSH integration seam
│   ├── client/                  browser module and UI extension seam
│   └── bundle/                  the single published package: assembly entries, patch, lib/ artifacts
├── tests/                       compatibility, patch invariants, client artifact, workspace boundaries
├── scripts/                     build, compatibility check, pack gate, composition/lifecycle smokes, upgrade flow
└── docs/                        requirements, architecture, roadmap, decisions, plans, development, guide, reference, troubleshooting
```

Dependency direction is fixed: `contracts ← host ← bundle` and `contracts ← client ← bundle`; `host` and `client` never depend on each other. Private workspace packages exist only at build time: tsdown inlines them into `packages/bundle/lib/`, so the published tarball has no runtime dependency on them.

## Development Commands

```sh
pnpm compat:check       # allowlist / peers / dev pin / installed tree agree
pnpm lint               # oxlint
pnpm typecheck          # tsc --noEmit for each of the four packages
pnpm build              # bundle metadata + contracts/host/client/bundle in order
pnpm test               # vitest; asserts the BUILT bundle artifacts, so build first
pnpm smoke              # smoke:compose, real dsh plugin add + disable/uninstall + --dump-config
pnpm pack:check         # packs only packages/bundle; members, exports, patch references
pnpm smoke:packed       # composition/lifecycle smoke against the packed artifact
pnpm docs:check         # documentation structure check
pnpm e2e:m1             # real Web Host + headless Chrome (M1/M2/M3 regression)
pnpm e2e:m2             # cross-process recovery positives + Uncertain/Stop negatives
pnpm e2e:m3             # real Web Host + browser M3 two-batch main chain (scripted provider)
pnpm e2e:m3:headless    # UI-less real Host main chain (same composition, sessionController-driven)
pnpm e2e:m3:lock        # single-writer lock cross-process positives/negatives
pnpm e2e:m4             # real Web Host + browser M4 communication/evidence/continuation main chain (scripted provider)
pnpm e2e:m4:headless    # UI-less real Host M4 main chain (same composition, sessionController-driven)
pnpm verify:all         # the full chain above minus compat:check and the e2e evidence tiers
```

Verify one package on its own:

```sh
pnpm --filter @dsh-fusion-preset/contracts run typecheck
pnpm --filter @dsh-fusion-preset/host run build
pnpm --filter dsh-fusion-preset run build
```

## Documentation

- [CHANGELOG](./CHANGELOG.en.md)
- [Documentation overview](./docs/README.en.md)
- [Roadmap and progress ledger](./docs/roadmap/README.en.md) — M1–M9, G1–G9, current stage
- [Requirements baseline](./docs/requirements/dsh-fusion-preset.md) — REQ / BR / NFR / OQ / ASM / RSK / DEP
- [Acceptance criteria](./docs/requirements/dsh-fusion-preset-acceptance.md) — AC-01–18, S-01–08
- [System architecture and interface design](./docs/architecture/dsh-fusion-preset.md)
- [Architecture Decision Records](./docs/decisions/README.en.md)
- [DSH compatibility matrix](./docs/reference/dsh-compatibility-matrix.md) — verified releases, evidence, and limits
- [Traceability matrix](./docs/reference/dsh-fusion-preset-traceability.md)
- [Implementation and verification workflow](./docs/development/implementation-workflow.md)
- [M2 verification report](./docs/reference/m2-verification-report.md) — G2 acceptance for domain state and transactional persistence, cross-process recovery, and limitations
- [M2 state and schema reference](./docs/reference/m2-state-schema.md) — SQLite v2 schema, identity/authorization, state machines, and the recovery matrix
- [M3 verification report](./docs/reference/m3-verification-report.md) — G3 acceptance for the native dual-agent main chain, real Host/UI-less Host/lock evidence, integrity audit, and limitations
- [M3 state and schema reference](./docs/reference/m3-state-schema.md) — SQLite v3 schema, multiple Activations, deterministic current Activation, and lock format
- [M3 evidence index](./docs/reference/m3-evidence-index.md) — reproducible commands, run ids, and assertion summary
- [M4 verification report](./docs/reference/m4-verification-report.md) — G4 acceptance for the communication pool, tool evidence, and continuation assembly, the PF-01–04 fixes, E2/E3 evidence, and limitations
- [M4 state and schema reference](./docs/reference/m4-state-schema.md) — SQLite v4 schema, scope-bound references, evidence completeness, Continuation versions, and activation context snapshots
- [M4 evidence index](./docs/reference/m4-evidence-index.md) — reproducible commands, run ids, and assertion summary

Repository rules for Coding Agents are defined in [`AGENTS.md`](./AGENTS.md).

## Known Limitations

- **Release-level validation** — M8 covers integration regression, cross-platform sandbox coverage, and release acceptance. [Roadmap](./docs/roadmap/README.en.md#m8--integration-regression-and-security-release-acceptance)
- **E4 (real provider) is unauthorized and unrun**: every M4 and M5 model request is answered by the scripted provider, which proves the retrieval, reference, assembly, compaction, and plan/batch/acceptance mechanisms only; model-autonomous selection of communications, evidence, and plans, model judgment of acceptance, cache benefit, and real cost are unverified. E4 stays blocked until provider, model, budget, and data-boundary authorization is granted.
- **Verification platform boundary** — Native sandbox enforcement has been verified on non-nested macOS arm64; M8-D/M8-E added macOS/Linux/Windows platform, security, and coverage evidence (see the [compatibility matrix](./docs/reference/dsh-compatibility-matrix.md) and [M8-E report](./docs/reference/m8-e-final-report.md)). SSH, WSL, remote and multi-root workspaces, and real models remain outside the validated scope.
- **Cross-process recovery evidence level**: `pnpm e2e:m2` verifies recovery and uncertainty freezing of the production persistence core across two real OS processes, but it does not restore the native Agent lifecycle (M2 deliberately never wakes a model during recovery).
- **Headless Host evidence level**: the shipped `dsh headless` app rejects preset-composed sessions (upstream `assertAdoptable`), so a `fusion` preset cannot run through it directly; M3–M5 therefore produced their UI-less evidence with the real Web-profile Host composition driven through the public `ctx.sessionController`, without upstream changes and without substituting the Native Testkit for a real Host.
- **Retired-version evidence boundary**: the entire `0.2.2` line (rc.1–rc.5) is retired from formal support; `0.2.2-rc.1` has only historical packed install/load/disable/uninstall and partial engineering records, and the remaining `0.3.0` RCs (rc.1–rc.3, rc.5) are not verified per-version.
- **Unreleased**: the npm package is not published and no GitHub Release exists; the version stays `v0.0.0`.
- **Source install boundary**: local source-directory installs are built by the root `prepare` during `pnpm install`; `packages/bundle` still has no `prepare` of its own. Installing raw source directly from git (for example GitHub) remains unsupported — use the npm package or a packed tarball: a git-hosted install does not run the repository root's workspace build, and pnpm blocks dependency build scripts by default (`allowBuilds`/`onlyBuiltDependencies`).

## Contributing

1. Read [`AGENTS.md`](./AGENTS.md) (repository rules) and the [roadmap](./docs/roadmap/README.en.md) (current milestone and authorization boundary).
2. Branch from `main`; commit messages follow conventional commits.
3. Before opening a PR, all of the following must pass locally: `pnpm verify:all`, `pnpm compat:check`, `pnpm docs:check`.
4. Changes that affect behavior must update the corresponding documents under `docs/` in the same change; keep the bilingual READMEs in sync; add an ADR for engineering decisions with trade-offs.
5. Hard constraint: **do not modify any package in the upstream repository (deepseek-harness)**.

## License

[MIT](./LICENSE)

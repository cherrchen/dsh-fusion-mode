<div align="center">

# dsh-fusion-mode

[中文](./README.md) | English

</div>

## Overview

`dsh-fusion-mode` is an out-of-tree **DeepSeek Harness (DSH) plugin** that aims to let a **Lead** (high-capability model) and a **Sidekick** (efficiency-oriented model) collaborate heterogeneously inside one user-visible session (the Lead Session): reducing expensive reasoning and context bloat while keeping delivery verifiable.

Core design principles:

- **Divide work by cognitive capability, not fixed roles.** The Lead handles requirement alignment, complex decisions, global task organization, acceptance, and final delivery, and may also implement or repair directly. The Sidekick plans, explores, implements, debugs, and tests autonomously inside a delegated batch. Both remain bound by native DSH permissions.
- **Isolate context and pass it on demand.** The two agents use separate native Sessions and context boundaries. Routine communication goes into a communication pool isolated per Lead Session; at handoff, the model selects which records and real tool evidence to inject into the receiver.
- **Deterministic runtime fallback.** No third monitoring/summarizing model and no forced pipeline. The runtime only owns role binding, state consistency, permission isolation, reliable handoff, and failure fallback.
- **Native capability first.** Reuse DSH agents, tools, permissions, Compaction, and persistence; never modify any upstream package.

> **Current status: project initialization (`v0.0.0`, unreleased).** The documentation system, the pnpm-workspace layout, and the DSH `0.2.2` baseline are in place; collaboration behavior is not implemented yet, and `packages/host` / `packages/client` are still a runnable plugin skeleton (compatibility gate, host service, browser client anchor). M1 has not started. See the [roadmap](./docs/roadmap/README.en.md) for implementation order and stage gates.

## Current Boundaries

- **Engineering layout**: a small pnpm workspace split into `packages/contracts`, `packages/host`, `packages/client`, and `packages/bundle`; exactly one package is published, `dsh-fusion-mode` (`packages/bundle`).
- **DSH baseline**: the minimum target is `0.2.2-rc.1` (inclusive) and the development pin is `0.2.2-rc.5`. Both are declared as **exact releases**. `0.2.2-rc.5` has been through the full build/test/composition/pack chain; `0.2.2-rc.1` has been through install, load, disable, and uninstall of the packed artifact. See the [compatibility matrix](./docs/reference/dsh-compatibility-matrix.md).
- **Historical evidence**: the earlier P0 research and spikes against `0.2.3-alpha.2` remain historical technical evidence. They do not describe verification on the current baseline and do not change this repository's DSH support list.
- **Explicitly out of scope**: user editing of the Global Plan, communication pools crossing Lead Sessions, a third monitoring/summarizing agent, parallel Sidekicks, and more. The full exclusion list is in the [requirements baseline](./docs/requirements/dsh-fusion-mode.md).

## Requirements

| Scenario | Requirement |
| --- | --- |
| As a plugin user | DSH `0.2.2-rc.1` or `0.2.2-rc.5` (exact match, not a range); install via `dsh plugin`, with no local Node toolchain |
| From source | Node.js `>=24.9.0` (the DSH `0.2.2` engines floor); pnpm `11.25.0` (corepack recommended) |

## Quick Start

```sh
git clone https://github.com/cherrchen/dsh-fusion-mode.git
cd dsh-fusion-mode
export CI=true
pnpm install
pnpm verify:all
```

`pnpm verify:all` runs lint, workspace typecheck, all four package builds, unit tests, the composition/lifecycle smoke, the pack gate, and the packed smoke in order; the first run needs npm registry access. It verifies the **plugin skeleton and engineering chain**, not the collaboration behavior that does not exist yet.

## Install and Verify the Composition

Build first, then install the **published package directory** (not the repository root) into DSH:

```sh
pnpm build
dsh plugin --profile web add /path/to/repo/packages/bundle
dsh --profile web --dump-config | grep -A4 'dsh-fusion-mode'
```

Expected output:

```text
# == dsh-fusion-mode
- id: dsh-fusion-mode-compat
  name: 'dsh-fusion-mode/compat'
- id: dsh-fusion-mode-service
  name: 'dsh-fusion-mode/service'
- id: dsh-fusion-mode-client
  name: 'dsh-fusion-mode'
```

Each row has one job: `-compat` is the startup gate (if the host release is not on the allowlist, or the installation is judged mixed, the following rows do not start); `-service` is the host half (currently a placeholder service injecting `dshFusionModeCompat`); `-client` mounts at the **bare package name**, the only anchor from which the web client-module scan reads this package's `dsh.client` declaration.

The composition smoke also verifies lifecycle: removing this package from the profile's `dsh.profile.bundles` makes all plugin rows disappear (disable), and `dsh plugin remove dsh-fusion-mode` removes the dependency, the bundle registration, and every plugin row (uninstall).

> [!TIP]
> When `dsh` is not on PATH (for example, running DSH from a source checkout), replace `dsh` with `pnpm dsh`.

## Plugin Identifiers

| Item | Value |
| --- | --- |
| npm package | `dsh-fusion-mode` |
| publish directory | [`packages/bundle`](./packages/bundle) |
| bundle patch | [`packages/bundle/cordis.patch.yml`](./packages/bundle/cordis.patch.yml) |
| patch row ids | `dsh-fusion-mode-compat` / `dsh-fusion-mode-service` / `dsh-fusion-mode-client` |
| compatibility gate service | `dshFusionModeCompat` |
| host service | `dshFusionMode` |
| upgrade-lane switch | `DSH_FUSION_MODE_COMPAT=warn` (upgrade lane only) |
| Connection channel | `/dsh-fusion-mode` |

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
pnpm verify:all         # the full chain above minus compat:check
```

Verify one package on its own:

```sh
pnpm --filter @dsh-fusion-mode/contracts run typecheck
pnpm --filter @dsh-fusion-mode/host run build
pnpm --filter dsh-fusion-mode run build
```

## Documentation

- [CHANGELOG](./CHANGELOG.en.md)
- [Documentation overview](./docs/README.en.md)
- [Roadmap and progress ledger](./docs/roadmap/README.en.md) — M1–M9, G1–G9, current stage
- [Requirements baseline](./docs/requirements/dsh-fusion-mode.md) — REQ / BR / NFR / OQ / ASM / RSK / DEP
- [Acceptance criteria](./docs/requirements/dsh-fusion-mode-acceptance.md) — AC-01–18, S-01–08
- [System architecture and interface design](./docs/architecture/dsh-fusion-mode.md)
- [Architecture Decision Records](./docs/decisions/README.en.md)
- [DSH compatibility matrix](./docs/reference/dsh-compatibility-matrix.md) — verified releases, evidence, and limits
- [Traceability matrix](./docs/reference/dsh-fusion-mode-traceability.md)
- [Implementation and verification workflow](./docs/development/implementation-workflow.md)

Repository rules for Coding Agents are defined in [`AGENTS.md`](./AGENTS.md).

## Known Limitations

- **Collaboration behavior is not implemented**: `packages/host` only provides the placeholder `dshFusionMode` service and the compatibility verdict, and the `packages/client` `apply` is empty.
- **Limited verification platform**: only macOS arm64 has been verified; Windows/Linux, a real Web boot, real models, and native Agent behavior are unverified.
- **`0.2.2-rc.1` evidence scope**: only install, load, disable, and uninstall of the packed artifact; the full unit/native matrix was not run there.
- **Unreleased**: the npm package is not published and no GitHub Release exists; the first usable version number awaits M1 project confirmation.
- **Source installs must build first**: `packages/bundle` has no `prepare` script, so `pnpm build` must run before `dsh plugin add`; installing raw source from GitHub is not supported yet.

## Contributing

1. Read [`AGENTS.md`](./AGENTS.md) (repository rules) and the [roadmap](./docs/roadmap/README.en.md) (current milestone and authorization boundary).
2. Branch from `main`; commit messages follow conventional commits.
3. Before opening a PR, all of the following must pass locally: `pnpm verify:all`, `pnpm compat:check`, `pnpm docs:check`.
4. Changes that affect behavior must update the corresponding documents under `docs/` in the same change; keep the bilingual READMEs in sync; add an ADR for engineering decisions with trade-offs.
5. Hard constraint: **do not modify any package in the upstream repository (deepseek-harness)**.

## License

[MIT](./LICENSE)

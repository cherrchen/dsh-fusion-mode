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

> **Current status: design baseline and project-approval stage (`v0.0.0`, unreleased).** Collaboration behavior is not implemented yet. `src/` is currently a runnable plugin skeleton: a compatibility gate, a host service row, and a browser client-graph anchor with an empty client `apply`. See the [roadmap](./docs/roadmap/README.en.md) for implementation order, entry conditions, and stage gates.

## Current Boundaries

- **Documentation baseline**: requirements, architecture, acceptance criteria, the decision baseline, and the traceability matrix are organized under [`docs/`](./docs/README.en.md) (2026-11-28).
- **Technical baseline**: the documents target DSH `0.2.3-alpha.2` (commit `4b399c39a6d1479cd84ca591b4d7c88e24d38a96`); **the current code and compatibility allowlist still verify `0.2.1-rc.2`**. M1 switches and verifies the baseline against the pinned source (OQ-001). Until then, the tool names, TypeScript types, and database tables in the documents are engineering design contracts, not implemented or verified APIs.
- **Explicitly out of scope**: user editing of the Global Plan, communication pools crossing Lead Sessions, a third monitoring/summarizing agent, parallel Sidekicks, and more. The full exclusion list is in the [requirements baseline](./docs/requirements/dsh-fusion-mode.md).

## Requirements

| Scenario | Requirement |
| --- | --- |
| As a plugin user | The current allowlist supports only DSH `0.2.1-rc.2` (exact match, not a range); install via `dsh plugin`, with no local Node toolchain |
| From source | Node.js `^22.19.0 || >=24`; pnpm `11.25.0` (corepack recommended); the development DSH pin is `0.2.1-rc.2` |

## Quick Start

```sh
git clone https://github.com/cherrchen/dsh-fusion-mode.git
cd dsh-fusion-mode
export CI=true
pnpm install
pnpm verify:all
```

`pnpm verify:all` runs lint, typecheck, build, test, the composition smoke, the pack gate, and the packed smoke in order; the first run needs npm registry access. It verifies the **plugin skeleton and composition**, not the collaboration behavior that does not exist yet.

## Install and Verify the Composition

```sh
dsh plugin --profile web add /path/to/repo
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

> [!TIP]
> When `dsh` is not on PATH (for example, running DSH from a source checkout), replace `dsh` with `pnpm dsh`.

## Plugin Identifiers

| Item | Value |
| --- | --- |
| npm package | `dsh-fusion-mode` |
| bundle patch | [`cordis.patch.yml`](./cordis.patch.yml) |
| patch row ids | `dsh-fusion-mode-compat` / `dsh-fusion-mode-service` / `dsh-fusion-mode-client` |
| compatibility gate service | `dshFusionModeCompat` |
| host service | `dshFusionMode` |
| upgrade-lane switch | `DSH_FUSION_MODE_COMPAT=warn` (upgrade lane only) |
| Connection channel | `/dsh-fusion-mode` |

## Development Commands

```sh
pnpm compat:check       # allowlist / peers / dev pin / installed tree agree
pnpm lint               # oxlint
pnpm typecheck          # host + client faces, noEmit
pnpm build              # declarations + tsdown bundle (host ESM + browser client)
pnpm test               # vitest; asserts the BUILT lib/ artifacts, so build first
pnpm smoke              # smoke:compose, real `dsh plugin add` + --dump-config
pnpm pack:check         # tarball members, exports targets, patch-referenced modules
pnpm smoke:packed       # composition smoke against the packed tarball
pnpm docs:check         # documentation structure check
pnpm verify:all         # the full chain above minus compat:check
```

## Project Structure

```text
.
├── src/
│   ├── compat.ts                    startup gate (release allowlist and mixed-install verdicts)
│   ├── compat/dsh-version.ts        the compatibility contract: SUPPORTED_DSH_RELEASES, package lists, classification
│   ├── service.ts                   host service half (placeholder; collaboration behavior pending)
│   ├── client/                      browser half (empty apply; role views pending)
│   ├── contract.ts                  Connection channel shared by host and client
│   └── index.ts                     public-surface barrel; its no-op apply also backs the bare-name client anchor row
├── tests/                           compatibility verdicts, patch invariants, client-artifact shape
├── scripts/                         smokes, compatibility check, pack gate, upgrade flow, lefthook installer
└── docs/                            requirements, architecture, roadmap, decisions, plans, development, guide, reference, troubleshooting
```

## Documentation

- [CHANGELOG](./CHANGELOG.en.md)
- [Documentation overview](./docs/README.en.md)
- [Roadmap and progress ledger](./docs/roadmap/README.en.md) — M1–M9, G1–G9, current release state
- [Requirements baseline](./docs/requirements/dsh-fusion-mode.md) — REQ / BR / NFR / OQ / ASM / RSK / DEP
- [Acceptance criteria](./docs/requirements/dsh-fusion-mode-acceptance.md) — AC-01–18, S-01–08
- [System architecture and interface design](./docs/architecture/dsh-fusion-mode.md)
- [Architecture Decision Records](./docs/decisions/README.en.md)
- [Traceability matrix](./docs/reference/dsh-fusion-mode-traceability.md)
- [Implementation and verification workflow](./docs/development/implementation-workflow.md)

Repository rules for Coding Agents are defined in [`AGENTS.md`](./AGENTS.md).

## Known Limitations

- **Collaboration behavior is not implemented**: `service.ts` only provides the placeholder `dshFusionMode` service and the compatibility verdict, and the client `apply` is empty.
- **Code and documentation disagree on the DSH baseline**: the code verifies `0.2.1-rc.2`, while the documents target `0.2.3-alpha.2`. Do not assume the documented native interfaces work until M1 completes the switch and verification.
- **Exact-version allowlist**: when the host release is unlisted, or core packages mix releases, the gated service row does not start and the composition degrades to "plugin not installed".
- **Unreleased**: there is no user guide or troubleshooting entry yet; the first usable version number awaits M1 project confirmation.

## Contributing

1. Read [`AGENTS.md`](./AGENTS.md) (repository rules) and the [roadmap](./docs/roadmap/README.en.md) (current milestone and authorization boundary).
2. Branch from `main`; commit messages follow conventional commits.
3. Before opening a PR, all of the following must pass locally: `pnpm verify:all`, `pnpm compat:check`, `pnpm docs:check`.
4. Changes that affect behavior must update the corresponding documents under `docs/` in the same change; keep the bilingual READMEs in sync; add an ADR for engineering decisions with trade-offs.
5. Hard constraint: **do not modify any package in the upstream repository (deepseek-harness)**.

## License

[MIT](./LICENSE)

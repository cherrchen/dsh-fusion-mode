<div align="center">

# Changelog

[中文](./CHANGELOG.md) | English

</div>

This file records the user-visible changes of every **released** version.

- Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).
- Installation, supported upstream runtimes, and known limitations are in the [README](./README.en.md).
- Per-release implementation evidence, numbering, and release state live in the [roadmap progress ledger](./docs/roadmap/README.en.md#progress-ledger); GitHub Release bodies are generated from commit history by `scripts/release-notes.mjs` and are the complete raw list beyond this file.

## [Unreleased]

### Added

- pnpm workspace layout: `packages/contracts`, `packages/host`, `packages/client`, and the single published bundle at `packages/bundle`; each package typechecks and builds independently, and `tests/workspace.spec.ts` pins dependency direction and the absence of cycles.
- `docs/reference/dsh-compatibility-matrix.md`: actual verification results, evidence scope, and unverified items for DSH `0.2.2-rc.1` / `0.2.2-rc.5`.
- Renamed the project to `dsh-fusion-preset`: an out-of-tree plugin engineering base for heterogeneous Lead/Sidekick collaboration on DSH. It includes the three bundle rows (the `dsh-fusion-preset-compat` boot gate, the `dsh-fusion-preset-service` host service row, and the `dsh-fusion-preset-client` bare-package-name client-graph anchor), the host/client split build, the DSH compatibility code contract (exact-version allowlist, mixed/incomplete/unsupported verdicts, the `warn` upgrade lane), the composition smoke and pack gate, the CI / release / upgrade / diag workflows, lefthook local hooks, and the bilingual README / CHANGELOG.
- Documentation baseline: requirements, architecture, acceptance, decisions, and the traceability matrix moved into the nine `docs/` sections; the roadmap records milestones M1–M9 and the AC / S acceptance gates.

### Changed

- Raised the minimum Node.js version for the plugin and development toolchain to `24.22.3`, which provides `DatabaseSync.serialize()` for SQLite pre-migration backups.

- The DSH baseline is now a minimum target of `0.2.2-rc.1` and a development pin of `0.2.2-rc.5`, with Cordis `4.1.0` and Node `>=24.9.0`; the allowlist, peers, lockfile, CI matrix, upgrade script, and documentation moved together.
- The published package is now built from `packages/bundle`; tsdown inlines the private workspace packages, so the tarball has no private-package runtime dependency. `pack:check` and the smokes inspect only that artifact.
- The composition smoke now covers install, load, disable, and uninstall.

> Collaboration behavior is not implemented yet; `packages/host` and `packages/client` are still a runnable plugin skeleton. No collaboration capability or performance benefit is claimed before the M1 native-interface spikes (M1-A–D) pass.

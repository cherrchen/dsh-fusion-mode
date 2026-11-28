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

- Renamed the project to `dsh-fusion-mode`: an out-of-tree plugin engineering base for heterogeneous Lead/Sidekick collaboration on DSH. It includes the three bundle rows (the `dsh-fusion-mode-compat` boot gate, the `dsh-fusion-mode-service` host service row, and the `dsh-fusion-mode-client` bare-package-name client-graph anchor), the host/client split build, the DSH compatibility code contract (exact-version allowlist, mixed/incomplete/unsupported verdicts, the `warn` upgrade lane), the composition smoke and pack gate, the CI / release / upgrade / diag workflows, lefthook local hooks, and the bilingual README / CHANGELOG.
- Documentation baseline: requirements, architecture, acceptance, decisions, and the traceability matrix moved into the nine `docs/` sections; the roadmap records milestones M1–M9 and the AC / S acceptance gates.

> Collaboration behavior is not implemented yet; `src/` is still a runnable plugin skeleton. No collaboration capability or performance benefit is claimed before the M1 native-interface spikes (M1-A–D) pass.

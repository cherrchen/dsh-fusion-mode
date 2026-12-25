<div align="center">

# SP-01 Native Model Selector Isolated PoC

[中文](./README.md) | English

</div>

This directory is the isolated runtime evidence harness for **FC-06 / SP-01**. It is **test infrastructure**, not M8-B product code, and must never be installed into a production profile.

It answers one question only: on the **exact DSH `0.2.2-rc.5`** release, can Fusion mount Lead / Sidekick entries into the native model menu through the real native registration mechanism, and can a real Chromium observe menu rendering, independent per-role configuration, zero pollution of ordinary Sessions, an unchanged native trigger and permission selector, an unbroken other-plugin extension, keyboard/dismiss/focus semantics, unload restoration, and zero real provider requests.

## Contents

| File | Purpose |
| --- | --- |
| `run.mjs` | Runner: one isolated `DSH_HOME` per composition, installs the reference Fusion tarball and the PoC bundle, boots the real Web Host, owns the Managed Browser / RunContext / Lease, runs the standard and fusion compositions serially, removes the PoC bundle last to observe the live unload, then writes evidence and cleans up |
| `drive.mjs` | Browser driver: observes and operates the real DOM over CDP only; writes checks and screenshots for the `standard`, `fusion` and `after-remove` phases |
| `poc-bundle/` | Installable PoC bundle (`dsh-fusion-sp01-poc`): one bare-name loader row plus a hand-written `window.__ModuleLoader__` client module that registers three `conversation.input.model.options` entries and a `shell.overlay` secondary panel, and submits selections through the production `/fusion route` trusted command |

The PoC does not modify `packages/`, `package.json`, `pnpm-lock.yaml`, the SQLite schema, the projection wire, or the handoff contract.

## Prerequisites

- Exact DSH `0.2.2-rc.5` (the `node_modules/@deepseek-ai/dsh` installation).
- Node `>= 24.9.0` (measured `v24.18.0` in this round).
- Google Chrome at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` (the M7 Managed Browser / RunContext / Lease harness).
- Reference Fusion tarball: the M8-A reference `/tmp/m8a-pack/dsh-fusion-preset-0.0.0.tgz` (SHA-256 `9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e`) by default. `SP01_FUSION_TARBALL` selects another tarball; when neither exists the runner packs the current `packages/bundle/lib` (run `pnpm build:artifacts` first) and records the artifact source.

## Run

```bash
node scripts/poc/sp01/run.mjs
```

Optional environment variables:

- `SP01_FUSION_TARBALL`: Fusion tarball path.
- `SP01_EVIDENCE_ROOT`: evidence root (default `evidence/m8-a/sp01`, gitignored).

Evidence is written to `evidence/m8-a/sp01/<runId>/`: `run.json` (environment, artifact identity, per-item checks, CleanupOutcome), screenshots and `checks-*.json` under `standard/` and `fusion/`, the Host logs, and `capture.jsonl` (expected to stay empty).

## Scenarios and checks

**standard composition** (default preset `standard`): the PoC is installed and its entries are already registered on the ledger, yet an ordinary Session's native root menu must not render any Fusion entry; native Model / Effort rows, the Agent Team switch and the native permission selector stay unchanged.

**fusion composition** (default preset `fusion`): the Fusion Lead Session's native root menu renders the three Fusion entries; the Lead and Sidekick panels open and select from the native model directory; `/fusion route` takes effect and updates the role configuration through the native projection; the native trigger label reflects the Lead's live selection; the two roles are independent; `ArrowDown` / `Escape` reach the injected entries; permission-selector semantics stay unchanged; Fusion's own controls and the Agent Team switch remain; no provider request is issued.

**Configuration-authority observation**: set the Lead model through the Fusion Lead panel, then pick another model through the **native Model row**. The native live model changes while the Fusion routing snapshot does not follow; picking through the Fusion row again restores the native trigger label. This observes that a single configuration authority does **not** hold through the rc.5 native menu structure; it is a negative finding reported to the maintainer, not a PoC pass criterion.

**after-remove**: run the real `dsh plugin --profile web remove dsh-fusion-sp01-poc` against the running Host, observe the live unload on the same page (the diagnostics face disappears, no entry remains), reload the page, and confirm the client graph no longer serves the PoC bundle and the native menu is restored.

## Result of this round (2026-12-03, this repository environment)

A full real DSH `0.2.2-rc.5` Web Host + real Chromium run: **75/75 checks passed**, CleanupOutcome `VERIFIED_CLEAN`, zero provider requests in every phase. The authoritative evidence is the gitignored `evidence/m8-a/sp01/2026-12-03T10-13-09-628Z/`; per-item judgement and limitations are in the [M8-A FC-06 / SP-01 report](../../../docs/reference/m8-sp01-native-model-selector-poc.md).

## Limitations

- The PoC panel is a P3 visual replication (it reuses the `MenuSurface` material and theme tokens), not a reuse of the `ModelSelect` component, which is not exported from the package entry.
- Entry visibility is decided inside the component from the Session's `fusion` projection; Slot registration has no Session predicate, matching capability matrix §3.1.
- The production `/fusion route` authority semantics are unchanged; the PoC only calls it.
- This PoC does not cover M8-B implementation, Host restart after removal, or a final menu architecture; the final architecture is **PENDING MAINTAINER APPROVAL**.

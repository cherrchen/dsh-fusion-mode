<div align="center">

# Agent Note: The DSH Compatibility Contract

[中文](./dsh-compat-contract.md) | English

</div>

This repository turned "which upstream releases this plugin supports" into a code contract. This note records the pitfalls a future Agent is most likely to hit.

## Single source of truth

`SUPPORTED_DSH_RELEASES` in `packages/host/src/compat/dsh-version.ts`. It, every `@deepseek-ai/dsh*` entry in `peerDependencies` (an `a || b` exact-version or), the `devDependencies` development pin, and the actually installed tree in `node_modules` must **agree in all four places**; `pnpm compat:check` (`scripts/check-dsh-compat.mjs`) fails on any drift, and CI runs it before lint.

The current allowlist is `['0.3.0-rc.4']`: `0.3.0-rc.4` is both the minimum supported release and the development pin (full matrix); the whole `0.2.2` line (rc.1–rc.5) is retired from formal support, and the other `0.3.0` RCs (rc.1–rc.3, rc.5) were never verified per-version and stay off the allowlist. The Node floor is `>=24.22.3`; Cordis is `4.2.1`. Evidence and limits are in [`docs/reference/dsh-compatibility-matrix.md`](../../docs/reference/dsh-compatibility-matrix.md).

## How the gate affects tests

`dsh-fusion-mode-compat` is the first row in `packages/bundle/cordis.patch.yml`; the `dsh-fusion-mode-service` row carries `inject: ['dshFusionModeCompat']`. Cordis will not start a row whose injected service is missing — so on a refused verdict the service row does not exist and the composition degrades to "plugin not installed". In a spec, `await mountCompat(ctx)` (`tests/support/compat.ts`) must run before mounting a gated row, otherwise you get the misleading `ctx.get('…') is undefined` — that is the gate working, not a bug.

## Adapter-layer rules

- Version differences live only in `packages/host/src/compat/`; business code makes no version checks.
- Probe **structure**, never version strings: which export exists, whether the return is thenable, which method name is present.
- Optional packages come in two classes: `RUNTIME_OPTIONAL_PACKAGES` (packages this plugin actually `import()`s at run time — a copy inside the plugin's own root still testifies) and `HOST_SERVICE_PACKAGES` (consumed only as host-mounted services/types — only a copy outside the plugin's root testifies). Letting a host-service package testify wrongly makes a `link:` install read this repo's own devDependencies as the host's release and verdict a coherent host as `mixed`.
- Optional peers are consumed through dynamic `import()` only, never a static value import; "package absent" and "package present but failed to evaluate" are different diagnoses and must not be collapsed.

## The upgrade lane

`upgrade.yml` runs the full matrix weekly on a candidate release under `DSH_FUSION_MODE_COMPAT=warn`:

- **The upgrade lane is its only legitimate caller.** Production deployments, user-facing docs, and making a red check go away are not.
- `warn` relaxes `unsupported` only; `mixed` and `incomplete` remain fail-closed.
- A green run is evidence a candidate *could* be supported, never the authorization. Promotion means a human edits `SUPPORTED_DSH_RELEASES` + `peerDependencies` and lands it as a reviewed change.

Local reproduction: `node scripts/upgrade-dsh.mjs <version>` (repin) → `pnpm install --no-frozen-lockfile --config.minimumReleaseAge=0` → `DSH_FUSION_MODE_COMPAT=warn pnpm verify:all` → restore with `git checkout -- package.json pnpm-workspace.yaml pnpm-lock.yaml`. **Careful**: the restore command reverts those three files to HEAD entirely — commit or stash any uncommitted manifest changes before running an upgrade probe.

## Quiet pitfalls

- **`pnpm verify:all` excludes `compat:check` on purpose**: the upgrade lane must run the full matrix on an unlisted release. CI runs it separately before lint; check contract integrity locally with `pnpm compat:check`.
- **`pnpm test` depends on `pnpm build`**: `tests/client-bundle.spec.ts` asserts the built `packages/bundle/lib/client.js` bytes; build output is not in git, so a clean checkout must build first.
- **Cordis follows the dsh pin**: `upgrade-dsh.mjs` repoints the cordis dev pin to the exact floor the candidate `dsh` declares — two cordis copies in one tree break module-local Symbol identity and silently break tool scheduling.
- **The plugin root in the monorepo**: in an installation it is `packages/bundle`; from source tests the resolver walks up to the pnpm workspace root so the root `devDependencies` are not mistaken for a host copy and reported as `mixed`.
- **The client anchor row mounts the bare package name**: `dsh-fusion-mode-client`'s `name` is `dsh-fusion-mode` (not a subpath) — the upstream client graph reads `dsh.client` only from bare-name rows.

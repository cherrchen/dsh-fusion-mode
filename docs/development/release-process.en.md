<div align="center">

# Release Process

[中文](./release-process.md) | English

</div>

> Status: operating procedure (M8-F, 2026-12-23). This document is the single current source for how `dsh-fusion-preset` is released; the decision background and maintainer rulings live in the [decision package](../reference/m8-f-release-decision-package.md), and the implementation plan is the [completed plan](../plans/completed/2026-12-22-m8-f-release-engineering.md) (M8-F = COMPLETED / MAINTAINER ACCEPTED, 2026-12-24; archived).
>
> **Authorization boundary**: the real first release (`v0.0.0`) stays unauthorized until after M8-G. This document describes implemented machinery; until first-release authorization is granted, no `v*` tag may be pushed, no npm publish may be executed, and no GitHub Release may be created.
>
> **Version semantics (`0.x`)**: minor and patch releases in `0.x` may contain breaking changes; no stable API is promised.

## 1. Design principles

1. **One artifact**: the entire pipeline produces exactly one tarball. The candidate job packs once, runs every gate against it, and writes the receipt; the publish job downloads the same file (digest-verified) and never repacks.
2. **YAML is a thin shell**: workflows orchestrate; every decision lives in `scripts/*.mjs`, testable and exactly coverable locally.
3. **Read-back reconciliation, never repair**: before every subsequent mutation — including the public commit point of publishing the GitHub Release — the orchestrator reads the real state of npm and GitHub back and verifies it structurally (bytes, dist-tag, trusted publisher, the full provenance chain). Every anomaly is **human judgment** (`manual`/`conflict`); the pipeline never repairs after the fact (no post-hoc `npm dist-tag` mutation is allowed).
4. **Pushing the tag is the authorization**: the maintainer's deliberate act of pushing a `v*` tag is itself the explicit release authorization; there is no environment approval and no digest-comment mechanism.
5. **A release is never preempted**: release concurrency keeps `cancel-in-progress: false` — a retriggered run queues behind the in-flight one instead of killing a publish mid-flight.

## 2. Pipeline topology

```
guard ──→ verify ──→ candidate ──→ publish
(seconds)  (full CI)   (pack+prove)   (orchestrator)
```

| Job | Responsibility | Key constraints |
| --- | --- | --- |
| `guard` | a dispatch on a non-tag ref fails in seconds | pure shell, no actions |
| `verify` | reuses every `ci.yml` gate through `workflow_call` | the same lint/typecheck/build/test/smoke/docs as main |
| `candidate` | full-history checkout → coherence checks → install → build → **pack once** → every `--tarball` gate on the same tarball → tiered vulnerability audit (JSON report) → SBOM → release notes → receipt (asset inventory + SBOM/NOTICE digests and generator versions + verification summary + provenance expectation) → byte-for-byte control repack comparison → receipt verification → per-file digest handoff for tarball/SBOM/receipt/notes | pinned `ubuntu-24.04` image; **no dependency cache anywhere** |
| `publish` | verifies every downloaded file digest → verifies the remote tag still points at this commit → runs `scripts/release-publish.mjs` (validates receipt structure, tag/commit, tarball and SBOM digests before the recovery orchestrator) | `contents: write` + `id-token: write`; **no install, no build, no pack, no pnpm**; `NODE_AUTH_TOKEN` is never set |

Coherence checks (inside candidate, all of them before any remote mutation):

- the tag must equal `v` + the `packages/bundle/package.json` version;
- the commit the tag resolves to must equal the checkout commit;
- `scripts/release-prepare.mjs` proves input coherence: bilingual changelog sections, lockstep versions and more;
- `scripts/security-audit.mjs` applies the tiered gate to the current advisory inventory: shipped runtime closure moderate+ is a hard failure (fixes only); peer-host critical/high must be covered by unexpired maintainer exceptions in `security/audit-exceptions.json`; dev/test is report-only. An explicit triage is required before the first release (8 blocking exceptions are registered today with expiry `2027-06-30`; once expired the gate fails closed).

## 3. Regular releases (`v0.0.1` onward, fully automated)

Prerequisites: the trusted publisher is configured (see §5), the first-release bootstrap is complete (see §4), and `security/audit-exceptions.json` covers every current peer-host critical/high advisory without expiry.

1. Finish release preparation on `main`: update the `CHANGELOG.md` / `CHANGELOG.en.md` sections for the new version; bump `packages/bundle/package.json` (honoring the lockstep rules); confirm `node scripts/security-audit.mjs` passes; local `pnpm verify:all` fully green.
2. Push the preparation commit to `main`.
3. Create and push the tag on the prepared commit: `git tag vX.Y.Z <commit> && git push origin vX.Y.Z`.
4. The pipeline runs automatically: guard → verify → candidate → publish. In publish, the orchestrator: classifies read-only → creates the draft GitHub Release (with release notes) → uploads every asset (tarball / SBOM / receipt) → npm publish (trusted publishing produces provenance automatically) → read-back verifies bytes/integrity/provenance/dist-tag (any finding stops at manual before the public commit point) → publishes the Release → reconciles the final read-back.
5. A green run means the release is genuinely out there. Inspect the machine-checkable report in the run's `publish-report` artifact (`expectedProvenance`, `provenanceExemption`, `mutations` counts completed mutations only, `attempts` records every attempt including thrown ones).

## 4. First-release bootstrap (`v0.0.0`, one-time manual sequence)

The first version is the single exception: trusted publishing cannot be configured while the package does not exist, so `v0.0.0` is published manually by the maintainer — the same tarball — and it carries **no provenance/trusted publisher**. That is a publicly recorded, hard-coded exception limited to exactly version `0.0.0`.

0. Prepare the first-release inputs first: add `## [0.0.0]` sections to `CHANGELOG.md` and `CHANGELOG.en.md` (otherwise `release-prepare` in candidate necessarily fails), confirm `security/audit-exceptions.json` covers the current advisories without expiry (`node scripts/security-audit.mjs` passes), and make local `pnpm verify:all` green.
1. The maintainer pushes the `v0.0.0` tag → the pipeline runs guard + verify + candidate (one tarball, every gate, the receipt).
2. The orchestrator recognizes the absent package during read-only classification as the bootstrap condition and **stops cleanly** with the structured `bootstrap-required` outcome (it never attempts the doomed OIDC publish); the red run is **expected behavior**. If a draft GitHub Release was already created, it stays draft/private and can be adopted by later recovery.
3. The maintainer downloads the candidate artifact + receipt from that run, verifies the digest locally, and publishes **the same tarball file** with interactive npm credentials:
   ```bash
   npm publish /absolute/path/dsh-fusion-preset-0.0.0.tgz --access public
   ```
   Never repack, never alter the file; immediately after publishing, read back and compare: `npm view dsh-fusion-preset@0.0.0 dist.integrity` must equal the receipt's integrity.
4. Create the trusted publisher once the package exists (see §5). **The timing constraint**: a new configuration expires unless a first successful OIDC publish completes within 2 days, and the `v0.0.0` GitHub Release recovery (step 5) involves no npm publish — the real first OIDC publish is `v0.0.1`. Create the configuration within 2 days of the intended `v0.0.1` release; there is no need to do it on the `v0.0.0` day itself.
5. Complete the `v0.0.0` GitHub Release through a recovery dispatch: Actions → Release → Run workflow → **select the `v0.0.0` tag as the ref** (not main) → run. The orchestrator reads the npm exact match back and never republishes; it only completes the Release side, adopting the existing draft if there is one.
6. From `v0.0.1` onward the fully automated flow of §3 applies. Optional hardening (strongly recommended by npm, a one-time click, no effect on the flow): after `v0.0.1` succeeds, enable "Require two-factor authentication and disallow tokens" in the npm package settings.

## 5. npm trusted publisher configuration guide

Where: npmjs.com → package `dsh-fusion-preset` → Settings → Trusted Publishers (or the `npm trust` CLI). The parameters **must be exact**:

| Field | Value |
| --- | --- |
| Owner / Repository | `cherrchen` / `dsh-fusion-preset` |
| Workflow filename | `release.yml` (the bare filename, no path) |
| Environment | **empty** (this design has no environment) |
| Direct `npm publish` | allowed |
| Post-hoc `npm dist-tag` | **not granted** |

Key facts:

- A new configuration expires unless a first successful publish completes within **2 days**; an expired configuration cannot be edited, only deleted and recreated.
- Trusted publishing produces provenance automatically for public repositories + public packages on GitHub Actions; no explicit `--provenance` is needed.
- The workflow job must hold `id-token: write`; the `NODE_AUTH_TOKEN` environment variable **must never appear** (even empty, it breaks the OIDC exchange).
- The npm `11.x` bundled with Node `24.x` satisfies the minimum version; nothing extra is installed.

## 6. Recovery operations

The single entry point after any failure or interruption: **Actions → Release → Run workflow → select the target tag as the ref → run**.

- **The workflow ref must be the target tag**. A dispatch on main dies in the guard within seconds (non-tag ref); picking the wrong tag is rejected by the tag↔commit↔manifest coherence checks.
- Recovery is **idempotent**: the orchestrator first classifies the real world read-only, then fills exactly the gaps the state machine decides. Completed parts (an exact version already on npm, a published Release, uploaded assets) are never re-mutated.
- Typical scenarios:

| Scenario | Orchestrator behavior |
| --- | --- |
| First run, the world is empty | create draft → upload assets (tarball / SBOM / receipt) → npm publish → read-back verification → publish Release → final reconcile |
| Interruption after the publish (SIGKILL/power loss/runner loss) | reads back npm exact → skips publish → completes the GitHub side |
| A repeated run of a finished release | everything exact → **zero mutations**, outcome `noop` |
| The same version with different bytes already on npm | outcome `conflict`, zero mutations, human judgment |
| Package absent (exactly `v0.0.0`) | outcome `bootstrap-required`, see §4 |
| Package absent for a non-`0.0.0` version | outcome `manual` (only the bootstrap version may stop cleanly) |
| Release published but npm lacks the version | outcome `conflict` (external ordering anomaly, zero mutation) |

## 7. Failure handling (outcome → action)

Every publish run writes the machine-checkable `publish-report.json` (uploaded as the `publish-report` artifact, retained 90 days). What the outcomes mean and what to do:

| Outcome | Meaning | Action |
| --- | --- | --- |
| `released` | this run completed the release; final reconciliation is green | nothing; archive the report |
| `noop` | the world was already exact; zero mutations | nothing; the release is complete |
| `bootstrap-required` | first-release condition, see §4 | perform the manual bootstrap sequence |
| `conflict` | the remote side carries the same version/tag with **different bytes**, or a published Release contradicts the npm state | **never force over it**. Investigate where the remote content came from; if a re-release is genuinely needed, bump the version and use a new tag |
| `manual` | the read-back found structural anomalies (missing provenance fields, dist-tag divergence, missing signatures, …) | read the findings in the report item by item; once resolved, recovery-dispatch on the target tag |
| `preflight-failure` | local asset/receipt/tag coherence preflight failed | a local problem with zero remote mutations; fix and rerun |

The key invariant: **the orchestrator never repairs an anomaly into a success** — it reports facts and stops. A red run is not the pipeline failing; it is the pipeline refusing correctly.

## 8. Supply-chain security model (summary)

- Every external action pins a full 40-character commit SHA plus the `# vX.Y.Z` readability comment; `scripts/check-workflow-security.mjs` enforces it in CI (four rule families: pins, permissions, triggers, release topology); Dependabot proposes action updates weekly.
- candidate/publish run on the pinned `ubuntu-24.04` image; **dependency caches are forbidden** inside the release supply chain (the artifact must never owe its bytes to cache correctness).
- The OIDC publish job holds minimal permissions (`contents` + `id-token`) and installs nothing — the orchestrator it runs depends only on the Node standard library and the npm CLI itself.
- The SBOM (CycloneDX 1.6, strictly schema-validated, deterministic output) is released as a **GitHub Release asset** and is **never embedded in the tarball**; `NOTICE` covers every shipped-closure dependency and ships inside the tarball; the vulnerability audit is tiered (shipped moderate+ hard gate / peer-host critical-high require unexpired exceptions / dev-test report-only) and runs weekly through `.github/workflows/security-audit.yml`, uploading a report artifact.
- The artifact receipt records a multi-layer identity (compressed/uncompressed/member/key-member digests plus the SHA-512 integrity), the full release asset inventory, the SBOM/NOTICE SHA-256 digests and generator versions, the verification summary (gates + security audit), and the provenance expectation (the `v0.0.0` manual-bootstrap exception is recorded explicitly); a third party can independently recompute it from the receipt.
- The OIDC publish job's actions and commands are restricted by the static policy checker (full `uses:` syntax coverage, `write-all` rejected, build/install/pack tools forbidden, `node` only for the publish driver, and a mandatory guard ↔ verify ↔ candidate ↔ publish chain with remote tag verification).

## 9. E4 operational validation checklist (executed against the real release)

The following evidence can only be produced against the real npmjs/GitHub; the local Verdaccio/double matrix **substitutes none of it**. Verify and archive item by item on the first release (and every release):

1. `npm view dsh-fusion-preset@<version> dist.integrity` equals the receipt's integrity;
2. the SHA-256 of the tarball bytes downloaded from the registry equals the receipt's compressedSha256;
3. `dist-tags.latest` points at the released version;
4. `_npmUser.trustedPublisher.id` is `github` (except the `0.0.0` exception);
5. the subject sha512 decoded from the attestation payload equals the hex form of the artifact integrity;
6. the attestation's workflow repository/path/ref/gitCommit equal this repository, `.github/workflows/release.yml`, `refs/tags/<tag>` and the release commit respectively;
7. the GitHub Release carries all three assets (tarball / SBOM / receipt) with digests matching the receipt asset inventory;
8. a repeated dispatch (recovery) produces a zero-mutation `noop`;
9. the publish-report's outcome/finalState agree with reality: `mutations` lists completed mutations only, `attempts` records every attempt (including thrown ones).

The orchestrator performs the read-back verification of items 1–7 automatically on every run (failure means `manual`/`conflict`); this checklist is the independent human re-verification path at acceptance time.

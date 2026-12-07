# M8-B3-R4 Historical Object Ledger (DEC-B3-15 / DEC-B3-16)

| Property | Value |
| --- | --- |
| Status | **ACCEPTED HISTORICAL EXCEPTION / R4 EVIDENCE**; closes the R3 "11 unverified" governance item, not the final M8-B UI acceptance |
| Date | 2026-12-07 |
| Decision authority | **DEC-B3-15** (exact historical invalid-anchor exception) and **DEC-B3-16** (scope identity split) |
| Accepted baseline | `scripts/coverage/baseline.accepted.json`, run `caa03602-b465-453f-a352-ac8f347dba6a`, base revision `21d0272fd6a2beeba0c150e9f38083a86e1f9590`, SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` |
| Machine-readable ledger | [`scripts/coverage/historical-exceptions.json`](../../scripts/coverage/historical-exceptions.json) |
| Predecessor | [m8-b3-r3-historical-object-ledger.md](./m8-b3-r3-historical-object-ledger.md) |

## 1. Verdict

The 11 historical comparison identities recorded by the R3 ledger are confirmed as the complete unmapped set. They are **invalid current comparison keys, not invalid baseline provider objects**: every one of the 11 is derived by exact line translation from a covered object that the accepted baseline really measured, and every baseline object is valid at the accepted base revision.

The R3 ledger's root-cause statement ("Type D engineering provider-anchor defects" whose baseline positions do not describe executable objects) is **corrected here**: the ledger rows inspected the *translated* tuple coordinates as if they were baseline coordinates. The real defect is in the historical comparison layer:

- the baseline object positions are executable and covered;
- line-only translation moves the source anchor correctly;
- the translated key is absent from the candidate provider map because **branch location indices are not translated** (inserted sibling operands renumber the candidate locations) and because a **zero-count insertion at a statement's end line** extends the real provider statement span while the translated end line stops before the inserted operands.

Result:

```text
11 identified / 0 legally remapped
baseline objects: 11/11 valid and covered
disposition: DEC-B3-15 exact historical invalid-anchor exception (accepted)
coverage:check verdict with the ledger applied: PASS WITH EXPLICIT HISTORICAL EXCEPTION
without the ledger: DIAGNOSTIC-ONLY, unverified = 11
```

No baseline, scope manifest, bootstrap exception, product source or provider was changed.

## 2. Independent verification method

1. **Accepted baseline identity**: `scripts/coverage/baseline.accepted.json` SHA-256 `38f2d170…` (1,308,202 bytes), run `caa03602-b465-453f-a352-ac8f347dba6a`, source identity `57c7b375…`, scope fingerprint `f13792f5…`, per-file digest of `packages/client/src/stats.ts` = `b30acb3af4d9b566c859cd23e8f8e78cd6a6518de6f189306a40728a9046c101`.
2. **Base source snapshot**: `git show 21d0272:packages/client/src/stats.ts` (739 lines). Every baseline object key below is present in `baseline.accepted.json → domains.product.files["packages/client/src/stats.ts"].objects.covered[metric]`.
3. **Candidate provider object location**: the historical candidate is the R2 formal run `54d6131b-ed44-41a4-8c55-57f2beb5d6ba`, `coverage-final.json` under `.work/m8-b3/r2-formal-coverage-final2/`. `packages/client/src/stats.ts` is byte-identical to the current worktree source (867 lines), so the same object positions are the current corresponding code.
4. **Translation reproduction**: `buildComparisonPlane` was reproduced with the real Git hunks from `21d0272 → worktree` (31 hunks for `packages/client/src/stats.ts`); it emits exactly these 11 keys. The candidate provider map was then searched for the identical source line: every translated location line exists, but under a different branch location index or inside a longer statement span.

## 3. Correction to the R3 ledger

| R3 statement | Verified fact |
| --- | --- |
| "Baseline key `252:2:258:null` starts at base line 252" | `252:2:258:null` is a **translated candidate coordinate**, not a baseline key. Its baseline key is `206:2:212:null` (base line 206 = `return figures.turns !== undefined`, end line 212 = last `||` condition). |
| "base line 445 is the `setView` documentation comment" | `445` is a translated candidate line; the baseline branch is anchored at base line `370` and its location at base line `378`. |
| "the baseline position is not executable" | All 11 baseline objects are executable, covered provider objects at the accepted base revision. The absent identity is the translated key. |
| "engineering provider-anchor defect" | The defect is in historical **translation**: branch location index and statement end-line boundary are not carried across inserted operands. |

This correction does not weaken the exception: the exact tuples that are absent from the candidate map are the same 11 identities, and they remain unrepresentable without a fuzzy fallback. It changes the evidence classification from "invalid baseline anchor" to "invalid translated comparison anchor bound to a valid baseline object".

## 4. Eleven-row ledger

All rows: file `packages/client/src/stats.ts`; baseline location `scripts/coverage/baseline.accepted.json → domains.product.files["packages/client/src/stats.ts"].objects.covered[metric]`; classification `translated-branch-location-index-drift` (branches) or `translated-end-line-insertion-boundary` (the statement).

| # | Metric | Exception tuple (translated, absent) | Baseline object (covered) and base source | Candidate provider object / current code | Why the translated tuple is invalid |
| --- | --- | --- | --- | --- | --- |
| 1 | statements | `252:2:258:null` | `206:2:212:null`; `hasAnyData` return expression, base 206–212 | `252:2:262:null`; current `stats.ts` 252–262 | Hunk `@@ -212,0 +259,4 @@` inserts four `||` conditions at the statement end line; the real span grows to 262 while the translated end line stays 258. |
| 2 | branches | `445:binary-expr:8:457:7` | `370:binary-expr:8:378:7`; `sameFigures` operand `left.model === right.model` | `445:binary-expr:12:457:7`; current 457 | Four `sameOptional` operands inserted before the model comparison renumber locations; index 8 → 12. |
| 3 | branches | `445:binary-expr:9:458:7` | `370:binary-expr:9:379:7`; `left.hasData === right.hasData` | `445:binary-expr:13:458:7`; current 458 | Same renumbering; index 9 → 13. |
| 4 | branches | `478:binary-expr:4:488:7` | `389:binary-expr:4:393:7`; `left.sidekickSessions === right.sidekickSessions` | `478:binary-expr:10:488:7`; current 488 | Six comparisons inserted before it (`sidekickIdentityCount`, `samePerformanceCoverage`, four `roleCoverage`); index 4 → 10. |
| 5 | branches | `478:binary-expr:5:489:7` | `389:binary-expr:5:394:7`; `sameStrings(left.models, right.models)` | `478:binary-expr:11:489:7`; current 489 | Same insertion set; index 5 → 11. |
| 6 | branches | `478:binary-expr:6:491:7` | `389:binary-expr:6:395:7`; `left.cacheHitRatio === right.cacheHitRatio` | `478:binary-expr:13:491:7`; current 491 | Six inserted comparisons plus `sidekickModels`; index 6 → 13. |
| 7 | branches | `478:binary-expr:7:492:7` | `389:binary-expr:7:396:7`; `left.generationRate === right.generationRate` | `478:binary-expr:14:492:7`; current 492 | Index 7 → 14. |
| 8 | branches | `478:binary-expr:8:493:7` | `389:binary-expr:8:397:7`; `left.coverage === right.coverage` | `478:binary-expr:15:493:7`; current 493 | Index 8 → 15. |
| 9 | branches | `478:binary-expr:9:494:7` | `389:binary-expr:9:398:7`; `left.partial === right.partial` | `478:binary-expr:16:494:7`; current 494 | Index 9 → 16. |
| 10 | branches | `478:binary-expr:10:495:7` | `389:binary-expr:10:399:7`; `left.missing.sessions === right.missing.sessions` | `478:binary-expr:17:495:7`; current 495 | Index 10 → 17. |
| 11 | branches | `478:binary-expr:11:496:7` | `389:binary-expr:11:400:7`; `sameStrings(left.missing.metrics, right.missing.metrics)` | `478:binary-expr:18:496:7`; current 496 | Index 11 → 18. |

The "current corresponding code" column names the existing current source position. The exception does **not** substitute these provider keys into the comparison: they are recorded evidence for the classification, never a replacement baseline identity.

## 5. Machine-readable ledger (DEC-B3-15)

Path: `scripts/coverage/historical-exceptions.json`.

```json
{
  "schemaVersion": 1,
  "kind": "historical-unverified-exceptions",
  "decision": "DEC-B3-15",
  "status": "ACCEPTED",
  "baseline": {
    "label": "ACCEPTED",
    "path": "scripts/coverage/baseline.accepted.json",
    "sha256": "38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459",
    "runId": "caa03602-b465-453f-a352-ac8f347dba6a",
    "baseRevision": "21d0272fd6a2beeba0c150e9f38083a86e1f9590",
    "coverageSourceFingerprint": "57c7b3752ed42e3c3923505b9b00c22f4dddae2792f4e14572fb0b9ba80ac913",
    "scopeManifestFingerprint": "f13792f5da2e211df5bf8140bfdbc25bacd17c556aa48a7268c26121b87bdf69",
    "historicalObjectUniverseFingerprint": "417318a9cc4f9a641e847f9ab125be8d93b4dd2636f7b37ff090eae996bb0dc6",
    "fileSha256": { "packages/client/src/stats.ts": "b30acb3af4d9b566c859cd23e8f8e78cd6a6518de6f189306a40728a9046c101" }
  },
  "counts": { "exceptions": 11 },
  "exceptions": [
    {
      "file": "packages/client/src/stats.ts",
      "metric": "statements",
      "key": "252:2:258:null",
      "baselineKey": "206:2:212:null",
      "classification": "translated-end-line-insertion-boundary",
      "baselineAnchor": "hasAnyData return expression (base 206:2 -> 212:null)",
      "currentProviderKey": "252:2:262:null",
      "evidence": "…"
    }
  ]
}
```

Binding rules enforced by `scripts/coverage/check.mjs`:

- The ledger applies only to the **accepted** baseline. The baseline file digest, run id, base revision, accepted source fingerprint, scope fingerprint, per-file source digest and the historical object universe fingerprint must all reproduce; otherwise the check is `IDENTITY-FAIL` (`historical-exception-invalid`).
- Every tuple must be an exact `(file, metric, key)` match against the observed unverified list. Files and keys carry no wildcard characters; the key in another file or under another metric is never exempted.
- Every tuple names a `baselineKey` that must be a covered object of the bound baseline, and the current Git hunks must translate exactly that baseline key to the recorded tuple. A tuple that no longer reproduces is refused instead of relaxed.
- Applying an exception only moves the exact tuple out of the unverified list. `regressions`, `anomalies`, `deletedObjects`, `addedObjects` and every newly observed unverified object are untouched. Raw counts stay visible: `coverageCounts.unverified` is the raw count, `acceptedInvalidHistoricalAnchors` the applied count and `unresolvedHistoricalObjects` the remaining count.
- The verdict is **`PASS WITH EXPLICIT HISTORICAL EXCEPTION`** (exit 0) only when the test execution gate and the formal eligibility gate are PASS, no identity/scope/regression/anomaly finding exists and every observed unverified object is exactly one of the accepted tuples. Without the ledger the same run is `DIAGNOSTIC-ONLY`.

## 6. Scope identity split (DEC-B3-16)

The old single `scopeManifestFingerprint` (raw manifest bytes) is still recorded as measurement identity in the run manifest, but historical pairing no longer refuses on a byte-level difference. Pairing now carries three separate identities:

| Identity | Meaning | Stability rule |
| --- | --- | --- |
| `scopePolicyFingerprint` | The declared policy rules: domains/roots/includes/excludes, planned declarations, out-of-language and non-source declarations, ignore policy, whole-repository audit categories. | Changes on any rule edit; reported as provenance. A policy change is accepted only when it is **additive for new files** and removes no rule that still covers a present historical file. |
| `scopeResolvedFingerprint` | The concrete per-domain included and excluded file sets resolved from the current worktree. | Changes with legal new files or deletions; recorded in the run manifest and the check result, not used as a historical refusal. |
| historical object universe | Every measured baseline file, its recorded source digest and every covered object key, digested as `historicalObjectUniverseFingerprint`. | Stable across legal new files; changes if the baseline itself changes. Historical files must stay classified in the same domain; a tracked deletion is recorded, not refused. |

Rules enforced during pairing:

1. The baseline-era manifest is reconstructed from the base revision (`git show <base>:scripts/coverage/scope.manifest.json`) and its digest must equal the baseline's recorded scope fingerprint. If the revision does not carry the manifest, the current bytes reproducing the recorded fingerprint is accepted as proof that the policy did not change; otherwise the comparison is refused (`baseline-scope-manifest-missing` / `baseline-scope-manifest-tampered`).
2. An include rule that still covers a present historical file must still be declared; removing or rewriting it is `scope-policy-rule-removed` and refuses the comparison. A rule may disappear together with every historical file it covered (a tracked deletion).
3. A current exclusion that hides a historical file is `historical-file-excluded`; a policy that no longer includes it is `historical-file-out-of-scope`.
4. A newly approved coverage ignore directive is `scope-ignore-policy-expanded`; a removed ignore-directive detection pattern is `scope-ignore-pattern-removed`.
5. Additive declarations for new files (new include patterns, new audit patterns, new planned declarations) are accepted and recorded as `scope-policy-additive-change`.
6. The run manifest still binds the exact bytes (`scopeManifestFingerprint`) plus the new policy and resolved fingerprints; a policy edit during measurement invalidates the run, so a sealed report always describes the policy it was measured with.

## 7. Verification performed

| Check | Result |
| --- | --- |
| Baseline object presence (11/11) | PASS |
| Translation reproduction with real `21d0272 → worktree` hunks (11/11) | PASS |
| Candidate provider line identity (11/11 locations exist under a different branch index / longer statement) | PASS |
| Exact tuple application on the real R2 report comparison | 11 accepted / 0 unresolved |
| Scope pairing on the real repository | `changed`, 0 problems, 1 additive policy note, 146 historical files = 145 present + 1 proven deletion |
| Whole-repository scope audit with the new ledger file | 593 files, 0 unclassified, 0 audit problems |
| `tests/engineering/coverage-historical-scope.spec.ts` | 11/11 PASS |
| `tests/engineering/coverage-historical-exceptions.spec.ts` | 16/16 PASS |
| `tests/engineering/coverage-identity.spec.ts` | 34/34 PASS |
| Coverage-related engineering suites (`coverage-*.spec.ts`) | 8 files / 230 tests PASS |
| Changed-code coverage of the R4 coverage-tooling files | **0 uncovered** in `check.mjs`, `run-manifest.mjs`, `baseline.mjs`, `collect.mjs` (private run `0ca86612-3bda-4b64-85ee-e0f53ae3dc08`, diff base `4f7f9477…`, diagnostic pipeline; remaining uncovered objects belong to `packages/host/src/service.ts` and the concurrent crash-harness library) |

## 8. Residual limitations

- The exception is bound to `packages/client/src/stats.ts` at the accepted baseline and base revision. Any further source movement in that file changes the translation hunks and invalidates the ledger (the check refuses it loudly; it never applies a stale exception).
- A new unmapped historical object outside these 11 tuples keeps the run at `DIAGNOSTIC-ONLY`; the exception cannot absorb it. R4 engineering edits under the coverage scope can legitimately create such objects, and a new formal coverage run must show whether the observed unverified set is still exactly these 11.
- The ledger does not repair the malformed historical data at its source; it records an explicit, maintainer-approved, exact-tuple exception for the accepted historical run. A future accepted baseline supersedes it. No fuzzy, nearest-line or nearest-expression fallback was added.

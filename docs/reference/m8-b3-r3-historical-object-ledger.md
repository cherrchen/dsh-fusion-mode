# M8-B3-R3 Historical Object Ledger

## Verdict

The 11 objects recovered in `.work/m8-b3/r3/historical-unverified-r2.json` are all **Type D: engineering provider-anchor defects**. Their baseline positions do not describe executable objects in the measured source. Source inspection identifies the intended objects, but an invalid start/end span cannot be repaired into a proven identity by line translation.

**11 identified / 0 legally remapped / 0 tool changes justified.** The historical comparison must remain `DIAGNOSTIC-ONLY` with these 11 unverified objects until the governance decision below is recorded. No baseline, scope manifest, bootstrap exception, or product source was changed.

## Evidence and identity rules

- Historical baseline: `scripts/coverage/baseline.accepted.json`, accepted run `caa03602-b465-453f-a352-ac8f347dba6a`.
- Historical base: `21d0272fd6a2beeba0c150e9f38083a86e1f9590`; its `packages/client/src/stats.ts` SHA-256 is `b30acb3af4d9b566c859cd23e8f8e78cd6a6518de6f189306a40728a9046c101`, matching the baseline entry.
- Recovered candidate: run `54d6131b-ed44-41a4-8c55-57f2beb5d6ba`, report `.work/m8-b3/r2-formal-coverage-final2/coverage-final.json`; source delta `.work/m8-b3/r3/r2-entry-working-tree.patch`.
- Current source: `packages/client/src/stats.ts`. Current line anchors below also occur in the R2 provider report.
- Mechanical translations use `translateObjectKey` with the real `git diff --unified=0 21d0272 -- packages/client/src/stats.ts` hunks. Intended identities are recorded only from source structure, never substituted into the comparison.
- Types: **A** = a valid historical object preserved but not mapped through structural change; **B** = a valid historical object superseded by an approved contract change; **C** = a valid historical object whose behavior lacks coverage; **D** = an engineering/provider defect that prevents a valid historical identity from being represented. These 11 are D, not A.
- `null` columns are literal serialized provider values, not omitted columns. A statement spanning from a real expression to a later `model: null` is not a valid provider statement span.

## Eleven-row ledger

Every row has metric `statements` or `branches`, file `packages/client/src/stats.ts`, type **D**, and result **UNRESOLVED — no legal remap**. “Intended R2 identity” is source evidence, not an approved replacement baseline key.

| # | Baseline key | Historical source identity | Mechanical translation | Intended R2 identity | Type | Result |
|---|---|---|---|---|---|---|
| 1 | `statements 252:2:258:null` | Starts at `aggregateFiguresOf`'s `inputTokens` expression (base line 252) but ends at the later `model: null` property (line 258), crossing eight unrelated properties; no provider statement has this span. The enclosing object literal is `aggregateFiguresOf`. | `318:2:328:null` (absent; still crosses the new timing properties) | `315:2:330:null`, the R2/current `aggregateFiguresOf` figures object literal | D | UNRESOLVED — invalid span; no positional remap |
| 2 | `branches 445:binary-expr:8:457:7` | Branch line 445 is the `setView` documentation comment, not an expression. Index 8 in the real `sameSnapshot` chain is base line 378 (`left.model === right.model`); the provider moved the group's branch anchor to a comment while leaving that location column. | `543:binary-expr:8:555:7` (absent; line 543 is also a comment) | `478:binary-expr:8:453:7`, R2/current `sameSnapshot` model comparison | D | UNRESOLVED — invalid branch anchor |
| 3 | `branches 445:binary-expr:9:458:7` | Same malformed comment-anchored `sameSnapshot` group; index 9 is the base `left.hasData === right.hasData` comparison at line 379. | `543:binary-expr:9:556:7` (absent; line 543 is also a comment) | `478:binary-expr:9:454:7`, R2/current `sameSnapshot` hasData comparison | D | UNRESOLVED — invalid branch anchor |
| 4 | `branches 478:binary-expr:4:488:7` | Branch line 478 is executable `this.aggregate = ...` in `setView`, but that assignment has no `binary-expr` chain. Location line 488 is inside the `subscribe` arrow body, not this branch. The group shape instead matches `sameSnapshot` (19 operands); index 4 is the base `sameStrings(left.models, right.models)` comparison at line 394. | `576:binary-expr:4:587:7` (absent; line 576 is an aggregate assignment) | `478:binary-expr:4:482:7`, R2/current `sameSnapshot` models comparison | D | UNRESOLVED — branch/location group is structurally false |
| 5 | `branches 478:binary-expr:5:489:7` | Same malformed `setView`-anchored `sameSnapshot` group; index 5 is base line 395, `left.cacheHitRatio === right.cacheHitRatio`. | `576:binary-expr:5:588:7` (absent; unrelated `subscribe` locations) | `478:binary-expr:5:483:7`, R2/current `sameSnapshot` cache ratio comparison | D | UNRESOLVED — branch/location group is structurally false |
| 6 | `branches 478:binary-expr:6:491:7` | Same malformed group; index 6 is base line 396, `left.generationRate === right.generationRate`. | `576:binary-expr:6:590:7` (absent) | `478:binary-expr:6:484:7`, R2/current `sameSnapshot` generation rate comparison | D | UNRESOLVED — branch/location group is structurally false |
| 7 | `branches 478:binary-expr:7:492:7` | Same malformed group; index 7 is base line 397, `left.coverage === right.coverage`. | `576:binary-expr:7:591:7` (absent) | `478:binary-expr:7:485:7`, R2/current `sameSnapshot` coverage comparison | D | UNRESOLVED — branch/location group is structurally false |
| 8 | `branches 478:binary-expr:8:493:7` | Same malformed group; index 8 is base line 398, `left.partial === right.partial`. | `576:binary-expr:8:592:7` (absent) | `478:binary-expr:8:486:7`, R2/current `sameSnapshot` partial comparison | D | UNRESOLVED — branch/location group is structurally false |
| 9 | `branches 478:binary-expr:9:494:7` | Same malformed group; index 9 is base line 399, `left.missing.sessions === right.missing.sessions`. | `576:binary-expr:9:593:7` (absent) | `478:binary-expr:9:487:7`, R2/current `sameSnapshot` missing-session comparison | D | UNRESOLVED — branch/location group is structurally false |
| 10 | `branches 478:binary-expr:10:495:7` | Same malformed group; index 10 is base line 400, `sameStrings(left.missing.metrics, right.missing.metrics)`. | `576:binary-expr:10:594:7` (absent) | `478:binary-expr:10:488:7`, R2/current `sameSnapshot` missing-metrics comparison | D | UNRESOLVED — branch/location group is structurally false |
| 11 | `branches 478:binary-expr:11:496:7` | Same malformed group; index 11 is base line 401, the closing line of `sameSnapshot`, not an executable operand. | `576:binary-expr:11:595:7` (absent) | `478:binary-expr:11:489:7`, R2/current closing line of the expanded `sameSnapshot` chain | D | UNRESOLVED — branch/location group is structurally false |

## Why the existing tool fix is sufficient but cannot close these objects

`mapBaseLineToCandidate` now honors Git's zero-count insertion rule: an insertion after base line *N* leaves *N* in place and shifts only later lines. This is exercised by the real unified-diff and statement/branch translation tests in `tests/engineering/coverage-identity.spec.ts`, including the negative rule that rewritten objects remain unmapped rather than being guessed into a match.

The remaining 11 failures are not off-by-one insertions. Even after correct translation, their keys are absent because their historical provider positions are malformed. A nearest-line, nearest-expression, function-name, chain-index, or fuzzy-span fallback would manufacture identity evidence and could hide a real regression. No such fallback was added.

## Minimum governance decision

A maintainer must choose and record exactly one of the following:

1. **One-time historical exception:** approve these 11 exact `(file, metric, key)` tuples as invalid-provider-anchor exclusions for the accepted historical run only, citing this ledger and the R2 evidence identities. The exception must not apply to future runs, other keys, or other files, and must not suppress any newly observed regression.
2. **Fresh baseline:** authorize a new formal accepted baseline and supersede the historical object obligations. This is the only option that repairs the malformed data at its source.

Without either decision, the honest result remains **11 unverified / diagnostic-only**. The source evidence above does not authorize silently replacing the baseline keys with the intended R2 identities.

<div align="center">

# M8-B1 Native Fusion Integration Contracts (B1-B/C/D/E)

[中文](./m8-b1-native-integration.md) | English

</div>

This note records integration facts that stay true after M8-B1-B/C/D/E so later agents do not have to rediscover them.

## 1. Resolve the role from the durable preset selection, not the creation header

- A DSH Session's `header.agentPreset` is only the preset it was created with; when the user picks another preset in the Hero, the native preset registry appends a durable `agent-preset/selected` event and upstream itself reconstructs from the `agentPreset` Session projection.
- The Fusion Host must therefore identify Lead/Sidekick from the last durable selection (`packages/host/src/effective-preset.ts`). Reading only the header leaves "deployment default preset is not Fusion, user picks Fusion in the Hero, sends" running the Fusion composition without ever binding its collaboration domain (F1, fixed).
- A Sidekick is a host-created child Session whose creation preset is its identity; the user preset picker never retargets one.

## 2. The only legal way to put Sidekick configuration into the native Model Selector

- Use only the public `conversation.input.model.options` slot (list/session). Its owner is `{locked,dismiss,reportFailure}`: `dismiss()` synchronously closes the native root menu and restores trigger focus; `reportFailure` still works after the native menu unmounts (ModelSelect stays mounted).
- A second level cannot expand inside the native root panel (the root pane is not a scroll viewport, and the native menu closes on DOM blur). The legal pattern is: row click → `dismiss()` → a persistent overlay host (same lifetime as the Fusion run controls) renders a public `Menu` (portal + `anchorRef` pointing at the native trigger). Do not keep the second-level menu in component state inside the native menu component: closing the root menu unmounts it.
- Model/effort data comes only from the native Host catalog (`session.modelCatalog` Remote). Never copy a model registry for the Sidekick and never call `modelDirectories.select()` (that is the Lead writer and triggers the GD-B native global-default side effect).

## 3. Control seam and position (rc.5)

- `conversation.input.right` is a public list/session slot rendered before the native Model/Effort seat and before the native Stop/Send, so `[Pause/Resume][Global Stop]` is left of Native Send but not strictly adjacent.
- Only native entries such as `conversation.input.activity` (single, voice input) sit between them; never "fix" the position with a composer fork, CSS hiding, DOM injection or by re-declaring native child slots.
- Controls must be gated by the Host projection's `legalActions` plus the readiness credential; the client never infers execution eligibility. Use the public `Button`, icons and Tooltip, and keep the `data-fusion-action` evidence anchors.

## 4. How to verify GD-B

- Compare the native plugin patch (`profiles/<profile>/cordis.patch.yml`, the `agent-default-model` entry) as a timeline, not just its final value: Fusion initialization, Sidekick Model/Effort/Reset, Pause/Resume/Stop, restart and internal derivation must produce no patch change and no post-hoc restoration.
- This host sandbox can deny `/bin/ps`, which makes the process-ownership tests fail; that is an environment limitation and must not be used to edit tests or claim formal coverage PASS.

## 5. Hero mode-selection lifecycle and the Fusion Lead initialization seam

- `header.agentPreset` is an immutable creation fact; a Hero pick is recorded by the native `agentPresets.select` as a durable `agent-preset/selected` event appended after recompose (the selection is already durable before the first send in a real run). Role resolution reads that selection (section 1), but **when to bind** is a separate constraint.
- A blank Hero Session's native Agent already exists before the user picks a preset, so `agent/created` always precedes the final preset choice: a Fusion Lead must not finish initialization there (otherwise a Fusion-default Session switched to an ordinary mode before its first send keeps a stale domain, F1-B).
- `agent/pre-step` runs after `model.current()`, `tools.resolve` and `systemPrompt.assemble`, and `agent/request` explicitly refuses a route change after step preparation, so pre-step can add admission/guards but cannot correct the first request's Lead route.
- A Session append cannot re-enter while another append is being published: an initialization that must append cannot run synchronously inside a `session/event` listener (preset selection or turn/start).
- The only public seam that satisfies "final preset settled + first request route not fixed yet + synchronous append allowed" is `agent/inbox/claimed`: it is emitted synchronously before preStep reads `model.current()`, and it is not inside an append publication. The Fusion Host runs the two-phase durable initialization there (intent → `agent.model.select` → completion) and records the turn ownership; `agent/created` only completes initialization for resumed Sessions that already carry pending input or a pending intent.
- A pending intent is recovery material, never a fresh decision: a later claim must complete it instead of rewriting it.
- Native normalization of the deployment defaults (for example an adapter default reasoning effort) is asynchronous; the service pre-warms a normalization cache at startup and the synchronous claim path uses the cached routes. A missing cache or changed configuration falls back to the configured route and refreshes in the background.
- F1-B direction: after a blank Fusion-default Session is switched to standard, the first claim resolves to the standard preset, so no collaboration domain, selection or projection write is produced.

## 6. Historical coverage vs. the changed-code boundary (CRG lesson)

- The Accepted Baseline serializes only the covered object-key sets plus totals/fingerprints; it does **not** store hit counts. Failed/final counts must be read from each sealed run's `coverage-final.json`.
- The changed-code gate creates obligations only for added/changed lines in the diff base; Historical Regression maps every covered baseline object through Git hunks and requires it to remain covered in the candidate. A four-metric 100% result and a Historical Regression FAIL can therefore coexist.
- The three `cond-expr` objects in `packages/host/src/service.ts` (`1369:cond-expr:0`, `1621:cond-expr:1`, `4073:cond-expr:1`) were closed with four real native behavioural tests; no product source changed, and only the Test Harness fingerprint moved (`7ec0fd5f…` → `a127d66c…`).
- The final formal run `91427446-4e0e-40a4-a92d-dd0259a6fdb7` passed all four gates with 94 files / 879 tests / 878 passed / 1 skipped, Historical Regression 0/0/0, and artifact `1696e79f…`. The historical failed run `298657a4…` is retained and is never overwritten or reattached.
- An agent shell may expose a virtual `$$`; macOS `ps -p $$` then fails. Decide host process visibility with `/bin/ps -p 1` and `/bin/ps -p "$PPID"`.

## 7. M8-B1 final acceptance and mandatory M8-B3 obligations

- M8-B1 received formal staged acceptance on 2026-12-05: **B1-B = COMPLETED; B1-C = COMPLETED; B1-D = COMPLETED WITH DEFERRED REMEDIATION; B1-E = COMPLETED WITH RECORDED LIMITATIONS; M8-B1 = COMPLETED; Maintainer Acceptance = ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS**. The plan is archived at `docs/plans/completed/2026-12-05-m8-b1-b-e-native-integration.md`.
- Formal engineering evidence: sealed run `91427446-4e0e-40a4-a92d-dd0259a6fdb7`; four gates PASS, 879 tests / 878 passed / 1 skipped, Historical Regression PASS, Changed-code 100%×4, full engineering gates PASS, artifact `1696e79f…`. The historical failed run `298657a4…` is retained.
- **M8B1-D-F01 Native Control Placement = CLOSED (2026-12-07)**: the old strict-adjacency obligation is superseded by DEC-B3-05; DEC-B3-10 approves **FALLBACK_EXPLICIT_FUSION_STOP**, keeping the single explicit Fusion Global Stop in the legal `conversation.input.dock` Status area while the native Composer/Editor/Draft/Attachment/SubmitMachine/Steering remain intact; the maintainer's final visual acceptance = ACCEPTED. It is not classified as an Unavoidable Upstream Limitation, and Composer forks, upstream changes, monkey patches and DOM/CSS bypasses remain forbidden.
- **M8B2-D-F01 Statistics = CLOSED (2026-12-07)**: DEC-B3-11 **FALLBACK_C** passed the maintainer's visual acceptance. Native subagent control = DEC-B3-19 role-scoped restriction; TeamBoard 114/114 is retained historical evidence; M8-B3 / M8-B = COMPLETED (with recorded limitations). **G8 = NOT RUN and G8-03 = NOT PASSED**.

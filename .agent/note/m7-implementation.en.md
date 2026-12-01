<div align="center">

# M7 Implementation Agent Knowledge Note

[中文](./m7-implementation.md) | English

</div>

> Stable conclusions for a Coding Agent taking over M7 Implementation (M7-B–G). Sources: the [M7 verification report](../../docs/reference/m7-verification-report.md), the [M7 evidence index](../../docs/reference/m7-evidence-index.md), the [M7 state reference](../../docs/reference/m7-state-schema.md), and the [M7 client technical design](../../docs/architecture/m7-client-technical-design.md). This note records only what must be known to avoid breaking the delivery.

## 1. Current state

- M7-B–F delivered the formal product surfaces; Implementation Preflight PRE-01–03 closed with E1/E2 evidence.
- **M7 Implementation = COMPLETED; M7-G = COMPLETED (external validation, 2026-11-30); G7 = PASS (G7-01–12); M7 Milestone = READY FOR FINAL MAINTAINER REVIEW; External Validation Required = NO (completed).** The following is the historical M7-B–G evidence: non-nested macOS `workspace-write` 46/46, deny/Stop/stale approval 40/40/41, uninstall lifecycle (`dsh plugin remove`) 52/52; tarball SHA-256 `102ac206…`. The M7-IRF final candidate is on the next line.
- Version `v0.0.0`; DSH exact `0.2.2-rc.5`; M7-IRF is complete with fresh evidence, and the final candidate was committed and pushed under the maintainer's 2026-12-01 authorization; no tag/release/publish; **G7 maintainer acceptance = PENDING**. Final tarball SHA-256 `46291253…` (430,898 B / 111 members); non-nested macOS `e2e:m6:sandbox` 46/46.

## 2. Engineering facts that must hold

1. **Direct Sidekick input is graded by identity.** The current generation owner triggers the domain withdrawal (approvals cancelled, activation uncertain, batch interrupted, epoch bumped, owner returned to the Lead); a historical or retired Session is refused idempotently with **no domain write**; a retained Session is quarantined alone. A quarantined Session is never resumable; the permanent Stop latch is never relaxed.
2. **Approval operation facts are bounded to the Native Turn.** `resolveOperationFacts` reads only call-phase events (`tool/call`, `tool/ptc-dispatch-start`) inside `(turnStart, ask.seq]`, requires exactly one candidate and losslessly serializable arguments, and fails closed otherwise (no Allow affordance). The model justification is only `summary`; `operationSummary` is the real operation; the canonical arguments feed the fingerprint only.
3. **Resource ownership comes from the Fusion projection.** The Lead must be a Fusion Lead, and the target Session must appear in that domain's `sidekickHistory` (current or historical); the native parent is only a consistency check. Ordinary Agent Team children, another Lead's Sidekick, and fabricated addresses are refused. History navigation is read-only and issues no model request.
4. **Auto-follow boundaries.** The workbench follows a new batch only when the shown view was auto-opened as current; an identity opened through the history selector is never stolen, and "return to current" is the only exit. Layout preferences (visibility, first auto-open) are per-Lead browser state, not Host business state.
5. **Connection gating has two layers:** native `connection.state` plus a Fusion read-only liveness probe (native read-only RPC; failure marks the view stale). While stale, the strip is labelled disconnected, approvals/Recovery/controls are disabled, and nothing is replayed; reconnecting re-acquires the authoritative projection. The probe never creates a model request.
6. **Deployment defaults and the Session snapshot (after M7-IRF).** Deployment defaults live only in the native plugin configuration (the `dsh-fusion-mode-service` row's volatile `defaults`/`ui`), persisted by the native settings document; `fusion_settings` is no longer the global-default authority and is never read. A Lead Session freezes both role routes into v8 `route_overrides` when created; new batches, same-batch resumes/rework and the Lead's next legal request read only that snapshot. `/fusion route-reset` copies the current deployment defaults into the snapshot instead of deleting it into dynamic following; `/fusion default-route` is gone.
7. **Wire v2 additions are backward compatible.** `sidekickHistory` (≤20), `defaultRouting`, and `plan.tasks` (≤40) are additive; a legacy record without them normalizes to empty instead of invalidating the projection. Semantic dedupe still excludes `updatedAt`/revision.
8. **Statistics fold over the Lead and every historical Sidekick.** Cache ratio is cacheRead/(cacheRead+uncachedInput); rate is ΣdecodeTokens/ΣdecodeMs (never an average of per-role rates); missing counters stay unavailable instead of becoming zero.
9. **Do not restore the Foundation prototype.** The `ControlPanel` is deleted; epoch/stateVersion/convergence raw text must not return to product copy. Invisible `data-fusion-*` attributes are evidence hooks, not UI.
10. **E3 driver contract.** `drive-m7.mjs` depends on the `data-fusion-panel`, `data-fusion-action`, `data-fusion-approval*`, `data-fusion-recovery*`, `data-fusion-handoff-card`, `data-fusion-pane-*`, `data-fusion-hero-preset`, and `data-fusion-readonly` selectors; change the driver and checks together.
11. **A real transport interruption is produced by a TCP proxy that closes established connections** (`createTcpProxy` plus the `FUSION_TRANSPORT_DIR` control files). Do not use `Network.emulateNetworkConditions` as a disconnect substitute: it leaves an established WebSocket open.
12. **Formal packed E3 is the only E3 object.** `pnpm pack` tarball into an isolated `DSH_HOME` outside the repository, with the production `approvalBridge: hold`. The M7-IRF final tarball SHA-256 is `46291253f16ae71d5386b59289367fa4cd413a7f4635dad42274b671fa31017c` (430,898 B / 111 members); it was rebuilt on the committed HEAD and the full E3/lifecycle/control/sandbox evidence was re-run against it.

## 3. Quick verification

```bash
env pnpm_config_verify_deps_before_run=false pnpm verify:all
env pnpm_config_verify_deps_before_run=false pnpm e2e:m7
M7_SCENARIO=lifecycle env pnpm_config_verify_deps_before_run=false pnpm e2e:m7
M7_SCENARIO=stop env pnpm_config_verify_deps_before_run=false pnpm e2e:m7
env pnpm_config_verify_deps_before_run=false pnpm e2e:m7:recovery
M6_SCENARIO=pause env pnpm_config_verify_deps_before_run=false pnpm e2e:m6
env pnpm_config_verify_deps_before_run=false pnpm e2e:m6:sandbox   # non-nested 46/46
node scripts/e2e/m7-uninstall.mjs                                  # uninstall (`dsh plugin remove`) 52/52
```

> This machine's pnpm store metadata does not match the resolved store, so every command needs `pnpm_config_verify_deps_before_run=false`. That is an environment adapter, not a repository configuration change.


## 5. M7-IRF (2026-12-01) review-fix facts

1. **The native plugin configuration is the single authority for deployment defaults**: the `dsh-fusion-mode-service` row declares a schemastery `Config` whose user-editable fields are `.volatile()`; the native settings document persists them and `plugins.bundle.config` (key = package name `dsh-fusion-mode`) is the only product entry. SQLite `fusion_settings` is no longer read for global defaults, `/fusion default-route` is gone, and the model menu carries only the current Session configuration.
2. **Session configuration freezes at creation**: `bindAgent` writes the legal deployment defaults into a two-role `route_overrides` snapshot; new batches, same-batch resumes/rework and the Lead's next legal request read only that snapshot; Reset copies the current defaults into it instead of deleting it into dynamic following; a legacy Session is materialized only from recorded binding/activation evidence.
3. **Recovery no longer asks for a manual version**: `caseId + stateVersion` freezes when the panel first appears, a later state change marks it stale and requires reviewing the refreshed state before confirming again; the Host CAS, no-timeout rule, occurrence identity and non-convergence of unknown effects are unchanged.
4. **Statistics cover the whole collaboration scope**: the Host folds Sidekick Sessions beyond the navigation limit with `sessionQuery.filterSessions` + `sessionProjectionCache.cachedSnapshot` and publishes a bounded `statsAggregate` with coverage; the client store batches recomputation on real projection changes, subscribes the Lead unconditionally, marks missing data partial, and computes cache ratio/rate only under matched coverage.
5. **The connection gate is a generation plus a synchronization proof**: `FusionReadiness` requires `connection.generation`, the Session's settled `refreshProjections`, `state === 'ready'`, a live binding and a valid fusion face; nothing is queued, replayed or optimistically applied before READY. The probe is plugin-level, reference-counted, single-flight and bounded.
6. **The workbench tracks the binding identity, not the Session id**: a replaced binding unsubscribes the old store, retires its stale pane and subscribes the new one; programmatic teardown never writes the user visibility preference; the first-auto-open preference comes from the native settings page.
7. **Archive admission and live removal**: the Host reports a `fusion` activity family so a plain archive is refused; stop-and-archive withdraws execution through the durable Pause; Fusion control is refused while archived and the wire view carries `sessionArchived`. rc.5 has no Session delete (G7-11's delete item is NOT APPLICABLE on upstream evidence); on the web profile `dsh plugin remove` triggers an HMR live recompose, and the unloading plugin fiber disposes the Sidekick Agents it created.
8. **Build**: the only new runtime library dependency is `@deepseek-ai/schemastery` (the DSH version line, `~3.19.0`) to declare the plugin's native config schema; the M6-R low-memory build, modular declarations and single published package are unchanged.
9. **The native sandbox was re-proved on the final candidate.** On 2026-12-01 the non-nested macOS `sandbox-exec` precheck exited 0 and `e2e:m6:sandbox` passed 46/46 against the same tarball: workspace-write / full enforcement, legal in-workspace write, outside writes refused, one allow-once, later outside write still refused, no stale approval or effect replay.

## 6. Explicit limitations (M7-IRF update)

The native Settings roster still lists `fusion-sidekick`; held approvals use a Fusion-owned card; A2 is a right-column pane; layout stays Fusion-owned (per-Lead browser storage) and statistics are Host-folded plus client-merged; E4/M8/M9 are unrun; the final G7 judgement and release await maintainer review. rc.5 has no second disable mechanism beyond the plugin-row `disabled` override and bundle selection, and no Session delete; run-time removal is live only for the HMR-enabled web profile, while headless/sdk/acp need a restart.

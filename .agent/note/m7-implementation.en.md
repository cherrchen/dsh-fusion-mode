<div align="center">

# M7 Implementation Agent Knowledge Note

[中文](./m7-implementation.md) | English

</div>

> Stable conclusions for a Coding Agent taking over M7 Implementation (M7-B–G). Sources: the [M7 verification report](../../docs/reference/m7-verification-report.md), the [M7 evidence index](../../docs/reference/m7-evidence-index.md), the [M7 state reference](../../docs/reference/m7-state-schema.md), and the [M7 client technical design](../../docs/architecture/m7-client-technical-design.md). This note records only what must be known to avoid breaking the delivery.

## 1. Current state

- M7-B–F delivered the formal product surfaces; Implementation Preflight PRE-01–03 closed with E1/E2 evidence.
- **M7 Implementation = COMPLETED; M7-G = COMPLETED (external validation, 2026-11-30); G7 = PASS (G7-01–12); M7 Milestone = READY FOR FINAL MAINTAINER REVIEW; External Validation Required = NO (completed).** External validation: non-nested macOS `workspace-write` 46/46, deny/Stop/stale approval 40/40/41, uninstall lifecycle (`dsh plugin remove`) 52/52; the rebuilt tarball is still SHA-256 `102ac206…`.
- Version `v0.0.0`; DSH exact `0.2.2-rc.5`; no commit/push/tag/release/publish.

## 2. Engineering facts that must hold

1. **Direct Sidekick input is graded by identity.** The current generation owner triggers the domain withdrawal (approvals cancelled, activation uncertain, batch interrupted, epoch bumped, owner returned to the Lead); a historical or retired Session is refused idempotently with **no domain write**; a retained Session is quarantined alone. A quarantined Session is never resumable; the permanent Stop latch is never relaxed.
2. **Approval operation facts are bounded to the Native Turn.** `resolveOperationFacts` reads only call-phase events (`tool/call`, `tool/ptc-dispatch-start`) inside `(turnStart, ask.seq]`, requires exactly one candidate and losslessly serializable arguments, and fails closed otherwise (no Allow affordance). The model justification is only `summary`; `operationSummary` is the real operation; the canonical arguments feed the fingerprint only.
3. **Resource ownership comes from the Fusion projection.** The Lead must be a Fusion Lead, and the target Session must appear in that domain's `sidekickHistory` (current or historical); the native parent is only a consistency check. Ordinary Agent Team children, another Lead's Sidekick, and fabricated addresses are refused. History navigation is read-only and issues no model request.
4. **Auto-follow boundaries.** The workbench follows a new batch only when the shown view was auto-opened as current; an identity opened through the history selector is never stolen, and "return to current" is the only exit. Layout preferences (visibility, first auto-open) are per-Lead browser state, not Host business state.
5. **Connection gating has two layers:** native `connection.state` plus a Fusion read-only liveness probe (native read-only RPC; failure marks the view stale). While stale, the strip is labelled disconnected, approvals/Recovery/controls are disabled, and nothing is replayed; reconnecting re-acquires the authoritative projection. The probe never creates a model request.
6. **Schema v10 only adds deployment defaults.** `fusion_settings` stores `routing.default.lead|sidekick`; a new Session applies them in `agent/created`, while an existing Session keeps its own override or snapshot. Resolution order is explicit Session override → deployment default → declared config; an invalid value counts as unset and never silently switches models. `/fusion route-reset` deletes only Session overrides.
7. **Wire v2 additions are backward compatible.** `sidekickHistory` (≤20), `defaultRouting`, and `plan.tasks` (≤40) are additive; a legacy record without them normalizes to empty instead of invalidating the projection. Semantic dedupe still excludes `updatedAt`/revision.
8. **Statistics fold over the Lead and every historical Sidekick.** Cache ratio is cacheRead/(cacheRead+uncachedInput); rate is ΣdecodeTokens/ΣdecodeMs (never an average of per-role rates); missing counters stay unavailable instead of becoming zero.
9. **Do not restore the Foundation prototype.** The `ControlPanel` is deleted; epoch/stateVersion/convergence raw text must not return to product copy. Invisible `data-fusion-*` attributes are evidence hooks, not UI.
10. **E3 driver contract.** `drive-m7.mjs` depends on the `data-fusion-panel`, `data-fusion-action`, `data-fusion-approval*`, `data-fusion-recovery*`, `data-fusion-handoff-card`, `data-fusion-pane-*`, `data-fusion-hero-preset`, and `data-fusion-readonly` selectors; change the driver and checks together.
11. **A real transport interruption is produced by a TCP proxy that closes established connections** (`createTcpProxy` plus the `FUSION_TRANSPORT_DIR` control files). Do not use `Network.emulateNetworkConditions` as a disconnect substitute: it leaves an established WebSocket open.
12. **Formal packed E3 is the only E3 object.** `pnpm pack` tarball into an isolated `DSH_HOME` outside the repository, with the production `approvalBridge: hold`. This round's tarball SHA-256 is `102ac206b7547bbe196ead1e466e8706d5aeb017356d6e127a3c007c1f556e7d` (364,594 B / 104 members).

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

## 4. Explicit limitations

The native Settings roster still lists `fusion-sidekick`; held approvals use a Fusion-owned card; A2 is a right-column pane; layout/statistics aggregation is Fusion-owned; the deployment-default entry lives in the model menu (no native settings slot), recorded as the known UI-26 alternative; the uninstall-while-active lifecycle run is covered by external validation (52/52), no separate disable operation exists, and Lead archive/delete was not exercised separately; the non-nested macOS OS-sandbox enforcement run is covered by external validation (46/46); E4/M8/M9 are unrun; the final G7 judgement and release await maintainer review.

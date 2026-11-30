<div align="center">

# M7 Foundation Agent Knowledge Note

[中文](./m7-foundation.md) | English

</div>

> Stable handover conclusions for Coding Agents. Facts come from the [M7 Foundation verification report](../../docs/reference/m7-foundation-verification-report.md), the [native client capability matrix](../../docs/reference/m7-native-client-capability-matrix.md) and the [formal client technical design](../../docs/architecture/m7-client-technical-design.md). This note records only what an agent must know to avoid doing the wrong thing.

## 1. Status

- The M7 product design (UI-01..31) is frozen. M7 Foundation (including FND-R closeout) delivered PF-09..13, the real-browser E3 vertical prototype, the non-nested macOS sandbox re-run, GAP-01..08 closure, the structured projection, and same-Native-Session routing.
- **M7 Foundation = PASS WITH LIMITATIONS; Implementation Readiness = READY FOR MAINTAINER REVIEW; G7 = NOT RUN; M7-B..G has not started.**
- Version `v0.0.0`; DSH support is exact `0.2.2-rc.5` (minimum = dev pin = installed tree).

## 2. Engineering facts that must survive

1. **An approval occurrence identity is the native `ApprovalRequestId`** of the `approval/asked` event, generated per `ApprovalService.request()` and appended synchronously before the `approval/request` waterfall. A Call ID is reused across turns and activations and must never be an occurrence identity (schema v7 keys on `native_request_id`; legacy NULL rows are never decidable).
2. **Failure to match is a conservative refusal**: an unmatched ask yields `unavailable`, never "the latest approval", and never falls back to automatic authorization.
3. **Durable state follows the native audit outcome**: a user decision only writes `resolving`; `approval/decided` decides `allowed/denied/cancelled/uncertain`. Late or duplicate outcomes never rewrite a terminal row.
4. **There is one decision entry**: `beginApprovalDecision` validates domain/role/CAS/freeze/idempotency before any native settle; the programmatic path and `/fusion approve` share it. A database row is not authorization without the native handle.
5. **Approval display is not authorization.** Held requests never enter the native approval composer; the Lead card calls `/fusion approve|deny`. The native Session-row warning comes from a display-only pending interaction published by Fusion on the Lead (approval precedence -1, recovery question -2); it is not a `PendingApproval`, cannot be settled by native components, and native approvals (precedence 0) stay first. Do not rewrite `PendingApproval.sessionId`, fake a model question, or patch the list DOM.
6. **Convergence must be real.** Only a control action that genuinely withdrew a generation enters convergence tracking; repeated Pause/Stop does not clear a newer generation's tracking; `markConverged` refuses while a live activation or `sent` effect remains; `resumeTx` requires `convergence === 'settled'` and no live activation. Stop/Pause include the Lead's running turn; a **steering correction turn is the authorized continuation, not part of the withdrawn generation** (otherwise its own `return_to_batch` is refused as "the previous generation has not converged").
7. **Recovery is an occurrence**: the case id is derived from a stable content key of its unresolved facts; re-observing the same fault reuses the open case, a different fault opens a new one. `/fusion recover <caseId> <stateVersion>` requires the version the user actually observed; the Host never fills in the latest version. A confirmation leaves `convergence = uncertain` while uncertain effects remain.
8. **The detector dedupes by real event occurrence**: samples carry `(sessionId, eventSeq, phase)`; the scope includes the epoch; only a successful run of the same operation resets the failure streak; user control wins and late events from an old generation never produce a forced handoff.
9. **The structured projection rides the native Session projection**: the Host registers the `fusion` key via `ctx.sessionProjections.register`, writes the full `FusionProjectionView` into `plugin:fusion/projection` log records, and the browser reads `ctx.sessions.binding(id).session.projections.faceOf('fusion')`. The view carries `schemaVersion`, a monotonic `stateVersion`, and `leadSessionId`; publishing rebuilds from committed state, dedupes identical JSON, and happens outside event dispatch. The log record is log-only and never enters model context. Old logs grant no execution authority.
10. **Trusted commands stay on the M6 path**: Host `ctx.commands.register('/fusion')`, browser `ctx.remote.commands.execute(sessionId, line, [])`. No new Remote endpoint, forwarded event, HTTP route, or RPC prefix. The Session id is a locator; trust comes from the owner peer and the Host-resolved Agent.
11. **The Sidekick workbench is a right-column pane**: `ctx.resources.register` + `sidebarRightTabs.register({kind})` + `sidebar.right.pane.tab` + `conversation.content(variant:'embedded')`; it coexists with native Files and closes independently. Closing/hiding the pane is not Stop/Pause. The embedded `conversation.composer` is replaced by a read-only Fusion bar (priority 0); native approvals (priority 1) still win.
12. **The internal preset has two layers**: the Hero slot shadow shows only `fusion`; the Host refuses tool execution and user-source direct input for a `fusion-sidekick` without a legal Delegate/Activation. Hero filtering is not the security boundary. The upstream Settings roster still lists the internal preset (residual).
13. **Same-Native-Session routing**: schema v8 `route_overrides` + Host `/fusion route` + native `agent.model.select`; changes take effect on the next legal request without interrupting in-flight requests/tools/approvals; an active batch keeps its snapshot, a new batch uses the current config. Never fake model selection in the client.
14. **Layout preference and statistics are client-scoped projections**: stored per Lead Session; statistics fold the native `sessionStats`/`tokenUsage` raw fields, cache rate from the original numerator/denominator, rates by active role. Do not invent cost/rates or build a second domain state machine.
15. **The only new runtime dependency is `zod@4.6.6`** (Host wire schema); the four-package boundaries do not change; declarations keep the M6-R modular `tsc` assembly, never DTS bundling.

## 3. Quick verification

```bash
pnpm verify:all                 # 42 files, 281 passed / 1 skipped; packed / smoke / types
pnpm e2e:m7                     # allow 34/34
pnpm e2e:m7:deny                # 32/32
pnpm e2e:m7:stop                # 34/34
pnpm e2e:m7:simple              # 19/19
pnpm e2e:m7:dual                # 36/36
pnpm e2e:m7:recovery            # 18/18
pnpm e2e:m6:sandbox             # non-nested sandbox 44/44
node scripts/e2e/m7-recovery-crash.mjs
```

## 4. Explicit limitations

The Settings roster still lists `fusion-sidekick`; held approvals use a Fusion-owned card rather than the native Approval Card factory; A2 is a right-column pane, not a third column; there is no native layout persistence or cross-session statistics aggregation; real-provider E4, M8 other platforms, and M9 threshold calibration are unrun; G7 is not judged and M7-B..G is not authorized.

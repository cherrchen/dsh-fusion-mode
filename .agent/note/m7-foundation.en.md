<div align="center">

# M7 Foundation Agent Knowledge Note

[中文](./m7-foundation.md) | English

</div>

> Stable handover conclusions for Coding Agents. Facts come from the [M7 Foundation verification report](../../docs/reference/m7-foundation-verification-report.md), the [native client capability matrix](../../docs/reference/m7-native-client-capability-matrix.md) and the [formal client technical design](../../docs/architecture/m7-client-technical-design.md). This note records only what an agent must know to avoid doing the wrong thing.

## 1. Status

- The M7 product design (UI-01..31) is frozen. M7 Foundation delivered PF-09..13, FND-RF's PF-14..18, the real packed-browser E3, the non-nested macOS sandbox re-run, GAP-01..08 closure, projection v2, and same-Native-Session routing.
- **FND-RF = COMPLETED; M7 Foundation = PASS WITH LIMITATIONS; Implementation Readiness = READY FOR FINAL MAINTAINER REVIEW; G7 = NOT RUN; M7-B..G has not started.**
- Version `v0.0.0`; DSH support is exact `0.2.2-rc.5` (minimum = dev pin = installed tree).

## 2. Engineering facts that must survive

1. **An approval occurrence identity is the native `ApprovalRequestId`** of the `approval/asked` event, generated per `ApprovalService.request()` and appended synchronously before the `approval/request` waterfall. A Call ID is reused across turns and activations and must never be an occurrence identity (schema v7 keys on `native_request_id`; legacy NULL rows are never decidable).
2. **Approval is isolated by real role.** Only a live Sidekick binding with a started activation, current epoch, open batch, active user task, and no Stop/Pause/steering enters the Fusion hold. Lead and non-Fusion Sessions keep the native path; an unbound internal Sidekick fails `unavailable`; a withdrawn Sidekick never falls back to native authorization. Matching must be unique; failure yields `unavailable`.
3. **Durable state follows the native audit outcome**: a user decision only writes `resolving`; `approval/decided` decides `allowed/denied/cancelled/uncertain`. Late or duplicate outcomes never rewrite a terminal row.
4. **There is one decision entry**: `beginApprovalDecision` validates domain/role/CAS/freeze/idempotency plus the observation token and activation/batch/user-task eligibility before any native settle; the programmatic path and `/fusion approve|deny <id> <observationToken>` share it. `operationSummary` is bounded, redacted actual tool arguments; the model reason is shown separately. A database row is not authorization without the native handle.
5. **Approval display is not authorization.** Held requests never enter the native approval composer; the Lead card calls `/fusion approve|deny`. The native Session-row warning comes from a display-only pending interaction published by Fusion on the Lead (approval precedence -1, recovery question -2); it is not a `PendingApproval`, cannot be settled by native components, and native approvals (precedence 0) stay first. Do not rewrite `PendingApproval.sessionId`, fake a model question, or patch the list DOM.
6. **Convergence must be real.** Lead dispose ends only the Lead turn and never clears a Sidekick activation; an old Agent handle's disposed event never affects a new generation of the same Native Session; repeated Pause/Stop does not clear a newer generation's tracking; `markConverged` writes `uncertain` while a live activation, `sent`, or `uncertain` effect remains, never a fake settled; `resumeTx` requires `convergence === 'settled'` and no live activation. Stop/Pause include the Lead's running turn; a **steering correction turn is the authorized continuation, not part of the withdrawn generation** (otherwise its own `return_to_batch` is refused as "the previous generation has not converged").
7. **Recovery is an occurrence**: re-observing the same unresolved facts reuses the open case (`occurrenceKey`); a confirmed case never becomes current again; a new fault gets a fresh UUID case id even with identical facts. `/fusion recover <caseId> <stateVersion>` requires the version the user actually observed; the Host never fills in the latest version. A confirmation leaves `convergence = uncertain` while uncertain effects remain.
8. **The detector dedupes by real event occurrence**: samples carry `(sessionId, eventSeq, phase)`; the scope includes the epoch; only a successful run of the same operation resets the failure streak; user control wins and late events from an old generation never produce a forced handoff.
9. **The structured projection rides the native Session projection**: the Host registers the `fusion` key via `ctx.sessionProjections.register`, writes the full `FusionProjectionView` into `plugin:fusion/projection` log records, and the browser reads `ctx.sessions.binding(id).session.projections.faceOf('fusion')`. Wire is `schemaVersion=2`; business `stateVersion` and publication `projectionRevision` are separate; semantic dedupe excludes `updatedAt`/revision; the success cache updates only after append; Host fold and Client store share the contracts validator and reject foreign/old-revision/same-revision-conflict/malformed nested values. The log record is log-only and never enters model context. Old logs grant no execution authority.
10. **Trusted commands stay on the M6 path**: Host `ctx.commands.register('/fusion')`, browser `ctx.remote.commands.execute(sessionId, line, [])`. No new Remote endpoint, forwarded event, HTTP route, or RPC prefix. The Session id is a locator; trust comes from the owner peer and the Host-resolved Agent.
11. **The Sidekick workbench is a right-column pane**: `ctx.resources.register` + `sidebarRightTabs.register({kind})` + `sidebar.right.pane.tab` + `conversation.content(variant:'embedded')`; it coexists with native Files and closes independently. Closing/hiding the pane is not Stop/Pause. The embedded `conversation.composer` is replaced by a read-only Fusion bar (priority 0); native approvals (priority 1) still win.
12. **The internal preset has two layers**: the Hero slot shadow shows only `fusion`; the Host refuses tool execution for a `fusion-sidekick` without a legal Delegate/Activation. A direct user message cancels synchronously and retires the Session (binding ended, activation uncertain, batch interrupted), so a same-Session resume can never replay the refused text. The `fusionchat` resource provider must verify the native parent or Host projection. Hero filtering is not the security boundary; the upstream Settings roster still lists the internal preset (residual).
13. **Same-Native-Session routing**: schema v8 `route_overrides` + Host `/fusion route` + native `agent.model.select`; changes take effect on the next legal request without interrupting in-flight requests/tools/approvals; an active batch keeps its snapshot, a new batch uses the current config. Never fake model selection in the client.
14. **Layout preference and statistics are client-scoped projections**: stored per Lead Session; statistics fold the native `sessionStats`/`tokenUsage` raw fields, cache rate from the original numerator/denominator, rates by active role. Do not invent cost/rates or build a second domain state machine.
15. **The only new runtime dependency is `zod@4.6.6`** (Host wire schema); the four-package boundaries do not change; declarations keep the M6-R modular `tsc` assembly, never DTS bundling.
16. **Approval operation facts and observation state**: `recordApprovalRequest` returns created/duplicate/terminal/conflict and only created opens a callback; schema v9 `operation_summary` stores bounded, redacted actual tool arguments; `ApprovalView.observationToken` binds occurrence/operation/activation/batch/user task/Session/epoch; a missing or wrong token is refused.
17. **Formal packed E3 is the only E3 object**: the `pnpm pack` tarball is installed into an isolated `DSH_HOME` outside the repository; never install `packages/bundle` directly or override the service row. Production `approvalBridge: hold` comes from the installed patch. Final tarball SHA-256 `fc117954e182f135b631a5a44c3d92e2f044faed69223ab355adca408740abd6`.
18. **Handoff card seam**: `plugin:fusion/handoff` durable records plus a keyed `conversation.chat.node` card, deduped by handoffId; never a system message and never an extra model request. The seven formal cards remain M7-D.

## 3. Quick verification

```bash
pnpm verify:all                 # 47 files, 298 passed / 1 skipped; packed / smoke / types
pnpm e2e:m7                     # allow 43/43
pnpm e2e:m7:lead-approval       # 24/24
pnpm e2e:m7:deny                # 35/35
pnpm e2e:m7:stop                # 37/37
pnpm e2e:m7:simple              # 22/22
pnpm e2e:m7:dual                # 43/43 (including a real disconnect/reconnect)
pnpm e2e:m7:recovery            # 20/20
pnpm e2e:m6:sandbox             # non-nested sandbox 46/46
node scripts/e2e/m7-recovery-crash.mjs
```

## 4. Explicit limitations

The Settings roster still lists `fusion-sidekick`; held approvals use a Fusion-owned card rather than the native Approval Card factory; A2 is a right-column pane, not a third column; only one handoff-card seam is proven; the native ApprovalRequest exposes no permission scope; retiring a Session on direct input ends that batch's same-Session resume; real-provider E4, M8 other platforms, and M9 threshold calibration are unrun; G7 is not judged and M7-B..G is not authorized.

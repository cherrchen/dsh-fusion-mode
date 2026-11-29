<div align="center">

# Agent Note: M6 user control, independent approval and runtime fallback

[中文](./m6-user-control-approval-fallback.md) | English

</div>

M6 adds mechanisms of a different nature from M1–M5: a **user control path**, an **approval decision path**, and **convergence/recovery state**. This note records the traps a later Agent is most likely to fall into. The full contracts live in the [M6 state reference](../../docs/reference/m6-state-schema.md), the [M6 verification report](../../docs/reference/m6-verification-report.md) and [ADR-0026](../../docs/decisions/ADR-0026-user-control-seam-and-approval-holding.md)–[ADR-0029](../../docs/decisions/ADR-0029-criterion-reverification-and-event-scoping.md).

## 1. User control only rides native, authenticated paths

- Control is carried by the Host-registered `/fusion` command (`ctx.commands.register`) and submitted through the shipped `remote.commands.execute`; it is audited as `command/run {source:{kind:'user'}}` and **makes no model request**.
- Trust comes from the `Agent` the Host resolved (`controlTarget` accepts only `preset=fusion`, no parent, bound as this domain's Lead); the client-supplied `sessionId` is a locator only.
- Do not add Remote endpoints, forwarded events or HTTP routes for control; out-of-tree clients have no such seam (ADR-0006/0026).
- A model tool must never fabricate a user Stop, approval or recovery confirmation; no such entry exists in `collab_*`.

## 2. Stop / Pause / Steering share one generation-withdrawal transaction

- `withdrawGenerationTx` is the single entry: it rejects uncommitted handoffs, cancels prepared/starting activations, marks started activations `uncertain`, fails `intended` effects and marks `sent` effects uncertain; Stop additionally terminates the user task/batch/Sidekick identities and revokes continuations, while Pause/Steering only mark open batches `interrupted` and Sidekick bindings `retained`.
- `stopRequested` is the permanent latch; `pauseRequested` is reversible and clears only through a trusted `/fusion resume`. Pause/Resume/Recovery are refused after a Stop.
- Steering stays inside the same user task: no new user task, no new Sidekick, no change of batch id; during `interrupting` the Lead may run business tools but must **not** start a new handoff.

## 3. Keep convergence out of the phase

- `CollaborationRecord.convergence` ∈ `idle|cancel-requested|settled|uncertain`. The phase (`stopped`/`paused`/`interrupting`) says the control action took effect; convergence says whether the native cancellation was observed to end.
- Only real activation-end events decrement the service's pending set to zero and call `markConverged`; an activation that never got a handle may stay `cancel-requested` for a long time — that is the honest state. Never turn it into `settled` with a fixed sleep or an assumption.
- When an uncertainty cannot be persisted, reuse the M4 in-process frozen set (fail closed).

## 4. Approvals: a record is not an authorization

- An `approvals` row stores the native request identity, activation, epoch, operation fingerprint and decision command id; the state machine is `pending→resolving→allowed|denied` (plus cancelled/expired/uncertain).
- Decisions are two-phase: `beginApprovalDecision` performs the CAS and moves the record to `resolving` in a short transaction; the native settle happens outside the transaction; `finishApprovalDecision` records the native outcome. **Do not** treat a click as success and never let a database `allowed` record authorize a tool.
- `approvalBridge: 'hold'` claims the native `approval/request` waterfall with `prepend`; do not register a second client `approval/request` listener (the first non-`next()` answerer wins, so a duplicate competes rather than observes).
- After a restart, pending/resolving approvals can no longer be settled: recovery must mark them uncertain/cancelled and an old `allowed` must never be replayed.

## 5. Re-verification and event scoping (PF-07 / PF-08)

- A pass must prove re-verification **per criterion**: a criterion that an earlier failed conclusion marked fail/unverified needs its own evidence whose call occurred after the failure. `updatedAt` is not freshness; result-first evidence with no observed call event cannot prove a retry; evidence from another batch of the same user task cannot complete this batch's criterion.
- The Fusion evidence index and detection streams consume only **trusted Fusion scope** session events; an ordinary Session's PTC events must be dropped (`service.recordToolEvidenceEvent` resolves the scope before ingesting).

## 6. The runtime fallback is a deterministic observer, not a third agent

- It consumes real trusted-scope events only: tool results, activation settlement, handoff history. It never reads a model's self-report and never probes periodically.
- Classification comes first: user control (Stop/Pause/steering) and an approval wait are **never** treated as failure; network/rate-limit/budget/compaction and an unexplained abnormal end are separated, and only the last one may force a handoff.
- Equivalent-failure fingerprints stay conservative: tool name + normalized arguments + stable error signature + batch + activation; only consecutive identical failures count, each scope/fingerprint nudges once, and state is bounded (`ScopedFailureDetector`).
- The nudge is injected exactly once at the next normal request (a scoped `systemPrompt` provider that clears itself on read); it never creates a request, and E2 asserts the total request count is unchanged.
- A forced-handoff text carries objective trigger facts and retrieval entries only; it never forwards the Sidekick's closing text, never produces a completion/continuation/acceptance, and never wakes the source Sidekick.
- Ping-pong: an escalate→return cycle around the same block nudges first and then pauses explicitly; creating an Agent just to retrigger detection is forbidden.
- Thresholds are configuration (conservative defaults); real-model calibration belongs to M9/OQ-025.

## 7. Recovery freezes, then asks — it never replays

- Startup recovery verifies durable facts and native state only: an uncertain domain stays `uncertain` (with `convergence` set honestly), and only an observed cancellation becomes `settled`.
- Every uncertain domain gets one `recovery_cases` row after recovery (`awaiting-user`); `/fusion status` reports `recoveryPending`, and the user confirms with `/fusion recover <caseId>` under an exact state-version compare-and-set.
- No old effect/activation/approval/handoff is replayed, an unknown outcome is never rewritten as confirmed, and the Stop latch wins.
- Native session history is not replayed automatically; the case summary says so explicitly (rc.5's `ctx.sessionQuery` is not wired).

## 8. Current boundaries (do not overclaim)

- G6 is now judged **PASS WITH LIMITATIONS** in the M6 final closeout; this is not an unconditional pass. Formal approval/recovery UI belongs to M7, Windows/Linux/SSH/WSL sandbox coverage to M8, and real-model threshold calibration to M9/OQ-025.
- Approval-policy restoration requires both a newly delegated Sidekick and proof from that Session's latest `approval/policy` event that the `never` policy came from `delegation`; a newer user restriction, missing source evidence or a non-`never` state must never be escalated.
- An ordinary non-Fusion Session still uses the native approval answerer. Fusion's `hold` bridge intercepts only when `bindingOf(session)` matches; otherwise it must call `next()`.
- After a Host restart, old pending/resolving approvals are durable `uncertain`; an old `/fusion approve|deny` must receive an explicit refusal, never a security argument based on a browser timeout.
- Runtime detection proves mechanism and classification boundaries with a scripted provider only; real-model false-positive rates and thresholds are not calibrated (M9/OQ-025).

## M6-R: Low-memory build (2026-11-29)

- On the 8 GB machine the former host declaration bundling (rolldown-plugin-dts) aborted consistently with SIGABRT (exit 134, abort at max RSS ≈ 1.93 GB); 4/6/8 GB heaps and a single-entry probe did not help. This is a V8 heap-limit abort, not the OS OOM killer.
- Adopted approach: JS bundling with `dts: false` plus `scripts/assemble-declarations.mjs`, which assembles each workspace's `tsc` declarations; the TypeScript AST rewrites private specifiers and source extensions by exact offset, and seven public entries get thin re-export declarations. Do not reintroduce a full declaration bundler or hand-written declarations.
- The build is serial: root `pnpm -r --workspace-concurrency=1 run build`, and the bundle runs clean → js-host → js-client → declarations as four independent sequential child processes; `DSH_FUSION_BUILD_HEAP_MB` defaults to 1536.
- The release contract is unchanged and strict: `pack:check` verifies the declaration closure, external type dependencies and the absence of private references; the new `types:packed` installs the real tarball plus fixed peers outside the repository and strict-type-checks a consumer of all seven entries with `skipLibCheck: false`.
- Key numbers: 4.29 s cold build, 391 MB peak, 66 `.d.ts` files, 231 KB tarball; a code-change rebuild refreshes declarations and a revert leaves 0 stale markers.
- Note: do not run Chrome E2E and a full tsc/build concurrently on a low-memory machine; serialization is a design premise.


## M6-S final safety hardening (2026-11-29)

- Non-nested macOS evidence now proves native `workspace-write` enforcement: a legal workspace write succeeds, outside writes are denied before and after one explicit approval, and that approval executes exactly once.
- Approval-policy restoration requires both a newly delegated Sidekick and native Session-log proof that the `never` policy came from delegation. Otherwise the plugin does not escalate and reports the approval channel as unavailable.
- After a Host restart, an old pending approval that cannot be held again is converged to durable `uncertain`; it is not operable, cannot be decided, and cannot replay.
- `/fusion resume` now wakes the Lead through a durable trusted `interrupt` handoff/effect. The same batch and Sidekick continue through a new resume activation without replaying old operations or approvals. The M6-S Pause scenario passes 41/41.


## M6 final closeout facts (2026-11-29)

- The formal DSH compatibility allowlist now contains exactly `0.2.2-rc.5`; rc.1–rc.4 are retired historical targets, not supported runtime releases.
- The M6-final non-Fusion native-approval control proves that an ordinary Session produces no Fusion approval, intervention, evidence or control records.
- After a restart, returning to the original Lead Session and running the old `/fusion approve` yields an explicit refusal. If the browser is still on the new-session home page, the command simply never reached the original collaboration domain; that is not evidence of a Host decision.

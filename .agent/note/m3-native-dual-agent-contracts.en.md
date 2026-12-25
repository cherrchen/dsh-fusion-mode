<div align="center">

# Non-negotiable facts of the M3 native dual-agent main chain (Agent knowledge)

[中文](./m3-native-dual-agent-contracts.md) | English

</div>

## Background

M3 (2026-11-28) built the native dual-agent main chain on top of M2 durable state: Lead lifecycle, Batch/Sidekick, multiple Activations, five formal handoff kinds, independent routing, and unified effect dispatch. The facts below are for M4 and later milestones; full evidence lives in the [M3 verification report](../../docs/reference/m3-verification-report.md), the [M3 state reference](../../docs/reference/m3-state-schema.md), and ADR-0010–0013.

## Facts and invariants to preserve

1. **One Lead is one durable root Native Session.** `agent/created` (preset=`fusion`, no parent) claims it idempotently; reloads only verify identity and never create a second Lead; a subagent or wrong preset is refused.
2. **UserTasks open only on real user messages.** `user/message` (source.kind=user) opens them; `fusion-handoff`/`fusion-decision` do not; `collab_task_complete` (Lead-only) is the minimal explicit finish; simple tasks create no Batch/Sidekick.
3. **A Batch maps one-to-one to a Sidekick Native Session.** A new delegation always gets a new Session; same-batch escalation/rework/resume keeps the original; accepted/abandoned/cancelled identities end forever.
4. **A Native Session is not an Activation.** One Session may hold several Activations, but the schema v3 partial unique index allows at most one `prepared/starting/started`; the current Activation is read deterministically by state priority then time/id, never an arbitrary history row.
5. **All five handoff kinds share one two-phase state machine.** Lead: `delegate`/`return_to_batch`/`rework`; Sidekick: `escalate`/`complete`. Model tools expose only the current role kinds; `interrupt`/`forced` stay trusted-control paths.
6. **Same-batch resume must use native Agent resume.** Restore with `ctx.agents.resume({ resumeSessionId })`, remount the preset, then deliver a `fusion-decision` `followup`; never copy history or fabricate Sidekick messages.
7. **There is exactly one effect-dispatch contract.** prepare (awaitable/cancellable) -> finalize (synchronous checks + intended-to-sent) -> invoke (same synchronous block) -> receipts validated by domain queue and generation; no `await` between finalize and invoke.
8. **Stop always wins.** A synchronous latch cancels in-flight native calls/approvals/PTC programs and freezes business tools; late settlements only add audit and never restore authority, deliver, or create a replacement Sidekick.
9. **Route authority is single-sourced.** Only `dsh-fusion-preset-service.routing.{lead,sidekick}`; mode/collab-tools rows carry no routing; same-batch work reuses the snapshot; an invalid route fails explicitly instead of switching silently.
10. **A Sidekick ending without a legal handoff is never faked as success.** Record `activation.ended-without-handoff`, move the Batch to `awaiting-decision`, retain the binding, deliver nothing, wake nobody; automatic fallback belongs to M6.
11. **Schema v3 and the lock are the reliability floor.** Migrations are monotonic, roll back on failure, and reject unknown versions; the lock publishes atomically, refuses unverifiable ownership, takes over stale locks with a single cleaner, and verifies pid+nonce on release.
12. **Recovery stays conservative.** A `sent` effect without a receipt becomes `uncertain` and is never replayed; restart never continues an active Sidekick automatically; SQLite is the only business-state authority with no in-memory fallback; Native Session logs remain the message/event authority.

## Verification entry points

```sh
pnpm test                    # E1 unit tests and built-artifact assertions
pnpm e2e:m1                  # real Web Host + browser M1/M2/M3 regression
pnpm e2e:m2                  # cross-process recovery 19/19
pnpm e2e:m3                  # browser real Host two-batch main chain 52/52
pnpm e2e:m3:headless         # UI-less real Host (sessionController-driven) 33/33
pnpm e2e:m3:lock             # single-writer lock 12/12
pnpm docs:check && git diff --check
```

## Pitfalls

- **The shipped `dsh headless` app cannot run preset sessions.** Upstream `assertAdoptable` explicitly refuses `agentPreset` sessions; UI-less evidence must use a real Host composition (Web profile + `ctx.sessionController`), without upstream changes and without substituting the Native Testkit for a real Host.
- **`ctx.sessionController.prompt` requires an AbortSignal.** Pass it as the second argument or the internal `throwIfAborted` crashes.
- **The rc.5 workspace has no concrete `ctx.sessionQuery` provider.** Use `ctx.agents.resume` for same-batch cold resume; the `subagents.sendMessage` cold path is unavailable.
- **Nested seatbelt forces PTC onto `danger-full-access`** (isolated scratch environment); the `workspace-write` enforcement path still needs a non-nested re-run.
- **Presetless Testkit roles come from the durable RoleBinding**; never infer the role from model arguments. A mounted preset wins.
- **Sidekick names must be unique** (`sidekick-<activation suffix>`) or the native subagent name collides.
- **An unverifiable lock is never taken over**; after a crash a lock file may need manual cleanup, which is the price of the conservative policy.
- **Agent file tools cap large reads.** Do not read-write whole source files above roughly 50KB; use targeted edits/appends and verify `wc -lc`.
- **M1–M3 never composed native Compaction.** ADD §12.2's "dual-role compaction positive case" has no evidence in the repository: the M1–M3 compositions never mounted the compaction plugin, and no `compaction/*` event was ever measured; native Compaction was actually wired and verified only in M4's E2/E3 compositions. Never backdate M4's compaction evidence to M1–M3, and never claim that dual-role compaction passed in M3.

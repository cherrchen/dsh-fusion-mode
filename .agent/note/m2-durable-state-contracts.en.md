<div align="center">

# Invariants of the M2 Durable State Core (Agent Knowledge)

[中文](./m2-durable-state-contracts.md) | English

</div>

## Background

M2 (2026-11-28) replaced the M1 in-process collaboration domain with a durable state core scoped to the Lead Session and owned by a plugin-private SQLite database. The facts and invariants below exist so later milestones do not rediscover them the hard way; full evidence is in the [M2 verification report](../../docs/reference/m2-verification-report.md) and the [state reference](../../docs/reference/m2-state-schema.md).

## Facts and invariants that must survive

1. **SQLite is the sole business-state authority; production has no in-memory fallback.** Any open/migration/transaction failure is fail closed: Fusion business operations are refused while non-Fusion modes keep running. Do not restore an in-memory fallback to make a test green.
2. **The scope is the Lead Session.** Every business table carries `lead_session_id` as the first composite primary-key column and the repository exposes only scoped reads/transactions. The only global reads (`listCollaborations`, `findRoleBindingBySession`, `findActivationBySession`) serve startup recovery and the trusted `agent/created` path; never expose them to model- or client-facing queries.
3. **Actors come from the host only.** The role comes from the mounted preset row, a Sidekick's domain/role comes from the durable RoleBinding, and a Lead domain is initialized from the Fusion-preset root Session at `agent/created`; model-supplied role/scope/epoch/owner never authorize anything. An unbound or mismatched Sidekick must be refused.
4. **Transactions are short and synchronous; native effects run outside them.** Transactions only write business state and the journal. Effects use a write-ahead journal (intended → sent → confirmed/failed/uncertain). A `sent` effect without a receipt may only freeze as uncertain; **never replay it**.
5. **Two-phase handoff.** The tool callback writes only `prepared` and sets owner=NULL; only a successful outer root `tools/result` atomically commits owner/epoch/effect. An outer failure rejects the intent without starting the target or lifting the guard.
6. **Do not mix version fields.** `stateVersion` (aggregate CAS) ≠ `planRevision` ≠ `batchRevision/revision` ≠ `epoch` (execution generation) ≠ `seq` (per-domain sequence). Owner/Stop/handoff changes must bump the epoch or sequence in the same transaction.
7. **Idempotency keys come from real calls.** Operation Key = hash(kind + lead + sourceSession + rootCallId + PTC subCallId). The same key with the same payload returns the existing result; a different payload conflicts. Do not key on a global rootCallId or a random id.
8. **Stop wins.** Stop takes an independent short transaction (never queued behind blocked commands) and writes a permanent latch. When the database cannot be written it still cancels native handles but returns `persisted=false`. Model tools cannot clear Stop or Uncertain.
9. **Recovery is conservative.** A clean `lead-active` keeps its view without waking a model; sidekick-active domains or unknown effects freeze as uncertain; stale Sidekick bindings end and batches that need a live Sidekick are cancelled; an undelivered completion is cancelled with a recorded reason and never wakes the Lead.
10. **In-process objects are not business state.** Agents, AbortControllers, promises, approval callbacks, activation handles, and tool guards live only in the process; after a restart, never fabricate a running Agent from a stored status string.

## Common verification entries

```sh
pnpm exec vitest run tests/unit     # E1: migrations/transactions/isolation/idempotency/recovery
pnpm exec vitest run tests/native   # E2: real testkit handoff/stop/approval/fail-closed
pnpm e2e:m2                         # cross-process positive + uncertain/stop negatives (real processes)
pnpm e2e:m1                         # real Web Host + browser regression
pnpm verify:all && pnpm docs:check
```

## Pitfalls

- **Node native TypeScript is strip-only by default**: `scripts/m2/phase.ts` is launched with `node --experimental-transform-types`; running parameter-property source files in strip-only mode fails with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`.
- **The cross-process driver depends on the built contracts package**: `scripts/m2/cross-process.mjs` builds `packages/contracts` first, otherwise the bare import resolves to a stale `dist`.
- **Do not call `coordinator.recover()` twice**: the second pass would read the state the first pass already froze and hide the unknown-effect count; a verifier reports only the first recovery pass.
- **Legacy M1 evidence has no trustworthy owner**: `ptc_tool_calls.lead_session_id` stays NULL and no domain query returns it; never guess ownership from workspace, time, or batch.
- **The default database path is per profile**: a second Host process on the same profile is refused by the pid lock, while different profiles use different subdirectories.

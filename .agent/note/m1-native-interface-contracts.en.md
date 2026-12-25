<div align="center">

# M1 native interface contract notes (agent knowledge)

[中文](./m1-native-interface-contracts.md) | English

</div>

## Background

M1 (2026-11-28) exercised the native DSH `0.2.2-rc.5` interfaces behind Fusion mode, PTC, approval, Stop, handoff, the client module, and SQLite. The facts and invariants below are meant to keep later milestones from rediscovering them the hard way; the full evidence is in the [M1 verification report](../../docs/reference/m1-verification-report.md).

## Facts and invariants that must survive future changes

1. **A mode is a native agent preset**: register it with `ctx.agentPresets.register()`; the Session header records `agentPreset`; the client roster is data-driven. Do not reintroduce a "mode toggle" or a private mode concept.
2. **The client anchor cannot move**: the `dsh-fusion-preset-client` row must stay on the bare package name, or `lib/client.js` never reaches the browser; subpath rows are never client rows.
3. **PTC exposes only `run_code` as a direct tool**: collaboration tools are program-only SDK bindings; calling them by name yields `UNKNOWN_TOOL`. Do not fall back to standalone function calling to make a test easier.
4. **`concludeTurn()` is not "abort the program"**: PTC forwards a nested successful result's termination marker, but a program can catch the error and keep running. Handoff therefore needs two phases (tool success + the outer root `tools/result` commit) plus a monotonic `agent.ctx.tools.guard`.
5. **Delegated child sessions default to `never` approval**: upstream `dsh-subagent` writes `approvalPolicy:'never'` (source `delegation`). The legitimate restoration is the public `setApprovalPolicy(session,'ask')` in `agent/created` (serial, before the first prompt). Never auto-approve and never forward approval to the Lead.
6. **Stop semantics**: `agent.cancel({kind:'user'})` and `subagents.interrupt(child,{kind:'user'})` propagate to the PTC program and inner calls; the host needs a permanent Stop latch until the next domain and must suppress completion delivery after Stop. Start the child with `delivery:'caller'` so the host decides whether to wake the Lead, instead of the native completion notice.
7. **Evidence comes from events**: pair inner calls by `tool/ptc-dispatch-start`/`tool/ptc-dispatch` (compare `subCallId` only by equality) and correlate with the outer call through `rootCallId`. Never treat the `run_code` return value as inner evidence.
8. **SQLite**: the target Node ships `node:sqlite`; the private store creates its own directory (0700/0600), uses WAL and `BEGIN IMMEDIATE`, and keeps a monotonic `schema_migrations` with fail-closed behavior on a newer schema.
9. **Client limits**: an out-of-tree client cannot add Remote endpoints or forwarded events; a custom approval/Stop panel must reuse native `session.cancel`, `subagents.interruptByUser`, and the native approval chain (ADR-0006).
10. **Environment limit**: when the host session itself runs inside the macOS seatbelt, nested `sandbox-exec` is unavailable; PTC can then only be verified with `danger-full-access`, and the confinement path must be rerun in a non-nested environment without blurring the evidence.

## Verification entry points

```sh
pnpm test        # E1 + E2 (real testkit)
pnpm e2e:m1      # E3: real Web Host + headless Chrome
pnpm verify:all  # full gate list (without docs:check)
pnpm docs:check
```

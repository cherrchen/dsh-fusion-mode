# M8-D-WINDOWS Wave 1 Entry Audit — Lead Integration Record

> 来源：Devin Cloud Windows Worker 最终结构化中文报告，由维护者于 2026-12-08 转交本地 Lead。本文是 Lead 的**审查与整合记录**，不是重新执行证据。Worker 原始报告、evidence zip 与 isolated candidate diff 作为 Cloud session 附件存在；本地 Lead 当前尚未能下载并逐项复核附件字节，因此附件 SHA 只能记录为 **WORKER-REPORTED / UNVERIFIED BY LEAD**。

## 1. Provenance and identity

| Item | Value |
| --- | --- |
| Worker | M8-D-WINDOWS |
| Session | `devin-897df11bd13a47c3a5aa71c5a1a34360` |
| Session URL | `https://app.devin.ai/sessions/897df11bd13a47c3a5aa71c5a1a34360` |
| Repository | `cherrchen/dsh-fusion-preset` |
| Branch | `main` |
| Entry HEAD | `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| Final tracked diff | empty（Worker-reported） |
| Product-source commit/push/tag/release/publish | none（Worker-reported） |
| Recommended support level | `CANDIDATE — NOT FULLY VERIFIED` |

Worker-reported artifact/evidence identities，Lead 尚未独立复核：

| Artifact | SHA-256 / identity |
| --- | --- |
| Evidence zip | `564a7b9c6eec55f1187f5e4af3776e8edff055cd39cb4812a2358ca01bd30571` |
| Evidence zip bytes | 6,059,421 |
| Windows packed tarball | `0ddc7bcaddccebf977bb226054b5183c0d4c0760c1ded037c16470bbb69340c3` |
| Windows packed tarball bytes / members | 548,338 / 122 |
| Coverage runId | `16ef1a0d-21bf-42d0-9eee-d64718268bd6` |
| Isolated `types:packed` candidate diff | attachment present; hash not reported in maintainer paste |

## 2. Free/no-cost and Windows Native proof

Worker-reported Free/no-cost evidence：

- `selected_devin_mode: free-for-teams`
- tool text explicitly says this is picker selection, not runtime confirmation
- final `acus_consumed: 0.0`
- no child sessions / extra Workers
- scripted/mock providers only; no real paid Provider

Lead assessment：与 Linux 相同，这满足 Wave 1 可用证据边界，但不是 runtime billing-enforcement proof。

Windows Native proof：

| Item | Value |
| --- | --- |
| OS | Microsoft Windows Server 2022 Standard |
| Version | `10.0.20348 Build 20348` |
| Architecture | x64 |
| Virtualization | cloud-hypervisor VM, HypervisorPresent=True |
| Filesystem | C: NTFS |
| Node platform | `win32` / `x64` |
| PowerShell | Windows PowerShell `5.1.20348.5622 Desktop`; no `pwsh` |
| Chrome | `156.0.8078.47` at non-standard Cloud path |

Lead independently probed the session earlier and observed Windows Server 2022 build `20348`, x64, Node `win32`. This supports Native Windows allocation; it is not WSL/Linux evidence.

Runtime identity：

- Node `v24.22.2`
- repo pnpm `11.25.0`
- npm `11.19.1`
- DSH exact `0.2.2-rc.5`

## 3. Packed artifact and install identity

Windows packed artifact：

- compressed SHA-256：`0ddc7bcaddccebf977bb226054b5183c0d4c0760c1ded037c16470bbb69340c3`
- bytes：548,338
- tar members：122
- same-checkout repeated pack reproducible
- M8-C reference compressed SHA：`844e6bef…` differs; no reference bytes/member metadata available, so equivalence cannot be claimed
- isolated install hash identity for `package.json`, `lib/index.js`, `lib/client.js` matches tar members
- plugin remove/add exit 0; reinstall restores hashes; database retained

Cross-platform artifact facts now available:

| Platform | compressed SHA-256 |
| --- | --- |
| M8-C reference | `844e6bef634d75033d470384b3861e345d9d6decb0889bb04278eb7f520ed901` |
| Linux Wave 1 | `cbada8481d3024c1f2b9b3685db7c8b1de0776799247131d4b402558bfbd10c3` |
| Windows Wave 1 | `0ddc7bcaddccebf977bb226054b5183c0d4c0760c1ded037c16470bbb69340c3` |

All three have same bytes/member count according to reports, but compressed bytes differ. This confirms the artifact identity governance gap: compressed SHA alone is not a sufficient cross-platform content identity unless the compression/packing pipeline is proven byte-deterministic across platforms.

## 4. Gate matrix

Worker-reported results：

PASS：

- `compat:check`
- `typecheck` after `corepack enable`
- `lint`
- `docs:check`
- `build`
- `pack:check`
- `smoke` 32/32
- `smoke:packed`
- targeted storage/recovery vitest：4 files, 21 passed, 1 skipped
- targeted stop/approval/handoff/queue-internal vitest：7 files, 35 passed
- `coverage:scope`

FAIL / blocked：

- `types:packed` FAIL：`npm install failed (exit null)` due Windows npm/tsc `.cmd` spawn invocation
- full `pnpm test` FAIL：122 files / 1209 tests：1162 passed, 45 failed, 2 skipped
- coverage test gate FAIL：1163 passed, 44 failed, 2 skipped
- `coverage:check` REGRESSION-FAIL against accepted baseline; not a Windows formal verdict because the run itself is test-gate failed
- `e2e:m2` FAIL：cross-process script cannot spawn `pnpm`
- `e2e:m5:headless` FAIL：POSIX quoting reaches PowerShell, ParserError
- `e2e:m6:crash` FAIL：10/11 PASS; only failure is POSIX SIGKILL metadata oracle
- `e2e:m4:headless` FAIL：118/119 PASS; only failure is Host cleanup ownership UNVERIFIABLE because Windows process/listener ownership backend is missing
- visual M6/M7 approval/stop/recovery lanes NOT RUN / BLOCKED

Isolated candidate diff for `types:packed` was validated by Worker as strict PASS but **not applied** and therefore is not a formal gate pass. Lead must review the actual diff before integration.

## 5. Native Host and Chromium

Positive evidence：

- real packed Web Host starts under isolated `DSH_HOME` / profile `wave1web`
- first Host pid 7004, port 18765, HTTP 200
- force-kill then same-profile restart: new pid 3524, port 18766, HTTP 200
- direct Node-spawned Chromium headless exits 0 and outputs DOM
- `m4:headless` 118/119 PASS, so most real Host/scripted-model domain/handoff chain behavior runs on Windows
- uninstall/reinstall PASS and database retained

Primary blocker：

- Browser/CDP lifecycle harness has no Windows process identity/listener ownership implementation.
- Existing harness depends on Linux `/proc`, Darwin helper, `ps/pgrep/lsof`.
- Result: 15 browser lifecycle, 8 Host lifecycle, and 3 process ownership tests fail or become unverifiable.
- Therefore visual browser/CDP behavior is **BLOCKED**, not product-pass and not proven product-fail.
- One orphan fake Chrome process was left by a test and manually killed; this is a cleanup defect.

Second-Host same-profile probe is inconclusive: the web listener can start while the writer lock does not change owner, but the harness cannot yet prove whether Fusion service/UI fail-closed correctly.

## 6. Sandbox / ACL / NTFS / reparse evidence

Upstream rc.5 facts：

- Windows chain in `dsh-sandbox-local` selects `windows-acl`
- upstream declares Windows ACL enforcement **partial**
- reasons include NTFS hardlink aliasing, unrestricted reads, network/process visibility, and integrity/AppContainer boundaries

Direct ACL runner probe：

- workspace-write mode：workspace/private temp writes allowed; temp root/outside writes EPERM
- read-only mode：workspace/private temp/temp root/outside writes EPERM

Lead assessment：this is real positive evidence for the upstream direct runner only. It is **not** Fusion Host integrated sandbox proof. Existing M5 lane uses `danger-full-access` and `approval.policy: never`, so it cannot prove integrated sandbox/approval.

NTFS/path facts：

- hardlinks work; Node `stat.ino` same for hardlink, `nlink=2`
- hardlink publication collision returns `EEXIST` and preserves original
- filesystem is case-insensitive for alias reads
- directory symlink and junction can be created
- delete of open file can enter delete-pending semantics; unlike POSIX unlink-open
- rename over open destination fails `EPERM`
- `chmod 0600` observed as mode `0o666`; it is not NTFS ACL enforcement
- loopback admin share / extended `\\?\` paths can support hardlink/SQLite in probe, but this is not real remote SMB evidence

## 7. Writer Lock / storage / WAL

Positive evidence：

- `scripts/m3/lock-process.mjs` / `pnpm e2e:m5:lock`：33/33 PASS on Windows
- deny-read lock ACL probe fails closed and preserves the lock
- live unrelated PID + wrong nonce is conservatively refused
- NTFS hardlink/inode primitives needed by witness logic exist
- real Host force-kill/restart demonstrates stale takeover + WAL recovery
- post-restart database：`quick_check=ok`, WAL mode, Fusion application id, 30 tables, schema v12

Important limitations：

- pid liveness is not process-instance identity; Windows start/creation identity is not validated
- POSIX compare-and-unlink reasoning cannot be assumed equivalent on Windows
- ACL privacy hardening is not verified: inherited ACL had SYSTEM/Administrators/current user full control; no Everyone ACE observed, but `chmodSync` does not tighten NTFS DACL
- deterministic crash during takeover cleanup remains NOT RUN
- backup/restore remains outside current design

## 8. Crash / recovery / migration

- real Host force-kill/restart PASS
- `e2e:m6:crash` 10/11 PASS; core uncertain/unknown/no-replay semantics pass
- sole failure is POSIX signal metadata oracle
- targeted migration/storage lanes pass
- corrupt/foreign/newer DB implementation remains fail-closed, but Windows full suite exposed handle-leak/delete-semantics failures in some tests
- crash during takeover lane NOT RUN
- backup/restore NOT RUN / out of current design

## 9. Stop / Handoff / Queue / Approval / uninstall

- targeted native/control lanes：35/35 PASS
- `m4:headless` 118/119 PASS supplies substantial real-Host handoff/domain evidence
- DEC-B3 two-Lead queue test timed out once in full suite but passed in coverage and isolated rerun; classified as intermittent timing/resource flake, root cause unresolved
- visual approval/stop/recovery lanes NOT RUN / BLOCKED by browser ownership harness
- uninstall/reinstall PASS, database retained
- Queue lifecycle parity after real Host restart not visually verified

## 10. Coverage collectability

- coverage collection and sealed manifest are possible on Windows
- runId：`16ef1a0d-21bf-42d0-9eee-d64718268bd6`
- product measured coverage：statements 83.14%, branches 78.62%, functions 85.68%, lines 87.81%
- engineering measured coverage：statements 51.88%, branches 51.42%, functions 52.96%, lines 53.93%
- suite completeness PASS and evidence integrity PASS
- test gate FAIL and formal baseline eligibility FAIL

Lead assessment：Windows coverage collection exists, but no formal coverage verdict can be claimed. Path-fixture failures also mean cross-platform merge refusal is not yet proven on Windows.

## 11. Cleanup outcome

Worker-reported cleanup：

- real Hosts and second Host probes terminated
- no remaining `dsh-fusion-preset` node process in final scan
- orphan fake Chrome pid 8716 manually identified and killed; recorded as harness cleanup failure
- stale lock manually removed only after verifying no wave1web Host; final DB `quick_check=ok`
- evidence directory and selected `%TEMP%` residue retained intentionally for audit
- final tracked repo diff empty

## 12. Lead review — findings carried forward

| Finding | Classification | Lead disposition |
| --- | --- | --- |
| Windows process ownership backend missing | BLOCKER / test infrastructure | Highest-priority Wave 2 platform patch; unlocks browser/Host/visual lanes |
| POSIX signal metadata oracle | test oracle defect | Must use platform-correct termination semantics |
| chmod/mode bits not ACL enforcement | product security verification gap | Requires explicit Windows ACL privacy contract and effective-access tests |
| npm/tsc `.cmd` spawn failure | engineering gate defect | Isolated candidate direction plausible; Lead must inspect/apply minimally |
| PowerShell quoting in M5 | e2e harness defect | Use argv array or PowerShell-native invocation |
| POSIX path fixtures | test infrastructure defect | Make fixtures platform-aware while preserving foreign-root negative tests |
| open-handle/delete semantics | test/product lifecycle risk | Close all handles; audit plugin mount failure cleanup; do not hide residue |
| two-Lead queue timeout | intermittent flake | Needs diagnostics; no skip |
| orphan fake Chrome | cleanup defect | Fix ownership/reaping |
| second Host behavior inconclusive | evidence gap | Re-test after browser harness fix; web listener alone is not writer violation |
| integrated workspace-write sandbox missing | coverage/evidence gap | Required before Windows support can be claimed |
| coverage cross-platform refusal unproven on Windows | coverage security gap | Fix path fixtures then rerun |

## 13. Lead verdict on this report

- Report is internally coherent and appropriately conservative.
- `CANDIDATE — NOT FULLY VERIFIED` is the correct Wave 1 recommendation.
- Windows must not be claimed `SUPPORTED`; Windows CI must not become a required passing lane on current evidence.
- Because the raw evidence zip/report/candidate diff attachments are not yet locally available to Lead, attachment hashes and detailed outputs remain **WORKER-REPORTED** until locally spot-verified.
- The isolated `types:packed` candidate diff is not accepted merely because the Worker reports success; Lead must inspect the diff before deciding whether to integrate it.

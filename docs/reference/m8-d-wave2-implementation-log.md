# M8-D Wave 2 Implementation Log

> 状态：**IN PROGRESS / NOT A FINAL CANDIDATE**。本文件记录维护者裁决 D-RDR-01=C、D-RDR-02=B、D-RDR-03=A/C hybrid 后，Lead 在当前工作树实施的首批共享安全、数据生命周期与平台工程修复。当前尚未 freeze unified candidate，尚未进行 Linux/Windows Wave 2 Cloud revalidation，未 commit/push/tag/release/publish。

## 1. Decision inputs

- D-RDR-01=C：macOS、Linux、Windows Native Host 都必须达到最终支持门槛；WSL/SSH/multi-root 仍 out of scope/not verified。
- D-RDR-02=B：默认保守、无自动删除；Phase 1 只允许 dry-run/preview + trusted user authorization 的手动清理。
- D-RDR-03=A/C hybrid：Schema 保持 v12；实现迁移前一致备份与静态恢复合同；若 v12 不足再回审 v13。

Canonical decision package：[m8-d-wave1-consolidated-decision-package.md](./m8-d-wave1-consolidated-decision-package.md)。

## 2. Production/infrastructure changes implemented locally

| Area | Change | Verification so far | Remaining limitation |
| --- | --- | --- | --- |
| Pre-migration backup | `FusionDatabase.open` now detects a pre-existing older-version database under the single-writer lock, serializes a consistent SQLite image before migrations, writes it atomically under `backups/`, verifies quick_check/application/schema, and writes a SHA-256 manifest. Backup failure blocks migration. | `tests/unit/sqlite.spec.ts` 22/22 PASS on macOS | Linux/Windows revalidation pending; no automatic restore invocation |
| Static restore primitive | `restorePreMigrationBackup` validates manifest/path/hash/quick_check/schema, requires explicit `REPLACE_EXISTING_FUSION_DATABASE`, acquires writer lock, refuses live writer, quarantines current DB/WAL/SHM rather than deleting them, publishes backup and validates restored image. | unit evidence: original v1 image restored; post-migration canary absent; tampered backup refused; live writer refused | primitive only; no UI/operator command yet; failure-injection matrix and Windows delete/rename semantics pending |
| Orphan artifact cleanup infrastructure | `ArtifactStore.inspectOrphans` provides non-destructive dry-run; `previewOrphanArtifactCleanup` binds exact candidates/references/age policy by SHA-256; `executeOrphanArtifactCleanup` requires explicit token, protects newly referenced paths, and deletes only unchanged previewed file identities. | `tests/unit/m4-artifact-store.spec.ts` 13/13 PASS on macOS | infrastructure only; production artifact store is not wired into Host service; no trusted user UI/audit persistence yet; not automatic retention |
| SQLite test handle lifecycle | corrupt-file probe now closes `DatabaseSync` explicitly. | sqlite spec PASS | Windows EPERM cleanup matrix pending; mount-failure paths still need audit |
| Writer Lock process-instance identity | lock records now publish `processInstanceId` in addition to pid/nonce/start time. Linux uses boot-id+startTicks, Windows uses Win32 creation ticks, macOS uses one-second `ps lstart` as a documented weaker identity; live matching owners are refused, mismatched reused pids may be treated stale, unavailable identity probes remain conservative, and legacy pid-only locks stay conservative. | `tests/unit/sqlite.spec.ts` 22/22 PASS; `pnpm e2e:m5:lock` 33/33 PASS on macOS | macOS identity has a same-second reuse residual; real Linux/Windows validation pending; deterministic takeover-window crash still absent |
| Storage alias hardening | database open refuses symlinked final private directories, database/WAL/SHM symlinks (including dangling symlinks), and hardlinked database files instead of following shared-inode/path identity. | sqlite spec 22/22 PASS; lock lane 33/33 PASS on macOS | ancestor canonical parent trust is still a deployment boundary; this is storage-file hardening, not workspace sandbox hardlink-boundary closure |

## 3. Platform/test-engineering changes implemented locally

| Area | Change | Verification so far | Remaining limitation |
| --- | --- | --- | --- |
| `types:packed` | equivalent of the Windows worker candidate direction integrated by Lead: npm CLI invoked through Node using existing `npmInvocation`; TypeScript invoked as `node node_modules/typescript/bin/tsc` instead of `.bin`/`.cmd` shim. | local macOS strict `types:packed` PASS, all seven entries resolved | real Windows validation pending |
| Windows process ownership backend | `scripts/e2e/browser.mjs` has a win32 backend using Win32_Process CreationDate/CommandLine, strong `win32:<creationTicks>` instance id, process-tree emulation, structured command-line matching, and Get-NetTCPConnection listener ownership. Post-Wave-2 remediation distinguishes an absent listener (`available:true`, zero pids) from a real enumeration failure and reduces generic identity probes to one PowerShell invocation plus one point-in-time WMI row. | macOS process/browser/Host lifecycle suites 64/64 PASS after remediation | real Windows revalidation pending; protected-process behavior, remaining PowerShell/CIM cost and cleanup outcome must be cloud-validated |
| Windows pnpm invocation | `scripts/m2/cross-process.mjs` uses shell fallback for pnpm only on win32. | syntax/lint PASS | real Windows `e2e:m2` pending |
| M5 oracle quoting | generated oracle command uses PowerShell-native `& 'node' 'oracle'` on win32 instead of POSIX shell semantics. | syntax/lint PASS | real Windows m5 headless pending; POSIX regression pending |
| M6 crash oracle | oracle accepts platform terminate semantics: POSIX requires SIGKILL; Windows requires non-zero termination rather than POSIX signal metadata. | local macOS `pnpm e2e:m6:crash` 11/11 PASS | real Windows lane pending |

## 4. Explicitly not yet implemented

1. Canonical ancestor/reparse trust hardening beyond the final storage directory and direct storage-file alias refusals (M8D-F03 remains partial).
2. Workspace sandbox hardlink-alias boundary enforcement or documented final boundary (M8D-F04; the new SQLite storage hardlink refusal does not close this upstream sandbox issue).
3. Windows DACL privacy effective-access validation (implementation now exists locally; real Windows proof pending).
4. Production wiring of ArtifactStore or a trusted user-facing cleanup flow.
5. Durable audit persistence for cleanup execution.
6. Full retention implementation for authoritative domain history.
7. Windows real validation of the now platform-aware coverage/path fixtures and cross-platform merge refusal tests (M8D-F18/F24).
8. Deterministic crash-during-takeover fault injection (M8D-F12).
9. Integrated Windows workspace-write sandbox/approval visual lane (M8D-F23).
10. Unified final candidate, Wave 2 Linux/Windows cloud revalidation, cross-platform artifact identity comparison using the new normalized digests, formal coverage merge.

## 5. Current evidence commands

Completed locally so far:

```text
pnpm types:packed                         PASS (strict, macOS)
pnpm test tests/unit/sqlite.spec.ts       PASS 22/22
pnpm test tests/unit/m4-artifact-store.spec.ts PASS 13/13
pnpm test tests/unit/e2e-process-ownership.spec.ts tests/unit/e2e-browser-lifecycle.spec.ts tests/unit/e2e-host-lifecycle.spec.ts PASS 64/64
pnpm e2e:m6:crash                         PASS 11/11
pnpm typecheck                            PASS
pnpm lint                                 PASS
```

Additional local evidence after the Writer Lock/alias hardening:

```text
pnpm verify:all                          PASS
  (lint, typecheck, build, full test, smoke, pack:check, types:packed, smoke:packed)
full test inside verify:all              PASS 122 files / 1220 passed / 1 skipped / 0 failed
pnpm e2e:m5:lock                         PASS 33/33
pnpm pack:check                          PASS; artifact identity prints compressed/uncompressed/member-manifest/key-member digests
```

Post-change macOS Wave 2 packed artifact identity after a real build (repeat `pack:check` reproducible locally):

```json
{
  "compressedSha256": "4878d1151cc521af2b731d1c54f2bce69033585bed4ee1ae528eeb3e881e46e4",
  "compressedBytes": 552680,
  "uncompressedSha256": "6d8728cc80a11ba9a860c2799781bfb7c271af78ec2f7794f2fdbe01543c5e0c",
  "uncompressedBytes": 2432000,
  "memberCount": 123,
  "memberManifestSha256": "aa5abe69ca833c097b4070d5ae30bba09114a774bdfde02b2357f196f528d284",
  "keyMembers": {
    "package/package.json": "6ccc4bb5cf89d4b88a2fb20d86200092a12b5d8eb88c8eb5ed159713f8f8ed24",
    "package/lib/index.js": "b37d5866e74aebd6e854da7c8466b9ca06aaafbf93260b7a2acb7f8e557546a0",
    "package/lib/client.js": "7bf291e5e39552052e879da7653c7142ba6dd014e9bf9ac7e76ef13ac0b69b20"
  }
}
```

The earlier `ce33247b…` uncompressed hash belongs to the entry/M8-C-content artifact before the new `artifact-cleanup` declaration/source entered the built package; it is useful only as a same-source macOS/Linux packaging comparison, not as the Wave 2 candidate hash.

## 6. Wave 2 Cloud revalidation outcome（lead integration summary）

- Linux：`SUPPORTED WITH RECORDED LIMITATIONS` recommended by worker. Positive: full test/gates PASS, normalized artifact identity exact, writer/backup/alias/artifact probes PASS. Retained: Landlock ABI4 partial/no bwrap/pre-existing hardlink alias boundary, coverage REGRESSION-FAIL, stale browser oracles, m7 Stop visual failures, closeout S03 NOT RUN, hidden `/proc` diagnostic precision.
- Windows：still `CANDIDATE — NOT FULLY VERIFIED`. Positive: engineering spawn fixes, M5/M6/writer-lock/backup/alias/artifact/second-Host evidence. Blockers: full suite 44 failed, ownership backend absent-listener semantics + PowerShell cost + cleanup UNVERIFIABLE + orphan fake Chrome recurrence, Windows DACL privacy missing, locale-dependent visual harness, integrated sandbox/approval absent, coverage fixtures/formal eligibility failing.

Immediate Lead remediation priorities before any next wave: fix Windows listener enumeration empty-vs-unavailable semantics; batch/cache Win32 process identity or use lower-cost API; make cleanup evidence deterministic; platformize POSIX signal/path/file-URL fixtures; remove hardcoded Chinese visual oracles or provide supported locale forcing; define Windows DACL privacy contract; investigate backup-failure source-byte mutation; then revalidate Windows first and Linux only for affected shared fixes.


## 7. Post-Wave-2 Lead remediation batch（uncommitted）

This batch responds directly to the two maintainer-supplied evidence zips. It is remediation evidence, not a final candidate.

| Area | Implemented change | Local verification | Remaining gate |
| --- | --- | --- | --- |
| Raw evidence verification | Linux zip/report and Windows zip/report were downloaded from maintainer-supplied local files, independently SHA-256 hashed, and extracted with directory-entry handling. Linux zip `ac02445c180cf9c4e04ff28118f30e7083bb8356750cd2cfe58c6dc8eaedb549`; Linux report `af7a459d180e1ac54bed6f4d2fd4c3ce8ed6c64f79ba326b21aa99d58d4f078a` (22,596 B). Windows zip `d70cb6b286900e67a9ae5f32e3d5f37ff2a0b472a10beb74ab686c18d15e9818`; Windows report `b11975b47822d92adddfb3eaf5fbbc37ae118d16639bbde8ad2db37d976d5ade` (29,264 B). | hashes match the worker-reported Linux values and the Windows zip value; extraction completed for Linux and for a fresh Windows path | Windows zip entries use backslash-bearing names on non-Windows; analysis treats them as raw evidence, not a portable checkout layout |
| Windows listener semantics | `probePortOwners` now treats a successful `Get-NetTCPConnection` query with no rows as `available:true` + `pids:[]`; only PowerShell/CIM/parse failures remain unavailable/fail-closed. | ownership/browser/Host unit suites 64/64 PASS on macOS | real Windows probe must verify both absent and owned listeners |
| Windows identity cost | process identity uses one PowerShell invocation for generic reads and one point-in-time `Win32_Process` row instead of repeated generic probes and two WMI reads. The WMI row binds pid/parent/CreationDate/CommandLine as one object. | same 64/64 suites PASS | real per-pid latency, protected-process behavior and cleanup cascade must be re-measured on Windows |
| POSIX scenario env assignment | package `M6_SCENARIO=...`/`M7_SCENARIO=...` scripts now launch through `node scripts/e2e/with-scenario.mjs`, so npm scripts no longer depend on POSIX `VAR=value command` syntax. | syntax PASS; coverage scope updated for the new engineering file | real Windows lane execution pending |
| Browser locale oracles | browser drivers now accept the exact Chinese and English forms for New Session/Continue/workspace picker/default workspace/composer placeholder; `clickText` supports localized exact-text arrays. M4/M5 stale console oracle now uses `workspace services ready`; M6 Stop oracle accepts the exact current stop text. | all e2e scripts parse; unit suite PASS | real English-Chrome Windows lane and Linux lane still required; this does not fix product behavior mismatches such as M7 Stop control placement |
| POSIX path/file-URL fixtures | CMRR relative-workdir expectation is platform-separator aware; coverage identity fixtures build expectations with `join`; coverage merge already compares drive-less absolute forms on Windows. M8-B3 crash file URL/path assertion uses `pathToFileURL`/`join`. | CMRR + coverage identity/tooling/merge 134/134 PASS on macOS | real Windows unit validation pending; foreign-root negative tests remain mandatory |
| Windows DACL privacy implementation | new `windows-private-acl.ts` applies a non-inherited DACL with exactly one full-control allow rule for the current-user SID. SQLite private directories/DB/WAL/SHM/backup files and artifact-store directories/objects call it on Windows; POSIX keeps explicit `0700/0600`. Failure is fail-closed. | typecheck PASS; sqlite 22/22 and artifact 13/13 PASS on macOS | must be validated by real Windows effective-access/DACL probes; artifact permission test remains to be unskipped/adjusted for Windows |
| Coverage scope | `with-scenario.mjs` classified as engineering source; product source count updated to 102 after Windows ACL module. | `coverage-scope.spec.ts` 30/30 PASS | formal coverage identity/run must be regenerated after candidate freeze |



### 7.1 Local verification of the post-Wave-2 remediation batch

Completed on the uncommitted macOS worktree after the fixes above:

```text
pnpm lint                                   PASS
pnpm typecheck                              PASS
pnpm test                                   PASS 122 files / 1220 passed / 1 skipped / 0 failed
pnpm build                                  PASS
pnpm pack:check                             PASS
pnpm types:packed                           PASS strict, skipLibCheck disabled, all seven entries resolved
pnpm e2e:m3                                 PASS real packed Web Host + Chromium lane
pnpm docs:check                             PASS 0 errors / 0 warnings
```

Fresh post-remediation artifact identity (macOS; not yet cross-platform proof):

```json
{
  "compressedSha256": "2b3659420fef463e78f442982be54f205564d13909dd72c2304f45598e858b5e",
  "compressedBytes": 554272,
  "uncompressedSha256": "09896aaca236fb09962b9606828fb6037228a80212338338b955b110f3e05d79",
  "uncompressedBytes": 2436608,
  "memberCount": 124,
  "memberManifestSha256": "1aeb1a9938c3e3f0452f8c90934b605f17209ba0d9a51d97e6dbf2691ab5a0a1",
  "keyMembers": {
    "package/package.json": "6ccc4bb5cf89d4b88a2fb20d86200092a12b5d8eb88c8eb5ed159713f8f8ed24",
    "package/lib/index.js": "f5cfcc518cd3746f67528d3e9e0e77f4baf67abeff08de2133a163794857eec7",
    "package/lib/client.js": "7bf291e5e39552052e879da7653c7142ba6dd014e9bf9ac7e76ef13ac0b69b20"
  }
}
```

Candidate handoff patch regenerated after this batch:

```text
.work/m8-d/handoff/m8-d-wave3-candidate.patch
SHA-256: recorded in the external handoff manifest, not embedded here because embedding it would recursively change the patch contents
size: recorded in the external handoff manifest
patch applicability: git apply --check PASS against git archive of entry HEAD 905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e
```

This remains **not a final candidate**: Windows Wave 3 must validate process ownership/listener semantics, DACL effective privacy, English browser lanes, platform fixtures and cleanup outcomes; Linux Wave 3 only needs targeted revalidation of shared harness/oracle changes unless the maintainer expands scope.


## 8. Linux Wave 3 integration note

The Linux Wave 3 worker validated patch `8d8e08f6…` exactly and recommended `SUPPORTED WITH RECORDED LIMITATIONS`: engineering gates/full test/normalized artifact identity/writer/backup/alias/cleanup lanes PASS. It also proved the Wave 3 locale remediation incomplete because six drivers still hardcoded the Chinese `发送` send-button selector. Lead attempted to patch those selectors, but Linux Wave 4 later proved that the committed `395ce44b` replacement did not actually match the escaped JS string and the drivers remained byte-identical. That claim was false for the committed Wave 4 candidate; the corrected selector replacement is part of the post-Wave-4 remediation and still requires unforced-locale browser revalidation. The report-noted stale patch-size metadata was removed; the external manifest remains authoritative.

## 9. Windows Wave 3 integration and immediate repair

Windows Wave 3 correctly rejected candidate `8d8e08f6…` as `UNSUPPORTED` because the local DACL implementation passed a SID string that PowerShell treated as an untranslatable `NTAccount`. Lead repaired the implementation to pass the `SecurityIdentifier` object (`.User`, not `.User.Value`). The same round attempted but failed to repair the remaining hardcoded send-button oracle (proved by Linux Wave 4), and correctly added a platform-conventional Chrome fallback, made Host lifecycle termination expectations platform-aware, fixed the M5 chain-result false positive, and corrected the crash harness exact-driver-path fixture. Focused macOS verification after repair: typecheck PASS, lint PASS, sqlite/artifact/Host-lifecycle/crash-harness 76/76 PASS. These repairs are intentionally committed as the next validation candidate rather than transferred as another patch; Windows/Linux Wave 4 must pull the committed revision and revalidate from scratch. Wave 3 findings that remain open until real evidence returns include browser lifecycle timing/cleanup stability, CMRR platform path semantics, integrated sandbox/approval evidence, coverage anti-regression, Linux sandbox boundaries, and stale UI contract oracle adjudication.


## 10. Linux Wave 4 integration and post-Wave-4 remediation

Linux Wave 4 validated committed `395ce44b` from the remote without a patch and recommended `SUPPORTED WITH RECORDED LIMITATIONS`: engineering gates/full test/writer/backup/alias/cleanup/zh-CN browser lanes PASS. It also proved a Lead documentation/handoff error: the claimed send-button fix was absent from the committed drivers because the earlier text replacement did not match the escaped JS string. Post-Wave-4 Lead remediation now makes the actual selector change (`发送`/`Send`), replaces the archive session reader's magic-byte scan with sequential zstd frame parsing, corrects the Stop UserTask oracle to the ADR-0038 contract, makes sandbox denial/enforcement text platform-aware, and uses platform-native path resolution for CMRR relative workdirs. These are local/uncommitted until the next commit and require Linux+Windows targeted revalidation. Wave 4 report hash `d3ca967fa516cbfb3e8acb413d9577b0bf9d3fdeef768c3fa4bb0d3526efcdf7`; evidence zip hash `ae02075f38003bde93da0f1f06b2428aadef74290e718ea494f0015d7324a2ca` are maintainer/worker-reported and not yet locally byte-verified.


Post-Wave-4 local verification before the follow-up commit:

```text
pnpm typecheck                         PASS
pnpm lint                              PASS
pnpm test                              PASS 122 files / 1220 passed / 1 skipped / 0 failed
pnpm e2e:m6:stop                       PASS 40/40
pnpm e2e:m6:sandbox                    PASS 46/46
node scripts/e2e/m7-uninstall.mjs      PASS 159/159 + 1 N/A across uninstall/archive lifecycles
LANG=C.UTF-8 pnpm e2e:m3               PASS, but local Chrome remained zh-CN
CHROME_PATH=<force-en wrapper> pnpm e2e:m3 PASS with body evidence `New Session`
docs check                             PASS
```

The forced-English m3 PASS is direct local evidence that the corrected send-button selector works in an English UI. The m7 uninstall/archive PASS is direct evidence that sequential zstd frame parsing fixes the prior `2 started / 7 ended` reader artifact.


## 11. Wave 5 integration and post-Wave-5 remediation

Linux Wave 5 validated committed `9248336e` as `SUPPORTED WITH RECORDED LIMITATIONS`: unforced/English browser lanes passed, m6 Stop 40/40, m6 sandbox 46/46, zstd frame-boundary decoding was independently verified, and the remaining Linux limitations are Landlock ABI4 partial/no bwrap, hardlink escape, ancestor symlink trust, coverage anti-regression and m7 visual-oracle adjudication.

Windows Wave 5 validated the same commit as `CANDIDATE — NOT FULLY VERIFIED`. It positively verified owner-only DACLs, storage recovery, writer-lock identity, m6 Stop, uninstall/reinstall pending-approval lifecycle, bilingual send selectors and archive zstd decoding. It also exposed the next blocking cluster: roughly two seconds per PowerShell DACL hardening call, artifact writes around 10.7 seconds, backup/restore timeouts, browser/Host lifecycle timing and residual POSIX oracles, PowerShell-incompatible POSIX sandbox probe commands, CMRR approval-path presentation escaping, malformed/default Chrome-path ambiguity, and coverage/full-suite failures.

Post-Wave-5 Lead remediation now:

- batches SQLite backup database+manifest publication into one ACL-hardening operation and avoids a second identical SQLite file-hardening invocation when no new file identity appeared;
- batches artifact directory hardening, caches already hardened artifact directories within one Host process, and relies on hardlink inode ACL inheritance for newly published objects instead of hardening the same inode twice;
- generates platform-native sandbox probe commands (`printf ... && ...` on POSIX shells, .NET `WriteAllText` plus PowerShell `;` on Windows);
- makes SQLite POSIX-mode assertions non-Windows-only rather than treating ACLs as mode bits;
- makes browser lifecycle process-group/exit-code assertions platform-aware;
- migrates the m7 visual lane away from the retired `[data-fusion-controls]` wrapper and hardcoded Chinese Files-pane opener;
- changes the archive session-log oracle to judge the final durable generation after Host shutdown rather than transient pre-compaction bytes.

These changes require Linux/Windows Wave 6 revalidation. They are remediation of measurement and cost defects; they do not close CMRR escaping presentation, coverage anti-regression, browser process-enumeration cost, integrated Windows sandbox enforcement, Landlock/hardlink/ancestor-symlink boundaries, or the remaining m7 warning-detail/model-menu evidence questions.


Post-Wave-5 local verification on macOS before commit:

```text
pnpm lint                              PASS
pnpm typecheck                         PASS
focused sqlite/artifact/CMRR/browser/Host/process tests PASS 111/111
pnpm test                              PASS 122 files / 1220 passed / 1 skipped
pnpm e2e:m6:sandbox                    PASS 46/46
pnpm build                             PASS
pnpm pack:check                        PASS
pnpm docs:check                        PASS 0 errors / 0 warnings
```

`node scripts/e2e/m7-uninstall.mjs` remains a local FAIL in the archive phase (154/159 in the latest run). The failure cluster is browser/archive-oracle instability; the final-generation oracle still observed `2 started / 7 ended`, so M8D-F10 remains OPEN and is not evidence of a missing product turn/end by itself.


## 12. Linux Wave 6 integration and post-Wave-6 remediation

Linux Wave 6 validated committed `e2337b1f` as `SUPPORTED WITH RECORDED LIMITATIONS`: engineering gates, full tests, zh/English browser lanes, m6 Stop/sandbox and writer/backup/alias/cleanup probes PASS; m7 Stop improved from 6 to 3 failures. The Worker also proved that the final bytes of the session artifact decode to a balanced turn lifecycle while the lane's one-shot final read can still observe a pre-compaction generation. Lead audit then found a second, older zstd magic-offset reader in `scripts/e2e/archive-lifecycle.mjs`; all session-artifact readers now use the frame-boundary `decodeSessionFrames` helper. The final archive oracle must therefore judge only the post-shutdown durable generation, not transient append bytes.

Post-Wave-6 Lead remediation completed locally:

- CMRR approval facts use an adjudicated injective presentation contract: ordinary text and Windows path separators remain readable, real control characters become visible glyphs or `⟨U+XXXX⟩` tokens, and literal counterfeits of those glyphs/introducers are tokenized. Focused CMRR approval-facts tests pass 14/14.
- The Sidekick native model-menu overlay host is mounted inside the already proven Fusion status strip rather than as a fifth `conversation.input.dock` entry; opening the overlay never anchors to a native menu row that is about to unmount. This fixes the real-browser second-level menu once the current client bundle is rebuilt before packing.
- The warning-detail probe uses the native click contract and reads only the dialog surface instead of ambiguous whole-body hover text.
- The Windows default Chrome path literal was audited and is `C:\devin\chrome\chrome-win64\chrome.exe`; it still requires Windows runtime validation.
- Windows DACL hardening now uses fast `icacls` reset/inheritance-removal/grant operations with the existing exact PowerShell implementation as fallback. The invariant remains owner-only, non-inherited DACLs; failure still throws rather than silently weakening storage privacy.

Important measurement correction: most `pnpm e2e:m7:*` lanes pack `packages/bundle/lib` but do not themselves rebuild it. A browser lane can therefore test stale client code unless `pnpm build` is run first. After rebuilding, the real packed stop lane passed 63/63 locally.

Post-Wave-6 local verification on macOS:

```text
pnpm lint                              PASS
pnpm typecheck                         PASS
pnpm test                              PASS 122 files / 1222 passed / 1 skipped
pnpm e2e:m7:stop                       PASS 63/63 after rebuilding the packed client bundle
node scripts/e2e/m7-uninstall.mjs      PASS 159/159 + 1 N/A; final archive generation 1 started / 1 ended
pnpm build                             PASS
pnpm pack:check                        PASS
pnpm docs:check                        PASS 0 errors / 0 warnings
```

Windows Wave 6 remains mandatory before any Windows support claim. Coverage object anti-regression, Linux platform boundaries, browser-process enumeration cost and integrated Windows sandbox evidence remain open.


## 13. Wave 7 evidence integration and deterministic harness repair

Linux Wave 7 validated `3ff3d30a` as `SUPPORTED WITH RECORDED LIMITATIONS` and was the strongest Linux round to date: all browser/lifecycle lanes passed, including `m7-uninstall` 159/159 + 1 N/A and `m7:stop` 63/63. It corrected the Wave 6 root-cause interpretation: there was no proven session-log rewrite/compaction race. The archive false imbalance came from the lane-local zstd reader scanning magic bytes inside compressed payloads and decompressing overlapping suffixes, which duplicated trailing frames. The shared frame-boundary reader is therefore the correct fix, but the compaction-race explanation is withdrawn. Linux artifact compressed SHA-256 was `f62e50cb1b561dac2b51a6d6893243da87ca6882632fed98384337833a1c11ca` (558,883 bytes). A queue two-Lead timing flake now appeared even in one uninstrumented full-suite attempt; it remains OPEN and must not be silently retried away.

Windows Wave 6 (`e2337b1f`) remained `NOT SUPPORTED / CANDIDATE NOT VERIFIED`: 52/1221 full-suite failures, malformed default Chrome path, expensive ACL/process enumeration, lifecycle/orphan evidence, ineffective sandbox oracle and coverage REGRESSION-FAIL. Windows Wave 7 (`3ff3d30a`) also remained `NOT SUPPORTED / CANDIDATE NOT VERIFIED`, but produced real targeted improvement: default Chrome path VERIFIED; `icacls` owner-only ACL fast path VERIFIED (about 12–25 ms/object, artifact put about 30–68 ms, exact owner-only DACL preserved); CMRR focused facts 14/14 PASS; Sidekick native menu rows/second-level catalog PASS; zstd final generation 1/1; full suite improved to 23/1223 failures in 577.71s. Windows remains blocked by browser lifecycle 16/17 failures, recurring orphan fake Chrome, uninstall/archive lanes that cannot complete effective closure, sandbox oracle `denied:false`/partial enforcement, and coverage REGRESSION-FAIL.

Post-Wave-7 Lead deterministic harness remediation now:

- makes archive restore-settled checks treat both `null` and `undefined` as absent instead of crashing while reading `.elapsedMs`;
- clicks the exact native Files label case (`Workspace files` vs `Files`) instead of missing the English Windows label;
- makes PowerShell sandbox write probes fail honestly: a failed write no longer prints the success marker or exits 0;
- accepts both raw and JSON-escaped Windows workspace paths in the controlled-Workspace capture oracle.

These repairs do not close the central Windows browser/Host lifecycle, orphan-process, queue-flake, sandbox-enforcement or coverage findings. They only remove evidence-quality defects that were obscuring those product/platform measurements.


## 14. Wave 8 evidence integration

Linux Wave 8 targeted regression validated `c95b455` as `SUPPORTED WITH RECORDED LIMITATIONS`: no regression; POSIX sandbox 46/46, m7 Stop 63/63, uninstall/archive 159/159 + 1 N/A, final archive generation 1/1, artifact identity byte-identical to Wave 7 because there was no production-code change. The queue two-Lead flake hit once in the uninstrumented full-suite first attempt and passed in isolated/full retry; it remains OPEN and must not be silently retried away.

Windows Wave 8 validated the same candidate as `NOT SUPPORTED / CANDIDATE NOT VERIFIED`. The deterministic harness repairs were effective: m7 Stop 63/63, uninstall 62/62, archive no longer crashes on missing restore settlement, Workspace A oracle failure disappeared, and failed PowerShell writes no longer print success markers. However full suite remained 24/1223 failures, standalone browser lifecycle 12/17 failures, five parent-dead fake-Chrome fixture processes recurred after full suite, and process/listener query medians stayed around 2.1–3.0 seconds because per-pid PowerShell/CIM spawning remains. Coverage was correctly deferred.

The decisive next Windows blocker is therefore not another broad test wave: it is a process-ownership redesign. The current inspector performs one PowerShell/CIM process per pid and roughly one 3-second listener query per port, which makes ownership verification, TERM/KILL re-verification and endpoint audits exceed their own budgets. Required design direction: batch process identity/listener enumeration, preserve point-in-time strong identity before any signal, use correct Windows native tree termination semantics, and keep unverifiable leftovers unsignalled. Only after that redesign should Windows Wave 9 remeasure lifecycle, orphan, archive timeout causality and full-suite cost.

A smaller oracle correction is now implemented locally: the m6 sandbox denial oracle accepts Windows `.NET`/PowerShell access-denied evidence (`UnauthorizedAccessException`, `Access to the path`) instead of only POSIX `EACCES`/`Permission denied` text, while still requiring structured `"denied": true` and unchanged target files. This does not weaken the enforcement assertion and does not hide the separately recorded `enforcement:"partial"` platform limitation.

## 15. Post-Wave-8 Windows process-ownership remediation

Lead implemented the first process-ownership redesign after Wave 8. The change is intentionally limited to the E2E ownership/lifecycle harness and does not weaken the security invariant that no foreign or unproven process may be signalled:

- Windows process identity is now read in batches. `ProcessOwnership` uses `readIdentities` for audit, descendant adoption and the final pre-signal re-verification instead of spawning one PowerShell/CIM process per pid.
- The fast path uses the native `wmic.exe` `Win32_Process` list output when available, including correct UTF-16LE redirected-output decoding and WMI CIM datetime conversion to the same UTC tick identity exposed by .NET. WMIC is deprecated on newer Windows installations, so it is only an opportunistic fast path; the one-batch PowerShell/CIM query remains the required correctness fallback.
- Full Windows process-table enumeration also uses WMIC first and CIM fallback. Parent-child tree reconstruction no longer requires the root pid itself to be alive, because Windows `ParentProcessId` links remain visible in children after the root exits; requiring the root hid exactly the parent-dead orphans the reaper is supposed to report.
- Listener ownership first parses numeric `netstat -ano -p tcp` output. Listener rows are identified by peer port zero rather than the localized literal `LISTENING`; PowerShell `Get-NetTCPConnection` remains the fallback.
- POSIX behavior is unchanged. POSIX lineage adoption retains its before/after identity bracket. On Windows one `Win32_Process` row already binds pid/parent/CreationDate/CommandLine as a point-in-time object, so repeating the identical row read was cost without additional proof.
- Signal authorization still performs a fresh final ownership evaluation immediately before per-pid signalling. Batched data is never reused as signal authorization across that boundary, and unverifiable/unknown processes remain unsignalled.
- Windows-specific pure parser tests now pin CIM datetime conversion, UTF-16LE WMIC output decoding, WMIC list-row parsing and localized-netstat-independent listener parsing.
- Host lifecycle tests now allow a bounded post-exit file-handle release window only on Windows instead of requiring delete-pending filesystem state to disappear in the same synchronous instant. POSIX immediate assertions are unchanged.
- Browser lifecycle oracles now record the real Windows signal boundary: `ChildProcess.kill('SIGTERM'|'SIGINT'|'SIGKILL')` is forceful/abrupt rather than a catchable POSIX signal. The SIGKILL-escalation assertion and parent-runner graceful-signal test therefore cannot be POSIX-equivalent on Windows; the orphan-endpoint signal-handler fixture is also not a valid Windows orphan generator. These are documented as platform-oracle corrections, not product cleanup relaxations.

Local macOS regression after the redesign: lint/typecheck/full tests pass; browser lifecycle 17/17, Host lifecycle 11/11, process ownership 40/40, and the real packed m7 Stop lane 63/63 pass. These are not Windows proof. Windows Wave 9 must measure whether batched identity and listener enumeration actually remove the 2.1–3.0 second per-query cost, whether WMIC exists and parses correctly, whether the CIM fallback remains correct when WMIC is absent, whether orphan fake-Chrome recurrence reaches zero, and whether archive approval timeout causality disappears with lower launch/cleanup cost.

## 16. Wave 9 evidence integration and writer-lock cost remediation

Linux Wave 9 validated `4d20bb1` as `SUPPORTED WITH RECORDED LIMITATIONS`: process ownership 40/40, browser lifecycle 17/17, Host lifecycle 11/11, full-suite retry 1226/1227 passed with one expected skip, POSIX sandbox 46/46, m7 Stop 63/63, uninstall/archive 159/159 + 1 N/A, optional m6 Stop 40/40 and m7 recovery 43/43. Artifact identity stayed byte-identical to Waves 7/8. The two-Lead queue flake hit once again in uninstrumented attempt 1 and remains OPEN (M8D-F29).

Windows Wave 9 validated the same candidate as `NOT SUPPORTED / CANDIDATE NOT VERIFIED`, but confirmed the process-ownership redesign: WMIC fast-path identity/listener medians dropped to roughly 48–54 ms and 6.6 ms respectively; WMIC-hidden PowerShell/CIM fallback remained correct at about 2.1–2.3 s; process ownership 40/40 in both modes; m7 Stop 63/63, uninstall 62/62, sandbox 46/46 with `enforcement:"partial"` honestly retained; browser close dropped from about 28–31 s to about 0.6–0.75 s; post-targeted/pre-full/post-full scans found zero fake-Chrome orphans and zero relevant leftover listeners. Full suite improved to 8 failed / 1216 passed / 3 skipped / 1227 in 317.13 s (Wave 8: 24/1197/2/1223 in 652.07 s).

Remaining Windows blockers are now narrower: standalone browser lifecycle 13 passed / 3 failed / 1 skipped; Host lifecycle 8/11; archive 66/97 because the driver still used Chinese archive-menu oracles while the real UI was English; full suite still contains m8-b3 crash/queue timeout and mode temporary-directory EPERM; and roughly 305 lower-bound per-pid PowerShell probes were still observed, attributed to the SQLite writer-lock process-instance identity path rather than the browser batch inspector.

Lead remediation after Wave 9 therefore does two narrow things: (1) the SQLite writer-lock Windows process-instance probe now uses the same low-cost WMIC CreationDate fast path with PowerShell/CIM fallback, preserving the fail-closed/unavailable semantics; (2) the archive driver accepts the real English native archive/undo/filter/unarchive labels as well as the Chinese labels. These changes still require Windows Wave 10 validation. They do not close the lifecycle, queue-flake, temp-EPERM, sandbox-partial-enforcement or coverage findings.

## 17. Wave 10 evidence integration and lifecycle-oracle remediation

Linux Wave 10 validated `29855b1` as `SUPPORTED WITH RECORDED LIMITATIONS`: ownership/browser/Host lanes 40/40, 17/17 and 11/11; full suite passed on first attempt 1226/1227 with no queue-flake hit; sandbox 46/46, m7 Stop 63/63, uninstall/archive 159/159 + 1 N/A, optional m6 Stop 40/40 and m7 recovery 43/43. Artifact identity changed exactly as expected for the `database.ts` production-code change; the member diff was limited to compiled host artifacts and a Wave-9-tree control pack reproduced the old artifact.

Windows Wave 10 validated the writer-lock remediation strongly: focused sqlite suite 22/22 in 9.11 s with WMIC and 22/22 in 77.27 s with WMIC hidden; writer-lock PowerShell fallback lower bound in full suite dropped from about 305 to 0 while writer-lock WMIC lower bound was 154. Full suite improved to 6 failed / 1218 passed / 3 skipped / 1227 in 94.06 s, with m8-b3 crash/queue timeouts absent. m7 Stop 63/63, uninstall 62/62, sandbox 46/46 with `enforcement:"partial"`, and all orphan/listener scans were zero.

Remaining Wave-10 Windows failures were narrowed to lifecycle/oracle semantics and one archive locale miss: T09/T10/T14, H01/H04/H05, mode temp EPERM, and archive confirmation still searched only Chinese `停止并归档` after the English `Archive session` menu successfully opened `Stop and archive this session?`. Lead remediation now: accepts English stop-and-archive confirmation/transition/toast text; makes the orphan-endpoint fixture transfer its endpoint during `Browser.close` rather than depending on an undeliverable POSIX SIGTERM handler; treats Windows `sigkill` forceful termination as a valid T09 outcome; removes the Windows-only skip around T10/T14 by making the orphan precondition meaningful again; skips only the truly impossible parent graceful-signal cases H01/H04/H05 on Windows; and disposes failed `mode.spec.ts` mount contexts while using bounded delete retries for Windows file-handle release. These changes require Windows Wave 11 validation and do not close sandbox partial enforcement or coverage.

## 18. Wave 11 evidence integration and queue-oracle root cause

Linux Wave 11 validated `b95bd6b` as `SUPPORTED WITH RECORDED LIMITATIONS`: ownership/browser/Host lanes 40/40, 17/17 and 11/11; mode 2/2; full suite passed first attempt 1226/1227 with no queue-flake hit; POSIX sandbox 46/46; m7 Stop 63/63; uninstall/archive 159/159 + 1 N/A; artifact byte-identical to Wave 10 as expected for a harness-only delta. Linux review confirmed T08/T10/T14 were not weakened.

Windows Wave 11 validated substantial evidence closure but remained `NOT SUPPORTED / CANDIDATE NOT VERIFIED`: archive reached 97/97 + 1 N/A after a real pointer click on English `Stop and archive`; combined uninstall/archive reached 159/159 + 1 N/A; m7 Stop 63/63; sandbox 46/46 with `enforcement:"partial"`; mode temp EPERM disappeared; Host lifecycle was 8 passed / 3 documented platform skips; writer-lock WMIC fast path remained effective; all orphan/listener scans were zero; full suite improved to 2 failed / 1219 passed / 6 skipped / 1227 in 94.00 s. T10 cleanup-failure append was directly proven. T14 completed dead-process owned-run recovery but did not prove live-process reaping because the browser had already died after the parent SIGKILL.

The remaining Windows full-suite failures were T09 and one m8-b3 two-Lead queue timeout. T09 direct evidence showed the fake-Chrome fixture crashed on an unhandled `ECONNRESET` after its driver was deliberately SIGKILLed, so the browser was already dead and `strategy=null`; this was a fixture evidence defect rather than proof of a product defect. Lead remediation now handles expected peer resets on the fixture CDP socket so the fake browser survives driver termination and the parent-runner reap path can be measured honestly.

The queue timeout root cause is now identified as a racy exact-count oracle, not a proven product concurrency defect. In the two-Lead test, the first domain's post-Stop task-decision request and the second domain's ordinary input are legitimately concurrent. When the decision request is scheduled first, total request count moves 2 -> 3 -> 4 before the second Lead becomes idle, so the old predicate `requests.length === 3 && secondLead.status === 'idle'` can never become true. When scheduling is reversed, the transient count happens to match and the test passes. The oracle now waits for `requests.length >= 3` plus second-Lead idleness and positively identifies the second input in a later request. This explains the intermittent cross-wave pattern without invoking a product scheduler race; Windows Wave 12 must confirm the canonical full-suite timeout disappears.

## 19. Wave 12 behavioral closure and the remaining coverage contract blocker

Linux Wave 12 validated `447c197` as `SUPPORTED WITH RECORDED LIMITATIONS`: ownership/browser/Host/mode/queue lanes were 40/40, 17/17, 11/11, 2/2 and 11/11; the full suite passed first attempt 1226/1227; POSIX sandbox 46/46; m7 Stop 63/63; uninstall/archive 159/159 + 1 N/A; artifact remained byte-identical to Waves 10/11 as expected. Linux review confirmed the queue-oracle remediation was not a weakening: the exact-count wait was replaced because it was mechanically unreachable in one legal scheduling, while a new identity assertion requires the second Lead input to reach a later provider request.

Windows Wave 12 validated decisive behavioral closure but still returned `NOT SUPPORTED / CANDIDATE NOT FULLY VERIFIED` because the formal coverage contract remains red. Positive evidence: T09 was genuinely closed (driver SIGKILL left the fake browser alive, no unhandled `ECONNRESET`, cleanup `strategy=browser-close`, `VERIFIED_CLEAN`, endpoint/profile/lease removed); T14 measured live owned-browser reaping on Windows; browser lifecycle was 16 passed / 1 documented platform skip; Host 8 passed / 3 documented platform skips; ownership 40/40; sqlite 22/22; queue 11/11; m7 Stop 63/63; uninstall 62/62; archive 97/97 + 1 N/A; combined 159/159 + 1 N/A; sandbox 46/46 with `enforcement:"partial"`; every CIM orphan/listener scan was zero; the canonical full suite reached 0 failed / 1221 passed / 6 skipped / 1227 in 95.61 s.

Wave 12 also produced the first Windows sealed coverage run. Execution, suite completeness, evidence integrity and formal baseline eligibility all passed, but object anti-regression remained `REGRESSION-FAIL / exit 1` (115 regressions, 43 unverified) and the changed-code gate against the accepted-baseline pairing base remained `UNCOVERED / exit 1`. T13/H01/H04/H05 remain documented Windows graceful-signal skips and sandbox partial enforcement remains a recorded platform limitation; neither may be treated as closed.

Lead control measurement on macOS at the same candidate adds important causality. A fresh sealed macOS coverage run passed all execution/identity gates and showed only 6 object regressions plus 1 unresolved historical object, concentrated in `scripts/e2e/browser.mjs` and `packages/host/src/infrastructure/persistence/sqlite/migrations.ts`. The large Windows regression count is therefore not simply a new product-code regression: it substantially reflects platform-specific test/skip coverage shape and the lack of a governed cross-platform merge verdict. The same macOS measurement shows the exact changed-code contract is structurally far from closure even before platform merge policy is decided: incremental base `905b5fb9…` is only 50.71% statements / 42.40% branches / 56.47% functions / 52.37% lines, while cumulative base `01ebeae…` is 87.37% / 90.29% / 93.06% / 88.02%. The uncovered sets are identical and concentrate in `scripts/e2e/browser.mjs`, `sqlite/database.ts`, `scripts/e2e/session-log.mjs`, Windows ACL storage, artifact storage and the new Windows/process harness paths. Much of that code is exercised by E2E subprocess lanes rather than the Vitest-only coverage layer, so the next blocker is coverage architecture/governance, not another lifecycle oracle tweak.

2026-12-11，维护者批准 CG-RDR-01～06，启用 [M8-D-CG](m8-d-coverage-governance.md) 专项验证。上节的入口诊断保留为 Wave 12 记录。

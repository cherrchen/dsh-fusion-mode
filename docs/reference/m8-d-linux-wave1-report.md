# M8-D-LINUX Wave 1 Entry Audit — Lead Integration Record

> 来源：Devin Cloud Linux Worker 最终结构化中文报告，由维护者于 2026-12-08 转交本地 Lead。本文是 Lead 的**审查与整合记录**，不是重新执行证据。Worker 原始报告、evidence bundle 与 packed artifact 作为 Cloud session 附件存在；本地 Lead 当前尚未能下载并逐项复核原始附件字节，因此附件 SHA 只能记录为 **WORKER-REPORTED / UNVERIFIED BY LEAD**。

## 1. Provenance and identity

| Item | Value |
| --- | --- |
| Worker | M8-D-LINUX |
| Session | `devin-7387a3dafb24421d94172a63de644864` |
| Session URL | `https://app.devin.ai/sessions/7387a3dafb24421d94172a63de644864` |
| Repository | `cherrchen/dsh-fusion-preset` |
| Branch | `main` |
| Entry HEAD | `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| Tree | `101dd4b6b2d39d93bf14412fcd77300d73dbca8e` |
| Product source fingerprint | `f0c56df5a4ce5680252f17a6fadde6d55f8fa12175e4f590d72ca4112270807d` |
| Final working tree | clean（Worker-reported） |
| Product source changes | none（Worker-reported） |
| Commit/push/tag/release/publish | none（Worker-reported） |
| Recommended support level | `SUPPORTED WITH RECORDED LIMITATIONS` |

Worker-reported attachment hashes，Lead 尚未独立复核：

| Attachment | SHA-256 |
| --- | --- |
| Worker report | `b2e4280d97fc89a7489084571d053421d436ffdfb11a4871ef7c9889560ed269` |
| Evidence bundle | `f800fe941f6feea653e6d0e31da208801363005821cc509477932ec99a637340` |
| Packed artifact | `cbada8481d3024c1f2b9b3685db7c8b1de0776799247131d4b402558bfbd10c3` |

## 2. Free/no-cost and execution environment

Worker-reported Free/no-cost evidence：

- Devin picker selection：`free-for-teams`
- `devin_session_insights_get`：`acus_consumed=0.0`、`status=running`、`session_size=xs`
- no child session / extra Worker
- no real paid Provider；模型流量均走仓库 scripted LLM
- Devin API 明确把 selected mode 标注为 picker selection，**不是 runtime billing-enforcement proof**

Lead assessment：这满足 Wave 1 对 Free mode 的可用证据边界，但必须保留限制：它证明 picker/ACU/无付费 Provider，不证明平台内部硬性 billing enforcement。

Worker-reported environment：

| Item | Value |
| --- | --- |
| OS | Ubuntu 22.04.5 LTS |
| Kernel | Linux `6.8.0-1060-aws` |
| Architecture | x86_64 |
| Virtualization | KVM cloud VM |
| PID 1 | systemd |
| Root filesystem | ext4 on `/dev/vda1` |
| Container/nested sandbox | not observed |
| Landlock ABI | 4 |
| `protected_hardlinks` / `protected_symlinks` | `1` / `1` |
| Node | `v24.22.3` |
| Repository pnpm | `11.25.0` |
| DSH | exact `0.2.2-rc.5` |

Lead independently observed earlier via SSH that the session VM reported Ubuntu kernel `6.8.0-1060-aws` / x86_64. The remainder is Worker-reported pending raw evidence review.

## 3. Engineering and packed artifact results

Worker-reported engineering results：

- `compat:check` PASS：development pin / minimum release / allowlist / installed tree all exact `0.2.2-rc.5`
- `verify:all` PASS / exit 0
- `docs:check` PASS / 0 errors / 0 warnings
- `git diff --check` PASS / exit 0
- full suite：122 files / 1209 tests / 1208 passed / 1 skipped / 0 failed
- packed composition smoke：32/32 PASS
- coverage sealed run：`55600350-6d33-470c-b752-310831582233`，four gates PASS
- Linux summary coverage：statements 68.72%、branches 66.94%、functions 73.27%、lines 71.92%（采集事实，不是 release acceptance claim）

Packed artifact identity：

| Item | Value |
| --- | --- |
| compressed SHA-256 | `cbada8481d3024c1f2b9b3685db7c8b1de0776799247131d4b402558bfbd10c3` |
| bytes | 548,338 |
| tar members | 122 |
| uncompressed tar SHA-256 | `ce33247ba02aff48934ecd9d127471dfd81c103b524f4d956a7cd1049764a0a5` |
| uncompressed tar bytes | 2,415,104 |
| sorted file payload manifest SHA-256 | `784a1ea2a2011fe672aad51781071c69f33b592715d8d8a9871a118a0df0082c` |
| same-host repeated pack | byte-identical |
| M8-C reference compressed SHA-256 | `844e6bef634d75033d470384b3861e345d9d6decb0889bb04278eb7f520ed901` |

Important identity limitation：compressed SHA differs from the M8-C reference while bytes/member count match. The M8-C reference lacks uncompressed tar and member/payload digests, so the Worker could not determine whether this is a content difference or compression/packing implementation difference. Future candidates must publish uncompressed tar digest, sorted member manifest digest, and key member hashes; compressed SHA must not be the only cross-platform identity.

Isolated install evidence（Worker-reported）：

- `dsh plugin add` exit 0 under isolated `DSH_HOME` and profile `m8d-linux`
- installed `package.json`, `lib/index.js`, `lib/client.js`, `lib/service.js` hashes match tarball members
- `dsh --dump-config` contains Fusion compat/service/mode/client contributions
- upstream install emitted `8 peer dependencies have issues` but exit 0; upstream UX/version noise remains unresolved
- upstream `dsh plugin add` internally displayed pnpm `v12.26.0`; repository gates used pnpm `11.25.0`

## 4. Native Host, Chromium, runtime evidence

Worker-reported positive lanes：

- `pnpm e2e:m4:headless`：118/118 PASS
- `pnpm e2e:m6:crash`：11/11 PASS
- `pnpm e2e:m7:recovery` with correct `CHROME_PATH`：43/43 PASS
- real Chrome for Testing：`156.0.8078.47`
- real tokenized Web Host lanes used isolated `DSH_HOME` / profiles
- real Chromium precise coverage experiment PASS
- node-child V8 coverage experiment PASS

Harness/environment adaptation failures, not established product failures：

- direct `pnpm verify:all` initially selected wrong pnpm v12.21.0 and failed version enforcement; corrected audit PATH then passed
- headed/browser lane initially timed out because Linux Chrome defaulted to en-US while oracles expected Chinese UI
- `--lang=zh-CN` alone did not change `navigator.language`; wrapper needed `--lang=zh-CN --accept-lang=zh-CN`
- M4/M5 oracle still waits for stale `[dsh-fusion-preset] client module loaded`; current product output is `workspace services ready`
- M7 recovery without explicit `CHROME_PATH` defaulted to a macOS Chrome path

## 5. Linux Native Sandbox evidence

Worker-reported upstream chain in exact DSH rc.5：Linux `bwrap` → `landlock`.

Actual environment：

- `bwrap` absent
- actual backend：Landlock ABI 4
- upstream maximum ABI：5
- launcher explicitly reported `partial enforcement (older Landlock ABI)`
- ABI 5-only missing bit：`LL_FS_IOCTL_DEV`

Direct OS-level matrix reported by Worker：

| Scenario | Result |
| --- | --- |
| read-only workspace write | denied |
| workspace-write inside workspace | allowed |
| workspace-write outside workspace | denied |
| `/tmp` write | allowed by upstream profile design |
| symlink write-through to outside | denied |
| pre-existing hardlink alias to outside inode | write allowed and mutated outside inode |
| confined process creates outside→workspace hardlink | denied |
| rename/move outside file into workspace | denied |

Integrated browser lane：`pnpm e2e:m6:sandbox` exit 1，44 PASS / 2 FAIL. The two failures were oracle mismatches: expectation of `"enforcement":"full"` and a macOS denial string, while Linux Landlock ABI4 is partial and has different errno wording.

Lead assessment：this is real OS-level enforcement evidence, not simulated denial, but it is **partial enforcement** and must not be reported as full sandbox verification. The pre-existing hardlink alias behavior is a path-sandbox/inode semantics boundary requiring explicit threat-model treatment.

## 6. Writer Lock, filesystem, SQLite results

Worker-reported lanes：

- `scripts/m3/lock-process.mjs`：33/33 PASS
- isolated DB directory `0700`; database/lock/WAL/SHM `0600`; owner uid/gid `1000/1000`
- WAL enabled; synchronous `FULL` (`2`); foreign keys on; busy timeout 5000
- close checkpoint truncates WAL/SHM
- `integrity_check` / `quick_check` ok in relevant lanes
- migrations transactional; failed migration rollback covered
- schema v12 confirmed

Positive lock behaviors：

- exactly one of two concurrent first-open processes becomes writer
- active writer is not taken over
- killed holder leaves stale lock that a later process can take over
- unreadable/partial/malformed lock is preserved and refuses open
- wrong-owner release does not delete another owner’s lock
- stale/active/absent takeover-marker cases fail conservatively or preserve records as designed

Important limitations：

1. Lock liveness uses `process.kill(pid, 0)` only; no Linux boot id, `/proc` start ticks, or cmdline instance identity is recorded/compared.
2. PID reuse therefore creates an availability limitation and does not prove same original writer instance.
3. symlinked parent directories are followed; no parent trust anchor or anti-symlink canonicalization is currently enforced.
4. `node:sqlite` exposes `serialize`/`deserialize` but no `backup` property; production migration path has no pre-migration backup/serialize call.
5. Exact dynamic crash inside the takeover cleanup window remains NOT RUN.

## 7. Stop / Handoff / Queue / Approval / uninstall

| Area | Worker-reported Linux result |
| --- | --- |
| Handoff | PASS in M4 headless timeline evidence |
| Approval | PASS in real browser lanes; no paid Provider |
| Stop | behavior PASS in SQLite (`phase=stopped`, `stop_requested=1`, convergence `settled`, approval `cancelled`) but browser harness FAIL due stale text oracle |
| Queue | full-suite native FIFO/claim tests PASS; independent Linux browser queue lane NOT RUN |
| Recovery | M7 recovery 43/43 PASS |
| uninstall/reinstall | 158 PASS / 1 FAIL / 1 N/A; lane exit 1 |

Uninstall/archive lone failure：`2 started / 7 ended` in an intermediate native session-log turn-count oracle. Worker frame-level diagnostic showed final persisted Sidekick artifact had matching turn start/end frames. Lead classification: **harness timing/oracle defect suspected, not proven product defect**, but the lane remains a failure until fixed or revalidated.

## 8. Coverage collectability

Worker-reported：

- coverage collection works on Linux
- sealed run `55600350-6d33-470c-b752-310831582233` four gates PASS
- scope audit PASS：632 files classified, 0 audit problems
- node-child and real Chromium precise coverage experiments PASS
- cleanup states `VERIFIED_CLEAN`

This does not alter the M8-C Accepted Baseline and does not constitute final M8-D cross-platform coverage merge eligibility.

## 9. Cleanup outcome

Worker-reported cleanup：

- browser lanes `VERIFIED_CLEAN`
- no residual matching Host/browser processes
- loopback ephemeral ports released
- 103 audit temporary directories under `/tmp` removed, 59,942,462 bytes
- audit root intentionally retained for report/logs/artifact/install evidence
- isolated scratch `DSH_HOME` retained inside audit root; real personal `DSH_HOME` not inspected

## 10. Lead review — platform findings to carry forward

| Finding | Classification | Lead disposition |
| --- | --- | --- |
| Landlock ABI4 is partial; bwrap absent | environment/upstream capability limitation | Carry to D-RDR-01 platform support decision; verify preferred bwrap lane if environment can be provisioned without paid/unapproved changes |
| Writer Lock lacks strong process-instance identity | shared security limitation | Carry to Wave 2 design review; do not alter lock architecture before maintainer decision |
| Symlinked parent is followed | shared filesystem security gap | Carry to threat model/path hardening decision |
| Pre-existing hardlink alias can write outside inode | sandbox semantic boundary | Carry to threat model and sandbox support decision |
| No pre-migration backup | shared storage lifecycle gap | Carry to D-RDR-03/backup design |
| Compressed artifact SHA mismatch is indeterminate | evidence identity gap | Require normalized artifact identity in Wave 2 candidate process |
| Linux browser harness uses macOS/chrome/locale/stale-text assumptions | test-infrastructure adaptation gap | Wave 2 minimal platform patches may be proposed; no silent skips |
| Stop browser lane fails on stale oracle despite correct DB behavior | test oracle defect | Must fix oracle or product text deliberately; do not count lane as pass now |
| M7 uninstall/archive turn-count failure | unresolved harness timing vs product issue | Must investigate with frame-aware/quiescent oracle |
| Independent browser Queue lane not run | evidence gap | Wave 2 required or explicit limitation |

## 11. Lead verdict on this report

- Report internally coherent and sufficiently specific for Wave 1 integration.
- No product-source diff is claimed; final working tree clean is claimed.
- Linux recommendation `SUPPORTED WITH RECORDED LIMITATIONS` is consistent with the evidence and explicit restrictions.
- Because the raw evidence bundle/attachments are not yet locally available to Lead, attachment hashes and detailed command outputs remain **WORKER-REPORTED** until the bundle is obtained and spot-verified. This limitation does not erase the report, but it prevents final evidence closure.

# M8-D Evidence Index

> 统一 M8-D 证据导航。状态为执行中索引；条目存在不等于验收 PASS。固定验收账本见 [m8-d-acceptance-ledger.md](./m8-d-acceptance-ledger.md)。

## 1. Entry identity

| Item | Identity |
| --- | --- |
| Repository | `cherrchen/dsh-fusion-preset` |
| Branch | `main` |
| Entry HEAD | `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| DSH | exact `0.2.2-rc.5` |
| SQLite Schema / Wire / Handoff | v12 / v2 / v1 |
| Entry CI | GitHub run `48006303187` SUCCESS |
| Accepted Coverage Baseline SHA-256 | `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` |

## 2. Cloud worker provenance

| Worker | Session | Platform probe | Prompt SHA-256 | Final report state |
| --- | --- | --- | --- | --- |
| M8-D-LINUX | `devin-7387a3dafb24421d94172a63de644864` | Ubuntu kernel `6.8.0-1060-aws` / x86_64 | `909b7bf68458ffd484df4ea4af6d6baf933681773328bc46a2416da9895c7123` | Historical Wave 1 final report received and integrated in [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md); Wave 1 raw-bundle limitation remains historical and is superseded for final acceptance by §7 final evidence |
| M8-D-WINDOWS | `devin-897df11bd13a47c3a5aa71c5a1a34360` | Windows Server 2022 build `20348` / x64 / Node `win32` | `94d8506c9c5ad456c2fc340bff035ba1cfeb741ab4f3af558c3ff4eb852fdb74` | Historical Wave 1 final report received and integrated in [m8-d-windows-wave1-report.md](./m8-d-windows-wave1-report.md); Wave 1 raw-zip limitation remains historical and is superseded for final acceptance by §7 final evidence |

## 3. Linux Wave 1 worker-reported artifacts

These hashes are reported by the Linux Worker. They are recorded for later verification, but local Lead has not yet independently hashed the attachment bytes.

| Artifact | SHA-256 |
| --- | --- |
| Linux Worker report | `b2e4280d97fc89a7489084571d053421d436ffdfb11a4871ef7c9889560ed269` |
| Linux evidence bundle | `f800fe941f6feea653e6d0e31da208801363005821cc509477932ec99a637340` |
| Linux packed artifact compressed tarball | `cbada8481d3024c1f2b9b3685db7c8b1de0776799247131d4b402558bfbd10c3` |
| Linux uncompressed tar | `ce33247ba02aff48934ecd9d127471dfd81c103b524f4d956a7cd1049764a0a5` |
| Linux sorted file payload manifest | `784a1ea2a2011fe672aad51781071c69f33b592715d8d8a9871a118a0df0082c` |
| Linux coverage sealed run | `55600350-6d33-470c-b752-310831582233` |

## 3.1 Windows Wave 1 worker-reported artifacts

These hashes/identities are reported by the Windows Worker. They are recorded for later verification, but local Lead has not yet independently hashed the attachment bytes.

| Artifact | SHA-256 / identity |
| --- | --- |
| Windows evidence zip | `564a7b9c6eec55f1187f5e4af3776e8edff055cd39cb4812a2358ca01bd30571` (6,059,421 B) |
| Windows packed artifact compressed tarball | `0ddc7bcaddccebf977bb226054b5183c0d4c0760c1ded037c16470bbb69340c3` |
| Windows coverage sealed run | `16ef1a0d-21bf-42d0-9eee-d64718268bd6` |
| Isolated `types:packed` candidate diff | attachment present; hash not reported in maintainer paste |

## 4. Local macOS Wave 1 lanes already rerun

| Lane | Result | Local evidence |
| --- | --- | --- |
| `pnpm e2e:m5:lock` | 33/33 PASS | `evidence/m3/pf-04-lock/run-2026-12-08T08-04-36-347Z`; copied log `.work/m8-d/macos-lock-lane.log` |
| `pnpm e2e:m4:headless` | 118/118 PASS | `evidence/m4/e2e-headless` refreshed 2026-12-08; copied log `.work/m8-d/macos-m4-headless.log` |
| `tests/native/fail-closed.spec.ts` + `tests/native/m6-recovery.spec.ts` | 3/3 PASS | copied log `.work/m8-d/macos-storage-tests.log` |
| `tests/unit/sqlite.spec.ts` | 14/14 PASS | copied log `.work/m8-d/macos-sqlite-tests.log` |
| `tests/unit/m4-artifact-store.spec.ts` | 9/9 PASS | copied log `.work/m8-d/macos-artifact-store-tests.log` |

`.work` is gitignored working evidence, not final committed evidence. Final evidence packaging must copy or reference durable artifacts deliberately.

## 4.1 Local Wave 2 remediation evidence (macOS, uncommitted candidate)

| Lane | Result | Meaning |
| --- | --- | --- |
| `tests/unit/sqlite.spec.ts` | 22/22 PASS | pre-migration backup/static restore, writer process-instance identity, storage symlink/hardlink refusal |
| `tests/unit/m4-artifact-store.spec.ts` | 13/13 PASS | non-destructive orphan inspect, hash-bound preview, explicit-token execution, protected/changed outcomes |
| `pnpm e2e:m5:lock` | 33/33 PASS | post-hardening writer-lock regression on macOS |
| process/browser/Host lifecycle unit suites | 64/64 PASS | no macOS regression from Windows ownership backend |
| `pnpm e2e:m6:crash` | 11/11 PASS | platform terminate oracle remains correct on macOS |
| post-Wave-2 remediation local gates | lint/typecheck/build/full test 122 files / 1220 passed / 1 skipped / pack/types/e2e:m3/docs all PASS | macOS-only validation of the post-Wave-2 remediation batch; not cross-platform proof |
| `pnpm pack:check` after post-Wave-2 batch | PASS | fresh compressed `2b365942…`, uncompressed `09896aac…`, member manifest `1aeb1a99…`, 554,272 B / 124 members |

Canonical implementation record: [m8-d-wave2-implementation-log.md](./m8-d-wave2-implementation-log.md). This is not a final candidate until the full gate set is rerun and Linux/Windows Wave 2 evidence returns.

## 5. Local audit documents

- [m8-d-security-threat-model.md](./m8-d-security-threat-model.md) — D0/Wave audit plus final-candidate control update.
- [m8-d-storage-data-inventory.md](./m8-d-storage-data-inventory.md) — D0 storage/data inventory plus final-candidate data-lifecycle update.
- [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md) — Lead integration record of the Linux Worker final report.
- [m8-d-finding-ledger.md](./m8-d-finding-ledger.md) — running ledger of defects, limitations, harness gaps, and evidence gaps.
- [m8-d-wave1-consolidated-decision-package.md](./m8-d-wave1-consolidated-decision-package.md) — consolidated Wave 1 findings and D-RDR decision package.

## 5.1 Wave 2 Cloud Worker report integration

| Worker | Reported verdict | Key positive evidence | Key remaining blockers | Reported artifact hashes |
| --- | --- | --- | --- | --- |
| Linux | `SUPPORTED WITH RECORDED LIMITATIONS` | full test 1220 passed/1 skipped; uncompressed `6d8728cc…` + member manifest `aa5abe69…` exact; writer identity/backup/restore/alias/artifact probes PASS; coverage run `36d8f136…` test gate PASS | Landlock ABI4 partial/no bwrap/pre-existing hardlink boundary; coverage REGRESSION-FAIL; browser oracle failures; m7 Stop 6/63; closeout S03 NOT RUN | report `af7a459d…`/22,596 B; zip `ac02445c…`/1,886,939 B |
| Windows | `CANDIDATE — NOT FULLY VERIFIED` | types/m5 54/54/m6 11/11/lock 33/33 PASS; backup/restore/alias/artifact/second-Host fail-closed evidence; uncompressed/member identity exact | full test 44 failed; ownership backend absent-listener/performance/cleanup defects; orphan fake Chrome recurrence; DACL privacy missing; visual sandbox/approval blocked; coverage formal ineligible | zip `D70CB6B2…`/3,497,668 B |

Local Lead has now independently hashed the maintainer-supplied local files: Linux zip `ac02445c180cf9c4e04ff28118f30e7083bb8356750cd2cfe58c6dc8eaedb549` and extracted Linux report `af7a459d180e1ac54bed6f4d2fd4c3ce8ed6c64f79ba326b21aa99d58d4f078a` (22,596 B) match worker-reported values; Windows zip `d70cb6b286900e67a9ae5f32e3d5f37ff2a0b472a10beb74ab686c18d15e9818` matches the worker-reported zip hash (case-normalized), and the extracted Windows report is `b11975b47822d92adddfb3eaf5fbbc37ae118d16639bbde8ad2db37d976d5ade` (29,264 B). Extraction roots: `.work/m8-d/evidence/linux-wave2` and `.work/m8-d/evidence/windows-wave2-current`.



## 5.2 Post-Wave-2 remediation candidate transfer identity

| Artifact | Identity |
| --- | --- |
| Candidate patch | `.work/m8-d/handoff/m8-d-wave3-candidate.patch` |
| Patch SHA-256 | recorded in the external handoff manifest, not embedded here because embedding it would recursively change the patch contents |
| Patch size | recorded in the external handoff manifest |
| Applicability | `git apply --check` PASS against `git archive` of entry HEAD `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| Fresh macOS packed artifact | compressed `2b3659420fef463e78f442982be54f205564d13909dd72c2304f45598e858b5e`; uncompressed `09896aaca236fb09962b9606828fb6037228a80212338338b955b110f3e05d79`; member manifest `1aeb1a9938c3e3f0452f8c90934b605f17209ba0d9a51d97e6dbf2691ab5a0a1`; 554,272 B / 124 members |

This patch is a handoff candidate only; it is uncommitted and must not be treated as upstream committed state.

## 6. Evidence gaps at the Wave 2/4 transition（historical）

1. Wave 2 Linux/Windows zip+report bytes are now independently hash-verified locally; Wave 1 raw bundles still retain their original verification limitations.
2. Windows zip contains backslash-bearing entry names, so exact byte-preserving analysis is possible but it is not a portable extracted checkout layout.
3. No unified candidate exists; all current evidence is on the committed M8-C baseline, not a post-M8-D candidate.
4. No cross-platform coverage merge/final identity exists.
5. Cloud Free/no-cost evidence is picker + ACU 0.0 + no paid Provider, not runtime billing-enforcement proof.
6. Windows browser/CDP lifecycle backend has been implemented locally but is not cloud-validated; Windows remains CANDIDATE — NOT FULLY VERIFIED until Wave 2 evidence returns.
7. Local Wave 2 remediation is uncommitted and must be transferred as an explicit candidate patch; Cloud Workers must not treat it as committed upstream state.


## 5.3 Linux Wave 3 worker-reported result

Maintainer-supplied Wave 3 report hash `92dd10f985869a47222569dce16509124eb4fc0c1bd9adce8a08ab5cdbeb928d` (18,425 B) and evidence zip hash `3b4a8ea55aa1733df207f9e53b888b2f4143be232da2d6926ce79783a2f803ab` (1,854,029 B) are recorded as worker/maintainer-reported until local attachment bytes are available. Reported outcome: patch identity exact, engineering gates/full test PASS, normalized artifact identity exact, Linux remains `SUPPORTED WITH RECORDED LIMITATIONS`. The decisive new harness finding was that send-button selectors still hardcoded Chinese `发送`; Lead has now extended those selectors to exact bilingual `发送`/`Send` forms. This post-report fix is not included in the Wave 3 tested patch.


## 5.4 Linux Wave 4 worker-reported result

Linux Wave 4 validated remote committed HEAD `395ce44b77fadcb68a8f6c29b7444ecbba825901` without a patch and reported `SUPPORTED WITH RECORDED LIMITATIONS`. Maintainer/worker-reported hashes: report `d3ca967fa516cbfb3e8acb413d9577b0bf9d3fdeef768c3fa4bb0d3526efcdf7` (15,234 B), evidence zip `ae02075f38003bde93da0f1f06b2428aadef74290e718ea494f0015d7324a2ca` (1,719,311 B). The report is especially important because it falsified the Lead's committed claim that the send-button selector had been fixed: the drivers in `395ce44b` remained Chinese-only. That finding is corrected only in the post-Wave-4 remediation, not in the Wave 4 tested commit.

## 7. Final-candidate evidence bundle（2026-12-12, three-platform integrated）

This section supersedes the historical statement above that no unified candidate exists and also supersedes the earlier macOS-only/pending state. The earlier `de240743b31d1bc9ebbca7dcfdce1d99f27dbd65b33f047139e26fb76794b799` bundle remains diagnostic-only after the Windows SIGKILL-matrix harness investigation and must not be reused as final evidence.

| Item | Identity / location |
| --- | --- |
| Final program fingerprint | `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27` |
| Base revision | `d98fdbf304b1ea7738f12d4dd3fa2d199e55ddea` plus the frozen uncommitted patch/untracked-file set |
| Final evidence directory | `evidence/m8-d/final-candidate-20261212T125033Z/` |
| Canonical integration summary | `evidence/m8-d/final-candidate-20261212T125033Z/final-integration-summary.json` |
| Reference packed artifact | compressed SHA-256 `71064a4c07ee4cb8b4044a6def7b39d4d1213a7136ef30eace92efac4bd32763`; uncompressed tar SHA-256 `b40ae79fa0834ffe7c0640887e7de8136d9c5bbd4634c9d674f921a5f8cb408d`; 126 members |
| Packed key members | `package/package.json` `d2a86f6679c359e8f5afcbb202e001436ae21d50c75478a2cdfadf7ddb603b0d`; `package/lib/index.js` `9cc47a2f9201410cf4ebda15194eeb247cfcebdc867e6f2a64d154af20f016d4`; `package/lib/client.js` `86c4eb01ee8434a783912fc597875a73cce2104bb505a07e39ce4c95a3f3a233` |
| Member manifest SHA-256 | `6538cd0f17a70f9bd9878a6a6bea359b0bbddf97ba9a3c29a8ec2186d570c993` |
| Canonical clean handoff archive | `m8d-final-handoff.tar.gz`, SHA-256 `e61de0dd87dab7b209996cc7fc5dd66d1b40576ad7296bd3fd524da40b5c99fb` |
| Original AppleDouble handoff diagnostic | `m8d-final-handoff-appledouble-original.tar.gz`, SHA-256 `ac275157b460a390a8a7a0a5a826874ab258e5a695d71911720a4ebbda6a1340` |
| Clean untracked payload | `handoff/untracked-files.tar.gz`, SHA-256 `b170f20798fe718ed50aa33c88d5982e97e0889e8cf38c9a8585c5c18a9e4d91` |
| Original untracked payload transport | SHA-256 `b2d551de83773dfb17ba40379f4ab78cb6ff1cc2a1cff39e48a6dbb6631982ed`; contained 22 non-manifest AppleDouble metadata entries plus the same 22 real payload files |
| Payload equivalence proof | `handoff-diagnostics/untracked-payload-comparison.json`; all 22 real payload files byte-for-byte match live candidate files |
| Clean reconstruction | `handoff-clean-reconstruction/target-identity.json`; zero `._*` files and exact final program fingerprint |

### External final archives

| Platform | Archive | SHA-256 / bytes | Independent verification |
| --- | --- | --- | --- |
| Linux | `external-evidence/m8d-final2-linux-evidence.tar.gz` | `201b58d7e007576e8d34887e5b7e0c5e51712cb96b5318425fc399f3e2b4eca5` / 16,718,688 | outer hash matched; extracted; lane manifests recomputed; command exits all zero; `logs-contaminated-attempt1/` kept diagnostic-only |
| Windows | `external-evidence/m8d-final2-windows-evidence.zip` | `c43e7ad9a2476e2ee9d1f7783e09049f5b57b2b05e6694b1af1784db547ae4c3` / 18,805,742 | outer hash and zip CRC matched; backslash entries safely normalized on extraction; internal SHA256SUMS 796/796 verified with zero missing/mismatch; command exits all zero |
| Windows invalid bootstrap diagnostic | `external-evidence/m8d-final2-invalid-bootstrap-diagnostic.zip` | `356b544b7aff6b533d0c6b92769aaf74d1983ec23d3442ed2f157fd9070d3cc1` / 33,073 | diagnostic only; proves the AppleDouble-contaminated bootstrap was stopped before candidate measurement |

### Final federated input lanes

| `macos-vitest` | `2ea6d083-8186-4177-a6c5-7130eadfca08` | `86c4742016a33b8dec63363e256cfe0541a667c8cee7bd4149306eb4c55c78f2` |
| `macos-stop` | `f7df7cde-a2af-4cd4-80a4-a303338a242d` | `428806ecc91decbc1ff7771fa551bb0a570c646c58d0da0561b059854260fc5c` |
| `macos-sandbox` | `a290fccc-c5d3-4015-b970-aaaf05c320b6` | `07a293b449d02585d729c1f0dcef1a82837195bd8b6ec7e4facfe37d4ec07014` |
| `macos-m2-cross-process` | `856695ac-ebbd-4b31-899a-e8efa752401b` | `699ea0eb734fd065ce902d94aa31218fe2cac8879a75d29c8eff49e02d888bd7` |
| `macos-m3-lock` | `910b31b6-4916-47a7-8298-aaff60b2a869` | `dae59b9645600d83d111108805e3cd6730af8b7ddcc6e1350d0d8c2d419bab9e` |
| `linux-vitest` | `3711afff-5e48-412f-8f17-29d011bf70ab` | `8a7216af22ffc887367ccb42f1632eaf8c92defd02221278a10f5c844d1647bf` |
| `linux-stop` | `3ed7b12c-57b1-4174-903e-d9080be2c27f` | `4710131b93677e3af03fc20bbdf8857f0b9960cd0b0b6fe97361c0f11f673781` |
| `linux-sandbox` | `69920cfd-0c4b-49e8-bc0b-8b6a93841452` | `f30f422f436aa20ea69c4f0d721af80f847f6d88d553e59777e7b9f2f98712ef` |
| `linux-m2-cross-process` | `bbccef4a-45f3-4f34-ab14-27b5d8eab196` | `13040346dd0dcdfaaa2624d8809745fff4dc10212a7bad3e2a190b2572da4b0d` |
| `linux-m3-lock` | `96316df0-88bf-42f0-9c79-87a4eba590e6` | `0b1ef8d7abd72482644100056bff43d0ae668b9afe95caf55b4da2bfd821a406` |
| `windows-vitest` | `d20a7584-eec4-4d30-986a-8e0ae1d98cd7` | `9ff2a1798128a6edc39e63061f4e4a6a753ae7b9173583105ef9f6192fe7801c` |
| `windows-stop` | `eecadb83-73df-4db7-bb98-730600a0b65c` | `77f482e3c101f865dacb3c745375bdaf881cf272431df4d774dbbdd3cc975aa1` |
| `windows-sandbox` | `8c625baf-3bc7-4c85-bbe9-d880cde6bc20` | `340295d4238b84a573478f5415343a4f06287cc8e2944808ee819da326c5eb17` |
| `windows-m2-cross-process` | `351570f2-cc5a-4cce-b6f2-ea55e05ab2b8` | `c581b9adcdf76f45689fad9fa8a62cbf41111212b9f40dcc3a09bc47efd77a80` |
| `windows-m3-lock` | `85fcfb2b-ae64-4bfc-ad50-4521384fb601` | `900b1066ccf3ce394eb90346d38842d383ee29555354f5dbd61df704c7a4d285` |

`inspect`, `build`, and `verify` all exited 0. The final Evidence Set is `formal-evidence-set/` with Evidence Set ID `d619cad82e9306c19824257ff70e4e77d235c5c53026a4b1a4b7d85e8e9ba19b`; manifest file SHA-256 `7f2b9d5def564aad810ab6cf9b6908a6df0e649e416f5fc95f52a33e6d41283d`; verdict PASS / ELIGIBLE; all nine gates PASS. Incremental coverage is exactly statements 1803/1803, branches 975/975, functions 277/277, lines 1447/1447. Cumulative coverage is exactly statements 4202/4202, branches 3121/3121, functions 724/724, lines 3367/3367. Historical regression is PASS with zero regressions/unverified/anomalies/unresolved objects.

### Platform behavior/performance evidence copies

| Platform | Evidence copied under | Result summary |
| --- | --- | --- |
| macOS | existing `macos-*` lane directories plus `macos-final-summary.json` | `verify:all` 1462 passed / 1 approved skip / 0 failed; stop 63/63; sandbox 46/46; m2 19/19; m3 lock 41/41; m4 118/118; m5 54/54; crash 11/11; uninstall/archive 159/159 + 1 N/A; bench 7/7 |
| Linux | `linux-command-logs/`, `linux-behavior/`, `linux-*` lane directories | vitest 1462 passed / 0 failed / 1 registered skip; stop 63/63; sandbox 46/46 with real bwrap full enforcement and EROFS negatives; m2 19/19; m3 lock 41/41; m4 118/118; m5 54/54; crash 11/11; uninstall 62/62 + archive 97/97 + 1 N/A; bench 7/7 |
| Windows | `windows-command-logs/`, `windows-behavior/`, `windows-*` lane directories | vitest 1457 passed / 0 failed / 6 registered conditional/platform skips; stop 63/63; sandbox 46/46; m2 19/19; m3 lock 41/41; m4 118/118; m5 54/54; crash 11/11; uninstall 62/62 + archive 97/97 + 1 N/A; bench 7/7; strict standard-user evidence retained |

The machine-generated concise spot-check is `platform-evidence-spot-check.json`; it is a convenience index, not a replacement for the raw command logs and behavior evidence.

### Packed artifact identity across platforms

| Platform | compressed SHA-256 | uncompressed/member identity |
| --- | --- | --- |
| macOS reference | `71064a4c07ee4cb8b4044a6def7b39d4d1213a7136ef30eace92efac4bd32763` | uncompressed `b40ae79f…`; member manifest `6538cd0f…`; 126 members |
| Linux | `61b8371a6eac9219e5dae937eae5128e7b5cb3854b45dc61be9a095e4df9ea8d` | same uncompressed/member identity |
| Windows | `b496c3f4fef62ac9026e40424b210f2fa8a39d46dc2a61baf27fc78135a6b8f3` | same uncompressed/member identity |

Compressed gzip bytes remain platform representations and are not canonical content identity.

### Remaining evidence limitations

1. `inspect/build/verify` stderr contains Node `MaxListenersExceededWarning` because the 15-input federation exceeds the default process-listener threshold. Exit codes, seals, reports and gates are unaffected; the warning is preserved in `final-*.stderr` as evidence-tooling noise.
2. The original AppleDouble handoff bytes are preserved only as diagnostics. The canonical clean handoff reconstructs the exact same program and the real payload files are byte-identical; no platform lane needs to be rerun for this transport correction.
3. Archive-lifecycle `summary.json` records `checkCount` before the final turn-balance check, while canonical `checks.json` and console output correctly report 97 pass records + 1 N/A with zero failures. This inherited metadata inconsistency is documented as evidence-tooling noise; the raw checks array is authoritative.
4. M8D-F11 closed by M8-D-FC-03 on 2026-12-13: the independent real-browser lane `scripts/e2e/m8-d-fc-queue-fifo.mjs` ran on real Linux Chrome, run `2026-12-13T11-25-58-860Z`, 22/22 PASS — Queue FIFO hold/dock order, trusted-stop queue retention (DEC-B3-14), trusted-send release admission bound to `stoppedEpoch:2` (DEC-B3-13), provider claim order B→C→D→RELEASE, drain, VERIFIED_CLEAN. Evidence `.work/m8-d-fc/queue-fifo/2026-12-13T11-25-58-860Z/`.
5. M8D-F26 closed by M8-D-FC-04 on 2026-12-13: real-Windows measurement on the fixed DACL path reports open.fresh p50 161 ms, existing-v12 p50 76 ms, migrate v1→v12 ~195 ms, restore p50 68 ms (`.work/m8-d-fc/fc04-perf-output.txt`); the dominant ~2 s/object cost was the PowerShell fallback reached through MSYS `whoami` shadowing, now fixed by System32 pinning + atomic `icacls /restore`. The final run still does not by itself adjudicate the CMRR Windows-path presentation contract (M8D-F27) or backup-failure scope (M8D-F31).
6. Closeout documentation edits after the measured candidate freeze are evidence-integration changes, not a new measured candidate. They do not alter program fingerprint inputs. The canonical handoff intentionally remains the freeze-time execution input: its `source.patch` does not contain post-validation closeout documentation edits, and that separation is deliberate. The post-closeout documentation check passed with 0 errors / 0 warnings; `.work` diagnostic scratch was moved outside the repository during the checker run and restored unchanged.
7. Maintainer authorized commit/push on 2026-12-13 after explicitly accepting the whitespace-only EOF hygiene difference: measured program `9b9c064…` becomes commit-tree hygiene fingerprint `c4712d74…` only because one extra EOF blank line was removed from each of two test files. No new three-platform run is claimed for `c4712d74…`. Implementation/closeout commit `4ae1ce2ce934526ed259dd2c086d12f1388ff975` was pushed to `origin/main`, and final-main CI run `49071709770` completed with conclusion `success` for that SHA.

## 8. M8-D Final Closeout（M8-D-FC, 2026-12-13）

维护者批准的有限收口，基线 `main` `4ae1ce2…`。收口报告：[m8-d-fc-closeout-report.md](./m8-d-fc-closeout-report.md)。

| 项 | 证据 | 结果 |
| --- | --- | --- |
| FC-01 Windows ACL 暴露窗口复现+整改 | `.work/m8-d-fc/probes/fc01-*`（语义/kill-window/restore 边界/端到端验证） | 缺陷复现并修复：`icacls /restore` 原子 SDDL 加固 + System32 `whoami.exe`/`icacls.exe` 钉死；最终 DACL 不变、外来 ACE 剥离、无中间宽松状态 |
| FC-02 Cleanup 文件身份+再加固 | `.work/m8-d-fc/probes/fc02-*` | (dev,ino) 身份核验 + always-reharden；伪造 size+mtime 的替换文件报 `changed`；真实 Windows 端到端验证通过 |
| FC-03 F11 独立 Queue lane | `.work/m8-d-fc/queue-fifo/2026-12-13T11-25-58-860Z/` | 真实 Linux Chrome 22/22 PASS（详见 §4/F11 行与收口报告 §3） |
| FC-04 F26 性能重测 | `.work/m8-d-fc/fc04-perf-output.txt` | open/migrate/restore 残余成本已测量并归因（详见 §5/F26 行与收口报告 §3） |
| FC-05 剩余裁决建议 | 收口报告 §4 | F03/F04/F27/F31/F34 + macOS PID + 残余边界 + FC delta 处置的建议矩阵；未自行接受 |
| FC-06 文档收口 | 本索引、acceptance/finding/CG 账本、roadmap、final report、收口报告 | 已同步 |
| FC-07 M8-E 待办登记 | 收口报告 §7 | 已登记，未授权实施 |

**验证边界**：FC delta 改动产品源与 harness，工作树 program identity 不再是 `9b9c064…`/`c4712d74…`；验证止于单元（894/894）+ 真实平台探针/lane，未经候选冻结、三平台同候选 lanes 与 federated coverage，不继承旧候选 PASS。

**维护者最终裁决（2026-12-13）**：§4 全部裁决项裁决完毕，FC delta 按选项 B 提交；M8-D = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（记录见 [m8-d-fc-closeout-report.md](m8-d-fc-closeout-report.md) §8）。

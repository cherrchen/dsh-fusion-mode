# M8-D Evidence Index

> 统一 M8-D 证据导航。状态为执行中索引；条目存在不等于验收 PASS。固定验收账本见 [m8-d-acceptance-ledger.md](./m8-d-acceptance-ledger.md)。

## 1. Entry identity

| Item | Identity |
| --- | --- |
| Repository | `cherrchen/dsh-fusion-mode` |
| Branch | `main` |
| Entry HEAD | `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e` |
| DSH | exact `0.2.2-rc.5` |
| SQLite Schema / Wire / Handoff | v12 / v2 / v1 |
| Entry CI | GitHub run `48006303187` SUCCESS |
| Accepted Coverage Baseline SHA-256 | `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` |

## 2. Cloud worker provenance

| Worker | Session | Platform probe | Prompt SHA-256 | Final report state |
| --- | --- | --- | --- | --- |
| M8-D-LINUX | `devin-7387a3dafb24421d94172a63de644864` | Ubuntu kernel `6.8.0-1060-aws` / x86_64 | `909b7bf68458ffd484df4ea4af6d6baf933681773328bc46a2416da9895c7123` | Final report received and integrated in [m8-d-linux-wave1-report.md](./m8-d-linux-wave1-report.md); raw bundle pending local spot-verification |
| M8-D-WINDOWS | `devin-897df11bd13a47c3a5aa71c5a1a34360` | Windows Server 2022 build `20348` / x64 / Node `win32` | `94d8506c9c5ad456c2fc340bff035ba1cfeb741ab4f3af558c3ff4eb852fdb74` | Final report received and integrated in [m8-d-windows-wave1-report.md](./m8-d-windows-wave1-report.md); raw zip pending local spot-verification |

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

- [m8-d-security-threat-model.md](./m8-d-security-threat-model.md) — D0 initial threat model.
- [m8-d-storage-data-inventory.md](./m8-d-storage-data-inventory.md) — D0 storage/data inventory including Schema v12 fields.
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

## 6. Current evidence gaps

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

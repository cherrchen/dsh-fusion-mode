# M8-D Final Verification Report（Technical Validation Complete / Maintainer Review Pending）

> 状态：**COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-13）**。本文是 measured final program `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27` 的人类可读收口报告。它不是维护者最终签收，不授权 tag/release/publish；维护者已在 2026-12-13 接受 whitespace-only post-validation hygiene 并命令 commit/push。implementation/closeout commit `4ae1ce2ce934526ed259dd2c086d12f1388ff975` 已推送到 `origin/main`，final-main CI run `49071709770` 对该 SHA 判定 success。本文也不替代 [acceptance ledger](./m8-d-acceptance-ledger.md)、[finding ledger](./m8-d-finding-ledger.md)、[coverage governance](./m8-d-coverage-governance.md) 或 [evidence index](./m8-d-evidence-index.md) 中的逐项原始身份。

## 1. Final candidate identity

| 项 | 值 |
| --- | --- |
| Base revision | `d98fdbf304b1ea7738f12d4dd3fa2d199e55ddea` + frozen uncommitted patch/untracked files |
| Measured program fingerprint | `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27` |
| Commit-tree hygiene fingerprint | `c4712d740786ff74ee728691843ebdfa509340b6cda9d5553199870563f9f15e` — differs only because the pre-commit whitespace hook required removing one extra EOF blank line from `tests/unit/m8-d-orphan-cleanup.spec.ts` and `tests/unit/service-coverage.spec.ts`; maintainer explicitly accepted this test-only non-semantic post-validation hygiene difference |
| DSH | exact `0.2.2-rc.5` |
| Node | `v24.22.3` |
| pnpm | `11.25.0` |
| Final evidence directory | `evidence/m8-d/final-candidate-20261212T125033Z/` |
| Canonical integration summary | `evidence/m8-d/final-candidate-20261212T125033Z/final-integration-summary.json` |
| Canonical clean handoff archive | `m8d-final-handoff.tar.gz`, SHA-256 `e61de0dd87dab7b209996cc7fc5dd66d1b40576ad7296bd3fd524da40b5c99fb` |
| Implementation/closeout commit | `4ae1ce2ce934526ed259dd2c086d12f1388ff975`, tree `e68a1340a727fec3ccda0ad91327ac3281250eab` |
| Final-main CI | run `49071709770`, conclusion `success`; releases, macOS/Ubuntu verify jobs and aggregate gate all success |

Reference packed artifact identity:

| 项 | 值 |
| --- | --- |
| reference compressed SHA-256 | `71064a4c07ee4cb8b4044a6def7b39d4d1213a7136ef30eace92efac4bd32763` |
| uncompressed tar SHA-256 | `b40ae79fa0834ffe7c0640887e7de8136d9c5bbd4634c9d674f921a5f8cb408d` |
| member manifest SHA-256 | `6538cd0f17a70f9bd9878a6a6bea359b0bbddf97ba9a3c29a8ec2186d570c993` |
| member count | 126 |

Compressed gzip bytes differ by platform and are not canonical content identity. Linux final compressed SHA was `61b8371a6eac9219e5dae937eae5128e7b5cb3854b45dc61be9a095e4df9ea8d`; Windows final compressed SHA was `b496c3f4fef62ac9026e40424b210f2fa8a39d46dc2a61baf27fc78135a6b8f3`; both matched the reference uncompressed tar and member manifest exactly.

## 2. Verdict

**Technical validation verdict: PASS for the measured final candidate.**

This means:

1. macOS, Linux and Windows each reconstructed the exact final program fingerprint.
2. All five formal federated lanes passed on each platform.
3. All required behavior/performance lanes passed on each platform.
4. The 15-input federated coverage evidence set is PASS/ELIGIBLE.
5. Incremental and Cumulative changed-code coverage are exact 100% for statements/branches/functions/lines.
6. Historical regression is PASS with zero regressions, zero unverified objects, zero anomalies and zero unresolved objects.

This does **not** mean:

- maintainer final acceptance has been granted;
- every open product/platform/security boundary has been accepted;
- any release, tag or npm publication is authorized.

## 3. Platform evidence provenance

| Platform | Final environment | Archive | Independent local verification |
| --- | --- | --- | --- |
| macOS | local native macOS arm64, Node `v24.22.3`, pnpm `11.25.0` | evidence already local under the final candidate directory | lanes collected and sealed locally; handoff clean reconstruction reproduces exact program |
| Linux | Ubuntu 22.04.5, kernel `6.8.0-1060-aws`, x86_64, ext4, AWS KVM native VM, non-root user, bubblewrap 0.6.1 | `external-evidence/m8d-final2-linux-evidence.tar.gz`, SHA-256 `201b58d7e007576e8d34887e5b7e0c5e51712cb96b5318425fc399f3e2b4eca5`, 16,718,688 B | outer hash verified; archive extracted; lane manifests recomputed; command exits all zero; contaminated first bootstrap preserved only as diagnostic |
| Windows | Windows Server 2022 build `20348`, x64, NTFS, Cloud Hypervisor native VM, strict standard user `DEVINBOX\dshfinal`, Medium integrity, PowerShell `5.1.20348.5622` | `external-evidence/m8d-final2-windows-evidence.zip`, SHA-256 `c43e7ad9a2476e2ee9d1f7783e09049f5b57b2b05e6694b1af1784db547ae4c3`, 18,805,742 B | outer hash and zip CRC verified; backslash entry names safely normalized during extraction; internal SHA256SUMS verified 796/796 with zero missing/mismatch (`windows-internal-sha256sums-verification.json`); command exits all zero |

## 4. Formal federated coverage result

The final input set contains 15 lanes: vitest, packed Stop, packed Sandbox, m2 cross-process and m3 lock for each of macOS/Linux/Windows. Detailed layer IDs and input SHA-256 values are canonical in [coverage governance](./m8-d-coverage-governance.md) and [evidence index](./m8-d-evidence-index.md).

`inspect`, `build` and `verify` all exited 0.

| 项 | 值 |
| --- | --- |
| Evidence Set ID | `d619cad82e9306c19824257ff70e4e77d235c5c53026a4b1a4b7d85e8e9ba19b` |
| manifest file SHA-256 | `7f2b9d5def564aad810ab6cf9b6908a6df0e649e416f5fc95f52a33e6d41283d` |
| verdict / eligibility | PASS / ELIGIBLE |
| gates | inputExecution, evidenceIntegrity, sourceIdentity, mappingCompatibility, mergeIntegrity, matrix, platformObligations, changedCode, historical — all PASS |

Coverage totals:

| base | statements | branches | functions | lines |
| --- | --- | --- | --- | --- |
| Incremental | 1803/1803 | 975/975 | 277/277 | 1447/1447 |
| Cumulative | 4202/4202 | 3121/3121 | 724/724 | 3367/3367 |

The former macOS-only residual of 1 statement and 8 branches in Windows-native paths is fully covered by the real Windows final lanes. No exclusion, baseline rewrite or old-candidate hit was used.

## 5. Behavior and lifecycle result summary

| Lane | macOS | Linux | Windows |
| --- | --- | --- | --- |
| canonical vitest | 1462 passed / 1 approved skip / 0 failed | 1462 passed / 1 registered skip / 0 failed | 1457 passed / 6 registered conditional/platform skips / 0 failed |
| packed Stop | 63/63 | 63/63 | 63/63 |
| packed Sandbox | 46/46 | 46/46, real bwrap `full` + EROFS negatives | 46/46 |
| m2 cross-process | 19/19 | 19/19 | 19/19 |
| m3 writer lock | 41/41 incl. exact takeover-window SIGKILL | 41/41 incl. exact takeover-window SIGKILL | 41/41 incl. exact takeover-window SIGKILL |
| m4 headless | 118/118 | 118/118 | 118/118 |
| m5 headless | 54/54 | 54/54 | 54/54 |
| m6 crash recovery | 11/11 | 11/11 | 11/11 |
| uninstall/archive lifecycle | 62/62 + 97/97 + 1 N/A | 62/62 + 97/97 + 1 N/A | 62/62 + 97/97 + 1 N/A |
| `bench:m8` | 6 files / 7 tests PASS | 6 files / 7 tests PASS | 6 files / 7 tests PASS |

Linux and Windows both reported zero residual lane-owned processes/listeners after cleanup. Windows additionally preserved strict standard-user token evidence.

## 6. AppleDouble transport incident and correction

The originally transferred handoff archive `ac275157b460a390a8a7a0a5a826874ab258e5a695d71911720a4ebbda6a1340` contained macOS AppleDouble metadata entries in the outer tar and inner `untracked-files.tar.gz`. Naive extraction on Linux/Windows created 22 non-manifest `._*` files and changed the reconstructed fingerprint to `d63083840faca64b01844194b23c522a422a3a2eb58527905f17afadf9996864`. Both workers correctly stopped the contaminated bootstraps and preserved them as diagnostics.

The workers then deleted exactly those 22 non-manifest metadata files, reconstructed the real payload and validated exact program `9b9c064…`. The canonical handoff has now been corrected without changing any real candidate payload byte:

- original polluted handoff preserved as `m8d-final-handoff-appledouble-original.tar.gz`;
- canonical clean handoff SHA-256 `e61de0dd87dab7b209996cc7fc5dd66d1b40576ad7296bd3fd524da40b5c99fb`;
- clean untracked payload SHA-256 `b170f20798fe718ed50aa33c88d5982e97e0889e8cf38c9a8585c5c18a9e4d91`;
- `handoff-diagnostics/untracked-payload-comparison.json` proves all 22 real payload files are byte-for-byte identical;
- `handoff-clean-reconstruction/target-identity.json` proves the clean handoff reconstructs the exact final program with zero `._*` files.

This is recorded as finding M8D-F33. It is a transport/packaging defect, not a product runtime defect; no platform rerun is required because the validated payload content is unchanged and exact reconstruction has been independently proven.

## 7. Windows SIGKILL matrix disposition

Diagnostic candidate `de240743b31d1bc9ebbca7dcfdce1d99f27dbd65b33f047139e26fb76794b799` failed the Windows canonical real SIGKILL matrix 1/1457 without preserving per-case detail. Investigation did not prove a production defect. It showed that the harness treated a post-`close` PID liveness probe as stronger than the observed child exit even though Windows process-object lifetime/PID reuse can make that probe false-positive, and it did not preserve matrix failure evidence.

Final candidate `9b9c064…` makes observed child exit authoritative, uses probes only for missing/timeout exits and copies per-case failure evidence before scratch deletion. The same final candidate passed the native Windows canonical suite with zero failures. No `crash-matrix-failures` directory was created because the matrix passed. M8D-F32 is closed as a harness defect.

## 8. Remaining maintainer adjudications / recorded boundaries

Technical validation is complete, but the following items still require explicit maintainer acceptance or future work. They are not silently converted into PASS:

| Finding / boundary | Current disposition needed |
| --- | --- |
| M8D-F03 ancestor canonical trust | accept as deployment boundary or require future canonical-parent hardening |
| M8D-F04 pre-existing workspace hardlink aliases | accept documented same-inode boundary or require workspace scan/refusal/remediation |
| M8D-F11 independent real-browser Queue FIFO/claim/release lane | accept existing final regression evidence as sufficient or require a focused follow-up lane |
| M8D-F26 Windows SQLite residual DACL-hardening cost | accept recorded residual or require attribution/reduction; final run did not re-measure this cost separately |
| M8D-F27 CMRR Windows-path presentation contract | explicit product-contract adjudication remains required |
| M8D-F31 backup-failure scope | accept migration-backup scoping because orphan purge intentionally has no backup step, or require broader design |
| M8D-F34 evidence tooling metadata/noise | accept as non-blocking evidence-quality noise or require post-closeout tooling hygiene in a new measured candidate |
| macOS process identity precision | one-second `ps lstart` same-second PID-reuse residual remains documented |
| remote SMB/UNC / arbitrary explicit `databasePath` / attacker-controlled ancestors | remain deployment/security boundaries |
| automatic retention, quota enforcement, authoritative SQLite history purge | not implemented and not authorized under D-RDR-02 Phase 1 |

## 9. Freeze-time handoff versus closeout documentation

The canonical handoff archive is deliberately immutable after validation. Its `source.patch` means “all tracked-file changes present at the freeze/handoff creation time” and is the exact execution input validated by Linux/Windows. Post-validation closeout documentation edits — including this report, acceptance/finding/evidence ledgers, roadmap/plan/index updates, and the `AGENTS.md` state note — are not part of that freeze-time execution patch and do not alter the measured program fingerprint. They must be included in the maintainer-authorized commit, but they must not be retroactively embedded into the validated handoff because that would create a new transport object after validation and could become self-referential.

One additional controlled difference exists between the measured tree and the committed tree: the repository pre-commit whitespace hook rejected one extra EOF blank line in each of `tests/unit/m8-d-orphan-cleanup.spec.ts` and `tests/unit/service-coverage.spec.ts`. Removing those two blank lines changes the byte-level program fingerprint from measured `9b9c064…` to commit-tree `c4712d74…`. The maintainer explicitly adjudicated this on 2026-12-13 as whitespace-only, test-only, non-semantic post-validation hygiene and authorized commit/push without recollecting the three-platform lanes. This is a recorded exception boundary; it is not evidence that a new three-platform run occurred on `c4712d74…`.

The maintainer-authorized implementation/closeout commit is `4ae1ce2ce934526ed259dd2c086d12f1388ff975` with tree `e68a1340a727fec3ccda0ad91327ac3281250eab`. It was pushed to `origin/main`; post-commit target identity recomputation reports revision `4ae1ce2…`, program `c4712d74…`, DSH `0.2.2-rc.5`. Final-main CI run `49071709770` completed with conclusion `success`: the releases job, Ubuntu 22.04/Ubuntu latest/macOS verify jobs and aggregate gate all succeeded. The CI evidence copy is `final-main-ci-run.json` in the final evidence directory. This verifies the remote engineering gate for the pushed commit; it does not create new three-platform measured coverage evidence and does not replace maintainer final acceptance.

## 10. Evidence-quality caveats

1. `inspect/build/verify` stderr contains Node `MaxListenersExceededWarning` because the 15-input federation exceeds the default process-listener threshold. Exit code, seal, manifest and gates are unaffected; the warning is preserved in `final-*.stderr`.
2. Archive-lifecycle `summary.json` snapshots `checkCount` before the final turn-balance check, while canonical `checks.json` and console output correctly report 97 passes + 1 N/A with zero failures. The raw checks array is authoritative.
3. Windows lane evidence uses zip entries with literal backslashes. Local verification used a traversal-safe custom extractor that normalized those separators; original zip bytes are preserved unchanged.
4. Closeout documentation edits are evidence-integration changes, not a new measured candidate. They do not alter the program fingerprint input set. The post-closeout `pnpm docs:check` passed with 0 errors / 0 warnings; the log is `final-docs-check.log`. During that checker run `.work` diagnostic scratch was moved outside the repository because the checker scans scratch copies, then restored unchanged.
5. The commit-tree fingerprint `c4712d74…` differs from measured `9b9c064…` only by the maintainer-accepted EOF whitespace hygiene described in §9. No behavioral or platform evidence is claimed for a new three-platform run on `c4712d74…`; the measured evidence remains bound to `9b9c064…`.

## 11. Final gate statement

M8-D reached final maintainer acceptance with recorded limitations on 2026-12-13 (adjudication record: §12 below and [FC closeout report](./m8-d-fc-closeout-report.md) §8). Commit/push and final-main CI verification are complete for implementation/closeout commit `4ae1ce2ce934526ed259dd2c086d12f1388ff975`; the M8-D-FC remediation delta was committed under the maintainer-adjudicated Option B disposition. The remaining gate is unchanged:

1. release engineering/publication remains outside M8-D and unauthorized.

The post-closeout documentation-check gate is already complete: `pnpm docs:check` exit 0, 0 errors / 0 warnings.

## 12. M8-D-FC（2026-12-13）

维护者批准的有限 Final Closeout 已在 `4ae1ce2…` 之上执行完毕；完整记录见 [m8-d-fc-closeout-report.md](./m8-d-fc-closeout-report.md)。要点：F11 独立真实浏览器 Queue FIFO/claim/release lane 在真实 Linux Chrome 上通过（22/22）；F26 Windows SQLite 残余成本完成真实测量与归因；FC-01（ACL 暴露窗口）与 FC-02（cleanup 文件身份/再加固）两个真实缺陷在 Windows 上复现并最小修复。FC delta 构成新 program identity（改动产品源），未经候选冻结/三平台 lanes/federated coverage，不继承本文 `9b9c064…` 证据；其处置（新候选流程 vs post-acceptance remediation）是新增维护者裁决项。本文 §1–§10 的 measured evidence 结论不变。

**2026-12-13 维护者最终裁决**：维护者命令关闭 M8-D 并提交/推送。§4 全部裁决项裁决完毕——F03/F04/F34、F26 残余成本与 macOS PID 残余接受为 recorded limitations，F27/F31 裁决接受；FC delta 按**选项 B** 作为 post-acceptance remediation 提交（验证边界见 [FC 收尾报告](./m8-d-fc-closeout-report.md) §3/§8）。**M8-D = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；计划归档 `docs/plans/completed/`；M8-E 与 tag/release/publish 仍 NOT AUTHORIZED。

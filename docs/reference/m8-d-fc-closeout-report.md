# M8-D Final Closeout 收尾报告（M8-D-FC）

> 范围：维护者批准的**有限** M8-D Final Closeout（FC-01～FC-07），基线为 `main` `4ae1ce2ce934526ed259dd2c086d12f1388ff975`（measured program `9b9c064…`，commit-tree `c4712d74…`）。本文记录问题复现、实际整改、验证结果、剩余裁决建议与证据索引，并给出三项 readiness 判定。它不授权 commit/push、不归档计划、不开启 M8-E、不改版本、不发布插件。
>
> **FC delta 身份说明**：FC-01/02 整改改动了 `packages/host/src/` 产品源与既有测试，因此工作树 program fingerprint 不再等于 measured `9b9c064…` 或 commit-tree `c4712d74…`。FC delta 已通过单元、探针与真实平台 lane 验证，但**尚未经过候选冻结、三平台同候选 lanes 与联合 Coverage 合同**；按验证纪律，FC delta 不继承 `9b9c064…` 的 PASS。

## 1. 问题复现（先复现、后整改）

### FC-01 — Windows ACL 临时权限暴露（确认存在缺陷，已整改）

在真实 Windows Server 2022（Cloud Worker `897df11b…`，Administrator / Git Bash）用 `fc01-acl-semantics.ps1`、`fc01-window-kill.ps1` 复现：

- 生产实现为两调用时序：`icacls <path> /reset` → `icacls <path> /inheritance:r /grant`。
- `icacls /reset` 之后、grant 之前的窗口内，对象 DACL 退化为**父级继承状态**：默认父目录下为 `BUILTIN\Users:(I)(RX)`（任意本地用户可读），宽松父目录下为 `BUILTIN\Users:(I)(M)`（可写）。
- kill-window 探针证明窗口可被外部读取者命中：加固前对象 DACL 为 `Administrator:(F)`，窗口期间另一进程成功打开并读入字节（`WINDOW-READ`），且进程被 kill 后宽松 DACL **持久残留**而非瞬态。
- 根因附带发现：该 box 上 MSYS `/usr/bin/whoami` 在 PATH 中遮蔽 `whoami.exe`，生产 `currentUserSid()` 取回无效输出 → 恒走 PowerShell fallback（单次 ~2165 ms），原子 icacls 快路径实际不可达。

### FC-02 — Cleanup 文件身份验证不足（确认存在缺陷，已整改）

`fc02-node-identity.mjs` 证明：`size`/`mtime` 均可伪造，仅 `(dev,ino)` 是可靠文件身份；目录重建改变 `ino` → `hardenedArtifactDirectories` 路径缓存会错误跳过再加固（权限漂移同样被跳过）；junction 经 `lstat` 可检测并跟随到目录树外。

### FC-03 — F11 独立真实浏览器 Queue lane（证据缺口，已补齐）

见 §3。

### FC-04 — Windows SQLite 性能残余（测量缺口，已补齐）

见 §3。

## 2. 实际整改（最小修复）

| 项 | 变更 | 文件 |
| --- | --- | --- |
| FC-01 原子加固 | `icacls /reset`+`/inheritance:r`+`/grant` 两进程时序 → `icacls <parent> /restore <aclfile>`：按父目录分组、每对象计算 SDDL（file `D:P(A;;FA;;;SID)` / dir `D:PAR(A;OICI;FA;;;SID)`）、utf16le aclfile 一次写盘；最终 DACL 与旧实现逐字节一致且原子写入，并剥离外来显式 ACE（reset 等价语义）；无中间宽松状态 | `packages/host/src/infrastructure/persistence/windows-private-acl.ts` |
| FC-01 可达性 | `whoami.exe`/`icacls.exe` 钉死 `%SystemRoot%\System32`，消除 PATH 中 MSYS/恶意同名二进制的遮蔽 | 同上 |
| FC-02 文件身份 | `ArtifactOrphanCandidate` 增加 `device`/`inode`（lstat），`deleteOrphanCandidateSync` 删除前以 (dev,ino) 复核，`collectOrphans` 复用同一核验路径；替换文件（即使伪造 size+mtime）报告 `changed` 而非删除 | `packages/host/src/infrastructure/artifacts/artifact-store.ts` |
| FC-02 再加固 | 删除 `hardenedArtifactDirectories` 路径缓存 → 每次按当前 (dev,ino) 重新加固；目录重建/权限漂移不再被跳过，`/restore` 路径下成本可忽略 | 同上 |
| 测试 oracle | mock 与断言改为 `/restore` 语义（捕获 aclfile 内容并核对 SDDL/边界）与绝对 `whoami.exe` 路径；orphan spec 覆盖 dev/ino 变更与删除失败注入（`unlinkSync`）；artifact spec 更新 stale literal 与 always-reharden 语义 | `tests/unit/sqlite-coverage.spec.ts`、`tests/unit/artifact-coverage.spec.ts` |
| 浏览器 harness 可移植性 | `profileArgument`：当 `/proc/pid/cmdline` 为单元素（该 Chrome-for-Testing 主进程把 argv 重写为单一 join 字符串）时从 `argv[0]` 扫描 `--user-data-dir`；只对单元素 argv 生效，其他平台行为不变、失败路径保持 fail-safe | `scripts/e2e/browser.mjs` |
| F11 专项 lane | 新增独立真实浏览器 lane `scripts/e2e/m8-d-fc-queue-fifo.mjs`（见 §3）；作为仓库内新文件同样计入 program identity | `scripts/e2e/m8-d-fc-queue-fifo.mjs` |

未整改项：不改变 Accepted Baseline、不新增豁免、不改上游 DSH；PowerShell fallback 保留为 icacls 失败时的原子 `Set-Acl` 后备（其本身一次调用、无窗口）。

## 3. 验证结果

### FC-01（真实 Windows 端到端）

- `fc01-verify-fix.mjs`：加固后 file `Administrator:(F)`、dir `Administrator:(OI)(CI)(F)`，外来显式 ACE 被剥离，子项正确继承，无临时残留；`powershell.exe` 不可解析时加固仍成功 → icacls `/restore` 路径真实执行；耗时首调 22 ms（含 whoami）、后续 9 ms/2 对象，对比旧 4-spawn ~24–50 ms 与 PowerShell fallback ~2165 ms。

### FC-02（真实 Windows 端到端）

- `fc02-verify-fix.mjs`：伪造 size+mtime 的替换文件报告 `changed`（未删除）；正常孤儿 `deleted`；`collectOrphans` 行为保持。

### FC-03（真实 Linux 真实浏览器，F11 关闭）

- Lane：`scripts/e2e/m8-d-fc-queue-fifo.mjs`，run `2026-12-13T11-25-58-860Z`，**22/22 PASS**；Linux Chrome-for-Testing + 真实 packed artifact（sha256 `98fbd3d77183840d1ff226f289516d45d2cd979edc2d49b8affa5a0e13bd7798`，579,747 B / 126 members，从 FC 树构建）+ 隔离 DSH_HOME。
- 证据：三条原生 queued user occurrence 经**真实 Composer** 提交并保持 `placement:'queued'`（`session/state` FIFO id 序）；原生 Queue dock 展开后按 FC03-QB→QC→QD FIFO 渲染（`Q-01-queue-held-fifo.png`）；trusted Fusion Global Stop 后同一三条 id 保持 queued、dock 保持（DEC-B3-14，`Q-02-stopped-queue-held.png`）；新的 trusted send 写入 durable `task-decision.admitted`（`stoppedEpoch:2`，四个 `nativeMessageIds`，DEC-B3-13）并在 provider 边界按 B→C→D→RELEASE 顺序被 claim；队列 drain 至零、Session 回 idle（`Q-03-queue-drained.png`）；durable 域记录 `control_commands.stop=accepted` 与 `collaborations.stop_requested=1`；browser/host cleanup `VERIFIED_CLEAN`。
- 证据目录：本地 `.work/m8-d-fc/queue-fifo/2026-12-13T11-25-58-860Z/`（run-report.json、Q-01/02/03 png+json、domain.json、provider-capture.jsonl、pack-identity.json、browser-run.json、web.log）；远端原件在同名目录。

### FC-04（真实 Windows 定向测量，F26 关闭）

- `fc04-sqlite-perf.mjs`（`--experimental-transform-types`，Node v24.22.2，`fc04-perf-output.txt`）：`open.fresh(all-migrations)` p50 **161 ms**（n=5, 154–256）；`open.existing-v12` p50 **76 ms**（67–82）；`open.migrate-v1(backup+attempt)` **~195 ms**（186–208）；`restorePreMigrationBackup` p50 **68 ms**（64–76）；`serialize.direct` p50 2.7 ms；对照原始 icacls 原语 ~12 ms/对象。
- 归因：历史 ~2 s/object 主因是 MSYS `whoami` 遮蔽 → PowerShell fallback；修复后残余为每个被加固父目录组一次 whoami+icacls-restore 进程对（~12 ms 原语级）+ SQLite 本身成本。

### 工程验证

- `vitest` 894/894 单元测试通过（macOS 本地，含更新后的 /restore oracle 与 dev/ino spec）；`oxlint` 对变更文件 0 error；TypeScript 类型检查通过。
- FC delta 未经过候选冻结、三平台同候选 lanes 与 federated coverage —— 见 §6 判定。

## 4. 剩余裁决（FC-05 维护者裁决建议）

以下为技术建议，不构成 Lead 对限制的自行接受：

| 项 | 现状 | 建议 |
| --- | --- | --- |
| M8D-F03 ancestor canonical trust（OPEN） | 私有目录与 DB/WAL/SHM 别名拒绝已生效；祖先目录 canonical trust 未强制 | **接受为已记录部署边界**：插件对自身私有根的加固正确；祖先目录信任属宿主环境前提（与信任 OS 用户 profile 同级）。如需更深加固，登记为 M8-E 平台义务，不阻塞 M8-D |
| M8D-F04 pre-existing hardlink alias（OPEN） | 工作区内预置 hardlink 可写外部 inode；上游亦声明 NTFS alias 为 partial-enforcement 边界 | **接受为已记录威胁模型边界**：同 inode 语义是 OS 级现实；workspace hardlink 扫描是新策略面，与上游立场一致 |
| M8D-F27 CMRR Windows path presentation contract（IN PROGRESS） | injective readable presentation contract + focused tests 存在；final Windows lanes PASS | **裁决既有 presentation contract**：实现已存在且被测；待裁决的是 UX 合同而非技术有效性 |
| M8D-F31 backup-failure scope（IN PROGRESS） | 受控 ENOSPC 证明 durable intent 未写则不删；backup 仅在 migration 边界；orphan purge 设计上无 backup 步骤 | **接受该 scope 解释**：backup-failure 覆盖属于存在数据丢失可能的 migration 路径；orphan-byte purge 没有需要保护的 pre-migration 状态 |
| M8D-F34 evidence tooling noise（OPEN） | `MaxListenersExceededWarning` + archive-lifecycle `summary.json` checkCount off-by-one；行为不变 | **接受为非阻塞证据噪声**；卫生修复登记到下一候选（FC-07），不 retro-edit 本候选 |
| macOS PID 身份精度（F02 残余） | `ps lstart` 一秒粒度 → same-second PID-reuse 残余，已显式记录 | **接受已记录残余**；如要求更强身份原语（kqueue/audit 级）登记为 M8-E 平台义务 |
| 其他已记录残余边界 | Windows 上游 partial sandbox enforcement；remote SMB/UNC NOT RUN；compressed tar 非 canonical 表示（normalized identity 合同已覆盖）；WSL/SSH/multi-root out of scope（D-RDR-01）；queue fence 进程本地 + restart parity（DEC-B3-14） | **接受为已记录边界**，与声明范围一致 |
| **FC delta 处置（新裁决项）** | FC-01/02/03/harness 改动构成未冻结候选 delta；验证止于单元+探针+真实平台 lane | **选项 A**：接受 FC delta 为新候选并按既有冻结/联合 Coverage 合同补全流程后提交；**选项 B**：作为 post-acceptance remediation 提交并显式记录验证边界（回退权在维护者）；不建议继承 `9b9c064…` PASS |

## 5. 证据索引

| 证据 | 位置 |
| --- | --- |
| FC-01/02/04 探针脚本 | `.work/m8-d-fc/probes/`（fc01-acl-semantics.ps1、fc01-restore-edge.mjs、fc01-verify-fix.mjs、fc01-verify-path.mjs、fc01-window-kill.ps1、fc02-node-identity.mjs、fc02-verify-fix.mjs、fc04-sqlite-perf.mjs） |
| FC-03 lane 证据 | `.work/m8-d-fc/queue-fifo/2026-12-13T11-25-58-860Z/`（含三张队列截图） |
| FC-04 测量输出 | `.work/m8-d-fc/fc04-perf-output.txt` |
| 变更 diff | `git diff`：`windows-private-acl.ts`、`artifact-store.ts`、`browser.mjs`、`sqlite-coverage.spec.ts`、`artifact-coverage.spec.ts`；新增 `scripts/e2e/m8-d-fc-queue-fifo.mjs`、`docs/reference/m8-d-fc-closeout-report.md` |
| Finding 更新 | `m8-d-finding-ledger.md`：F11/F26 → RESOLVED（含 run 身份），其余 OPEN 项保持未粉饰 |

## 6. Readiness 判定

- **M8-D Final Acceptance Readiness**：measured program `9b9c064…` 的三平台同候选证据与 federated coverage PASS 保持有效且未被 FC delta 改写；F11/F26 证据缺口已按真实平台证据关闭。**READY FOR MAINTAINER REVIEW**，附带：§4 剩余裁决 + FC delta 处置这一项新裁决。
- **Commit / Push Readiness**：FC delta 已获单元（894/894）、真实 Windows ACL/身份/性能、真实 Linux 浏览器 lane（22/22）级验证，但未走候选冻结/三平台/federated coverage。**READY FOR MAINTAINER DECISION，不自行 commit**；推荐先裁决 §4 FC delta 处置选项。
- **M8-E Readiness**：NOT AUTHORIZED。FC-07 待办已登记（§7），不提前实施。

## 8. 维护者最终裁决记录（2026-12-13）

维护者在审阅本报告后命令关闭 M8-D 并提交/推送，构成本报告 §4 全部裁决项的最终裁决：

- §4 所列 F03 ancestor canonical trust、F04 pre-existing hardlink alias、F34 evidence-tooling noise、macOS same-second PID-reuse 残余及其他已记录残余边界：维护者**接受为已记录限制**（recorded limitations），登记至 FC-07/M8-E 待办，不构成隐藏 PASS。
- F27 CMRR Windows path presentation contract：维护者**裁决接受既有 injective readable presentation contract**。
- F31 backup-failure scope：维护者**接受该 scope 解释**（backup 覆盖 migration 边界；orphan-byte purge 无 pre-migration 状态可保护）。
- F26 已记录 ms 级 DACL 残余成本：维护者**接受**为 owner-only DACL 的平台成本。
- **FC delta 处置 = 选项 B**：FC delta（FC-01/02 修复、FC-03 lane、harness 可移植性修复）作为 post-acceptance remediation 随本收尾一并提交，其验证边界（894/894 单元、真实 Windows ACL/身份/性能探针、真实 Linux 浏览器 lane 22/22、docs:check；未经候选冻结/三平台同候选 lanes/federated coverage）在本报告与账本中显式记录，不继承 `9b9c064…` 的 measured PASS。
- M8-D 按 **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS（2026-12-13）** 关闭；M8-E 仍 NOT AUTHORIZED；tag/release/publish 仍为独立门禁。
- 提交身份：closure/remediation commit `b6f27b9`（FC delta + 本裁决记录 + 计划归档）与 follow-up `e6d076d`（注册新 lane 至 coverage scope scenario-drivers 分类；orphan dev/ino spec 改用 rename-swap 消除 ext4 inode 回收非确定性）已推送 `origin/main`；final-main CI run `49107557663` 对 `e6d076d` 全部 success。

## 7. M8-E 衔接待办（FC-07 登记，未授权实施）

1. **Coverage policy 通用化**：将 M8-A 一次性 Bootstrap Exception 与 changed-code gate 扩展为可复用政策（E-01 既有），并把 joined-argv Chrome 家族这类 harness 可移植性修复纳入 harness coverage 面。
2. **平台义务完善**：macOS PID 身份精度（same-second PID-reuse）、ancestor canonical trust（F03）、workspace hardlink 策略面（F04）、remote SMB/UNC 路径矩阵、queue dock 选择器合同（折叠/展开 oracle）。
3. **证据工具治理**：`MaxListenersExceededWarning`、archive-lifecycle `summary.json` checkCount off-by-one（M8D-F34 卫生项）；证据工具改动产生新 program fingerprint，须按候选治理而非 retro-edit。

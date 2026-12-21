# M8-E Finding Ledger

> 本文是 M8-E Findings 与维护者决策包（RDR）的唯一真源。验收条目见 [m8-e-acceptance-ledger.md](./m8-e-acceptance-ledger.md)。

## 状态口径

`OPEN` / `IN PROGRESS` / `CLOSED` / `CLOSED WITH LIMITATIONS` / `BLOCKED` / `PENDING MAINTAINER DECISION`。

## M8-E-RDR 决策包（E0 汇总）

| ID | 问题 | 建议方案 | 依赖任务 | 状态 |
| --- | --- | --- | --- | --- |
| M8E-RDR-01 | `scripts/e2e/darwin-process-argv.py` 的正式覆盖率合同 | **维护者已批准 B**：保留在 Engineering 质量范围，以专用 Python 行为/分支对照（真实 macOS 进程、无效 PID、argv 边界、身份不变性）等价验收，报告为独立的 Python Engineering Acceptance，不并入 V8 百分比；Linux/Windows 该脚本为平台不适用，保留平台边界声明。不新增 Python 依赖。 | E-05（部分） | APPROVED (2026-12-13) |
| M8E-RDR-02 | Mutation Testing 工具依赖 | **维护者已批准 B**：不新增 Stryker 依赖；对高风险安全谓词使用受控错误实现 + 独立 Oracle + 反向对照（仓库既有 9/9 先例），并由 E-06 复核 M8-A 的 19 个代表性 mutant 与新增安全谓词。 | E-06 | APPROVED (2026-12-13) |
| M8E-RDR-03 | 通用 Coverage Policy 与 CI 强制门禁 | **维护者已批准**：E-01 将 M8-D 的专项 federated 引擎参数化为里程碑无关 policy；`coverage:check --require-complete` 成为正式门禁；CI 在 M8-E 验收后启用 100% 阈值。 | E-01 | APPROVED (2026-12-13) |
| M8E-RDR-04 | 现有统计工具无法精确测量的对象 | **维护者已批准**：后代进程、生成代码、未证明归属的 Chromium packed 对象保留诊断/UNVERIFIED，不得推测为覆盖；正式判定只使用可精确映射的输入。 | E-01 / E-05 | APPROVED (2026-12-13) |
| M8E-RDR-05 | 产品合同 / 安全边界 / 重大依赖变更 | **维护者已批准**：默认零产品语义变更；发现真实缺陷必须先复现、最小整改、独立审查、回归测试，并回到 Finding 账本登记。 | 全部 | APPROVED (2026-12-13) |

## Worker Findings

> Worker 交付时在此登记；Lead 审查后更新状态。E-06 的独立审查结论具有否决权。

| ID | 来源 | 描述 | 影响 | 状态 |
| --- | --- | --- | --- | --- |
| M8E-F01 | E0 | 全仓库 Product 缺口 1,714 st / 1,870 br / 268 fn / 1,022 ln；Engineering 缺口 4,173 / 3,307 / 553 / 3,414 | 最终 formal run：Product 103/103、Engineering 76/76 文件精确 100% | **CLOSED** |
| M8E-F02 | E0 | Engineering 大量脚本（`install-lefthook.mjs`、`check-docs.mjs`、`m3/lock-process.mjs`、`m2/phase.ts` 等）在 Vitest lane 中完全未执行 | 全部由真实测试/lane 覆盖；Engineering 76/76 精确 100% | **CLOSED** |
| M8E-F03 | E0 | 现有 `coverage:check` 只做防退化，不含四指标精确 100% 判定 | `completion.mjs` + `coverage:gate` + CI job；负向 CLI 验证 | **CLOSED** |
| M8E-F04 | E0 | M8-D-FC delta 未获得正式三平台联合 Coverage | macOS 三个源文件 100%；Linux/Windows 待 E-13 handoff | **PASS（macOS）/ BLOCKED（平台）** |
| M8E-F05 | E0 | M8-A 19 个代表性 mutant 与 15 项质量发现尚未按 M8-E 口径复验 | Phase 1 30 mutants + Phase 2A-2D 审查与返工；见 quality audit §6 | **CLOSED** |
| M8E-F06 | E0 | FC-07 登记义务：macOS same-second PID-reuse、F03 ancestor canonical trust、F04 workspace hardlink、F34 evidence tooling 噪声 | 已按维护者既有裁决保留为 recorded limitations；F34 两项噪声在 M8-E 工具链中未复现/未新增 | **PASS WITH RECORDED LIMITATIONS** |
| M8E-F07 | WG-02 | 为闭合防御性分支，对 7 个内部纯函数/守卫增加 **export-only** 测试性导出（`assertAcyclic`、`processAlive`、`assertQuickCheck`、`assertFusionDatabase`、`maybeText`、`toolEvidenceOf`、`recoverDomain`），无逻辑/签名/行为变更 | E-06 独立审查：diff 仅 `export` + `@internal`，无签名/主体/调用点变化，未从包入口再导出；新增守卫测试被 obvious-wrong controls 杀死（除两个 defensive-only 守卫，已判定合法）。诊断覆盖 2077/2077 S、1561/1561 B、474/474 F、1756/1756 L | CLOSED (E-06 REVIEWED) |
| M8E-F08 | WG-04 | Client 残余 8 S / 11 B / 1 F 为防御性守卫；按同一政策要求 export-only 测试性导出 + crafted-input 直接测试，禁止删除守卫或接受例外 | E-06 审查：6 文件等价；F08-R1/R2/R3 反例全部 KILLED；24 files 最终 100% | **CLOSED** |
| M8E-F09 | WG-05C | 两处 engineering dead code：`m3/lock-process.mjs` 未调用的 `output` 属性、`m4-host-driver.mjs` 冗余 `service===undefined` 守卫 | E-06 审查：无行为变化；最终 100% | **CLOSED** |
| M8E-F10 | WG-05A | `scripts/check-packed-types.mjs` 三个纯 helper 的 export-only 测试性导出；check-docs/assemble-declarations/install-lefthook 的 behavior-preserving 参数化/导出 | E-06 审查：等价；TOCTOU guard 已按 F11 恢复 | CLOSED (E-06 REVIEWED) |
| M8E-F11 | WG-05A | 三组 engineering 代码：assemble-declarations 冗余 regex throw、check-pack 两个不可能 else-arm、install-lefthook relocation guard | E-06 审查：前两项安全；第三项已恢复为 exported `assertRelocationOwnership` 并在原位置调用 + 直接测试；22 文件诊断 100%（276 tests） | CLOSED |
| M8E-F12 | WG-03A | coordinator.ts 9 个 defensive branch arms（liveness else、?? fallback、fallback summary、empty cursor、taskContent null） | 6 个 behavior-preserving helper + 直接测试；coordinator 最终 100%；E-06 审查 + reverse controls | **CLOSED** |
| M8E-F13 | WG-03C | Host support 小残余与 compat/dsh-version 解析路径（13 个 export/extraction） | E-06 审查：12 个等价；`resolveInstalledVersion` eager root 已改为 lazy + oracle；7 文件最终 100% | **CLOSED** |
| M8E-F14 | E-06 | Phase 2A：12 个 targeted controls 全部 KILLED（M1/M4/M5/N1/M14/M14b/OBV-terminal/OBV-acl + F08-R1/R2/R3a/R3b） | 最终冻结树 campaign：55 base → 54 KILLED + 1 EQUIVALENT + 0 SURVIVED；19 supplemental → 16 KILLED + 3 SUPERSEDED；13/13 historical survivors 解决 | **CLOSED** |
| M8E-F17 | WG-01 | Coverage 工具 `keyIntersectsLines` 的 `parts.length>=4` 判别把 5 段 branch key 误判为 statement range | **真实缺陷修复**（E-06 独立确认 14,765 sampled differences；无现存 baseline 对象被误分类）；保留回归测试，最终报告披露该工具行为修正 | CLOSED (fix reviewed) |
| M8E-F18 | WG-01B | Coverage layer collectors 7 个 defensive arms 的 behavior-preserving extraction（mapPathForMapping、scriptRanges、entryCounts、validateSegment、storeLineSegments、consumePendingRange、resolveOriginalEndpoints） | E-06 审查：等价；4 个反例 KILLED；script-source 诊断文本恢复 message-only | CLOSED (E-06 REVIEWED) |
| M8E-F19 | WG-01 | Coverage 工具为达 100% 删除/改写多处 “unreachable” defensive branches | E-06 逐项审查：两个真实 regression（`scope.mjs` owners guard 对 trailing-slash root、`check.mjs` unmeasured totals）被发现并恢复 + 回归测试；其余证明不可达；最终 100% | **CLOSED** |
| M8E-F20 | WG-03B-3 | service.ts 首个 production extraction：`ArchiveRepublishTimer` 类型 + `republishArchivedSession` 私有方法（timer body 原样） | E-06 审查：语句顺序/`this` 不变；swap-guard 反例 KILLED；service 最终 100% | **CLOSED** |
| M8E-F21 | WG-03B-2 | service.ts 最后 3 个 defensive arms 的 behavior-preserving helpers（removeAsk/renderRedacted/canonicalSerialized） | 直接测试；service 最终 S 2572/2572、B 2180/2180、F 367/367 | **CLOSED** |
| M8E-F22 | WG-01 | 测试套件曾写真实 `coverage/` 导致 sealed run 被覆盖（run-manifest 丢失、diagnostic report 混入） | 修复：run.mjs repoRoot 覆盖、CLI 测试全部 tmp、historical-mapping 使用已提交 fixture、新增 coverage-isolation spec；验证 sealed run 前后摘要一致 | **CLOSED** |
| M8E-F23 | WG-01/05A | `verify:all` 下的时间敏感失败：evidence-set clone hook 10s、lefthook 9 次真实安装 30s | 修复：hook 120s、lefthook 纯 parser + 单真实 repo + per-test 60s；`verify:all` 最终 PASS | **CLOSED** |
| M8E-F24 | E7 独立复核 | Evidence index 指向 `evidence/m8-e/e06/` 中不存在的 Phase 2A–2D / crosscheck-f08 / repetition 文件（实际只在 `.work`） | 已将全部小体积 JSON 复制到 `evidence/m8-e/e06/` 并新增 README；逐 mutant 临时树保留 `.work`、不作为正式证据；索引已更新 | **CLOSED** |
| M8E-F25 | E-06 / WG-03A | 最终 campaign 发现 3 个 coordinator 高风险缺失 Oracle（M10b recovery occurrenceKey、M12 frozen content、M12b legacy NULL generation） | WG-03A 新增 5 个测试（audit 2 / plan-batch 2 / legacy 1）；recheck 3/3 KILLED；无生产变更；测试 47/47、lint 0 | **CLOSED** |
| M8E-F15 | WG-05B | browser.mjs/cdp.mjs ~30 个 behavior-preserving extraction（pending pre-filter、ManagedHost finish/scan、signal/attempt、endpoint 分类等） | E-06 审查：等价；pending-prefilter-off 与 finish-once-off 反例均 KILLED；T09/T14/T13/S01/S02 通过 | CLOSED (E-06 REVIEWED) |
| M8E-F16 | WG-03A | coordinator.ts 6 个 behavior-preserving helpers 提取 | E-06 审查：表达式级等价；5 个反例 KILLED；`communication-first` 已由两行 cursor 测试杀死；最终 100% | **CLOSED** |
| M8E-F26 | E-13 win32 lane | e7 windows vitest lane 暴露真实 win32 不合规（102 failed / 3,280 passed）：bsdtar tar flags、POSIX 路径/信号假设、browser-runtime 清理语义、coverage 路径预期、orphan cleanup 成本与超时 | win32-compat 专项烧穿（9 轮真实 win32 标准用户验证，88→0）：argv class-60 大缓冲语义修复（`6371208`）、icacls grant 梯队成本架构（`f9c91e2`，单次 ~7ms 替代 ~2.2s/次 powershell fallback，orphan fixture 从 ~19min 降至秒级）、T04c 时序误诊修正（`af470bc`）；合并 main `ec065c7`；troubleshooting 条目 `windows-standard-user-acl-hardening.md` | **CLOSED** |
| M8E-F27 | E-13 CI 采集 | `scripts/e2e/browser.mjs` win32 `DEFAULT_CHROME_PATH` 硬编码机器专属路径（`C:\devin\chrome\chrome-win64\chrome.exe`），无常规安装位置探测链 | CI 与 fresh Windows 环境经 `CHROME_PATH` 文档化 override 提供 Chromium（注释已声明 override 为正式接缝）；记录为已知可移植性限制，非阻塞；不为此移动工程指纹 | **CLOSED WITH RECORDED LIMITATION** |
| M8E-F28 | E-13 CI 采集 | Windows Server 2025 inbox bsdtar 3.8.9 不再支持 `--force-local`（旧版支持）；继承的空值 `PSModulePath` 完全破坏 powershell.exe 核心模块 autoload（`CouldNotAutoloadMatchingModule`，artifact-coverage 验证探针失败根因） | tar fixture 改 cwd-relative 根除 `C:` rmt-spec 问题（`b79823e`）；CI harness 删除继承的 PSModulePath 让 powershell 重建 per-user 默认；均为工程 harness 层修复，产品零变更 | **CLOSED** |
| M8E-F29 | E-13 CI 采集 | 测试 afterEach 即时 rmSync 与 win32 内核句柄 teardown 竞态：mutation-block fixture 的 cwd pin 在 kill() 后异步释放，CI 单发 EPERM（终轮 windows vitest lane 实测实例） | `576f602` 对两个 mutation-block 消费 spec 应用仓库既有 maxRetries 模式（`mode.spec.ts` 先例）；transient win32 removal 由 Node rmSync retry 语义覆盖 | **CLOSED** |
| M8E-F30 | E-13 CI 采集 | 三平台 lane 在 GitHub Actions hosted runners 采集，layer manifest 如实记录 `ci:true`（macOS 本地 lanes 为 `ci:false`）；Windows lanes 以专用标准用户 lane-worker 采集（runneradmin 仅创建用户/工作区/回收产物），`whoami /all` 完整回传证明无 Administrators 组成员资格 | 诚实 provenance；验证器合同对 ci 环境仅记录不拒绝；Windows 标准用户语义满足 M8-D 合同（M8DE-13/41）；采集自动化 `.github/workflows/evidence.yml` 不属于任何指纹域，不污染证据身份 | **CLOSED（架构事实登记）** |

## FC-07 承接矩阵

| 义务 | 现状 | M8-E 处置 | 状态 |
| --- | --- | --- | --- |
| macOS PID 身份精度（`ps lstart` 一秒粒度） | recorded limitation | 评估更强身份原语；不要求改变已接受威胁模型 | PASS WITH RECORDED LIMITATIONS（F06；威胁模型不变） |
| F03 ancestor canonical trust | accepted deployment boundary | 复核私有根加固与祖先边界声明；不为满足覆盖率改变威胁模型 | PASS WITH RECORDED LIMITATIONS（F06；边界声明保留） |
| F04 workspace hardlink alias | accepted same-inode boundary | 同上；保留真实 OS 行为证据 | PASS WITH RECORDED LIMITATIONS（F06） |
| F34 `MaxListenersExceededWarning` / archive `summary.json` checkCount | non-blocking noise | 工具卫生修复（新 program identity）+ 回归 | PASS（F06：M8-E 工具链中未复现/未新增） |
| Python 脚本合同 | M8A-R05 待决 | M8E-RDR-01 | CLOSED（RDR-01 APPROVED；Python harness 5/5 等价验收） |
| Bootstrap Exception | M8-A ONLY | E-01d 正式闭合，不引用为 M8-E 例外 | CLOSED（E-01d PASS；最终 run 真实覆盖全部 Bootstrap 对象） |
| 历史 11 项精确映射 | R4 例外已接受 | 正式联合重算继续验证 | CLOSED（E-10 PASS；联合 verify historical gate 11 exact mappings 复核） |

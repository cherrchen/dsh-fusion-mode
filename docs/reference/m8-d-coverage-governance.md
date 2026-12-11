# M8-D-CG 跨平台覆盖率治理

## 入口与授权

入口 `main`，HEAD 为 `29e6079f0c5a6844c0e4dff10722ba381677b8cf`，工作区干净。Wave 12 测量源码修订为 `447c1975df806c01dd26520c3cae798875131a60`。入口提交相对该修订只修改三份 M8-D 证据文档。Incremental Base 为 `905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e`，Cumulative Base 为 `01ebeae7924aa33a8c16e87595fe7bbb72c41403`。Accepted Baseline SHA-256 为 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`。[维护者决定 CG-RDR-01～06](../decisions/ADR-0040-federated-formal-coverage.md)

## CG-0 原始缺口

macOS control sealed run `ef439c72-119b-4a7f-ad07-df1e169ec16f` 及全部原始报告已复制至 gitignored `.work/m8-d/cg/entry/macos-control/`。原始 `coverage-final.json` SHA-256 为 `af18401b18a449ad6305f86865a4f76b1ece9e79afba8be5614add768e9eb9a6`。入口代码复算的 `control-verification.json`、`control-historical.json`、`control-incremental.json`、`control-cumulative.json` 以及逐对象审计 `object-deficits.json` 同目录保存。Linux 和 Windows Wave 12 归档与 Windows 转交补包均已收到并复算摘要。Windows 115 regressions / 43 unverified 的对账见 §远端原件复核。[Wave 12 记录](m8-d-wave2-implementation-log.md#19-wave-12-behavioral-closure-and-the-remaining-coverage-contract-blocker)

| macOS 入口诊断 | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Incremental | 428/844 | 187/441 | 48/85 | 343/655 |
| Cumulative | 2877/3293 | 2361/2615 | 496/533 | 2293/2605 |

逐对象账本覆盖 1,019 个变更缺口和 7 个额外历史对象。每项记录源文件 SHA-256、provider key、源码行、macOS 实际计数以及历史对照。缺乏原始分层或平台命中的对象保留 UNRESOLVED。

| macOS 历史义务 | 当前对象 | 观察与分类 |
| --- | --- | --- |
| SQLite Statement | `migrations.ts:850:39:850:null` | 零命中。Future schema 的拒绝语句，适用于所有平台。 |
| SQLite Branch | `migrations.ts:850:if:0:850:2` | 零命中。直接 `runMigrations` 的 future schema 真分支，适用于所有平台。 |
| Browser Branch | `browser.mjs:1013:binary-expr:1:1013:53` | 零命中。已记录的 child handle 才求值退出状态提供器。 |
| Browser Branch | `browser.mjs:1014:if:0:1014:4` | 零命中。主进程已退出时产生 EXITED 判断。 |
| Browser Branch | `browser.mjs:1014:binary-expr:1:1014:23` | 零命中。求值主子进程退出谓词。 |
| Browser Statement | `browser.mjs:1015:6:1015:null` | 零命中。返回带拥有记录的 EXITED。 |
| Browser Line | `browser.mjs:1015` | 原始比较显示 absent。报告中已有从 1015 开始的零命中语句。历史提取器此前只在命中大于 0 时登记该行。已纠正提取器并增加回归测试。该零命中对象现在进入历史防退化比较。 |

原 Run 以内容指纹和报告摘要验证 Vitest L1。现有诊断 Merge 校验 provider map 和 target identity，但不验证联合输入矩阵、独立 inventory 或实际平台义务。旧 Node 和 Chromium 实验的范围转换与 Vitest AST provider 使用各自的对象形状，生成脚本的 range 不能直接当作精确的源对象计数。

## CG-1 至 CG-3 合同与入口

`canonical-registry.mjs` 调用锁定版本 Vitest V8 provider 的 unloaded-file 枚举器，逐文件验证完整零命中 inventory。Canonical digest 绑定已解析的 repo-relative 路径、文件字节 SHA-256、metric、语句范围、函数声明及函数体范围、branch group 类型与范围、各 arm 的范围及 mapping contract。报告路径以生产端 seal 中的 checkout root 归一化，Windows 使用不区分大小写的唯一匹配。Canonical group 对 arm 顺序不敏感。无法区分的同形对象、孤立路径及内容漂移均拒绝。输出保留原 provider 对象形状和序号，供历史精确映射校验。

运行前先构建 workspace。每条 lane 使用新的 gitignored 目录。Sandbox lane 会在输出下构造带 README 的测试工作区，因此示例使用项目的 evidence 目录。

```sh
pnpm coverage:federated collect vitest .work/m8-d/cg/macos-vitest
pnpm coverage:federated collect m7-stop .work/m8-d/cg/macos-stop
pnpm coverage:federated collect m6-sandbox evidence/m8-d-cg/macos-sandbox
pnpm coverage:federated inspect .work/m8-d/cg/inputs.json .work/m8-d/cg/candidate.tgz
pnpm coverage:federated build .work/m8-d/cg/inputs.json .work/m8-d/cg/candidate.tgz .work/m8-d/cg/set
pnpm coverage:federated verify .work/m8-d/cg/inputs.json .work/m8-d/cg/candidate.tgz .work/m8-d/cg/set
```

输入索引为 `{"candidateSha256":"…","inputs":[{"directory":"macos-vitest","sha256":"…"}]}`。目录相对于索引位置。每份 layer manifest SHA-256 从采集端独立取得，与收到的证据原件核对。L1 seal 绑定既有 Run manifest 与完整 Vitest 输出。L2 记录命令、场景、父子 PID、运行时、原始报告指纹、实际包、断言和回收。每次使用独立采集目录和浏览器 registry。v1 只接纳启动器观察到的直接 Node PID 中可精确转换的仓库 JS。执行过的 TS、生成代码与未独立证明归属的后代 raw 数据保留为诊断。强制终止没有最终 coverage 文件时保留真实行为结果。L3 Chromium 实验的计数尚未获得正式资格。

相同 layer ID 和摘要幂等去重。对象计数取合法输入的最大值，原始计数各自保留。输出记录目标源码身份、candidate 成员指纹、canonical digest、policy 与跳过规则摘要、平台矩阵、输入摘要、历史 universe 和基线摘要、变更基线、各项 verdict、报告摘要与确定性 Evidence Set ID。压缩容器字节不同的输入须证明 tar 成员及内容摘要完全一致。输出使用同目录 staging 原子发布。Verifier 重算 inventory、合并、判定及报告摘要。基线接受和旧单 Run 命令继续读取原格式。

`federated-policy.mjs` 以固定平台与 lane 定义 T09、T14、Two-Lead queue、POSIX mode、packed Stop、原生 sandbox 和 Windows ACL 源码义务。Windows partial enforcement 只适用于已记录的 M8-D sandbox 约束。Windows DACL 机密性仍按原账本独立验收。原生义务读取场景结果和相关断言。全局历史比较复用原有 comparator、Accepted Baseline 和 11 项精确映射。历史平台义务的完整来源绑定仍需对照原始独立平台报告审计。

## CG-4 至 CG-6 状态

**PARTIAL / BLOCKED**。三平台 Pilot 原件复核 PASS。正式联合采集和最终验收仍有独立前置义务。

### CGE 验收账本

| ID | Requirement / 范围 | 实际源、Oracle 与证据 | Verdict / 余项与阻塞 |
| --- | --- | --- | --- |
| CGE-01 | 入口身份，全局 | §入口与授权，Git 及 SHA-256 | PASS |
| CGE-02 | CG-RDR 登记，全局 | ADR-0040，维护者批准记录 | PASS |
| CGE-03 | Wave 12 原件保全 | macOS sealed 副本、Linux / Windows 原始证据包、Windows 补包已复算 | PARTIAL，Linux 独立最终报告的字节身份待核 |
| CGE-04 | 对象级缺口审计 | 1,026 条 macOS 入口记录，Windows 115/43 逐项与 macOS 原件对账 | PARTIAL，待整改及完整三平台计数 |
| CGE-05 | 既有机制审计 | §CG-0，L1、诊断 Merge 和历史比较的入口 | PASS |
| CGE-06 | Canonical identity | Registry 精确形状、路径归一化与本地负向测试 | PASS，三平台 Pilot 形状与 registry digest 一致 |
| CGE-07 | Universe 完整性 | provider unloaded-file inventory 和全部 Scope 文件约束 | PASS，本地 inventory |
| CGE-08 | Global 计数语义 | 逆序、重复、arm 重排、保留零命中和历史行测试 | PASS，本地机制 |
| CGE-09 | 平台义务模型 | 固定平台与场景策略，能独立阻断 | PARTIAL，历史安全义务来源绑定仍开放 |
| CGE-10 | Layer Manifest | L1 wrapper 与 L2 原始文件、执行、回收摘要 | PASS，本地机制 |
| CGE-11 | Set Manifest | set schema、摘要和重算验证，独立验证测试 | PARTIAL，三平台正式实例尚未生成 |
| CGE-12 | 单 Run 兼容 | 旧 Coverage 检查与失败测试继续运行 | PASS，本地机制 |
| CGE-13 | 诊断 Merge 隔离 | 旧 manifest 与新 layer 分离，无基线资格 | PASS，本地机制 |
| CGE-14 | Node subprocess | packed Stop、Sandbox 与直接工程 JS 精确转换 | PARTIAL，后代及生成源码仍诊断 |
| CGE-15 | 必要 Chromium 计数 | 真实 Chromium 行为证据与旧 CDP 实验边界 | PARTIAL，packed 源对象 mapping 尚未证明 |
| CGE-16 | Crash 分层 | 原生命周期测试和独立 raw 文件准入，强杀不推导计数 | PASS，本地机制，跨平台留待 Pilot |
| CGE-17 | Collector 生命周期 | 独立目录和 registry，回收结果随输入存储 | PARTIAL，跨平台失败和并发复验尚未完成 |
| CGE-18 | 端到端 mapping | 同一 AST provider 和精确 canonical 结构 | PARTIAL，直接 JS 已实测，生成代码和跨平台待验证 |
| CGE-19 | 正式 input admission | SHA-256、revision、program、scope、provider、退出和 skip 规则 | PARTIAL，仅本机验证 |
| CGE-20 | 确定性合并 | 对象正命中和 max、顺序及重复测试 | PASS，本地机制 |
| CGE-21 | 重复导入 | 同 ID 同摘要幂等，冲突拒绝 | PASS，本地机制 |
| CGE-22 | 原子发布 | staging rename、缺矩阵拒绝发布、摘要变更拒绝 | PASS，本地机制 |
| CGE-23 | 正式 consumer | 联合入口重算历史与两个 changed-code 结果 | PARTIAL，旧 CLI 只验证单 Run，联合消费通过新入口 |
| CGE-24 | Accepted Baseline | 同一 SHA-256，已有例外配置字节保持 | PASS |
| CGE-25 | Historical platform | 原生要求分别核验，尚无完整历史平台 provenance | BLOCKED，历史平台义务需最终源身份上的真实运行 |
| CGE-26 | 11 项精确映射 | 原映射实现及零命中断言保留 | PASS，本机复验见下文 |
| CGE-27 | Mandatory negative matrix | Coverage 工具测试与原件变更对照 | PARTIAL，真实异平台输入与缺口待交叉复验 |
| CGE-28 | 本机机制 | 9 个 Coverage specs，238 个用例 | PASS |
| CGE-29 | macOS Pilot | 精选原生测试与真实 packed Stop，原始采集见下文 | PASS，本机范围 |
| CGE-30 | Linux Pilot | 原始封签、157/157、packed Stop 63/63、L2 raw 复算 | PASS，PILOT_ONLY |
| CGE-31 | Windows Pilot | 原始封签、152 passed / 5 approved skips、packed Stop 63/63、L2 raw 复算 | PASS，PILOT_ONLY |
| CGE-32 | 三平台联合 Pilot | registry、tar 字节、三平台局部义务与交换输入顺序复算 | PASS，PILOT_ONLY |
| CGE-33 | 缺口整改 | 7 项共同零命中，三平台 Pilot 均未补齐 | PARTIAL，下一步整改并冻结候选 |
| CGE-34 | F28 / F29 非回归 | macOS T09/T14、Host、queue 及真实 Stop | PARTIAL，保留 Wave 12 接受结果，当前源码跨平台复验未完成 |
| CGE-35 | 统一候选 | 本机 source/pack 摘要和复包 | PARTIAL，候选尚未完成三平台冻结 |
| CGE-36 | Final matrix | 关于 L1/L2 和 Runtime 的固定矩阵 | NOT RUN，需整改并解决 Linux Sandbox 环境义务 |
| CGE-37 | Final Evidence Set | 唯一正式 manifest / digest | NOT RUN，矩阵未齐 |
| CGE-38 | Exact ×4，两基线 | 现有本机测量和联合工具输出 | BLOCKED，存在未覆盖对象 |
| CGE-39 | 平台义务 | 矩阵和原生 oracle | BLOCKED，需 Linux 与 Windows 联合证据 |
| CGE-40 | 历史防退化 | 原始 6/1 与当前重算，保留全部映射 | BLOCKED，历史未全绿 |
| CGE-41 | 工程验证 | macOS verify:all、compat、scope、docs、diff | PARTIAL，本地工程链 PASS，最终联合门限及两平台待复核 |
| CGE-42 | M8D-F30 | 全部技术完成条件 | BLOCKED，F30 保持 OPEN |
| CGE-43 | M8-D 状态同步 | Finding、验收账本、计划与路线图 | PASS，保留 M8DE-41/44/45/46 原判定 |
| CGE-44 | 文档／证据／资源 | ADR、证据索引、原件和失败运行回收记录 | PARTIAL，远端原件和最终验收待补 |

### 本机证据及最后一次联合评估

本地源码 revision 仍为入口 HEAD。目标 program SHA-256 为 `4f773619ac97a490f94e5826e5f6ee1219a4ed9a0ed05252f44b1e22c7bf6084`。Coverage source SHA-256 为 `504d75bdd94d2e6f1059e6b4f262c11192705d19a339e8a7ca8a7d0191fb08c8`。其他源码、harness、scope、配置与 lockfile 指纹见 `.work/m8-d/cg/reviewed-target.json`。项目版本 `v0.0.0`，DSH 保持 `0.2.2-rc.5`。本地复包两次及最终 verify:all 后再打包均字节一致，packed SHA-256 为 `028958e75f12c3a15ac7b8f837ebd201449251876f70653191be286bf8b6b6a6`，559,611 B、124 个 tar 成员。两条实际安装的 E2E lane 均与该包一致。

macOS arm64 Pilot 精选 Vitest 157/157，真实 packed Stop 63/63。T09、T14、Two-Lead 队列和 POSIX mode 原生断言通过。完整单 Run `e308b2c1-c379-4a1c-a73a-39380c1602b4` 的四个资格门通过，123 个文件、1,235 passed / 1 approved skip。当前 macOS packed Sandbox 46/46，确认 `enforcement:"full"`，两次越界写入被拒绝，只有一次显式批准的写入落盘。两条真实 E2E 回收通过，分别保留 12 和 13 个 V8 raw 文件。每条 lane 接纳其直接 PID 的精确 JS 计数。独立 Chrome 158 的 CDP fixture 对照通过 15/15，覆盖了 TypeScript source map 正负路径并完成清理。该结果保存在 `chromium-fixture.json`，尚不能证明 packed Client 与 canonical AST 对象的正式映射。首次受外层沙箱阻塞的浏览器诊断原件及原生回收记录位于 `node-dev-1/`，定向回收结果 VERIFIED_CLEAN，0 residual PID。Sandbox 测试生成的工作区副本已归位至 `evidence/m8-d-cg/workspaces/`，原始 V8、场景输出及封签保留在采集目录。

| macOS 输入 | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| L1 Vitest | 14088/20913 | 11174/17008 | 2429/3365 | 12424/17630 |
| L2 packed Stop 工程源码 | 1046/2552 | 676/2266 | 161/363 | 971/2138 |
| L2 packed Sandbox 工程源码 | 993/2552 | 658/2266 | 157/363 | 922/2138 |
| 当前 macOS 合并，全 scope | 14273/20913 | 11268/17008 | 2462/3365 | 12592/17630 |
| 当前 macOS 合并，Incremental | 665/1298 | 289/705 | 100/184 | 533/1033 |
| 当前 macOS 合并，Cumulative | 3114/3747 | 2463/2879 | 548/632 | 2483/2983 |

当前零命中 inventory 验证 170 个文件，registry digest 为 `2935e10fe630635969e39651a5a087d7522cd4289ff83782e1d22e9429741585`。`reviewed-index.verdict.json` SHA-256 为 `c2922830d2d837580aa05a72b30ede2964339a2bd96e1a2441a1626c1a84a3fe`。输入逆序并重复导入同一 Stop layer 后，`inspect` 结果字节一致。全平台矩阵和联合平台义务均为 INCOMPLETE。实际 `build` 退出 2，目标目录未发布。Final Evidence Set ID 及 digest 尚未产生。

`object-reconciliation.json` 将入口 1,026 条记录与同源、同 provider 形状的本机计数逐项复核。80 项取得真实 L2 正命中，7 项历史退化仍零命中，939 项缺乏最终归因证据。历史结果为 REGRESSION-FAIL，实际 7 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项现有精确映射验证通过，无新增例外。原 macOS 6/1 中，第 1015 行经提取器修正转为第 7 项真实零命中义务。原 Windows 115/43 的逐项复核结果见 §远端原件复核。

### 本地测试、工程门禁和外部前置条件

9 个 Coverage 工程 specs 共 238 项通过。`negative-reviewed.json` 对真实输入副本执行 10 个拒绝对照，全部符合预期。另核验分支组、arm 顺序、未经授权 skip、历史零命中、缺 inventory、输入顺序和部分发布。现有单 Run collect 通过，check 与 diff 分别准确报出 REGRESSION-FAIL 与 UNCOVERED。旧诊断 Merge 通过 `--target-identity` 发布，标记 NOT_ELIGIBLE，旧 check 拒绝该诊断产物。旧 `--target` 在当前检验中将绝对报告目录传入接受相对路径的 verifier，报 report-missing。该路径问题保留为既有诊断入口限制。

本机 `verify:all`、`compat:check`、`coverage:scope --audit`、`docs:check`、`git diff --check` 均已通过。远端已有 CI 用 Node 24.9.0 跑 SQLite 时缺少 `DatabaseSync.prototype.serialize`，使用本机两个 Node 版本对照复现。Pilot 使用实际通过本机门禁的 Node 24.22.3；Node 支持合同由维护者单独裁定。

Pilot 移交包的 SHA-256 为 `df198d0a2013b7d7c12a1fd147c7e33d0c9c6a68da659d0e2fdf7696988eb35b`。Linux 和 Windows 均以该包完成 Pilot，身份与原始结果见下节。

M8DE-41 / 46 = PARTIAL，M8DE-44 / 45 = BLOCKED。M8D-F28 / F29 保留 Wave 12 的 RESOLVED 状态，当前候选的 macOS 非回归通过。M8D-F30 = OPEN / BLOCKING。M8-D 整体暂未达到提交准备状态。M8-E = NOT STARTED，G8 = NOT RUN，M9 = NOT AUTHORIZED，本轮未提交或发布。

### 远端原件复核

五份来件的 SHA-256 与报告一致。`.work/m8-d/cg/received/archives.json` 记录文件、字节数与摘要，解包原件保留在 `evidence/m8-d-cg/received/`。本地从三套 partial Vitest 和三个直接 Node PID raw 重建覆盖率对象，验证摘要、测试次数、Windows 五项已登记跳过、实际 packed Stop 与局部义务。canonical registry 均为 `2935e10fe630635969e39651a5a087d7522cd4289ff83782e1d22e9429741585`，逆序合并结果一致。结果见 `.work/m8-d/cg/received/pilot-review.json`。

| Pilot 平台 | Vitest | Packed Stop | V8 原文件 | 实际 gzip SHA-256 |
| --- | --- | --- | ---: | --- |
| macOS arm64 | 157 passed | 63/63 | 12 | `028958e75f12c3a15ac7b8f837ebd201449251876f70653191be286bf8b6b6a6` |
| Linux x64 | 157 passed | 63/63 | 6 | `5121a35dbfa0ffe549da359276f758998655eece02fd7620746d2a2eade58c31` |
| Windows x64 | 152 passed / 5 approved skips | 63/63 | 14 | `4cf2d879d4956cd636775243465776341381508cbb93f5a4dfaa6bb4a3c36617` |

三个包的解压 tar SHA-256 均为 `4c620130eff53cde8f5e4364684da79858b1dab7db0555e53bbe58246850123d`，124 个成员的内容摘要均为 `5808fa6edf14b7f644d7b7796a516feb64b287e253d9703c2641ce58c95ee565`。压缩字节不同，但所有解压 tar 字节一致。Pilot 的 T09、T14、Two-Lead、POSIX mode、packed Stop 和 Windows ACL 源码义务经联合重算为 PASS。Sandbox 留待正式阶段。

Windows Wave 12 原包和补包的 sealed manifest 和报告摘要逐字节一致，run 为 `71f59f94-7f9b-4ef1-9590-17c8567a88b0`。对象 JSON 为远端以原封签目录与相同源码事后生成，首次运行的文本日志和退出码都已保留。差异比较基线为 `21d0272fd6a2beeba0c150e9f38083a86e1f9590`，结果 UNCOVERED。115 项退化中有 109 项在同源码、同 provider 形状的 macOS Wave 12 对照中有正命中，与 43 项未验证中的 42 项一样。其余 7 项均为零（browser 5、SQLite migrations 2），也是当前三平台 Pilot 仍未补齐的同一组对象。完整对账见 `wave12-review.json` 和 `common-gap-pilot-review.json`。Linux Wave 12 有原生行为与 packed E2E 证据，coverage 为 NOT RUN。Windows 附件正文的 SHA-256 与 17,761 B 原最终报告完全一致。Linux 最终报告正文已提供，其独立文件的字节身份尚未复核。

Linux Wave 12 Sandbox 46/46 的原始 capture 报告 `enforcement:"partial"`（Landlock ABI 4，缺 bwrap）。正式收集器现有政策要求 Linux 提供 `full`，因此须先取得可证明 full 的 Linux runner 和实际运行证据。Windows Wave 12 记录的 partial 与 Windows 既有证据边界一致。三平台 Pilot 复核通过后，继续整改共同零命中与实际变更缺口，并在收集前冻结候选。M8D-F30 仍开放，正式矩阵未启动。

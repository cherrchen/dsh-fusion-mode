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
pnpm coverage:federated collect m2-cross-process evidence/m8-d-cg/macos-m2-cross-process
pnpm coverage:federated inspect .work/m8-d/cg/inputs.json .work/m8-d/cg/candidate.tgz
pnpm coverage:federated build .work/m8-d/cg/inputs.json .work/m8-d/cg/candidate.tgz .work/m8-d/cg/set
pnpm coverage:federated verify .work/m8-d/cg/inputs.json .work/m8-d/cg/candidate.tgz .work/m8-d/cg/set
```

输入索引为 `{"candidateSha256":"…","inputs":[{"directory":"macos-vitest","sha256":"…"}]}`。目录相对于索引位置。每份 layer manifest SHA-256 从采集端独立取得，与收到的证据原件核对。L1 seal 绑定既有 Run manifest 与完整 Vitest 输出。L2 记录命令、场景、父子 PID、运行时、原始报告指纹、实际包、断言和回收。每次使用独立采集目录和浏览器 registry。v1 只接纳启动器观察到的直接 Node PID 中可精确转换的仓库 JS。执行过的 TS、生成代码与未独立证明归属的后代 raw 数据保留为诊断。强制终止没有最终 coverage 文件时保留真实行为结果。L3 Chromium 实验的计数尚未获得正式资格。

相同 layer ID 和摘要幂等去重。对象计数取合法输入的最大值，原始计数各自保留。输出记录目标源码身份、candidate 成员指纹、canonical digest、policy 与跳过规则摘要、平台矩阵、输入摘要、历史 universe 和基线摘要、变更基线、各项 verdict、报告摘要与确定性 Evidence Set ID。压缩容器字节不同的输入须证明 tar 成员及内容摘要完全一致。输出使用同目录 staging 原子发布。Verifier 重算 inventory、合并、判定及报告摘要。基线接受和旧单 Run 命令继续读取原格式。

`federated-policy.mjs` 以固定平台与 lane 定义 T09、T14、Two-Lead queue、POSIX mode、packed Stop、原生 sandbox 和 Windows ACL 源码义务。Windows partial enforcement 只适用于已记录的 M8-D sandbox 约束。Windows DACL 机密性仍按原账本独立验收。原生义务读取场景结果和相关断言。全局历史比较复用原有 comparator、Accepted Baseline 和 11 项精确映射。历史平台义务的完整来源绑定仍需对照原始独立平台报告审计。

## CG-4 至 CG-6 状态

**Stage B 技术 PASS**。三平台复测原件通过正式联合重算。M8-D 整体见验收账本。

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
| CGE-33 | 缺口整改 | 7 项共同零命中，三平台 Pilot 均未补齐 | PARTIAL，共同 7 项已闭合，变更覆盖率仍需整改 |
| CGE-34 | F28 / F29 非回归 | macOS T09/T14、Host、queue 及真实 Stop | PARTIAL，保留 Wave 12 接受结果，当前源码跨平台复验未完成 |
| CGE-35 | 统一候选 | 本机 source/pack 摘要和复包 | PARTIAL，候选尚未完成三平台冻结 |
| CGE-36 | Final matrix | 三平台各三条矩阵 lane 与 m2 源码覆盖输入 | PASS |
| CGE-37 | Final Evidence Set | §B 正式复测联合判定，12 条输入，build / verify 通过 | PASS |
| CGE-38 | Exact ×4，两基线 | Incremental / Cumulative 各四指标精确 100% | PASS |
| CGE-39 | 平台义务 | 三平台原生 oracle 与 Windows 普通用户 ACL 补证 | PASS |
| CGE-40 | 历史防退化 | 正式联合复算 0 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项映射通过 | PASS |
| CGE-41 | 工程验证 | macOS/Linux/Windows verify:all、compat、scope、docs、diff、final-main CI | PASS，最终联合门限、两平台门禁和 pushed commit CI 均已通过 |
| CGE-42 | M8D-F30 | 正式联合覆盖门禁通过 | RESOLVED |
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

M8DE-41 / 46 = PARTIAL，M8DE-44 / 45 = BLOCKED。M8D-F28 / F29 保留 Wave 12 的 RESOLVED 状态，当前候选的 macOS 非回归通过。M8D-F30 = OPEN / BLOCKING。M8-D 整体暂未达到提交准备状态。M8-E = NOT STARTED，G8 = NOT RUN，M9 = NOT AUTHORIZED，本轮未提交或发布。**这一段是 CG 建立时的历史状态；最终状态以末节“最终三平台联合判定”为准。**

### 远端原件复核

五份来件的 SHA-256 与报告一致。`.work/m8-d/cg/received/archives.json` 记录文件、字节数与摘要，解包原件保留在 `evidence/m8-d-cg/received/`。本地从三套 partial Vitest 和三个直接 Node PID raw 重建覆盖率对象，验证摘要、测试次数、Windows 五项已登记跳过、实际 packed Stop 与局部义务。canonical registry 均为 `2935e10fe630635969e39651a5a087d7522cd4289ff83782e1d22e9429741585`，逆序合并结果一致。结果见 `.work/m8-d/cg/received/pilot-review.json`。

| Pilot 平台 | Vitest | Packed Stop | V8 原文件 | 实际 gzip SHA-256 |
| --- | --- | --- | ---: | --- |
| macOS arm64 | 157 passed | 63/63 | 12 | `028958e75f12c3a15ac7b8f837ebd201449251876f70653191be286bf8b6b6a6` |
| Linux x64 | 157 passed | 63/63 | 6 | `5121a35dbfa0ffe549da359276f758998655eece02fd7620746d2a2eade58c31` |
| Windows x64 | 152 passed / 5 approved skips | 63/63 | 14 | `4cf2d879d4956cd636775243465776341381508cbb93f5a4dfaa6bb4a3c36617` |

三个包的解压 tar SHA-256 均为 `4c620130eff53cde8f5e4364684da79858b1dab7db0555e53bbe58246850123d`，124 个成员的内容摘要均为 `5808fa6edf14b7f644d7b7796a516feb64b287e253d9703c2641ce58c95ee565`。压缩字节不同，但所有解压 tar 字节一致。Pilot 的 T09、T14、Two-Lead、POSIX mode、packed Stop 和 Windows ACL 源码义务经联合重算为 PASS。Sandbox 留待正式阶段。

Windows Wave 12 原包和补包的 sealed manifest 和报告摘要逐字节一致，run 为 `71f59f94-7f9b-4ef1-9590-17c8567a88b0`。对象 JSON 为远端以原封签目录与相同源码事后生成，首次运行的文本日志和退出码都已保留。差异比较基线为 `21d0272fd6a2beeba0c150e9f38083a86e1f9590`，结果 UNCOVERED。115 项退化中有 109 项在同源码、同 provider 形状的 macOS Wave 12 对照中有正命中，与 43 项未验证中的 42 项一样。其余 7 项均为零（browser 5、SQLite migrations 2），也是当前三平台 Pilot 仍未补齐的同一组对象。完整对账见 `wave12-review.json` 和 `common-gap-pilot-review.json`。Linux Wave 12 首轮有原生行为与 packed E2E 证据，coverage 为 NOT RUN；同一源码的事后补测已复核，见 §Linux Wave 12 覆盖率补测。Windows 附件正文的 SHA-256 与 17,761 B 原最终报告完全一致。Linux 最终报告正文已提供，其独立文件的字节身份尚未复核。

Linux Wave 12 Sandbox 46/46 的原始 capture 报告 `enforcement:"partial"`（Landlock ABI 4，缺 bwrap）。正式收集器现有政策要求 Linux 提供 `full`，因此须先取得可证明 full 的 Linux runner 和实际运行证据。Windows Wave 12 记录的 partial 与 Windows 既有证据边界一致。三平台 Pilot 复核通过后，继续整改共同零命中与实际变更缺口，并在收集前冻结候选。M8D-F30 仍开放，正式矩阵未启动。

### Linux 原生 Sandbox A 阶段

收到的 `m8d-cg-linux-a-evidence.tar.gz` 为 5,178,779 B，SHA-256 `af3dff405d263e5962481417b333191d4d43bcc1294d0855d00fee79194aa4b9`。两个原目录均保留。Ubuntu KVM x64、Node 24.22.3、源码 `d98fdbf304b1ea7738f12d4dd3fa2d199e55ddea`。第二次 `sandbox-bwrap/runtime/capture.jsonl` SHA-256 为 `1e92768f6fabe18aa19ede76cc04077c135153c339996fb56a2c1a667acfe5f6`。

两次实际记录均显示 `workspace-write`、`enforcement:"full"`，两次越界写入均由 OS 拒绝并返回 `Read-only file system`。marker 时序验证合法工作区写入、恰好一次批准写入和随后再次拒绝，浏览器回收通过。第一次启动与 bwrap 安装重叠，首次原件显示 full，因此不形成 bwrap 缺失对照。旧验收断言没有识别 EROFS，真实 collector 两次均为 45/46、E2E 退出 1，未产生 layer seal。

Linux 检查增加针对同一原生工具结果中 `negativeBefore` 与 `negativeAfter` 的 EROFS 证明。两次都必须独立匹配各自 marker 的 stderr、非零退出、未超时或中止、`denied:true` 及 `full`。Windows 与既有 POSIX 拒绝路径继续适用，批准和磁盘状态的断言保持。两份归档的 capture 均通过修正后的定向离线重放和负对照。修正后 A 的真实 Linux 重跑及复核结果见下节。

### Linux Sandbox A 重跑

A = **PASS**。已复算来件 `m8d-cg-linux-erofs-evidence.tar.gz`，3,266,875 B，SHA-256 `cecc117beaeb637e2f421525211a879361f1af86df2559a47b54d9de0db99761`。源 revision `d98fdbf304b1ea7738f12d4dd3fa2d199e55ddea` 加 EROFS 补丁，program SHA-256 `674712e84f5379396e3179fafeed55a263676df1e531cb71520a5284479861f9`。重新由原始 V8 转换并通过现有 layer 准入，layer `1a33c254-9cae-49cd-a093-0371b1537557`，封签 SHA-256 `76ced415ebab21edea010384060a3b2748299dfd7d74fb893e408150a5df4cce`。46/46，浏览器 VERIFIED_CLEAN，两个目标路径各有真实 EROFS，核实一次批准对应的 marker 时序。实际 tar SHA-256 与 Wave 12/Pilot Linux 压缩包一致，独立复算 tar 与成员身份。证据见 `.work/m8-d/cg/received/linux-erofs-review.json`。只允许在最终 program、revision 与构件身份完全一致时复用该封签。B 尚未启动，等待整改缺口并冻结候选。

### Linux Wave 12 覆盖率补测

来件 `wave12-coverage-1305a76f.tar.gz` 为 4,605,220 B，SHA-256 `d78bf9a48230fbefeab1ac38fd64239a3e27dcb28385a95e24f58df3f82b88df`。run `1305a76f-71e0-4b06-abc5-7159205fd8b4` 绑定干净的 `447c1975df806c01dd26520c3cae798875131a60`，封签四门、原始报告摘要、真实测试计数（1,226 passed / 1 skipped）均已复核。附带人读 check 日志完整列出 42 项退化和 11 项未验证，已按文件、metric 和 provider key 逐条对账。46/53 项在同源码的另一平台有精确正命中。合并三平台历史告警共 161 个唯一对象，其中 154 个可由精确正命中解释，剩余 7 个为共同零命中。Sandbox A 在 browser 的这组对象上未增加命中，并且未采 SQLite migrations。复核见 `.work/m8-d/cg/received/linux-wave12-supplement-review.json`。保留首轮 NOT RUN 与事后补测各自的身份和结论。

### 三平台共同零命中整改

新测试在真实子进程被父进程回收后调用 `ProcessOwnership.verify()`，确认返回已退出状态且不查询可重用 PID。SQLite 测试以真实 V12+1 数据库调用 `runMigrations()` 并验证 schema 与已有记录维持原状态。两项测试覆盖同源码、同 provider 形状的全部七个历史对象。浏览器三个分支计数分别为 2、1、2，语句和行各为 1，SQLite 语句和分支各为 1。细节见 `.work/m8-d/cg/remaining/macos-seven-object-counts.json`。

macOS 全量 sealed run `e32b92ee-3895-42cc-9f09-4af4aba7dfce` 四项资格检查通过，1,239 passed、1 approved skip。历史比较为 PASS，0 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项既有映射通过。此处结果用于验证七个对象的整改，联合历史门禁继续等待最终 Evidence Set。

另补充真实 Node 失败采集的并发隔离、原始 V8 重映射与损坏报告拒绝、Session 日志丢失尾部后的耐受性、Sidekick 菜单焦点及过期 artifact 预览安全。`verify:all` 在后续本地源码上通过，126 个测试文件，1,247 passed、1 approved skip。后续变更覆盖率与平台准入仍独立判定。

同一阶段的 macOS 全量 Vitest `567b605d-1bc1-4772-a0c0-71af1ddfd400`、packed Stop 63/63 和 packed Sandbox 46/46 通过封签及联合准入校验。原先的 7 个对象继续具备正命中，Historical PASS。Incremental 为 748/1298 statements、336/705 branches、115/184 functions、599/1033 lines。Cumulative 为 3197/3747、2510/2879、563/632、2549/2983。两个基线都判定 UNCOVERED，共有同一组 1,422 项未满足的覆盖义务。可复算的封签和对象清单分别见 `.work/m8-d/cg/remaining/current-local-verdict.json` 和 `current-gap-ledger.json`。

1,422 项中，428 项在既有 Windows 原件中有相同文件字节、同 provider 形状的正命中，24 项在 Linux 原件中有同等证据，970 项在已比对的原件中没有对应正命中。既有命中只用于定位，旧 layer 未计入当前判定。Linux Sandbox A 的原件继续保留，最终矩阵须在冻结的 program 上重新采集 Sandbox。候选未冻结，B 未启动。

随后新增证据准入的负对照和真实 SQLite 备份恢复校验。一次全量执行因既有 M5 两批计划用例超过 30 秒而失败，原件保留在 `evidence/m8-d-cg/remediation-final/vitest/`。M5 单独复跑 2/2。以三 worker 重跑完整套件，run `da103448-172d-4ad9-a6a5-4ed03207961d`，126 个测试文件，1,250 passed、1 approved skip，四项封签资格均通过。

两条 packed lane 的首次并发进程均退出 137，原始执行目录与原 lease 副本保留，两套浏览器均按各自 lease 验证回收。分开重跑后，Stop 63/63（layer `7e94b8e9-c066-4f11-9c17-f1ed170b0fe8`）、Sandbox 46/46（layer `5be73df5-a5f4-4d44-aad5-894d3c41d5e9`）。与完整 Vitest 联合复算时，历史防退化继续 PASS，原先 7 项均为正命中，1,298 项变更覆盖义务仍未满足，其中 452 项有旧平台对照，846 项在已核对的原件中无正命中。最新逐对象结果见 `.work/m8-d/cg/remaining/retry/` 下的 `current-local-verdict.json` 和 `current-gap-ledger.json`。候选仍待整改和冻结。

### 外部补测与维护者复核

外部补测最终交付的 program `d774019f8748b8d5885575d706a931a22de3fae05b84be87db324bc4e78319dc` 与当前收到的两份补丁一致。该轮报告 86 项变更覆盖义务未闭合及完整 macOS lane；原封签保留于外部 checkout。Windows 定向预验收用该 program 复测 18 项既有原生 Windows 对象，并单独取得主 ACL 路径、PowerShell fallback、fail-closed 和精确 token SID 的 DACL 读回。该诊断源码与后续维护者修订各保有独立身份。

`m2-cross-process` 是 source-only L2 输入。保留现有 M2 driver 的真实恢复、Stop 与单写者试验，采集器验证 19 条断言、9 个不同进程的完成记录和平台匹配的两次终止。仅转换 launcher 直接观察的 driver PID，并要求出现 canonical `scripts/m2/cross-process.mjs`。原始后代报告留存，拒绝以其计数满足源码义务。M2 不产生 `candidate.tgz`，归入联合证据时仍绑定相同目标 revision/program。原三平台 Vitest、Stop、Sandbox 固定矩阵继续适用，M2 coverage 可随同索引追加。

Windows 进程列表探针对缺失 rows 的响应返回明确失败。两处表枚举和一处 PowerShell 监听器枚举沿用探针传回的失败原因。POSIX 身份读取器只承担其真实调用范围。SQLite 静态恢复记录实际移出的路径及原路径，发布失败时按原路径放回，因此包含 `.pre-restore-` 的有效文件名也能恢复。两个 SQLite 已发布备份／恢复镜像的 schema 校验均保留，并以真实临时镜像的版本失配测试验证。上述源坐标变化需用新封签和历史映射重新核对。

维护者程序 `3601bdf303bf6298dc4c47202f8b561bd8edc667e58d92334d85c5cbd2109770` 的 Vitest `07267ab0-9f66-4a02-bf81-f24606989ca9` 为 137 个文件、1,382 passed、1 approved skip。packed Stop 63/63、Sandbox 46/46。m2 独立准入通过（layer `6107f77b-764f-4743-ace7-35cc28dedb06`，19/19，12 份 raw 中取直接 driver PID）。三条矩阵 lane 与 m2 联合复算的历史防退化为 PASS，0 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项精确映射。对象账本中浏览器和 SQLite 的上述 20 项已分别通过代码整改或负对照处理，两个文件均无剩余变更覆盖义务。SQLite 与服务源码调整后的 macOS packed SHA-256 为 `6f624b15a28f90bcd1152b1c8e4782837a2751c571022bebf847ddae5eca3c02`，559,610 B，124 成员；packed 类型与 composition smoke 通过。

联合复算在两个基线各余同一组 47 项，17 statements / 18 branches / 2 functions / 10 lines。23 项属于 Windows 源码路径（artifact-store 17、merge 1、m2 原生终止 5）。另余正式证据工具 12、子进程 collector 6、打包工具 5、m2 默认输出路径 1。其中正式工具仍有真实 Pilot 路径和联合发布成功入口，旧生产端试验的执行日志留作对照。逐对象清单与复算结果见 `evidence/m8-d-cg/maintainer-remediation/verified-gap-ledger.json` 和 `verified-local-summary.json`。最终 candidate 未冻结，三平台 B 待补齐可执行取证路径和回传 Windows 预验收，CI 继续后置。

### Windows 定向预验收签收

维护者签收 program `d774019f8748b8d5885575d706a931a22de3fae05b84be87db324bc4e78319dc` 的 18 项 Windows 覆盖诊断。原 ZIP 1,772,501 B，SHA-256 `a4009ed23a621c6d818168f1127b4b3197a94bb8752ec4cb9a9d5587191fcf93`。34 个条目及清单内 29 项摘要已核对。原始 Vitest 为 66 passed、1 approved skip，独立重跑校验为 18/18 正命中、6/6 provider map 一致。

icacls 主路径、PowerShell fallback 与 fail-closed 记录为管理员上下文下的技术 PASS。四份独立 DACL 读回验证当前 token SID 的单条 Allow FullControl ACE 与关闭继承。正式 Windows B 须使用非管理员账号重跑三组 ACL 探针，回传 `whoami /all` 及原始读回，并独立采集 m2 原生终止。上述预验收证据继续绑定 `d774019f…`。

### B 阶段候选身份

正式证据工具的 Pilot 显示、联合发布／复核成功派发、source-only m2 准入、打包入口和 m2 默认输出目录已补回归测试。CLI 输出测试使用隔离的工程测试输入，正式判定使用独立采集的封签。Node 缺 raw 的负对照直接让 Node 停止 V8 采集，跨平台适用。首次全量在该 fixture 的脚本语句边界失败，保留原始尝试；修正后定向复验 22/22，完整 Vitest `15f2c6f2-2149-4d3a-8551-6b9f9fb4f749` 四门 PASS，137 个文件、1,386 passed、1 approved skip。

macOS packed Stop 63/63、Sandbox 46/46、m2 19/19 同源码封签通过。联合复算历史门禁 PASS，0 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项既有映射。原 24 项本机缺口全部闭合。两条基线仍有同一组 23 项待原生 Windows 采集，artifact-store 17、merge 1、m2 终止 5。最终的两条精确 100%×4 判定留待 B 的三平台联合重算。证据及逐对象账本见 `evidence/m8-d-cg/freeze-check-retry/`。

B 候选冻结为未提交的 HEAD `d98fdbf304b1ea7738f12d4dd3fa2d199e55ddea` 加交接包 `source.patch`，program `5e0adbc946bef61a1eef576752767669520bf6f713292781919be2db36109cd7`。macOS packed 参考 SHA-256 `6f624b15a28f90bcd1152b1c8e4782837a2751c571022bebf847ddae5eca3c02`，559,610 B，124 成员。Linux / Windows 重建并校验 program，以实际解压 tar 与成员摘要核对构件；Windows 单独回传非管理员 ACL。B 归档待回传，CI 留待正式验收通过。

### B 首轮原件与复测修补

首轮 Linux（1,385 passed / 1 failed / 1 skipped）和 Windows（1,373 passed / 8 failed / 6 skipped）的完整 Vitest 均未生成可准入 layer。两平台的 Stop 63/63、Sandbox 46/46 和 m2 19/19 共六份封签已独立复算，实际安装的解压 tar 与成员身份一致。Windows 标准用户的三组 ACL 及四份 DACL 原始读回通过，m2 原生终止 5 项各命中 2 次。完整套件中报告的 18 项 Windows 正命中保留为诊断证据。原件继续绑定 `5e0adbc9…`。

复测修补只改测试。Chrome 默认路径断言使用模块加载时的真实宿主平台，POSIX 终止和非 Windows ACL 单元测试明确选择 Linux 分支。两个目录别名测试在 Windows 使用真实 NTFS junction；两个 SQLite 文件符号链接测试继续尝试创建真实 fixture，仅当 Windows 拒绝创建时，对指定路径注入 `lstat` 的符号链接属性，仍断言 SQLite 明确拒绝且未建立写锁。硬链接测试继续创建真实文件别名。数据库检查失败用指定路径的 `EACCES` 对照验证，避免超长路径在不同平台进入不同失败点。跳过规则、生产代码、覆盖范围和门禁保持原样。

复测候选 program `356a27873e4be1e24118d2d6b0756568f4577c4fa0e46760d7b3391f13660043`。本机定向 141/141，通过完整 Vitest 封签 `d217252d-1fcb-4c87-964c-08c155d4ced9`（1,386 passed、1 approved skip）、Stop 63/63、Sandbox 46/46、m2 19/19。历史门禁 PASS，0 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项既有映射。两条基线本机仍余同一组 Windows 原生 23 项。两份 macOS 构件重复验证得到与首轮相同的 packed SHA-256 `6f624b15a28f90bcd1152b1c8e4782837a2751c571022bebf847ddae5eca3c02`。复算原件见 `evidence/m8-d-cg/b-portability-check/`。修补后封签与首轮证据独立；Linux 和 Windows 使用复测包从同一 HEAD 重建、重采并回传。CI 继续后置。

### B 正式复测联合判定

同一冻结 program 的 12 个 layer 均准入。Linux 完整 Vitest 为 1,386 passed、1 approved skip；Windows 为 1,381 passed、6 approved skips；两平台均零失败。两平台 packed Stop 63/63、Sandbox 46/46、m2 19/19，冻结构件的解压 tar、124 成员及关键内容摘要相符。Linux Sandbox 达到 `full`，Windows 按既有合同接受 `partial`。Windows 复算 18/18、provider map 6/6，m2 原生终止五项各计数 2。普通用户 token 用 `whoami /all` 核验；icacls 主路径、PowerShell fallback、fail-closed 及四份独立 DACL 读回通过。

三平台联合 `inspect`、`build`、`verify` 皆退出 0。正式 Evidence Set ID `24e1d6c973bde08cf5eb4e301d7a5182cd0b967a5b97d27c1b5e9ab5d8e72b01`，manifest SHA-256 `cb88d924224baa81445902f077713df5484bb5c0dba1451117ba67fc6e97eca8`。九项门禁 PASS。Incremental 分母 1,331 / 735 / 196 / 1,058，Cumulative 为 3,780 / 2,909 / 644 / 3,008，statements / branches / functions / lines 均精确 100%。历史防退化 PASS，0 regressions / 0 unverified / 0 anomalies / 0 unresolved，11 项既有精确映射通过。

原始复测包的 SHA-256 分别为 Linux `40a87d14107c52ad85cb27f98eea9b7ac95a521ff26e3d92c4d378d8361bb529`、Windows `27048c108ca4edb9d65366f85e1732a68c72726a319895c9230b7f5b7e586fa3`。Windows 612 项随包摘要及 Linux 报告的各封签摘要已核对。归档副本、输入索引和 `set/` 输出保留在 `evidence/m8-d-cg/b-retest-joined/`。本文记录 B 技术验收 PASS，维护者签收、Accepted Baseline、提交和 CI 状态各自独立。

### CI 执行环境

首轮 GitHub CI 在 Node 24.9.0 中运行 SQLite 迁移时缺少 `DatabaseSync.serialize()`。CI 与运行同一迁移测试的候选升级 workflow 固定为 Stage B 已验证的 Node 24.22.3，保留既有 job 和门禁。维护者随后批准将工作区与发布包的 Node 最低版本提升至 24.22.3。该变更更新了发布包元数据和随包文档，产生新 program 与构件身份，Stage B 原件仍绑定原候选。

Node 调整后的首次远端验证确认 SQLite 失败已消失，并发现默认浅克隆无法读取联合覆盖测试所需的 Incremental、Cumulative 历史基线。CI 验证和候选升级 job 现在拉取完整 Git 历史；正式三平台原件继续使用原冻结身份。

复跑在 `m8-d/ci-validation` 提交 `1c5ce86728fa7ede603f5480406e5146528bd687` 完成，program 与 Stage B 一致。Ubuntu latest、Ubuntu 22.04、macOS latest 验证 job 以及 releases、总 gate 全部成功。Windows 由 Stage B 原生证据覆盖，当前 CI 矩阵未启用可选的 Windows job。该验证提交未合并到 `main`。[GitHub Actions 复跑](https://github.com/cherrchen/dsh-fusion-preset/actions/runs/48942246127)

### 最终候选 macOS 采集（联合前状态，2026-12-12）

后续生产收口义务改变了覆盖率目标和 program，因此 Stage B 的 PASS 只能作为历史证据。最终候选重新冻结为 base revision `d98fdbf304b1ea7738f12d4dd3fa2d199e55ddea` 加未提交补丁/新文件，program `9b9c0640179abf2a1bdb463fd0d72a7e3a376988d0d287dfa94ebef1bb274f27`。macOS 双打包 compressed SHA-256 均为 `71064a4c07ee4cb8b4044a6def7b39d4d1213a7136ef30eace92efac4bd32763`，uncompressed tar SHA-256 `b40ae79fa0834ffe7c0640887e7de8136d9c5bbd4634c9d674f921a5f8cb408d`，126 members；关键成员摘要、双打包一致性和 handoff 重建均记录在 `evidence/m8-d/final-candidate-20261212T125033Z/`。先前 `de240743…` 候选在 Windows canonical SIGKILL matrix 上失败，已降级为诊断证据，不得复用为 final evidence。

最终候选 macOS `verify:all` 退出 0：141 files / 1463 tests，1462 passed、1 approved skip、0 failed，并包含 packed/type/smoke。正式 federated 输入包含五条 lane：

| lane | layer | result | input SHA-256 |
| --- | --- | --- | --- |
| vitest | `2ea6d083-8186-4177-a6c5-7130eadfca08` | PASS | `86c4742016a33b8dec63363e256cfe0541a667c8cee7bd4149306eb4c55c78f2` |
| m7-stop | `f7df7cde-a2af-4cd4-80a4-a303338a242d` | PASS 63/63 | `428806ecc91decbc1ff7771fa551bb0a570c646c58d0da0561b059854260fc5c` |
| m6-sandbox | `a290fccc-c5d3-4015-b970-aaaf05c320b6` | PASS 46/46 | `07a293b449d02585d729c1f0dcef1a82837195bd8b6ec7e4facfe37d4ec07014` |
| m2-cross-process | `856695ac-ebbd-4b31-899a-e8efa752401b` | PASS 19/19 | `699ea0eb734fd065ce902d94aa31218fe2cac8879a75d29c8eff49e02d888bd7` |
| m3-lock | `910b31b6-4916-47a7-8298-aaff60b2a869` | PASS 41/41 | `dae59b9645600d83d111108805e3cd6730af8b7ddcc6e1350d0d8c2d419bab9e` |

macOS-only `inspect` 的 `inputExecution`、`evidenceIntegrity`、`sourceIdentity`、`mappingCompatibility`、`mergeIntegrity`、`historical` 均 PASS；darwin 三条矩阵 lane PASS。`matrix` 与 `platformObligations` 按设计 INCOMPLETE，因为 Linux/Windows final lanes 尚未回传。`changedCode` 在 macOS-only 输入下为 FAIL，但残余逐对象集合只有 1 个 statement 和 8 个 branches，全部位于 Windows 原生路径：`scripts/m2/cross-process.mjs` 的 `terminateObserved`（1 statement + 4 branches）、`scripts/coverage/merge.mjs` 一处 Windows conditional branch、`scripts/m3/lock-process.mjs` 三处 Windows binary-expression branches。Incremental 当前为 statements 1802/1803、branches 967/975、functions 277/277、lines 1447/1447；Cumulative 为 statements 4201/4202、branches 3113/3121、functions 724/724、lines 3367/3367。上述数字不是最终联合判定，不能用排除、基线改写或旧 Windows 命中闭合；必须等真实 Windows final lanes 覆盖。

最终候选行为/性能 macOS 证据同目录保留：m4 headless 118/118、m5 headless 54/54、writer lock 41/41（含接管窗口精确 SIGKILL）、m6 crash recovery 11/11、m7 uninstall/archive 159/159 + 1 N/A、`bench:m8` 6 files / 7 tests。它们绑定同一 program/packed identity，但仍是 macOS 单平台证据。

Linux/Windows final handoff 位于 `evidence/m8-d/final-candidate-20261212T125033Z/handoff/`；转移包摘要记录在相邻的 `m8d-final-handoff.sha256`，因为转移包内包含 source patch，不能把摘要自引用嵌入 patch。三平台 final layers 回传后，必须重新 `inspect/build/verify`，生成新的 Evidence Set ID 后才能更新 M8DE-41/44/45 的最终验收状态。该要求已由下一节完成；本节保留为联合前状态记录。

### 最终三平台联合判定（program `9b9c064…`，2026-12-12）

最终 candidate 的 15 条 layer 全部准入：每平台 vitest、m7-stop、m6-sandbox、m2-cross-process、m3-lock 各一条。输入索引为 `evidence/m8-d/final-candidate-20261212T125033Z/final-input-index.json`（SHA-256 `65e09e363e77ff0cb8a28f839c6353282ef33799efade1f3041e9950c4495cc5`）。所有 layer manifest 的 SHA-256 均由本地从归档副本重新计算，不是直接相信 worker 报告。

| input | layer | layer-manifest SHA-256 |
| --- | --- | --- |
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

三条命令均退出 0：

- `inspect`：exit 0，输出 SHA-256 `6423420707a6495bb7f9b9f2228c682848e052aaf483fac51ac46acf24b0d7ba`
- `build`：exit 0，输出 SHA-256 `655fbd58475e40cfc2381d0b7c50a611516162c83ce2b477bf6019f08f31758e`
- `verify`：exit 0，输出 SHA-256 `655fbd58475e40cfc2381d0b7c50a611516162c83ce2b477bf6019f08f31758e`

正式 Evidence Set：`evidence/m8-d/final-candidate-20261212T125033Z/formal-evidence-set/`。

| 项 | 值 |
| --- | --- |
| Evidence Set ID | `d619cad82e9306c19824257ff70e4e77d235c5c53026a4b1a4b7d85e8e9ba19b` |
| manifest file SHA-256 | `7f2b9d5def564aad810ab6cf9b6908a6df0e649e416f5fc95f52a33e6d41283d` |
| verdict / eligibility | PASS / ELIGIBLE |
| gates | inputExecution、evidenceIntegrity、sourceIdentity、mappingCompatibility、mergeIntegrity、matrix、platformObligations、changedCode、historical 全部 PASS |
| `coverage-final.json` SHA-256 | `2d1327a724dcd17177fd4acc4d2aae3ce7453ef6b16b2933bc07097f4b0aeb68` |
| `coverage-summary.json` SHA-256 | `3f5292890e66cda6206e169d53247522eae5eb44098c98e04ee31d396eb7179c` |
| `historical.json` SHA-256 | `6eb06493f689398692506fadba4f692159681fd7891435d0d41fa0cb8433c256` |
| `changed-code.json` SHA-256 | `a464412f177e789229b5b07071c3ad15cfff9143c3f1e8a9617d465be399895d` |

Changed-code 结果为两条基线精确 100%×4：Incremental statements 1803/1803、branches 975/975、functions 277/277、lines 1447/1447；Cumulative statements 4202/4202、branches 3121/3121、functions 724/724、lines 3367/3367。macOS-only 阶段剩余的 1 个 statement 与 8 个 Windows-native branches 已由真实 Windows final lanes 覆盖，没有使用排除、baseline 改写或旧候选命中。

Historical gate PASS：0 regressions、0 unverified、0 anomalies、0 unresolved historical objects；11 项既有精确映射继续通过。对象级细节在 `formal-evidence-set/historical.json`。

packed artifact identity 也按合同闭合：macOS compressed SHA `71064a4c07ee4cb8b4044a6def7b39d4d1213a7136ef30eace92efac4bd32763`，Linux `61b8371a6eac9219e5dae937eae5128e7b5cb3854b45dc61be9a095e4df9ea8d`，Windows `b496c3f4fef62ac9026e40424b210f2fa8a39d46dc2a61baf27fc78135a6b8f3`；三平台 uncompressed tar SHA 均为 `b40ae79fa0834ffe7c0640887e7de8136d9c5bbd4634c9d674f921a5f8cb408d`，member manifest 均为 `6538cd0f17a70f9bd9878a6a6bea359b0bbddf97ba9a3c29a8ec2186d570c993`，member count 均为 126。compressed gzip bytes 继续只是平台表示，不是 canonical content identity。

外部归档及完整性：Linux final evidence tar.gz SHA-256 `201b58d7e007576e8d34887e5b7e0c5e51712cb96b5318425fc399f3e2b4eca5`（16,718,688 B）；Windows final evidence zip SHA-256 `c43e7ad9a2476e2ee9d1f7783e09049f5b57b2b05e6694b1af1784db547ae4c3`（18,805,742 B），zip CRC `testzip=None`，内部 SHA256SUMS 796/796 无缺失无 mismatch。两平台的 contaminated AppleDouble first bootstraps 只作 diagnostic；Linux `logs-contaminated-attempt1/` 和 Windows invalid-bootstrap zip 均未计入 final lane 结果。

`inspect/build/verify` 的 stderr 均含 Node `MaxListenersExceededWarning`（15 个输入触发 process listener 默认阈值）。它没有改变 exit code、seal、manifest 或任何 gate；作为证据工具诊断噪声保留在 `final-*.stderr` 中，不能被解释为产品运行时失败。若未来修改证据工具消除该 warning，将产生新的 program fingerprint，不能 retroactively 修改本候选身份。

2026-12-13 维护者在接受 whitespace-only post-validation hygiene 后命令 commit/push：repository pre-commit hook 要求删除 `tests/unit/m8-d-orphan-cleanup.spec.ts` 与 `tests/unit/service-coverage.spec.ts` 文件末尾各一个多余空行。这使 byte-level program fingerprint 从 measured `9b9c064…` 变为 commit-tree `c4712d74…`。维护者明确接受该 test-only non-semantic 差异，不要求重新采集三平台 lanes；本节所有 PASS/ELIGIBLE 结果仍严格绑定 measured `9b9c064…`，不得改写为 `c4712d74…` 的三平台测量。implementation/closeout commit `4ae1ce2ce934526ed259dd2c086d12f1388ff975` 已推送到 `origin/main`；final-main CI run `49071709770` 对该 SHA 判定 success。该远端门禁不创造新的三平台 measured coverage evidence。

Stage B Evidence Set ID `24e1d6c973bde08cf5eb4e301d7a5182cd0b967a5b97d27c1b5e9ab5d8e72b01` 现在仅是历史证据；M8DE-41/44/45 的最终状态只能绑定本节 `d619cad8…`。

## M8-D-FC coverage note（2026-12-13）

M8-D Final Closeout 在 `4ae1ce2…`（measured `9b9c064…` / commit-tree `c4712d74…`）之上产生了新的源码 delta：`packages/host/src/infrastructure/persistence/windows-private-acl.ts`、`packages/host/src/infrastructure/artifacts/artifact-store.ts`、`scripts/e2e/browser.mjs`、新 lane `scripts/e2e/m8-d-fc-queue-fifo.mjs` 以及两个 spec 的 oracle 更新。该 delta 改变 product/engineering/test-harness 多个域的文件字节，因此工作树 program identity 不再等于 `9b9c064…` 或 `c4712d74…`。

按联合 Coverage 合同纪律：上表所有 PASS/ELIGIBLE 结果严格绑定 measured `9b9c064…`，不得改写为 FC delta 的测量；FC delta 若被维护者接受为新候选，必须重新走候选冻结与新 Evidence Set 流程（Incremental 基线随新候选更新），不得继承 `d619cad8…` 的 PASS；若作为 post-acceptance remediation 提交，其验证边界（单元 894/894 + 真实平台探针/lane，无 federated coverage）必须显式记录。此为 FC-05 裁决建议的组成部分，见 [m8-d-fc-closeout-report.md](./m8-d-fc-closeout-report.md) §4/§6。

2026-12-13 维护者裁决：FC delta 按**选项 B**（post-acceptance remediation）提交，验证边界已显式记录于收尾报告 §3/§8；`d619cad8…` Evidence Set 继续严格绑定 `9b9c064…`，FC delta 未获得 federated coverage 证据、不继承其 PASS。

# CMRR — 非嵌套外部专项复验 Prompt

> 候选版本说明：本 Prompt 用于 2026-12-01 的**首次**外部专项复验（候选 `c190ae7c…`）。该轮发现的
> EXTV-01 / EXTV-02 已在后续候选修复；该轮后续候选身份、Tarball 与结论见
> [CMRR 外部专项复验报告](./cmrr-external-validation-report.md) §2.2 与 §8。

> 本文件归档了各轮外部复验指令。所需外部复验已完成，当前结论见[维护者最终签收](./cmrr-verification-report.md#104-维护者最终签收)。

---

## 任务身份

你是 `cherrchen/dsh-fusion-preset` 项目的独立专项验证 Agent。

主开发 Agent 已完成 CMRR（Cross-Milestone Review Remediation）的实际产品整改，并在当前环境
完成了全部可执行的验收。由于真实外层 Sandbox 与进程枚举限制，仍需取得以下**剩余验证事项**：

1. **非嵌套原生 Sandbox 专项**：`pnpm e2e:m6:sandbox`（预期 46/46）与真实 `workspace-write`
   enforcement、Allow-once、workspace-write 外拒绝、Stop/Pause/Recovery 组合。
2. **WP-07 真实进程所有权**：真实 Chrome/Host 的零残留、零外部误清理、清理失败时恢复材料保留，
   在可靠进程枚举环境确认（当前环境 `/bin/ps` 被禁止、`pgrep` 可用）。
3. **E3 主场景单点检查**：`the model menu lists the native catalog models for the chosen role`
   在本环境三次稳定返回空列表；确认是驱动时序问题还是产品缺陷。
4. **生命周期中间阶段**（若当前环境无法完成）：活动审批热卸载、活动长时工具热卸载、
   Start/Resume/Delivery 在途阶段、迟到 Receipt。

本轮仅授权专项复验及必要证据文档同步。不重新开发 CMRR，不实施 M8/M9。

## 候选身份

    Repository:          https://github.com/cherrchen/dsh-fusion-preset
    Base SHA:            352c550958a7085694a236d4e5b413a301f248bf (main == origin/main, 未提交)
    Reviewed commit:     23e5d8a593d0d1f4f0f1e9b1e41ec7542a0de2eb (与 Base 只差 8 个文档文件)
    Branch:              main

    Production Source Fingerprint: d80b7ca3a2882c05dc337bd4f269f39143b3db5e07b752da66474ccc0e16dfe3 (105 files)
    Test Harness Fingerprint:      85fd45f9ce4a33011fd38697c40575ff53c897df5e50399d6ee66568a0edeb0d (156 files)
    Lockfile SHA-256:              9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f

    Artifact SHA-256:   c190ae7cb97609982aed3957f40eedf6aee39e2d75d8826f0b4076e434bf5090
    Artifact Size:      453,416 bytes
    Artifact Members:   113

工作树未提交：候选 = 上述 Base 提交 + 工作树中的 36 个修改文件 + 27 个新增文件。交付方式是
**完整工作树**（`git status --short` 可见全部条目，`evidence/` 被 gitignore 但保留在本机）。
完整新增文件清单见 `docs/reference/cmrr-evidence-index.md` 与 `git status --short`。

首先证明当前候选与主 Agent 交付完全一致：重新计算上面三个指纹（生产源码 = `packages/` 下除
`lib/`、`dist/` 之外的文件按路径+内容 SHA-256 排序哈希；测试驱动 = `tests/`、`scripts/`、
`vitest.config.ts`、`tsconfig.base.json`；lockfile 直接 SHA-256），并优先确认重建 Tarball
SHA-256 字节一致（`pnpm --dir packages/bundle pack --pack-destination <dir>`）。

如果归档字节因明确的环境差异不同，必须逐项核对生产文件、公开声明、Manifest、依赖及正式装配，
记录差异原因和新的候选身份。**不能仅因为版本都是 `v0.0.0` 就认为两者一致。**

## 必读

- `AGENTS.md`（全部约束、不变量、测试与提交纪律）。
- `docs/reference/cmrr-finding-ledger.md`（21 项判定与证据）。
- `docs/reference/cmrr-verification-report.md`（本轮判定与剩余限制）。
- `docs/reference/cmrr-evidence-index.md`（证据位置）。
- `docs/reference/cmrr-cross-package-invariants.md`（跨模块不变量）。
- `docs/reference/m7-state-schema.md` §6（Schema v11 数据合同）。
- 对应 ADR 与原始 Gate（`docs/reference/m7-verification-report.md`、`evidence/full-review-23e5d8a5/gates.md`）。

## 环境预检

核实并记录：

- OS/Architecture、Node（预期 `>=24.9.0`，当前环境 v24.18.0）、pnpm（11.25.0）。
- 精确 DSH `0.2.2-rc.5`（`pnpm compat:check`）。
- 真实原生 Sandbox backend；非嵌套 OS enforcement（`sandbox-exec` 可用性）。
- 可靠进程实例枚举能力（`/bin/ps -o lstart=`、`pgrep -fl`）。
- Chrome 可执行文件（当前 `/Applications/Google Chrome.app`）。
- 正式 Packed Artifact（上述 SHA-256）。
- 生产默认 `approvalBridge: hold`（来自已安装 patch，不得覆盖 service row）。

被测 DSH 原生 Sandbox 必须保持启用。使用隔离 Profile 与安全合成测试工作区，不访问真实用户
敏感目录。**不得**自行关闭外层 Sandbox、提高权限、用 `danger-full-access` 冒充
`workspace-write`、或降低断言。

## 执行验证

### 0. 候选与门禁

    CI=true pnpm verify:all          # 预期 exit 0；记录 test files / passed / skipped
    pnpm compat:check                # 预期 exit 0
    pnpm docs:check                  # 预期 0 errors
    git diff --check                 # 预期 clean

### 1. 非嵌套原生 Sandbox（最高优先级）

    pnpm e2e:m6:sandbox              # 预期 46/46

覆盖：真实 `workspace-write`、full enforcement、真实允许与拒绝、Allow-once 精确一次、后续
未授权写入仍拒绝、旧 Observation Token 不可用、Stop/Pause/Recovery 下的执行资格、活动审批与
活动长时工具热卸载。

### 2. E2P 跨进程（保留既有合同）

    pnpm e2e:m2                      # 预期 19/19
    pnpm e2e:m5:lock                 # 预期 28/28
    pnpm e2e:m6:crash                # 真实 SIGKILL 崩溃与恢复

### 3. Packed E3（正式 Artifact）

    M7_SCENARIO=simple node scripts/e2e/m7-web.mjs     # 预期 23/23
    M6_SCENARIO=pause  node scripts/e2e/m6-web.mjs     # 预期 43/43
    node scripts/e2e/m7-web.mjs                        # 预期 71/71；当前环境中第 33 项检查
                                                       # （model menu 列出原生 catalog 模型）返回 []
    node scripts/e2e/m7-web.mjs                        # 另跑 deny / stop / dual / recovery 场景

重点观察：

- **Control & Recovery**：正式 Pause/Resume 按钮（新建域必须可 Pause、不可 Resume；收敛后
  可 Resume；Stop 后均不可）、未决 Recovery、陈旧决议拒绝、权威状态刷新。
- **Approval**：两个不同 workdir 的真实操作、真实 workdir 展示、PTC program 与 sandbox scope、
  实际用户 Allow/Deny、单次结算。
- **Mixed Plan**：Lead 自身分工（`taskAcceptances`）、Sidekick 分工、Task Revision、
  Batch Revision、最终 Acceptance。
- **Evidence**：原生工具结果配对与归属。
- **Statistics**：live/retained/ended、真实 Token wire、模型选择与实际使用分离、逐 Session 对账。
- **Handoff**：Resume Interrupt 卡片、七类实际来源、去重、刷新保持。
- **Lifecycle**：活动审批 / 活动长时工具热卸载、在途 Start/Resume/Delivery、迟到 Receipt。
- **Resource ownership**：正常退出、故意失败、Driver 异常结束、Host Ready 前失败、Runner 中断、
  零误清理。

### 4. 进程资源普查（基线对照）

在每组 E2E 前后记录：

    pgrep -fl "tests/fixtures/e2e-chrome/" | wc -l
    pgrep -fl "dsh.*--profile" | wc -l
    ls /var/folders/*/T/fc07-* 2>/dev/null | head

预期：正常与失败运行结束后均为 0；失败运行时保留的 lease/profile 必须能被下一轮 reaper 安全
回收；任何外部无关进程零信号。

## 缺陷处理

区分：环境失败 / 测试基础设施失败 / 候选不一致 / 实际产品缺陷 / 安全合同失败。

默认不修改生产代码。如发现真实产品缺陷，报告最小反例并停止对应 PASS 判定。不得降低断言、
关闭 Sandbox、扩大授权或修改验收标准。

## 最终交付

报告：

- 真实候选身份（三个指纹 + Tarball SHA-256/大小/成员）与重建一致性结论。
- 每条命令的退出码与关键输出、原始证据路径。
- 每项专项的真实结果（PASS/FAIL/BLOCKED）与对应 Finding / Gate：
  RES-01/02/03（G7-12）、AUTH-01/02/03/04（G2/G3/G6）、APR-01（G7-05）、
  UI-DEF-01/02/03/04/05（G7-04/05/07/09）、PLAN-01～05（G5）、EVD-01（G4）。
- Owned Process 残留、Foreign Process 误清理数量、Profile/Lease 残留。
- 剩余限制与未验证边界。
- 更新专项证据（保留原始 log/JSON，不覆盖历史证据）。

如确实需要调整生产代码或测试 Oracle，停止并交由主 Agent / 维护者决定，不擅自改变候选。

遵守 `AGENTS.md` 全部约束。禁止 `Generated with`、`Co-Authored-By` 及未经授权的 AI 署名。
不 commit、不 push、不 tag、不 Release、不 npm publish。不进入 M8/M9。完成后停止。

---

## End of External Validation Prompt

## CMRR-CC-TC 最终候选非嵌套验证

你是 `cherrchen/dsh-fusion-preset` 的独立专项验证 Agent。只补齐下述冻结候选仍缺的工程与环境证据。CC-R01/02 的生产修复和历史核实已完成。已通过七文件 95/95、旧生产 v11 种子与真实迁移 Oracle、compat、构建、Compose/Packed smoke、Pack Check、strict Packed Types。CC-R03 新 Mixed Plan 的同一 PTC 脚本也在 Native Testkit 通过。报告与日志在 [定点候选记录](./cmrr-verification-report.md#10-cmrr-cc-tc-定点合同与最终候选)。

| 候选字段 | 固定值 |
| --- | --- |
| Repository | `https://github.com/cherrchen/dsh-fusion-preset` |
| Base / HEAD / origin/main | `eec0d5e9e6a7fd83ed1af47126af98e36a461880` |
| Branch | `main`，候选含未提交修改 |
| Production / Harness SHA-256 | `a37394f9075d14c952b3fc8dee1f911f64d85ac61591fc84f5969abbc3af640a` / `1d7a558adb1dc9709ad1797447cbf6807f466b04433b6c7df150e9fdcbdc187d` |
| Lockfile SHA-256 | `9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f` |
| Tarball SHA-256 / bytes / members | `d53d899c7b77ca1085145626d5987a0a2d3781c9727a7ff78ef4467f47430a72` / 475,656 / 114 |
| SQLite / Projection / Handoff | 12 / 2 / 1 |
| Runtime | Node v24.18.0，pnpm 11.25.0，精确 DSH 0.2.2-rc.5，真实 Chromium |

在固定 SHA 上建立隔离 checkout，将交接包解压到该 checkout 的 `evidence/cmrr-cc-tc/`。从根目录先运行 `git apply --check evidence/cmrr-cc-tc/candidate.patch`，再运行 `git apply evidence/cmrr-cc-tc/candidate.patch`。交接目录包含 `candidate-identity.json` 的工作树清单、`fingerprint.py` 和原 tarball。补丁包含 Host Coordinator、现有语义比较、`cmrr-plan`、M7 跑法及文档，也包含未跟踪的新场景脚本和实施计划。核对生产、驱动、锁文件三条指纹。单独使用旧远端源码会漏掉候选变更。

验证在非嵌套 macOS 上执行。将仓库置于系统临时根和被测工作区外的普通隔离卷。原生 Sandbox 专项使用仓库下的合成路径作为被拒目标。保留 DSH `workspace-write` / `enforcement=full` 和 production `approvalBridge: hold`。使用现有 Parent Runner、RunContext、Lease 和动态 CDP 端口。先运行下面两个最小探针，确认能正常执行空原生 Sandbox profile 和取得现有 Runner 需要的进程实例。外层环境中前者曾退出 71，后者的 `instanceId` 为 null、进程组枚举不可用。仍不可用时保存原始错误并停止浏览器部分。

```bash
/usr/bin/sandbox-exec -p '(version 1) (allow default)' /usr/bin/true
node --input-type=module -e 'import {createSystemProcessInspector} from "./scripts/e2e/browser.mjs"; const probe = createSystemProcessInspector(); const info = probe.readIdentity(process.pid); console.log(info); if (!info.instanceId || !info.argv) process.exitCode = 1'
```

运行冻结门禁并重建正式产物。记录每条命令的退出码。外层 gate 曾有 18 个 Runner 断言失败，原断言与测试环境辨识维持原样。若完整 gate 在非嵌套环境仍失败，保留输出并区分基础设施与产品，不以跳测取代门禁。

```bash
pnpm install --frozen-lockfile
CI=true pnpm verify:all
pnpm compat:check
pnpm docs:check
git diff --check
pack_dir="$(mktemp -d)"
pnpm --dir packages/bundle pack --pack-destination "$pack_dir"
python3 evidence/cmrr-cc-tc/fingerprint.py "$pack_dir/dsh-fusion-preset-0.0.0.tgz"
```

确认打包 SHA、大小和成员数相同后，串行执行以下四个 Runner。为每次执行保留 stdout/stderr、actual Exit Code、`checks.json`、截图、捕获和 `browser-run.json`。重试前先转存上一轮目录。可用 `FUSION_E2E_REGISTRY_ROOT` 和 `FUSION_E2E_CHROME_ROOT` 指向本次独立根。M7 场景分别写入 `evidence/cmrr-cc-tc/tc-*`；用新的 Sandbox 取证目录，避免覆盖历史数据。

```bash
M7_SCENARIO=tc-pause node scripts/e2e/m7-web.mjs
M7_SCENARIO=tc-incomplete-approval node scripts/e2e/m7-web.mjs
M7_SCENARIO=tc-mixed-plan node scripts/e2e/m7-web.mjs
DSH_FUSION_E2E_EVIDENCE="$PWD/evidence/cmrr-cc-tc/native-sandbox" pnpm e2e:m6:sandbox
```

- **TC-E3-01** 核实实际按钮点击、durable Pause 及收敛、Resume 送达、暂停期间零新请求、合法恢复仅新增一个同 Session Activation、两份正式验收与交付。
- **TC-E3-02** 核实实际长 `bash` 触发的不完整审批、无有效 Allow-once、Deny 和 Stop 可用、有效 token 的可信批准命令得到完整性拒绝、Deny 后没有写 marker。对账原生 Call occurrence 和 journal。
- **TC-E3-03** 核实原生 PTC 的 Lead Task、Sidekick Batch 和 Global 各一份通过；三个结论各引用正确角色所有的因果证据。核实真实文件与 Plan 2/2 投影以及单一 Sidekick。
- **TC-E3-04** 与 Pause 同跑。对账 delivered Interrupt 的 Handoff ID、单一 Effect 和对应 Session log 序号，以及刷新前后的同一卡片与请求数。展示写入故障由现有 `tests/native/cmrr-client.spec.ts` E2 证实，Packed 负责真实 Client 正常呈现。
- **Sandbox** 验收原 `workspace-write` 46 项，真实工作区内写入成功，未批准的外部写入被拦，一次授权只批准其对应 native 操作，后续越界仍失败。

每轮核实 Runner 观测范围内的 Chrome/Host/Proxy（如有）、CDP 监听、进程实例和最终清理结果。无法确认归属时不发送信号，无法证明清理时保留原 Lease/Profile。正常同步无需新业务请求。失败时保留反例并交回主 Agent。报告候选身份、命令与退出码、原始证据位置、各项通过/失败和清理情况。不得改变断言、扩大版本支持、提交、推送、打 tag、发布或开始 M8/M9。完成专项报告后停止。

## 2026-12-03 Resume 后续候选专项

交接目录为 `evidence/cmrr-cc-tc/resume-followup/`。将此轮的 `external-validation.zip` 解到相对该路径，从干净隔离 checkout 的 `eec0d5e9e6a7fd83ed1af47126af98e36a461880` 应用目录内的新 `candidate.patch`。新补丁含原 13 项和 Resume 后续差异。先运行 `git apply --check`，应用后核对目录内的 `candidate-identity.json` 和以下身份。

| 字段 | 值 |
| --- | --- |
| Production / Harness | `82232a7f7d9147cae809f988e58a6cd8db26ab6573cd205872ec57f4b98a8f6a` / `2b8568d63d3fe92b8d759f387116260cd2615d425b83a1761012d19c2c08478e` |
| Lockfile | `9f3b93f056f2b8d6465f912eae3b2b1c5ca7ffab71433f3834eaed584c30d31f` |
| Tarball | `a55eff9dadfe8d66f2313bb370bb4fb93ae5f123400a8beda7f25453af8d7d3d`，476,671 B / 114 members |
| Node / pnpm / DSH | v24.18.0 / 11.25.0 / exact 0.2.2-rc.5 |
| SQLite / Projection / Handoff | 12 / 2 / 1 |

按上节运行两项非嵌套进程/Sandbox 探针和完整冻结门禁，并用此目录的 `fingerprint.py` 比对重建包。原 `d53d899c…` 的 600 通过与 7 份 `VERIFIED_CLEAN` 报告已经核对。新包未取得真实 Chromium 或 OS Sandbox 证据。浏览器环境须先能以普通 Chrome 主框架导航完成无害本地 HTTP 页面，并收到真实 HTTP 请求。若该最小探针失败，保留 TCP/HTTP/CDP 证据，停止浏览器阶段。沿用生产 approval bridge 和现有资源治理。

先单独执行 `M7_SCENARIO=tc-pause node scripts/e2e/m7-web.mjs`。核对 `ui.json` 中的 `pauseClick`、`resumeClick`、`resumeCommandError` 与资源报告。出现 Resume 失败时，保留失败目录及其 `sessions.json`、`domain.json`、请求捕获和截图。区分可信 click 未命中、可见命令拒绝、已送达未取得原生结果。需在实际 UI 验证持续成功后，使用同一 Tarball 对账 delivered Interrupt，随后串行运行 `tc-incomplete-approval`、`tc-mixed-plan` 和 `pnpm e2e:m6:sandbox`，各命令和断言见上节。保留每次退出码和资源清理报告。工作树修改、提交、推送与发布须由主任务另行处理。

## TC-E3-02 断言修正后复验

本轮已于 2026-12-03 使用同一生产包完成，25/25，退出 0。以下保留已执行的交接步骤。[最终验收状态](./cmrr-verification-report.md#103-最终外部闭合与签收状态)

在已经复验 `a55eff9d…` 的隔离 checkout 上，先核对原生产指纹 `82232a7f…`、原驱动指纹 `2b8568d6…` 和锁文件 `9f3b93f0…`。将 `approval-oracle-recheck.zip` 解到 `evidence/cmrr-cc-tc/resume-followup/approval-oracle-followup/`。先检查、再应用其中的单文件补丁。目标驱动指纹是 `0eefd3f4901257f75f3505575899447e85762d5ef06dad165c79edc945d13867`。生产、锁文件与 Tarball 保持原 SHA-256。原 24/25 证据先转存。

```bash
git apply --check evidence/cmrr-cc-tc/resume-followup/approval-oracle-followup/approval-oracle.patch
git apply evidence/cmrr-cc-tc/resume-followup/approval-oracle-followup/approval-oracle.patch
M7_SCENARIO=tc-incomplete-approval node scripts/e2e/m7-web.mjs
```

在已确认 Chromium 主框架 HTTP 可用、进程归属可核验的非嵌套 macOS 执行。只补跑 TC-E3-02，预期 25/25。核对可信 Allow 拒绝、界面 `complete=false`、Deny 落盘、原生调用与截断事实相符、marker 不存在和 `VERIFIED_CLEAN`。记录正式包 SHA、修正后驱动指纹、退出码、`checks.json`、`domain.json`、`sessions.json` 与 `browser-run.json`。原完整门禁、Pause/Resume、Interrupt、Mixed Plan 和 Sandbox 证据均属于同一生产包。

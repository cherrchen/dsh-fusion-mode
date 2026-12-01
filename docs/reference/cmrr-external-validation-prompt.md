# CMRR — 非嵌套外部专项复验 Prompt

> 候选版本说明：本 Prompt 用于 2026-12-01 的**首次**外部专项复验（候选 `c190ae7c…`）。该轮发现的
> EXTV-01 / EXTV-02 已在后续候选修复；**当前**候选身份、Tarball 与结论见
> [CMRR 外部专项复验报告](./cmrr-external-validation-report.md) §2.2 与 §8。

> 本文件是可直接复制给外部 Agent 的完整复验 Prompt。所有占位符已替换为真实值。

---

## 任务身份

你是 `cherrchen/dsh-fusion-mode` 项目的独立专项验证 Agent。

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

    Repository:          https://github.com/cherrchen/dsh-fusion-mode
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

# M8-A 外部专项验证 Prompt

**External Validation Required = YES。**

只有在当前环境无法取得、且 M8-A 必要证据缺失时，才使用本 Prompt。主 Agent 已完成源码审计、能力矩阵、覆盖率基础设施、真实基线、Benchmark、设计冻结，以及 **A-03 视觉基线**（43 张真实截图 + D-01～D-11 差异矩阵，真实 DSH Web Host + 真实 Chromium）。

本 Prompt 针对 **M8-A Review Checkpoint 推送后的固定 commit** 执行（`origin/main` 上 M8-A 收尾提交的 tip）。补跑范围按下列编号项组织，不重复已经完成的调查。

## 固定候选

```text
Repository:                    https://github.com/cherrchen/dsh-fusion-mode
M7 Accepted Commit:            4a3098b7df3235e8ebdeb4a192681ebdbd7ad57f
M8-A Base SHA:                 4c6e9ea179e4ed31cb43c0367aad2b18be54f5d0
M8-A Review Checkpoint:        origin/main 上 M8-A 收尾提交（见 GitHub Compare，Base...HEAD）
Branch:                        main
Candidate state:               已提交并推送；工作树应干净

DSH Version:                   0.2.2-rc.5（精确）
Node Version:                  v24.18.0
pnpm Version:                  11.25.0
vitest:                        4.1.12
@vitest/coverage-v8:           4.1.12

Product Source Fingerprint:    260d4ba8506aaf84a22fb4365f66524ac0e8519cc49f3d3b2427e36dff63e604 (92 files)
Engineering Scripts Fingerprint: 69a8c92ece3369cf77ac86cf89e2a6dbffeb48c8460d19b25654bae3e68a7551
Test Harness Fingerprint:      3798fc5c9faffb4b31d0d47e931d1c34a70d8179730eb914f9256e9494461252
Coverage Source Fingerprint:   5f012b84747a11efb296fa6e259e9c95885f029b7bce5f4758d061648b431f78 (134 files, product+engineering)
Coverage Scope Fingerprint:    32e419b0506201d9475fbc36983f79eae6a7becd35cf63afa2871393e1c689e2
Coverage Scope Manifest:       scripts/coverage/scope.manifest.json
Coverage Baseline:             scripts/coverage/baseline.json
Coverage Config:               vitest.config.ts, vitest.bench.config.ts, scripts/coverage/**
Benchmark Harness:             tests/bench/evidence-index.bench.ts, tests/bench/projection-snapshot.bench.ts (pnpm bench:m8)
Visual Capture Harness:        scripts/e2e/a03-visual-baseline.mjs, scripts/e2e/drive-a03.mjs
Native Reference Artifact:     DSH 0.2.2-rc.5 shipped web profile（未安装插件）
Fusion Reference Artifact:     dsh-fusion-mode tarball sha256 9535513c18d5ce92d35f2d6b7c4b09a15fd8a39004796580f38220f0959a3f3e（476306 B / 114 members）
```

不得使用遗漏 Coverage 基础设施或 A-03 采集脚本的旧源码：`scripts/coverage/`、`scripts/e2e/a03-visual-baseline.mjs`、`scripts/e2e/drive-a03.mjs`、`tests/engineering/`、`tests/bench/`、`vitest.config.ts`、`vitest.bench.config.ts` 必须与所验证 commit 一致。

## 补跑清单（9 项）

| # | 项 | 当前证据 | 需要补跑 | 环境 |
| ---: | --- | --- | --- | --- |
| **1** | 同一候选在非嵌套环境运行**完整测试**，核实两个 ps 环境阻塞项 | 本机为外层 Sandbox：`/bin/ps` → `Operation not permitted`；79 文件 / **637 passed / 2 environment-blocked / 1 skipped** | 在无外层 Sandbox 宿主运行 `npx vitest run`，确认**两项转为通过**（期望 79 文件 / **639 passed** / 0 failed / 1 skipped），并记录与 M7 接受基线（78 / 603 / 1）的差异原因 | 非嵌套宿主 |
| **2** | 重跑正式 **Coverage Baseline**，保留实际 covered/total 计数 | Product 92 文件、Engineering 42 文件；Statement/Branch/Function/Line 实测见 `baseline.json` | `pnpm test:coverage && pnpm coverage:collect --write-baseline`；报告必须给出 covered/total/uncovered 精确计数与逐文件明细，不得只给百分比；源码身份须与上表一致 | 非嵌套宿主 |
| **3** | 必要**完整工程门禁**，含尚未执行的 Packed Types / Smoke | 本机已跑：lint、typecheck、build、test、pack:check、compat:check、docs:check、coverage:check；**未跑**：`smoke`（compose）、`types:packed`、`smoke:packed` | `pnpm smoke && pnpm types:packed && pnpm smoke:packed`；建议完整 `CI=true pnpm verify:all`。任一步失败必须如实报告，不得以局部通过宣称 `verify:all` 通过 | 非嵌套宿主 |
| **4** | 代表性 **Node 子进程 Coverage** 采集、源码映射与合并正向实验 | `NODE_V8_COVERAGE` 机制可用，但未接入 `scripts/coverage/merge.mjs` | 用独立 Node 子进程（如 `scripts/m2/phase.ts`、`scripts/m3/lock-phase.ts`）采集 raw V8 coverage → 转换为 istanbul 格式 → 经 `merge.mjs` 合并；验证重复导入幂等、映射不一致被拒 | 任意 |
| **5** | 代表性 **Chromium Coverage** 采集、源码映射与合并正向实验 | Chrome 158 启动成功、DevTools HTTP 成功、CDP WebSocket 命令往返成功（`Browser.getVersion`）；`Profiler.*` 序列**未完成** | `Profiler.startPreciseCoverage` → 执行已知源码样例 → `takePreciseCoverage` → 验证计数能区分已走/未走分支；验证 Source Map 能回映到 TS 源码；再与 Vitest 报告按合并合同合并 | 非嵌套宿主 |
| **6** | **SP-01 真实 Fusion Model Selector 扩展 PoC** | 仅 Native Capability 与现状证据：原生 `conversation.input.model.options` 被 Agent Team 真实占用；Fusion 角色菜单存在于自有入口 | 在隔离运行中把 Fusion 的 Lead/Sidekick 条目注册进 `conversation.input.model.options`，验证：渲染、独立选择生效、普通 Session 零污染、权限选择器语义不变、无 Provider 请求、disposer 恢复。**不得**提前实施 M8-B 正式产品代码 | 非嵌套宿主 |
| **7** | 缺失截图：**Native Team Board、Native Plugin Settings、Fusion Pause/Recovery、Fusion Sidekick History** | NUI-01～07 完整；NUI-08/09 部分；NUI-10 未捕获；Fusion 暂停/Recovery、历史未捕获 | 按 [视觉基线](./m8-native-ui-visual-baseline.md) 的同一口径补采（同 DSH 版本、Theme、Locale、Viewport），写入 `manifest.json` | 非嵌套宿主 |
| **8** | 少量**反向对照 / Mutation 可行性**实验 | 19 个候选 mutant 已列出，其中 4 个预测在 100% 覆盖下存活；Stryker 未安装 | 对安全谓词（admission denial、permanent stop、runtime revocation、recovery eligibility、approval completeness）做受控错误实现 + 独立 Oracle，验证现有测试能否杀死 | 任意 |
| **9** | **Managed Browser / RunContext / Lease 与真实资源清理结果** | 本轮四轮采集全部 `VERIFIED_CLEAN`（进程、端口、Profile、Lease 释放） | 在补充采集后重复报告 Cleanup Outcome；无法证明归属时不得发信号，不得 `killall Chrome` | 非嵌套宿主 |

## 环境

- 精确 DSH `0.2.2-rc.5`，不得使用上游 `main` 冒充能力基线。
- 实际 Node / pnpm / vitest 与上表一致；如不一致须在报告中记录差异。
- 真实 Host、真实 Chromium、可靠进程枚举、隔离 Profile、脚本化 Provider。
- **不得发送真实付费模型请求。**
- 如需原生 Sandbox，保持 DSH 自身 Sandbox 启用；没有外层 Sandbox 不等于允许关闭被测 DSH Sandbox。

## 实际执行命令

```bash
# 0. 候选核实
git rev-parse HEAD
git status --short
node --version && pnpm --version
pnpm compat:check && pnpm docs:check

# 1. 完整测试（非嵌套环境，核实两项 ps 阻塞）
npx vitest run                      # 期望 79 files / 639 passed / 1 skipped

# 2. 覆盖率基线重跑
pnpm test:coverage
node scripts/coverage/collect.mjs --write-baseline
pnpm coverage:check                 # 期望 PASS
pnpm coverage:scope                 # 期望无 scope problem

# 3. 完整工程门禁
pnpm smoke && pnpm types:packed && pnpm smoke:packed
# 可选完整门禁：CI=true pnpm verify:all

# 4. 分母完整性正负对照
#    按 evidence/m8-a/coverage/control/CONTROL.md 复现

# 5. Benchmark 复现
pnpm bench:m8                       # 期望 2/2 passed

# 6. Node 子进程覆盖率（新增采集与合并）

# 7. Chromium 覆盖率
node evidence/m8-a/native-ui/chromium-coverage-poc.mjs

# 8. SP-01 隔离运行 PoC（真实 Chromium）

# 9. 缺失截图补采（Native Team Board / Plugin Settings / Fusion Pause-Recovery / Sidekick History）
```

日志与截图路径：`evidence/m8-a/`（gitignored）。**不要**把原始证据提交进仓库。

## Coverage 纪律

- 只合并同一可信源码身份（`sourceFingerprint`、`scopeManifestFingerprint`、`provider`、`providerVersion`、`transformation` 全一致）的报告。
- 保留原始报告与计数；报告 covered/total 而非仅百分比。
- 不得缩小统计范围或添加未批准 Ignore（当前批准数为 **0**）。
- 缺少某进程 coverage 文件不得推断该进程内代码已覆盖。
- 如 Source Map 映射不可靠，明确报告，不得伪造最终百分比。
- **Coverage 数值门禁与测试执行门禁必须分别报告**：`coverage:check` 的 PASS 不表示测试通过。

## 资源治理

- 复用 Managed Browser / RunContext / Lease（`scripts/e2e/browser.mjs`）。
- 串行运行大型浏览器场景；每个场景后释放 Chrome / Host / Proxy / CDP / Timer / Subscription / Coverage Collector。
- 结束后核实：Owned Chrome、Owned Host、Owned Proxy、CDP Endpoint、Process Instance、Cleanup Outcome。
- 无法证明归属时不得发信号；不得 `killall Chrome` 或按名称批量清理。

## 最终交付

报告必须包含：

1. 实际候选身份（SHA / 工作树状态 / 指纹）。
2. 实际环境（OS / Node / pnpm / vitest / DSH / Chrome）。
3. 命令与 Exit Code。
4. 第 1～9 项逐项结果（通过 / 失败 / 未执行，附证据路径）。
5. 真实截图（新增场景）。
6. Benchmark 原始数据。
7. Coverage 原始结果与合并结果（含 covered/total 计数）。
8. Source Map 与合并结果。
9. 成功与失败事项、限制、Remaining Blockers。
10. Cleanup Outcome（`VERIFIED_CLEAN` / `RESIDUAL` / `UNVERIFIABLE` / `CLEANUP_ERROR`）。

不得修改生产合同。不得启动 M8-B～G。遵守 `AGENTS.md`。**不 commit、不 push、不 tag、不 Release、不 npm publish。** 完成后停止。

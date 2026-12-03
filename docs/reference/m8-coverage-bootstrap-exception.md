# M8-A Foundation Closure — Coverage Bootstrap Exception

<div align="right">

**对象**：M8-A Foundation Closure 新增工程工具的一次数次性覆盖率缺口例外
**授权**：维护者 2026-12-03 有限收尾授权（C-02），**仅限本次 M8-A Foundation Closure**
**状态**：**ACTIVE — M8-A FOUNDATION CLOSURE ONLY**；不等于 Changed-code Gate PASS
**关联**：[Foundation Closure 报告](./m8-a-foundation-closure-report.md)、[覆盖率方法](./m8-coverage-scope-and-methodology.md)、[覆盖率基线](./m8-coverage-baseline.md)

</div>

## 1. 例外的范围与边界

| 项 | 约束 |
| --- | --- |
| 适用对象 | 仅 M8-A Foundation Closure 新增的 Coverage 工程工具（`scripts/coverage/**` 与本轮新增测试） |
| 有效期 | **一次性**，仅覆盖本次提交的 Review Checkpoint；提交后不再扩大 |
| 是否等于 Changed-code Gate PASS | **否**。Changed-code Coverage 仍是独立门禁，只是本轮工具自身未闭合的缺口按维护者授权登记为可追踪例外 |
| 是否降低 M8-E 四项 100% 目标 | **否**。M8-E 退出仍要求全仓库四项 100% |
| 是否扩大统计排除 | **否**。Product 92 文件、Engineering 54 文件与既有排除项不变；没有新增 Coverage Ignore（Approved Ignore = 0） |
| 是否延伸至 M8-B～G | **否**。M8-B～G 的新增代码不得引用本例外 |
| 缺口闭合义务 | 纳入 **M8-E E-01** 可追踪义务，逐文件/逐对象闭合 |

## 2. 实际四项 Changed-code 计数（保留原始事实）

测量对象：Foundation Closure 工作树相对 M8-A Review Checkpoint `d0ccc4750a27a80aa724f6faaf31edbfb566ccfc` 的改动。
来源：sealed run `fb5136d7-8179-4199-9632-934ef3e4b7aa` 的 `coverage/coverage-final.json`；命令 `node scripts/coverage/diff-coverage.mjs --base d0ccc47… --allow-diagnostic --json`。

| 对象 | 覆盖 | 未覆盖 | 百分比 |
| --- | ---: | ---: | ---: |
| Statements | 2,503 / 3,568 | 1,065 | 70.15% |
| Branches | 1,602 / 2,706 | 1,104 | 59.20% |
| Functions | 324 / 399 | 75 | 81.20% |
| Lines | 2,232 / 3,014 | 782 | 74.05% |

判定为 **DIAGNOSTIC（exit 3）**：该运行位于嵌套 Sandbox，Test Execution Gate = FAIL（2 项环境阻塞失败），Changed-code Coverage 因此只能作为诊断证据；本例外不改变这一判定。

## 3. 逐文件、逐覆盖对象缺口清单

机器可读快照：[scripts/coverage/bootstrap-exception-gaps.json](../../scripts/coverage/bootstrap-exception-gaps.json)（`gapVersion: 1`，含每个文件的四项总计与**未覆盖对象的源码位置 key**；59,012 B）。它由同一次 sealed run 的 diff-coverage 输出机械生成，是本例外的清单权威。

逐文件汇总（未覆盖数为该文件内被判定为义务但未执行的对象数）：

| 文件 | Stmt total | Stmt 未覆盖 | Branch total | Branch 未覆盖 | Fn total | Fn 未覆盖 | Line total | Line 未覆盖 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `scripts/coverage/merge.mjs` | 548 | 174 | 452 | 161 | 47 | 8 | 478 | 141 |
| `scripts/coverage/diff-coverage.mjs` | 354 | 120 | 263 | 153 | 39 | 6 | 303 | 93 |
| `scripts/coverage/baseline.mjs` | 393 | 118 | 355 | 139 | 45 | 5 | 327 | 71 |
| `scripts/coverage/check.mjs` | 377 | 125 | 217 | 83 | 28 | 5 | 311 | 89 |
| `scripts/coverage/collect.mjs` | 128 | 74 | 125 | 65 | 9 | 3 | 110 | 64 |
| `scripts/coverage/run.mjs` | 164 | 66 | 159 | 66 | 20 | 8 | 142 | 53 |
| `scripts/coverage/layers/v8-node.mjs` | 210 | 57 | 136 | 61 | 20 | 8 | 184 | 43 |
| `scripts/coverage/layers/chromium-cdp.mjs` | 197 | 46 | 163 | 71 | 24 | 4 | 165 | 29 |
| `scripts/coverage/layers/ranges.mjs` | 195 | 46 | 148 | 61 | 20 | 3 | 156 | 25 |
| `scripts/coverage/run-manifest.mjs` | 179 | 51 | 153 | 43 | 25 | 2 | 159 | 41 |
| `scripts/coverage/coverage-objects.mjs` | 128 | 37 | 91 | 44 | 28 | 8 | 110 | 29 |
| `scripts/coverage/layers/source-map.mjs` | 162 | 33 | 129 | 46 | 16 | 1 | 141 | 23 |
| `scripts/coverage/scope.mjs` | 312 | 32 | 158 | 45 | 52 | 2 | 244 | 17 |
| `scripts/coverage/source-diff.mjs` | 125 | 37 | 102 | 37 | 9 | 3 | 100 | 22 |
| `scripts/coverage/layers/contract.mjs` | 36 | 29 | 12 | 12 | 9 | 7 | 35 | 28 |
| `scripts/coverage/layers/script-source.mjs` | 60 | 20 | 43 | 17 | 8 | 2 | 49 | 14 |

未执行到的主要缺口类型（M8-E E-01 需逐项闭合）：合并/基线的 CLI 交互与平台条件分支、Chromium/Node 层的错误与降级路径、diff 判定的边界组合、scope 审计的少数分类分支。它们是**被真实测试覆盖过的工具能力之外的分支**，不是环境阻塞，也不隐藏安全关键拒绝路径（见 §4）。

## 4. 关键正确性拒绝路径的独立 Oracle（C-02 第 5 项核查）

本例外只有在关键正确性拒绝路径已有独立测试时才成立。核查结果（测试全部通过）：

| 关键路径 | 独立 Oracle（测试文件 > 用例） |
| --- | --- |
| Run Identity 缺失 manifest / 报告 | `tests/engineering/coverage-identity.spec.ts` > `refuses missing reports, a missing manifest and an empty verification mode honestly` |
| 报告被替换（摘要不一致） | `coverage-identity.spec.ts` > 断言 `report-digest-mismatch`（`refuses a sealed report whose summary and object counts disagree` 同族用例） |
| Post-hoc 身份重新赋予 | `coverage-identity.spec.ts` > `derives the report identity from the run manifest and refuses post-hoc reassignment` |
| 采集期间源码漂移 | `coverage-identity.spec.ts` > `invalidates a run whose measured source moves during execution` |
| 基线保护（候选不得覆写已接受） | `coverage-identity.spec.ts` > `never lets a candidate overwrite an accepted baseline` |
| 非 formal 运行不得写基线 | `coverage-identity.spec.ts` > `refuses to write a baseline from a run whose test execution gate failed` |
| 错误映射（输入/映射合同不一致） | `tests/engineering/coverage-merge.spec.ts` > `refuses a collector whose mapping contract is incompatible with the target`；`tests/engineering/coverage-tooling.spec.ts` > 断言 `mapping-mismatch` |
| 非法合并（计数/映射/路径） | `coverage-merge.spec.ts` > 计数无 map、map 无计数、负/非整数/无限计数、branch 长度不匹配、非法位置、路径越界、重复归一化、范围外文件等用例 |
| 合并失败不残留最终报告 | `coverage-merge.spec.ts` > `refuses to publish a merge that has errors and leaves no final report`、`publishes atomically so a failed write leaves no final report` |
| 无法可靠映射 → UNVERIFIED（不得通过） | `coverage-identity.spec.ts` > `marks objects unverified when the base revision cannot prove the measured source`；`tests/engineering/coverage-diff.spec.ts` 的 unverified/invalid 用例 |
| 非法报告/目标身份不匹配不得合并 | `coverage-merge.spec.ts` > `refuses inputs that agree with each other but not with the target source identity`、`verifies against a sealed run manifest identity and refuses an unsealed one` |

结论：**关键拒绝路径均具备独立 Oracle，未发现以本例外豁免关键正确性测试的情形。** 若后续任何一条被删除或弱化，本例外自动失效，必须停止并报告。

## 5. 例外的解除条件

本例外在以下任一条件出现时失效：

1. M8-E E-01 完成上述文件的缺口闭合并通过四项 100%（正式退出条件）；
2. 维护者撤销该例外；
3. 新增/修改测试或代码改变了本快照的源码身份，导致清单不再对应当前候选（此时必须重新测量并重新申请，不得沿用旧快照）。

## 6. 复现

```bash
# 需要同一候选（sealed run 对应的工作树/提交）
node scripts/coverage/diff-coverage.mjs --base d0ccc4750a27a80aa724f6faaf31edbfb566ccfc --allow-diagnostic --json
# 与 scripts/coverage/bootstrap-exception-gaps.json 对比四项 totals 与每个文件的 uncovered key 集合
```

正式（非嵌套）环境下应使用 `--base <提交前基线 SHA>` 且不带 `--allow-diagnostic`，得到正式判定；本例外不替代正式结果。

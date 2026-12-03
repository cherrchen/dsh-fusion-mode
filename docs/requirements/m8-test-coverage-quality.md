# M8 测试覆盖率与质量工程需求

本文件定义 M8-E（Test Coverage & Quality Engineering）与 G8-07 的正式验收要求。方法与当前基线见[覆盖率范围与统计方法](./../reference/m8-coverage-scope-and-methodology.md)与[覆盖率基线](./../reference/m8-coverage-baseline.md)。

> 状态口径（2026-12-03，M8-A 最终签收）：M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**；Foundation Closure（FC-01～05）已验证 Run Identity、对象级防退化、候选/接受基线生命周期、全仓库 Scope 审计与 Changed-code Coverage。正式 run `caa03602…` 四门全 PASS，正式候选基线 `792d120b…` 已提交并由维护者以真实 CLI 接受为 **Coverage Accepted Baseline**（`scripts/coverage/baseline.accepted.json`，MD-01）；Changed-code Gate = **UNCOVERED / exit 1**（仅 M8-A 的一次性 Bootstrap Exception，不等于 PASS）。`scripts/coverage/baseline.json` 是 M8-A 初始测量，不是接受基线。本文仍是 M8-E / G8-07 的验收要求，不是已完成的覆盖率结论；M8-B～G = NOT STARTED / NOT AUTHORIZED。综合状态见 [M8-A 综合交付报告](../reference/m8-a-final-report.md)。

## 1. 最终目标（不可降低）

M8 完成时，项目必须达到：

```text
Product Statement Coverage = 100%
Product Branch Coverage    = 100%
Product Function Coverage  = 100%
Product Line Coverage      = 100%

Engineering Coverage       = 100%（按冻结的语言与工具合同）
```

- **不接受**仅 Line Coverage 达到 100%。
- **不接受**把接近 100% 的浮点四舍五入报告为 100%。
- 最终必须直接验证实际计数：`coveredStatements == totalStatements`、`coveredBranches == totalBranches`、`coveredFunctions == totalFunctions`、`coveredLines == totalLines`。
- 必须同时检查**逐文件**统计；整体平均不得隐藏某个模块的未覆盖分支。

## 2. 统计范围

| 域 | 范围 | 排除 |
| --- | --- | --- |
| Product | `packages/{contracts,host,client,bundle}/src` 全部手写可执行代码 | 仅 `*.d.ts` |
| Engineering | `scripts/` 中承担构建、打包、发布、兼容、进程与资源治理职责的手写可执行逻辑 | 场景驱动脚本、纯 fixture（逐条附理由） |

范围权威：`scripts/coverage/scope.manifest.json`。**不得**通过扩大 exclude、移出统计域或改名 fixture 来达成 100%。

### 2.1 非 JS/TS 代码

`scripts/e2e/darwin-process-argv.py` 保留在工程质量范围内。其最终统计合同（是否计入 Engineering 100%，或以等价测试验收替代）须由维护者在 M8-E 前确认。

## 3. 分阶段门槛

| 阶段 | 要求 |
| --- | --- |
| **M8-A** | 建立采集、范围、基线、逐文件结果、缺口分类、防退化机制、闭合计划。存量不足不算失败；缺少可信基线或范围不完整算失败。M8-A 已完成：初始审计交付采集/范围/基线，Foundation Closure FC-01～05 完成并验证 Run Identity、对象级防退化、merge/多层采集、全仓库 Scope 审计与 Changed-code Coverage；正式候选已提交，接受与缺口闭合仍是维护者/M8-E 义务。 |
| **M8-B～D** | 新增可执行代码完整覆盖；修改代码尽量在所属阶段闭合；新增分支具有正负向测试；删除或移动代码不得隐藏缺口；存量覆盖率不得无理由下降；Coverage Baseline 更新需可审查证据。 |
| **M8-E** | 正式闭合：四项 100% + Engineering 100%；完成测试质量审计；建立 100% 强制门禁。 |
| **M8-F** | 新增发布/恢复/供应链/工程自动化逻辑完整覆盖；维持 M8-E 水平。 |
| **M8-G** | 对最终候选重新采集或核实同一源码身份的可信联合证据，执行 G8-07。 |

### 3.1 变更覆盖率（Diff Coverage）

全仓库百分比不变不能证明新代码已覆盖。**M8-B 正式开始前**必须具备最小可信的 Changed-code / Diff Coverage 检查（不得整体推迟到 M8-E）；M8-B～D 每个阶段都必须对新增/修改的可执行行给出真实执行证据，并独立判定 Statement / Branch Location / Function / Line 四类对象。

当前实现状态（2026-12-03）：FC-05 已在 `scripts/coverage/diff-coverage.mjs` + `pnpm coverage:diff` 中实现并验证四类对象判定；正式 run 对本轮自身 diff 的判定为 **UNCOVERED / exit 1**，缺口按一次性 [Coverage Bootstrap Exception](../reference/m8-coverage-bootstrap-exception.md) 记录，仅限 M8-A，不等于 Gate PASS。方法前置要求见[覆盖率范围与统计方法 §13～§14](./../reference/m8-coverage-scope-and-methodology.md#13-diff--changed-code-coverage-前置要求ar-04)。若因源映射或跨平台条件暂时无法形成完整 diff 覆盖，必须报告实际缺口及后续验证，不得静默放行。

## 4. 多层采集与合并

- 允许通过多层可信测试记录共同达到 100%；不要求每层独立 100%。
- 只合并能证明**同一源码身份、同一可执行范围、兼容覆盖计数结构**的报告。
- 合并实现与 Oracle 见[方法 §5](./../reference/m8-coverage-scope-and-methodology.md#5-合并合同)。
- 缺少某个子进程的 coverage 文件**不能**推断该进程内代码已覆盖。
- 不得将经过额外 instrumentation 的包冒充正式发布 Artifact。

## 5. 防作弊合同

以下行为使覆盖率结论无效（完整列表见[方法 §8](./../reference/m8-coverage-scope-and-methodology.md#8-防作弊合同anti-gaming)）：

滥用 ignore 指令；扩大 exclude；把未测试代码移出统计域或改名为 fixture；只 import 不验证；mock 替换目标实现；删除安全防御逻辑；无意义断言；静默排除未运行平台；四舍五入宣称 100%；合并来源不明报告；取消失败测试；在测试模式关闭安全检查。

机械检查由 `pnpm coverage:check` 执行。M8-A 初始候选上的历史结果是 **PASS**（旧逐文件计数机制）；Foundation Closure 后的正式 run 结果为 **PASS-CANDIDATE（exit 0）**，仅表示新报告与新候选基线一致，不表示相对历史诊断基线零退化。Coverage Accepted Baseline 已由 MD-01 接受（与正式候选对象/计数/身份一致）；Changed-code Gate 仍为 **UNCOVERED / exit 1**（一次性 M8-A 例外，不是 PASS）。

### 5.1 Ignore 豁免

**没有维护者明确批准，不得新增生产代码 Coverage Ignore。** 任何豁免必须登记精确文件与范围、原因、风险、已尝试方案、替代验证与维护者决定，并明确报告其影响。当前批准数为 **0**。

## 6. 测试质量（与覆盖率同等重要）

达到 100% 覆盖不等价于测试有效。M8-E 必须同时完成：

1. 高风险模块的 Oracle 完整性（admission、Stop/revocation、recovery 资格、approval 完整性、evidence causality、acceptance 资格、process ownership）；
2. 副作用 Oracle：拒绝路径必须断言"什么都没发生"；
3. 稳定错误码断言而非消息文本；
4. 对目标生产实现的直接测试而非 mock；
5. Mutation Testing 或等价反向对照，覆盖上述安全谓词。

当前审计结论见[M8 测试质量审计](./../reference/m8-test-quality-audit.md)：19 个代表性 mutant 中至少 4 个预测在 100% 覆盖率下存活，说明覆盖率闭合必须与质量整改同步进行。

## 7. G8-07 强制门槛

G8-07 必须同时满足：

- 四项 Product 100% + Engineering 100%（精确计数相等）；
- 完整源码统计范围、逐文件检查、未加载源码纳入分母；
- 同一候选源码身份；
- Coverage Merge 可验证；
- 平台专属分支得到真实测试；
- 无未经批准 Ignore；
- 无虚假四舍五入；
- 无测试弱化；
- 关键安全合同有真实 Oracle；
- 测试质量审计通过。

**100% 覆盖率不替代** E2P、Packed E3、真实 Chromium、原生 Sandbox、安全合同、独立审查或 M9 真实模型验收。也不得用覆盖率结果宣布所有业务交错状态均已验证。

## 8. CI 与成本纪律

- M8-A **不**启用 100% 硬阈值（存量缺口会让后续 CI 必然失败）。
- 启用：`pnpm test:coverage`（采集）+ `pnpm coverage:check`（范围完整性、未测量文件、未批准 Ignore、基线不退化）。
- Foundation Closure 期间继续沿用"覆盖率门禁与测试执行门禁分开报告"的口径；Run Identity 改造完成前，不得把旧报告重新赋予新源码身份。
- M8-E 结束时切换为 100% 强制门禁。
- 一次覆盖率运行可在最终树上同时承担覆盖率门禁与测试执行门禁，但必须分别报告两者的计数与判定；M8-A 的普通运行与覆盖率运行不是同一测试集合（见[证据索引 §8](./../reference/m8-evidence-index.md)），不得写成"实测结果一致"。但不得为节省时间取消必要测试。
- 任何优化不得遗漏测试或覆盖率分母；不得重新引入 OOM、Chrome 残留或无界进程启动。

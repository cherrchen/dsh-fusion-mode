# ADR-0040 — 跨平台与跨执行层正式覆盖率

- 状态：维护者已批准 CG-RDR-01～06，实施和验收见 [M8-D archived plan](../plans/completed/2026-12-08-m8-d-cross-platform-security-compatibility.md)
- 日期：2026-12-11
- 范围：M8-D-CG / M8D-F30

## 背景

Wave 12 的 Windows sealed Vitest Run 与 macOS control 均通过单次运行资格检查，但历史对象和变更覆盖率仍有缺口。不同平台能执行的源码路径不同，Vitest 还无法观察部分由 E2E 启动的独立进程。现有诊断合并保留这一限制。[Wave 12 记录](../reference/m8-d-wave2-implementation-log.md#19-wave-12-behavioral-closure-and-the-remaining-coverage-contract-blocker)

## 决策

| ID | 已批准合同 |
| --- | --- |
| CG-RDR-01 | 独立 sealed Run 和 Execution Layer 可组成 Formal Evidence Set。既有单次 Run 合同继续有效，普通 Merge 保持诊断用途。联合证据本身无基线接受资格。 |
| CG-RDR-02 | Incremental 和 Cumulative 各自使用统一完整的源码对象分母。四指标以整数比较，均须精确 100%。至少一份合法实际正命中覆盖一个对象。 |
| CG-RDR-03 | 平台执行义务独立于全局覆盖率。真实 OS 行为、OS 强制与源码命中分别验收。平台和场景须符合既有 M8-D 合同。 |
| CG-RDR-04 | Node 子进程以及需要时的 Chromium 可提交正式计数，前提是实际执行、采集及源码对象对应均可证明。强制崩溃保持原语义。未落盘的进程只保留行为证据。 |
| CG-RDR-05 | 保持 Accepted Baseline 与现有 11 项精确映射，继续验证目标身份与真实计数。明确的平台历史义务与全局历史比较同时适用。 |
| CG-RDR-06 | 先验证本地机制和负向矩阵，再执行实际 macOS、Linux、Windows Pilot。三平台 Pilot 通过后才能开始完整联合采集。 |

## 设计及验收

独立生成 provider 零命中 inventory，校验其覆盖声明的全部源码文件。输入必须与相同候选、源码指纹、Scope Policy、Resolved Scope 和 mapping 合同关联。保留每份输入的正命中来源。对于无法唯一映射的分支、生成代码或来源不明的报告，保留未验证状态。三类门禁分别验证正式证据资格、原生平台义务和真实对象覆盖率。

继续使用单个平台的 Vitest 作为全部覆盖义务会丢失跨平台与子进程执行事实。直接提升诊断合并资格无法证明完整对象分母、原生义务或每份输入的执行身份。本决策保留这两种既有入口，并增加独立的联合验收合同。

验收不得通过修改 Accepted Baseline、扩大排除范围、改写行指标或新增历史例外取得。正式覆盖率与 Runtime Safety 各自保留判定。

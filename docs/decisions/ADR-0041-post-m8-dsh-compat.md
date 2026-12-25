# ADR-0041：M8 后 DSH 0.3.0 兼容策略——首发前开发 Pin 与逐版实测提升

- 状态：已接受（维护者授权）
- 日期：2026-12-24
- 决策者：维护者授权，工程 Agent 实施

## 背景

M8-G 于 2026-12-24 完成并获维护者签收（G8 总体 = PASS WITH RECORDED LIMITATIONS）。项目仍为 `v0.0.0` 未发布；入口 `origin/main = 7d78a22347800a0735d308aa3b003f4f81aa8f52`。上游在 `0.2.2-rc.5` 之后发布了 `0.3.0-rc.1`～`0.3.0-rc.5`（npm 发布时间 2026-12-12 ～ 2026-12-23）。上游变更区间 `9c2670d3bce5275e0d1610272958121af87787bb` → `22a53e17f6b4c38096bfa655da76c46f2f9887b3` 至少包含三处本插件直接依赖的接缝变化：

- AgentLoop `appendUnstoredSuffix` 改用 SessionData；
- `inbox.restoreInterrupted` 将未打开 claim 按原顺序回队首并排除已排队 ID；
- `ToolExecutionInput.toolStep` 与父级 `ToolCallParent`。

这些接缝分别落在 SessionData/Store 写入权、claim 生命周期与 Tool/PTC 证据链上，属于兼容合同必须逐条实测的用户面。

## 决策

1. 维护者授权在首个正式发布（tag / Release / publish）之前完成 DSH `0.3.0` 线迁移全流程：开发 Pin 切换到 `0.3.0-rc.4` 做兼容性实测，候选期 peer/dev 声明同步指向 `0.3.0-rc.4`；`SUPPORTED_DSH_RELEASES` 在逐版实测证据齐备前不变。
2. `0.3.0-rc.1`～`0.3.0-rc.5` 逐版实测取得证据后，实测通过的版本按 verified-only 原则提升支持声明；本任务已授权该提升及随后的 commit / PR / 三平台 CI / 正式覆盖率与证据，不再需要另行审批，但每版证据缺一不可。
3. 目标不双维护 `0.2.2-rc.5` 与 `0.3.0-rc.x`：双维护将带来持续的双份接缝实测、双份兼容承诺与回归成本，SessionData/Store 写入权与 ToolStep/ToolCallParent 的接缝不兼容进一步放大该成本；支持矩阵收敛到 0.3.0 线的实测结果。
4. 保留 ADR-0033、DEC-M8F-01 与全部 M8 历史证据不变；不改业务/安全合同（Schema、Wire、Handoff、既有冻结不变量、UI-01～31 等冻结面）。

## 备选方案

- 双维护 `0.2.2-rc.5` 与 `0.3.0-rc.x`：因双份维护成本与上述接缝不兼容被否决——同一插件无法对两条上游线同时给出低成本的真实兼容承诺。
- 直接把 `0.3.0-rc.4` 写入 allowlist：逐版证据未取得前不成立——支持声明只能跟随实测结果（verified-only）。
- 维持 `0.2.2-rc.5` 开发 Pin 不动：首发将锚定在上游已被 0.3.0 线取代的基线上，且无法实测新接缝；被本授权替代。

## 后果

- 候选/迁移期开发树 pin `0.3.0-rc.4`（cordis `~4.2.1`、schemastery `~3.20.1`、release-age 精确排除），peer/dev 声明同步 `0.3.0-rc.4`；`SUPPORTED_DSH_RELEASES` 按 verified-only 原则逐版提升——`0.3.0-rc.4` 已凭本轮独立实测证据提升为 `['0.3.0-rc.4']`（证据见[兼容工作台账](../reference/post-m8-dsh-compat.md)），`rc.1`～`rc.3`/`rc.5` 未实测、不在 allowlist。
- M8 全部历史报告、Accepted Baseline（SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459`）、G8 判定与冻结合同不受影响；M8-G 测试/覆盖率结论不继承到 0.3.0 线。
- 每个 `0.3.0-rc.x` 的提升以该版独立实测证据为前提（verified-only promotion）；本 ADR 不构成对任何尚未实测版本的支持承诺。

## 相关文档

- [ADR-0033](./ADR-0033-dsh-rc5-minimum-compatibility-baseline.md) — 历史正式基线（`0.2.2-rc.5`，已退出正式支持）的决策；本 ADR 不改写其历史效力，`0.3.0-rc.4` 提升后由新基线承接。
- [实施计划](../plans/completed/2026-12-24-post-m8-dsh-compat.md)
- [兼容工作台账](../reference/post-m8-dsh-compat.md)
- [DSH 版本兼容矩阵](../reference/dsh-compatibility-matrix.md) — 现行支持合同唯一真源。

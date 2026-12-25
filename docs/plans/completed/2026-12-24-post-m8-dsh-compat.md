# Post-M8 DSH 0.3.0 兼容实测计划

> **2026-12-25 已完成并归档。** 五个精确版本、旧版持久化恢复、浏览器生命周期及三平台联合验证见[迁移台账](../../reference/post-m8-dsh-compat.md)。以下保留首轮计划和当时的进度快照。

> **2026-12-24 首轮记录。** Phase 1 完成（ADR-0041 / 本计划 / 台账建档，索引同步，`docs:check` PASS；`0.2.2-rc.5` 旧基线 capture 1/1 PASS）。Phase 2 完成：上游改名已按映射整改（`tool-executor-*` → `tool-registry-*` 等），`pnpm install` 解析成功，全树 `0.3.0-rc.4`（cordis `4.2.1` / schemastery `3.20.1` 单副本）；`--print-installed` 69/69 `0.3.0-rc.4`。Phase 3 的 **rc.4 车道**实测与提升完成（Phase 3 全量 = 逐接缝实测 + `rc.1`～`rc.5` 逐版矩阵，本计划仅 rc.4 车道收口）：7 个 TS 断点全部适配（session-store/session-data、`remote.models.catalog()`、`openWorkspace` 注入、primitives `src/client/`、PTC `inspect()`/`scriptedProviderJson`、ApprovalCard `useDocumentPortal`、roles 同名 section 守卫、service 发布前 provider 检查、verifiedSidekickHistory relay 通道）；e2e M4-headless 118/118、M5-headless 54/54（均源码目录安装、warn 候选车道）、M6-web 38/38（packed tarball、warn 候选车道）；legacy resume 探针 PASS（仅 Lead 会话）；`SUPPORTED_DSH_RELEASES` 已 verified-only 提升为 `['0.3.0-rc.4']`，接缝 2/3/7/9 为 PARTIAL；干净树严格复跑（`.work/post-m8-strict`，无 warn、无未跟踪 spec）install/compat:check/verify:all（275 文件 / 3891 passed / 1 skipped）/docs:check 全 PASS，证据 `evidence/post-m8-compat/strict-verify-all.log`。**未做**：`rc.1`～`rc.3`/`rc.5` 逐版实测矩阵；commit/PR、三平台 CI、正式 15-lane 覆盖率与证据已由 ADR-0041 授权但尚未执行。

## Goal

在首个正式发布前完成 DSH `0.3.0` 线迁移：固定旧基线证据、建立候选开发树、逐接缝实测 `0.3.0-rc.1`～`rc.5`，实测通过的版本按 verified-only 原则提升支持声明。本任务已授权迁移全流程（提升、commit、PR、三平台 CI、正式覆盖率与证据）（[ADR-0041](../../decisions/ADR-0041-post-m8-dsh-compat.md)）。

## Background

- M8-G = COMPLETED / MAINTAINER ACCEPTED（2026-12-24）；项目 `v0.0.0` 未发布。
- 上游在 `0.2.2-rc.5` 之后发布 `0.3.0-rc.1`～`rc.5`；变更区间 `9c2670d3bce5275e0d1610272958121af87787bb` → `22a53e17f6b4c38096bfa655da76c46f2f9887b3` 触及 SessionData/Store 写入权、claim 重排与 ToolStep/ToolCallParent 接缝。
- ADR-0041 授权首发前迁移至 `0.3.0` 线；目标不双维护 `0.2.2-rc.5`；不改业务/安全合同。

## Current State（首轮入口）

- 入口 `origin/main = 7d78a22347800a0735d308aa3b003f4f81aa8f52`（分支 `feat/dsh-0.3.0-compat`；工作树含本轮未提交改动，另有用户未跟踪 `tests/native/compat-capture.spec.ts`）。
- 现行支持声明已提升：`SUPPORTED_DSH_RELEASES = ['0.3.0-rc.4']`，peer/dev pin 同为 `0.3.0-rc.4`（支持合同唯一真源 = [dsh-compatibility-matrix.md](../../reference/dsh-compatibility-matrix.md)）；`rc.1`～`rc.3`/`rc.5` 未逐版实测、不在 allowlist。
- 历史测试/覆盖率权威 = [m8-g-final-report.md](../../reference/m8-g-final-report.md)：最终候选 `3fd5789ef1ff9533862b916408001f3e9aa90c1c`，Product 103/103、Engineering 92/92 exact 100%（15-lane `cca82be5…` PASS/ELIGIBLE）——**不继承**到本轮；Accepted Baseline SHA-256 `38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459` 不变。
- 探针资产：未跟踪 `tests/native/compat-capture.spec.ts`（不改动）；证据目录 `evidence/post-m8-compat/`（gitignored）。

## Scope

1. 旧基线（`0.2.2-rc.5`）真实快照留证；
2. 候选开发树准备（root + `packages/{bundle,host,client}` dev/peer pin + cordis `~4.2.1` + schemastery `~3.20.1` + release-age 精确排除 + 上游改名映射），`pnpm install` 解析；
3. `upgrade-dsh.mjs --print-installed` 与 `pnpm typecheck` 诊断留证；
4. 逐接缝 pending 台账（见[参考台账](../../reference/post-m8-dsh-compat.md)）；
5. 逐版（`0.3.0-rc.1`～`rc.5`）实测矩阵——实测通过的版本按 verified-only 原则提升。

## Non-goals

- 不做 M9 / EAR / 真实 tag / Release / publish；不改上游仓库；不发起付费或真实 provider 请求。
- 不在逐版实测证据齐备前把 `0.3.0-rc.x` 写入 `SUPPORTED_DSH_RELEASES`（verified-only）；peer/dev 声明已随候选安装同步为 `0.3.0-rc.4`。
- 不双维护 `0.2.2-rc.5`；不改业务/安全合同、Schema/Wire/Handoff、既有冻结不变量、UI-01～31。
- 不把 M8-G 覆盖率/测试结论继承为 `0.3.0` 线证据。

## Design

- 兼容面盘点沿用 [.agent/note/dsh-compat-contract.md](../../../.agent/note/dsh-compat-contract.md) 与 [dsh-compatibility-matrix.md](../../reference/dsh-compatibility-matrix.md) 的合同；候选树改 root + `packages/{bundle,host,client}` 的 dev/peer pin → `0.3.0-rc.4`、cordis `~4.2.1`、schemastery `~3.20.1` 与 release-age 精确排除（无 probe overrides）；`SUPPORTED_DSH_RELEASES` 不动——提升前门禁报非 PASS，仅探测车道可 `DSH_FUSION_PRESET_COMPAT=warn`。
- 候选树机制 = `scripts/upgrade-dsh.mjs 0.3.0-rc.4` 等价改写 + 上游改名映射：`dsh-tool-executor-{native,ptc}` → `dsh-tool-registry-{native,ptc}`（含 preset row id、bundle peer、compat 清单、spec 断言）；`dsh-tool-working-directory` 并入 `dsh-working-directory`；`dsh-client-ui-settings-{plugins,plugin-inventory}` 移除。保证单一 cordis/dsh/schemastery 副本。
- 旧基线留证：在 `0.2.2-rc.5` 安装树上运行未跟踪 `tests/native/compat-capture.spec.ts`，产物落 `evidence/post-m8-compat/old/`。
- 诊断留证：`--print-installed` 解析树 + `pnpm typecheck` 全部诊断写入 `evidence/post-m8-compat/`。

## Implementation

### Phase 1 — 文档与旧基线留证

- 建档 ADR-0041 / 本计划 / [post-m8-dsh-compat.md](../../reference/post-m8-dsh-compat.md) 台账；同步 plans/decisions/reference 三处双语索引。
- `pnpm exec vitest run tests/native/compat-capture.spec.ts`：PASS（1/1），`evidence/post-m8-compat/old/`（snapshot.json + state.sqlite + sessions/）已生成。

### Phase 2 — 候选开发树与诊断

- 改写 root `package.json` 与 `pnpm-workspace.yaml`（`scripts/upgrade-dsh.mjs 0.3.0-rc.4` 等价结果）；
- `pnpm install --no-frozen-lockfile --ignore-scripts` → `evidence/post-m8-compat/install-rc4.log`（PASS，19.4s）；
- `node scripts/upgrade-dsh.mjs --print-installed` → `evidence/post-m8-compat/print-installed-rc4.log`（69/69 `0.3.0-rc.4`，无 `0.2.2-rc.5`）；
- `pnpm typecheck` → `evidence/post-m8-compat/typecheck-rc4.log`（contracts PASS；host 4 错、client 3 错致 recursive fail；bundle 仅传递同错）+ 分包日志 `typecheck-client-rc4.log` / `typecheck-bundle-rc4.log`（失败属预期诊断输入，供设计使用）。

### Phase 3 — 逐接缝实测与逐版矩阵

- 按台账九个用户接缝逐条实测；`0.3.0-rc.1`～`rc.5` 逐版重复；
- 每版证据齐备后按 verified-only 原则提升（本任务已授权）；提升 = 改 allowlist + peers + 评审提交，随后完成 commit / PR / 三平台 CI / 正式覆盖率与证据。

## Validation

- compat-capture spec PASS 且 `old/` 产物完整；
- install 解析成功、无 mixed cordis/dsh 副本（`--print-installed` 全量 `0.3.0-rc.4` / cordis `4.2.1`）；
- typecheck 诊断已落盘并在台账记录失败面；
- `pnpm docs:check` 通过。

## Risks

- 上游改名/删除依赖导致解析失败——按约定报告而非猜测（已发生并已按映射整改）；
- `SUPPORTED_DSH_RELEASES`（rc.5）与候选 peer/dev pin（rc.4）漂移，门禁报非 PASS——属候选探测态预期，实测通过前不视为回归；
- typecheck 大面积失败是设计输入而非回归；不得为「变绿」修改业务代码。

## Documentation Impact

- 新增 ADR-0041、本计划、[post-m8-dsh-compat.md](../../reference/post-m8-dsh-compat.md)；同步 `docs/plans/README`、`docs/decisions/README`、`docs/reference/README` 及对应 `.en.md`。
- `docs/README.md` 与 `.agent/note/dsh-compat-contract.md` 的 pin 表述已随提升同步为 `0.3.0-rc.4`；后续逐版提升沿用同一同步规则。

## Completion Criteria

- 三份文档入库且索引同步、`pnpm docs:check` PASS；
- 旧基线快照留证完成；
- 候选树安装解析完成，`--print-installed` 与 typecheck 诊断落盘；
- 台账九接缝全部实测，`0.3.0-rc.1`～`rc.5` 逐版矩阵有证据；
- 实测通过的版本完成 verified-only 提升；迁移 commit / PR / 三平台 CI / 正式覆盖率与证据完成；
- 不改业务/安全合同、Schema/Wire/Handoff 与既有冻结不变量。

# 2026-11-28 文档迁移：dsh-fusion-preset 并入九分区文档系统

> 状态：已完成（2026-11-28）

## 背景

本仓库最初是 DSH 插件脚手架（`@dsh-electron/dsh-plugin-scaffold`），`docs/` 记录的是脚手架自身的需求、决策、路线图与工程流程。项目已定名为 `dsh-fusion-preset`，并收到四卷外部文档：需求基线与决策记录（RDR）、系统架构与接口设计（ADD）、实施路线图与验收、端到端追踪矩阵。

本次任务把四卷文档迁入脚手架的九分区文档系统，并清理脚手架自身的产品文档，使 `docs/` 只保留新项目的事实来源。代码、构建链与根级工程约定不在本次范围内。

## 目标与范围

**目标**

- 四卷文档按领域拆分到 `docs/requirements/`、`docs/architecture/`、`docs/roadmap/`、`docs/decisions/`、`docs/reference/`、`docs/development/`。
- 保留全部需求、决策、开放问题、里程碑与验收编号；修复拆分产生的交叉引用。
- 按文档系统规则补全 `docs/README.md` 与各分区 README 的双语版本。
- 删除脚手架产品文档，并修复根 README、AGENTS.md 与 `.agent/note/` 中指向被删文档的链接。

**非目标**

- 不实现插件、不改变构建/发布脚本，也不改变 DSH 兼容性判定逻辑（仅为删除失效文档引用而同步诊断文本、代码注释与对应测试断言）。
- 不把根 README、AGENTS.md、CHANGELOG 改写为 `dsh-fusion-preset` 的项目身份（本次仅修复失效链接）。
- 不创建计划中的实施期 ADR；未冻结的决策仍保留为候选。

## 迁移映射

| 原文档 | 目标位置 | 处理方式 |
| :--- | :--- | :--- |
| `01-requirements-and-decisions.md` §1～9、§11～14 | `docs/requirements/dsh-fusion-preset.md` | 保留需求、业务规则、开放问题、技术假设、风险与演进索引；原 §10 改为指向决策基线的索引 |
| `01-requirements-and-decisions.md` §10（DEC-001～048） | `docs/decisions/ADR-0001-dsh-fusion-preset-decision-baseline.md` | 按 ADR 结构固化为立项决策基线，保留完整决策表与效力状态 |
| `02-architecture-design.md` | `docs/architecture/dsh-fusion-preset.md` | 作为目标架构设计（未实现）；修正需求/决策/路线图链接 |
| `03-roadmap-and-acceptance.md` §2～3 | `docs/requirements/dsh-fusion-preset-acceptance.md` | 功能验收 AC-01～18 与安全门槛 S-01～08 |
| `03-roadmap-and-acceptance.md` §1、§4.1～4.2 | `docs/roadmap/README.md` | 里程碑 M1～M9、阶段门槛 G1～G9、ADR 计划与立项待确认事项；新增进度总账 |
| `03-roadmap-and-acceptance.md` §4.3 | `docs/development/implementation-workflow.md` | 执行纪律、E0～E4 验证层级与证据归档 |
| `04-traceability-matrix.md` | `docs/reference/dsh-fusion-preset-traceability.md` | 追踪矩阵，补充需求/决策/验收/路线图来源链接 |
| 压缩包 `README.md` | `docs/README.md` | 重写为九分区导航、阅读顺序与项目边界 |

## 清理的脚手架文档

- `docs/requirements/dsh-plugin-scaffold.md`
- `docs/roadmap/README.md`（旧总账，已整体替换）
- `docs/plans/completed/2026-10-20-dsh-plugin-scaffold.md`
- `docs/decisions/ADR-0001-dsh-compat-contract.md`、`ADR-0002-upstream-coupling-policy.md`
- `docs/reference/dsh-plugin-bundle.md`
- `docs/development/plugin-development-workflow.md`、`release-workflow.md`
- `docs/troubleshooting/client-bundle-not-in-boot-graph.md`、`unsupported-dsh-release.md`
- `docs/guide/` 中脚手架用户指南正文（保留目录与指南定位说明）
- 各分区 README 中指向上述文档的“当前状态”条目

文档系统规则（`.agent/skills/documentation/SKILL.md`、`.agent/templates/`、`scripts/check-docs.mjs`）保留不变。

## 失效引用修复

删除文档后，代码与 CI 中仍有指向它们的路径。为避免用户按诊断信息找不到文档，做了最小同步：

- `src/compat/dsh-version.ts` — 不支持版本时的诊断提示改为指向包 README 的支持矩阵；判定与消息结构不变。
- `tests/compat.spec.ts` — 同步上述消息断言。
- `scripts/check-dsh-compat.mjs`、`.github/workflows/ci.yml`、`.github/workflows/upgrade.yml`、`pnpm-workspace.yaml` — 注释指向 `AGENTS.md` 中的兼容性门禁不变量。
- `README.md` / `README.en.md`、`AGENTS.md`、`.agent/note/dsh-compat-contract*.md` — 删除或重定向指向已删文档的链接，保留原有叙述。

## 验证

- `pnpm docs:check` 通过：双语 README 配对、链接有效、无绝对路径、ADR 命名合规、docs 分区完整、路线图总账存在。
- `pnpm build` 与 `pnpm test` 通过（39 passed，1 skipped），确认诊断文本与测试断言同步；`pnpm compat:check`、`pnpm lint` 通过。
- 全仓库检索确认无 `dsh-plugin-scaffold` 文档残留路径与失效引用（本记录的“清理的脚手架文档”清单除外）。
- 迁移后编号完整性：REQ-001～018、DEC-001～048、OQ-001～027、M1～M9、G1～G9、AC-01～18、S-01～08 全部可在新文档中定位。

## 后续

- 2026-11-28：工程结构与 DSH 基线由[项目初始化计划](./2026-11-28-monorepo-and-dsh-baseline.md)调整。

根 README、AGENTS.md、CHANGELOG 当时仍描述脚手架身份，且 `src/` 尚未按 `dsh-fusion-preset` 实现；项目身份与包名的统一由后续的[项目更名计划](./2026-11-28-project-rename.md)完成。协作行为本身仍待 M1 立项后的实施计划推进。

<div align="center">

# 安全政策

中文 | [English](./SECURITY.en.md)

</div>

## 报告漏洞

**请勿在公开 Issue 中披露漏洞细节。**

- 首选：通过本仓库 GitHub 页面的 **Security → Report a vulnerability** 私密通道提交（如该入口可见）。
- 备选：开一个不含任何技术细节、复现步骤或受影响代码路径的公开 Issue，仅说明"希望就安全问题私下联系"，维护者会建立私密通道。

报告时请尽量包含：受影响版本、触发条件概述、影响面评估。维护者会在能力范围内尽快确认接收；这是一个单人维护的预发布项目，不承诺固定响应时限，但所有报告都会被认真阅读。

## 支持范围

- 仅最新发布版本接受安全修复；预发布阶段（`0.0.x`）不存在回溯维护的旧版本线。
- 本政策覆盖 `dsh-fusion-preset` 插件自身的代码与发布供应链（tarball 内容、release workflow、artifact 身份链）。
- **不覆盖**上游 DSH 宿主及其依赖树的漏洞：插件的 peer 依赖由宿主应用提供，其安全问题应向 DSH 上游报告。本仓库的漏洞审计通道（`security/audit-exceptions.json`、三层分级门禁与 `.github/workflows/security-audit.yml` 每周定时审计）会持续跟踪上游 advisories 并在发布门禁中显式裁决，但修复责任在上游。

## 供应链安全机制

本仓库的发布工程包含以下可验证机制（M8-F 起）：发布 artifact 的 SHA-256/SHA-512 身份链与 machine-checkable receipt、npm trusted publishing (OIDC) + provenance、CycloneDX SBOM、NOTICE 许可证清单、三层分级漏洞审计门禁。发布验证证据随各里程碑报告归档于 `docs/reference/`。

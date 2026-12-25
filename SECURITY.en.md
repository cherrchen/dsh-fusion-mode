<div align="center">

# Security Policy

[中文](./SECURITY.md) | English

</div>

## Reporting a Vulnerability

**Please do not disclose vulnerability details in public issues.**

- Preferred: use the **Security → Report a vulnerability** private channel on this repository's GitHub page (if visible).
- Fallback: open a public issue containing no technical details, reproduction steps, or affected code paths — state only that you would like a private channel for a security matter, and the maintainer will establish one.

Please include when reporting: affected versions, a summary of trigger conditions, and an impact assessment. The maintainer will acknowledge reports as capacity allows; this is a single-maintainer pre-release project with no fixed response-time commitment, but every report is read carefully.

## Scope

- Only the latest published version receives security fixes; in the pre-release phase (`0.0.x`) there are no back-maintained older version lines.
- This policy covers the `dsh-fusion-preset` plugin's own code and release supply chain (tarball contents, release workflow, artifact identity chain).
- It does **not** cover vulnerabilities in the upstream DSH host or its dependency tree: the plugin's peer dependencies are provided by the host application, and their security issues should be reported to the DSH upstream. This repository's vulnerability audit channel (`security/audit-exceptions.json`, the tiered gate, and the weekly scheduled audit in `.github/workflows/security-audit.yml`) continuously tracks upstream advisories and adjudicates them explicitly at the release gate, but the fix responsibility remains upstream.

## Supply Chain Mechanisms

The release engineering of this repository includes the following verifiable mechanisms (from M8-F): SHA-256/SHA-512 artifact identity chain with a machine-checkable receipt, npm trusted publishing (OIDC) with provenance, CycloneDX SBOM, NOTICE license inventory, and the tiered vulnerability audit gate. Release verification evidence is archived with each milestone report under `docs/reference/`.

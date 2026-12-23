<div align="center">

# Development

[中文](./README.md) | English

</div>

- [Low-memory build and release pipeline](./build-pipeline.md): JS bundling plus modular tsc declaration assembly, a serial low-memory build, the declaration closure, and the independent-consumer type gate.
- [Release process](./release-process.en.md): the tag-driven single-artifact release pipeline, the first-release bootstrap, trusted publisher configuration, idempotent recovery and failure handling.

## What Belongs Here

- Environment setup;
- Development workflow;
- Testing;
- Linting;
- Formatting;
- Build;
- Release;
- Debugging.

## What Does Not Belong Here

- Stable technical reference (goes to `../reference/`);
- Requirements, architecture, or plans.

## Current State

- [implementation-workflow.md](./implementation-workflow.md) — implementation and verification workflow from M1 onward: context alignment, tests first, E0–E4 layered regression, evidence archiving, proposal on blockers, and repository gates.

Build, test, and pack gates follow the `package.json` scripts; the full gate order is in the top-level [`AGENTS.md`](../../AGENTS.md).

## Established Tooling Facts

- Package manager: pnpm (`11.25.0`).
- Language and build: TypeScript (strict, separate host/client faces) + tsdown (per-entry ESM bundle).
- Gates: oxlint, `tsc --noEmit`, vitest, the composition smoke, the pack gate, the documentation check, the compatibility-contract check.

## Documentation Check

Project documentation must satisfy the structural and consistency rules defined in this repository.

The package scripts are already initialized; run:

```bash
pnpm docs:check
```

For the full documentation maintenance rules, see the [`Documentation Skill`](../../.agent/skills/documentation/SKILL.md).

## Naming Convention

Use lowercase kebab-case, for example:

```text
<topic>.md
```

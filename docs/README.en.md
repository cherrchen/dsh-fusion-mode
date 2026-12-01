<div align="center">

# Project Documentation

[中文](./README.md) | English

</div>

This directory holds the long-term documentation and engineering knowledge for `dsh-fusion-mode`. The documentation baseline, engineering initialization, and **M1 through M7** are complete: M1 verified the independent Fusion preset and native PTC integration; M2 delivered a Lead-Session-scoped private SQLite domain authority with transactions/command queue, handoff/effect journal, idempotency, and conservative recovery; M3 delivered the native dual-agent main chain, same-batch native resume, and schema v3; M4 delivered communication-pool search/query, the raw tool-evidence index (schema v4), joint Continuation submission and Fresh/Continue resolution, the Lead repair supplement and activation context snapshot, and dual-role native Compaction, with G4 passed with explicit limitations; M5 delivered the plugin-owned Global Plan, versioned criteria with immutable plan/batch revision snapshots, formal batch definitions with immutable delegation snapshots, task progress that never wakes the Lead, formal batch acceptance over criteria results and real raw tool evidence with persisted failures, Lead self-repair with a repair supplement and same-batch rework of the original Sidekick, global acceptance independent of batch passes, a bounded lightweight path for simple tasks, schema v5, and the PF-05/PF-06 fixes, with G5 passed with explicit limitations; M6 delivered user control through the authenticated native command path (Stop/Pause/Steering), independent Sidekick approval holding and trusted two-phase decisions, conservative recovery cases, the deterministic event-driven runtime fallback, the low-memory modular-declaration build, and macOS non-nested sandbox safety evidence, with G6 passed with explicit limitations; M7 delivered the formal dual-role client, then closed the remaining review findings through M7-IRF and **M7 Final Closeout (FC-01–07, 2026-12-01)**, producing candidate `54542d06…` (439,745 B / 111 members). G6 = PASS WITH LIMITATIONS; G7 Implementation Verdict = PASS and G7 Maintainer Acceptance = PENDING FINAL REVIEW (the non-nested native-sandbox item was closed by external validation on 2026-12-01, 46/46); other-platform sandbox coverage belongs to M8 and real-model calibration to M9.

## Documentation Map

| Directory | Purpose |
| --- | --- |
| [`roadmap/`](./roadmap/README.md) | Cross-version roadmap, milestone status, version numbering rules, and progress ledger (single source of truth) |
| [`requirements/`](./requirements/README.md) | Product, functional, and non-functional requirements, plus functional and security acceptance criteria |
| [`architecture/`](./architecture/README.md) | Target architecture, subsystem design, and interface contracts |
| [`decisions/`](./decisions/README.md) | Architecture Decision Records (including the project decision baseline) |
| [`plans/`](./plans/README.md) | Active and completed single-task implementation plans |
| [`development/`](./development/README.md) | Development and implementation workflow, verification levels, and engineering practices |
| [`guide/`](./guide/README.md) | User guide: operational detail and semantics the top-level README omits |
| [`reference/`](./reference/README.md) | Stable technical reference (currently the compatibility matrix and the requirement/decision/acceptance traceability matrix) |
| [`troubleshooting/`](./troubleshooting/README.md) | Known issues, diagnostics, and solutions |

## Current Documents

| Document | Location |
| --- | --- |
| Roadmap and progress ledger (M1–M9, G1–G9) | [`roadmap/README.md`](./roadmap/README.md) |
| Requirements baseline (REQ / BR / NFR / OQ / ASM / RSK / DEP) | [`requirements/dsh-fusion-mode.md`](./requirements/dsh-fusion-mode.md) |
| Acceptance criteria (AC-01–24, S-01–10, G7 details) | [`requirements/dsh-fusion-mode-acceptance.md`](./requirements/dsh-fusion-mode-acceptance.md) |
| M7 UI/UX design specification (product design, not implemented) | [`requirements/m7-client-ui-design.md`](./requirements/m7-client-ui-design.md) |
| System architecture and interface design (ADD) | [`architecture/dsh-fusion-mode.md`](./architecture/dsh-fusion-mode.md) |
| Project decision baseline (DEC-001–048) | [`decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md`](./decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md) |
| M2 state, SQLite schema, and transaction contract | [`reference/m2-state-schema.md`](./reference/m2-state-schema.md) |
| M2 verification report and evidence index | [`reference/m2-verification-report.md`](./reference/m2-verification-report.md) / [`reference/m2-evidence-index.md`](./reference/m2-evidence-index.md) |
| M4 state, SQLite v4 schema, and scope-bound reference contract | [`reference/m4-state-schema.md`](./reference/m4-state-schema.md) |
| M4 verification report and evidence index | [`reference/m4-verification-report.md`](./reference/m4-verification-report.md) / [`reference/m4-evidence-index.md`](./reference/m4-evidence-index.md) |
| M5 state, SQLite v5 schema, and plan/batch/acceptance contract | [`reference/m5-state-schema.md`](./reference/m5-state-schema.md) |
| M5 verification report and evidence index | [`reference/m5-verification-report.md`](./reference/m5-verification-report.md) / [`reference/m5-evidence-index.md`](./reference/m5-evidence-index.md) |
| M6 state, control/approval schema, and convergence contract | [`reference/m6-state-schema.md`](./reference/m6-state-schema.md) |
| M6 verification report and evidence index | [`reference/m6-verification-report.md`](./reference/m6-verification-report.md) / [`reference/m6-evidence-index.md`](./reference/m6-evidence-index.md) |
| M6 implementation plan | [`plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md`](./plans/completed/2026-11-29-m6-user-control-approval-runtime-fallback.md) |
| DSH compatibility matrix | [`reference/dsh-compatibility-matrix.md`](./reference/dsh-compatibility-matrix.md) |
| Requirement, decision, and milestone traceability matrix | [`reference/dsh-fusion-mode-traceability.md`](./reference/dsh-fusion-mode-traceability.md) |
| Implementation and verification workflow | [`development/implementation-workflow.md`](./development/implementation-workflow.md) |
| Low-memory build and release pipeline | [`development/build-pipeline.md`](./development/build-pipeline.md) |
| Documentation migration record | [`plans/completed/2026-11-28-docs-migration.md`](./plans/completed/2026-11-28-docs-migration.md) |

## Suggested Reading Order

For a first pass, read **requirements baseline → traceability matrix → system architecture → acceptance criteria → roadmap**. During day-to-day development and review, start from the traceability matrix to locate the relevant `REQ`, `DEC`, `OQ`, `M`, or `AC` items.

## Current Boundaries and Status

- **Technical baseline**: minimum supported release and development pin are both DSH `0.2.2-rc.5`; the engineering layout is a four-package pnpm workspace (`contracts` / `host` / `client` / `bundle`) publishing only `dsh-fusion-mode`. Verified scope, evidence, and limits are in the [compatibility matrix](./reference/dsh-compatibility-matrix.md). The plugin tool names, TypeScript types, and database tables in these documents are engineering design contracts, not official built-in DSH API signatures; verify them against the pinned source before implementing.
- **Verified vs. unverified boundary**: M1 measured the independent Fusion preset, the native PTC tool surface, Sidekick approval (native `ask` restoration), overall Stop, activation prebinding, and two-phase handoff termination; M2 measured the transactional domain authority, migrations/fault injection, Session isolation, idempotency, and cross-process recovery; M3 measured the native dual-agent main chain, multiple Activations, five handoff kinds, independent routing, and the single-writer lock; M4 measured communication-pool search/query, the raw tool-evidence index, joint Continuation submission and Fresh/Continue resolution, the Lead repair supplement and activation context snapshot, and dual-role native Compaction; M5 measured the plugin-owned Global Plan, versioned criteria with immutable revision snapshots, formal batch definitions with immutable delegation snapshots, task progress that never wakes the Lead, formal batch acceptance over criteria results and real raw tool evidence, Lead self-repair with a repair supplement and same-batch rework of the original Sidekick, global acceptance independent of batch passes, and the bounded lightweight path, plus schema v5 and the PF-05/PF-06 fixes; M6 measured user control through the authenticated native command path (Stop/Pause/Steering), independent Sidekick approval holding with trusted two-phase decisions, conservative recovery cases with exact state-version confirmation, the deterministic event-driven runtime fallback, the low-memory modular-declaration build, and non-nested macOS `workspace-write` sandbox enforcement, plus schema v6 and the PF-07/PF-08 fixes. Still unverified/unimplemented: approval productization as a formal UI, other-platform sandbox coverage, release-grade security acceptance, and real-model behavior (M7–M9).
- **Open project decisions**: governance and module owners, history retention periods, real-model test budget and release support matrix. M7 UI product decisions are agreed; native extension seams remain to be verified.
- **No upstream changes**: all deliverables are external DSH plugins/bundles; no package in the `deepseek-harness` repository may be modified.

## Core Principles

### Single Source of Truth

Do not maintain the same project fact independently in multiple documents. Link to the canonical source: decision bodies live in `decisions/`, requirements and open questions in `requirements/`, milestone status in `roadmap/README.md`, and acceptance items in the acceptance criteria.

### Separate Current Facts from Future Design

The currently implemented state must be distinguished from proposals and target designs. M1–M6 have implementation evidence; M7 target interfaces are not shipped capabilities.

### Documentation Evolves with Code

When an implementation change invalidates documented facts, update the documentation in the same change.

### Record Important Decisions

Important architecture and engineering decisions are recorded in `decisions/`. The 48 product and core architecture decisions from the project-approval stage are fixed as [ADR-0001](./decisions/ADR-0001-dsh-fusion-mode-decision-baseline.md); implementation-phase decisions will be recorded as separate ADRs following the [roadmap](./roadmap/README.md) plan.

### Preserve Development Plans

Large development tasks use `plans/active/`; once a task is completed, move its plan to `plans/completed/` instead of deleting it.

## Language

Chinese is the primary documentation language.

Every README is maintained in two versions:

- `README.md`
- `README.en.md`

`README.md` is the canonical Chinese version. When updating either version, check whether the other needs to be synchronized; in case of conflict, the Chinese version prevails.

<div align="center">

# Project Documentation

[中文](./README.md) | English

</div>

This directory holds the long-term documentation and engineering knowledge for `dsh-fusion-mode`. The maintainer accepted M1–M7 on 2026-12-03. M8-A (Foundation & Capability Audit + Foundation Closure) = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS** (2026-12-03); External Validation = **PASS WITH LIMITATIONS**, Implementation Review = **ACCEPTED**, Coverage Accepted Baseline = **ACCEPTED**, plan archived; the consolidated entry is the [M8-A consolidated report](./reference/m8-a-final-report.md). The M8-B1 target architecture = **MAPPING A ACCEPTED** (Native Lead Authority + Fusion Sidekick Authority, [ADR-0037](./decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)); M8-B1-PRE = **COMPLETED / PASS WITH LIMITATIONS** (see the [M8-B1-PRE report](./reference/m8-b1-preflight-report.md); B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**; B1-B–E = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS** (final formal run `91427446…`; B1-D = COMPLETED WITH DEFERRED REMEDIATION; M8B1-D-F01 / mandatory M8-B3 remediation; plan archived); Composer Fork = SUPERSEDED; MSF-B = VERIFIED FALLBACK; Virtual Fusion Model = REJECTED), M8-B2 = **COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS** (2026-12-06; DEC-B2-01–06; B2-A/B = PASS; B2-C = PASS WITH APPROVED EVIDENCE BOUNDARY; B2-D = COMPLETED WITH DEFERRED REMEDIATION; B2-E = COMPLETED WITH EXPLICIT DEFERRED OBLIGATIONS; M8B2-D-F01 = OPEN / mandatory M8-B3 remediation; see the [M8-B2 verification report](./reference/m8-b2-verification-report.md)); M8-B3–G = **NOT STARTED / NOT AUTHORIZED**. Milestone and release status live only in the [roadmap](./roadmap/README.en.md); [final maintainer acceptance](./reference/cmrr-verification-report.md#104-维护者最终签收) records the M1–M7 acceptance identity.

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
| [`reference/`](./reference/README.md) | Stable technical reference, verification reports, evidence navigation, and thematic authorities (including full M8-A navigation) |
| [`troubleshooting/`](./troubleshooting/README.md) | Known issues, diagnostics, and solutions |

## Current Documents

| Document | Location |
| --- | --- |
| Roadmap and progress ledger (M1–M9, G1–G9) | [`roadmap/README.md`](./roadmap/README.md) |
| Requirements baseline (REQ / BR / NFR / OQ / ASM / RSK / DEP) | [`requirements/dsh-fusion-mode.md`](./requirements/dsh-fusion-mode.md) |
| Acceptance criteria (AC-01–24, S-01–10, G7 details) | [`requirements/dsh-fusion-mode-acceptance.md`](./requirements/dsh-fusion-mode-acceptance.md) |
| M8 Native UI Conformance requirements (UI-C01–07) | [`requirements/m8-native-ui-conformance.md`](./requirements/m8-native-ui-conformance.md) |
| M7 UI/UX design specification (implemented; G7 = PASS) | [`requirements/m7-client-ui-design.md`](./requirements/m7-client-ui-design.md) |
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
| **M8-A consolidated entry (audit + Closure + final validation)** | [`reference/m8-a-final-report.md`](./reference/m8-a-final-report.md) |
| M8-A verification reports (initial audit / Closure / final independent validation) | [`reference/m8-foundation-verification-report.md`](./reference/m8-foundation-verification-report.md) / [`reference/m8-a-foundation-closure-report.md`](./reference/m8-a-foundation-closure-report.md) / [`reference/m8-a-final-independent-validation-report.md`](./reference/m8-a-final-independent-validation-report.md) |
| M8-A unified evidence navigation and findings | [`reference/m8-evidence-index.md`](./reference/m8-evidence-index.md) / [`reference/m8-a-foundation-closure-finding-ledger.md`](./reference/m8-a-foundation-closure-finding-ledger.md) |
| M8 technical design, UI Conformance, and coverage requirements | [`architecture/m8-technical-design.md`](./architecture/m8-technical-design.md) / [`requirements/m8-native-ui-conformance.md`](./requirements/m8-native-ui-conformance.md) / [`requirements/m8-test-coverage-quality.md`](./requirements/m8-test-coverage-quality.md) |
| M8-A thematic authorities (capability/visual/performance/coverage/quality/platform/SP-01/H07) | See the [Reference index](./reference/README.en.md#m8-a-documentation-navigation) |
| M8-A plans (initial audit and Closure both archived) | [`plans/completed/2026-12-03-m8-a-foundation-capability-audit.md`](./plans/completed/2026-12-03-m8-a-foundation-capability-audit.md) / [`plans/completed/2026-12-03-m8-a-foundation-closure.md`](./plans/completed/2026-12-03-m8-a-foundation-closure.md) |
| Documentation migration record | [`plans/completed/2026-11-28-docs-migration.md`](./plans/completed/2026-11-28-docs-migration.md) |

## Suggested Reading Order

For a first pass, read **requirements baseline → traceability matrix → system architecture → acceptance criteria → roadmap**. During day-to-day development and review, start from the traceability matrix to locate the relevant `REQ`, `DEC`, `OQ`, `M`, or `AC` items.

## Current Boundaries and Status

- **Technical baseline**: minimum supported release and development pin are both DSH `0.2.2-rc.5`; the engineering layout is a four-package pnpm workspace (`contracts` / `host` / `client` / `bundle`) publishing only `dsh-fusion-mode`. Verified scope, evidence, and limits are in the [compatibility matrix](./reference/dsh-compatibility-matrix.md). The plugin tool names, TypeScript types, and database tables in these documents are engineering design contracts, not official built-in DSH API signatures; verify them against the pinned source before implementing.
- **Verified vs. unverified boundary**: M1 measured the independent Fusion preset, the native PTC tool surface, Sidekick approval (native `ask` restoration), overall Stop, activation prebinding, and two-phase handoff termination; M2 measured the transactional domain authority, migrations/fault injection, Session isolation, idempotency, and cross-process recovery; M3 measured the native dual-agent main chain, multiple Activations, five handoff kinds, independent routing, and the single-writer lock; M4 measured communication-pool search/query, the raw tool-evidence index, joint Continuation submission and Fresh/Continue resolution, the Lead repair supplement and activation context snapshot, and dual-role native Compaction; M5 measured the plugin-owned Global Plan, versioned criteria with immutable revision snapshots, formal batch definitions with immutable delegation snapshots, task progress that never wakes the Lead, formal batch acceptance over criteria results and real raw tool evidence, Lead self-repair with a repair supplement and same-batch rework of the original Sidekick, global acceptance independent of batch passes, and the bounded lightweight path, plus schema v5 and the PF-05/PF-06 fixes; M6 measured user control, independent approval, Stop/Pause/Steering, conservative recovery, the runtime fallback, and non-nested macOS sandbox enforcement; M7 measured the formal dual-role workbench/history/lifecycle, informed approvals, Recovery, Handoff/Plan, model configuration/statistics, and the formal packed E3, with external validation covering non-nested `workspace-write` and uninstall. Still unverified/unimplemented: other-platform sandbox coverage, release-grade security acceptance, and real-model behavior (M8–M9).
- **Open items**: governance and module owners, history retention periods, real-model test budget and release support matrix. M7 UI product decisions and native seams are verified (G7 = PASS). M8-A = **MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**; Coverage Accepted Baseline = **ACCEPTED**; the M8-B1 target architecture = **MAPPING A ACCEPTED** ([ADR-0037](./decisions/ADR-0037-native-lead-authority-and-sidekick-slot-composition.md)), B1-PRE = **COMPLETED / PASS WITH LIMITATIONS** (B1-A = **COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS**; report: [reference/m8-b1-preflight-report.md](./reference/m8-b1-preflight-report.md)); SP-01's Configuration Authority = **NOT SINGLE AUTHORITY (negative finding retained)**; visual reference = ACCEPTED AS FOUNDATION, final UI acceptance = DEFERRED TO M8-B. Changed-code Gate = UNCOVERED (M8-A-only exception); **M8A-V10-F1 = CLOSED** (real packed Host + Chromium Pause/Resume trusted-click chain + next real request + M6 pause convergence; see [m8-b1-fr-final-closure-report](./reference/m8-b1-fr-final-closure-report.md) §4.2); G8 = NOT RUN, Release Readiness = NOT READY, Project Version `v0.0.0`.
- **No upstream changes**: all deliverables are external DSH plugins/bundles; no package in the `deepseek-harness` repository may be modified.

## Core Principles

### Single Source of Truth

Do not maintain the same project fact independently in multiple documents. Link to the canonical source: decision bodies live in `decisions/`, requirements and open questions in `requirements/`, milestone status in `roadmap/README.md`, and acceptance items in the acceptance criteria.

### Separate Current Facts from Future Design

The currently implemented state must be distinguished from proposals and target designs. M1–M7 have implementation evidence; M8/M9 target interfaces are not shipped capabilities.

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

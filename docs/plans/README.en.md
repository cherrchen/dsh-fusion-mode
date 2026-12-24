<div align="center">

# Plans

[中文](./README.md) | English

</div>

## What Belongs Here

Implementation designs and execution plans for **individual, concrete tasks** only, such as:

- A single feature;
- A module refactor;
- A migration;
- An architectural change.

## Directory Layout

```text
active/     per-task plans that are in progress or not yet started
completed/  completed and archived per-task plans
```

Once a task is finished and verified, move its plan from `active/` to `completed/`:

```text
active/
→
completed/
```

Plans with long-term reference value should not be deleted.

## What Does Not Belong Here

- **Cross-version roadmaps, milestone schedules, or progress ledgers** (the Single Source of Truth is [`../roadmap/README.md`](../roadmap/README.md); never maintain them under `docs/plans/`);
- Scratch TODOs for small tasks;
- Abandoned drafts with no reference value (just delete those);
- Formal design documents (goes to `../architecture/`, or use `../../.agent/templates/design.md`).

## Current State

active:

- [2026-12-24-post-m8-dsh-compat.md](./active/2026-12-24-post-m8-dsh-compat.md) — Post-M8 DSH 0.3.0 compatibility plan (Chinese canonical): legacy-baseline capture, the `0.3.0-rc.4` candidate dev tree, the per-seam ledger and the per-version matrix; authorized by [ADR-0041](../decisions/ADR-0041-post-m8-dsh-compat.md); IN PROGRESS.

completed:

- [2026-12-24-m8-g-integrated-acceptance.md](./completed/2026-12-24-m8-g-integrated-acceptance.md) — M8-G: Integrated Acceptance & G8 implementation plan; **COMPLETED / MAINTAINER ACCEPTED (2026-12-24)**; G8-03 = PASS / MAINTAINER VISUAL SIGN-OFF (2026-12-24); G8 overall = PASS WITH RECORDED LIMITATIONS; real tag / Release / publish and M9 remain DEFERRED / NOT AUTHORIZED, E4 NOT RUN; archived.
- [2026-12-22-m8-f-release-engineering.md](./completed/2026-12-22-m8-f-release-engineering.md) — M8-F: Release Engineering & Supply Chain implementation plan; companion to the [M8F-RDR decision package](../reference/m8-f-release-decision-package.md); **COMPLETED / MAINTAINER ACCEPTED (2026-12-24)**; Phases 1–8 plus independent-review remediation complete, recovery matrix 15/15, E4 NOT RUN, real tags / Releases / publishing remain unauthorized; archived.
- [2026-12-08-m8-c-runtime-resource-optimization.md](./completed/2026-12-08-m8-c-runtime-resource-optimization.md) — M8-C: Runtime & Resource Optimization (M8-DEBT-01/02 = CLOSED; native subagent lifecycle fix; formal coverage / engineering / packed candidate PASS; M8-C = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS, 2026-12-08; archived).
- [2026-12-06-m8-b3-native-workbench-handoff-final-ui.md](./completed/2026-12-06-m8-b3-native-workbench-handoff-final-ui.md) — M8-B3: native workbench, trusted internal delegation, seven handoff kinds, mandatory M8B1-D-F01 / M8B2-D-F01 remediation, real Agent Team TeamBoard compatibility, and the final UI / coverage / engineering-gate integration; M8-B3-FR-Closeout = COMPLETED, Final M8-B UI Acceptance = ACCEPTED (2026-12-07), M8B1-D-F01 / M8B2-D-F01 = CLOSED, and the authorized commit/push was executed; archived.
- [2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md](./completed/2026-12-05-m8-b2-native-approval-recovery-plan-statistics.md) — M8-B2: Native Approval / Recovery / Global Plan / Statistics integration (B2-A–E); M8-B2 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS; M8B2-D-F01 OPEN (M8-B3 mandatory remediation); archived.
- [2026-12-05-m8-b1-b-e-native-integration.md](./completed/2026-12-05-m8-b1-b-e-native-integration.md) — M8-B1-B/C/D/E: Native Fusion Integration & Lifecycle Completion (B1-B/C/D/E + F1-Closure + FR + CRG-01–07; M8-B1 = COMPLETED / ACCEPTED WITH EXPLICIT DEFERRED OBLIGATIONS; M8B1-D-F01 deferred / M8-B3 mandatory remediation). Archived.
- [2026-12-05-m8-b1-a-closeout.md](./completed/2026-12-05-m8-b1-a-closeout.md) — M8-B1-A-Closeout: Initialization Correctness & Persistence Recovery (COMPLETED / ACCEPTED WITH RECORDED LIMITATIONS).
- [2026-12-04-m8-b1-a-native-lead-authority.md](./completed/2026-12-04-m8-b1-a-native-lead-authority.md) — M8-B1-A: Native Lead Authority & Persistence implementation; B1-A = COMPLETED / MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS; B1-B–E = NOT STARTED / NOT AUTHORIZED. Archived.
- [2026-12-04-m8-b1-preflight.md](./completed/2026-12-04-m8-b1-preflight.md) — M8-B1-PRE: Composer-fork feasibility plus the AUTH/MSF/MSF-10b/MSF-14 supplements and the final Mapping A architecture selection; M8-B1-PRE = COMPLETED / PASS WITH LIMITATIONS; Mapping A = ACCEPTED (ADR-0037, DEC-A1–A7); B1-A–E = NOT STARTED. Archived.
- [2026-12-03-m8-a-foundation-closure.md](./completed/2026-12-03-m8-a-foundation-closure.md) — M8-A Foundation Closure (FC-01–09 + FC-Final): executed, finally independently validated and maintainer-accepted (M8-A = MAINTAINER ACCEPTED WITH RECORDED LIMITATIONS; Coverage Accepted Baseline = ACCEPTED; visual reference = ACCEPTED AS FOUNDATION; M8-B1 architecture changed to the Composer Selective Native Fork); archived.
- [2026-12-03-m8-a-foundation-capability-audit.md](./completed/2026-12-03-m8-a-foundation-capability-audit.md) — M8-A initial Foundation & Capability Audit (A-01–09): capability matrix, visual baseline, performance baseline, coverage infrastructure, platform/release audit, and technical design (completed and archived; the follow-on Closure plan is also archived).
- [2026-12-02-cmrr-contract-closure.md](./completed/2026-12-02-cmrr-contract-closure.md) — CMRR-CC: cross-milestone contract closure and targeted pre-commit verification (implementation and verification complete; maintainer acceptance and release are separate).
- [2026-11-28-monorepo-and-dsh-baseline.md](./completed/2026-11-28-monorepo-and-dsh-baseline.md) — project initialization: four-package pnpm workspace, single published `dsh-fusion-mode` bundle, DSH `0.2.2-rc.1`/`0.2.2-rc.5` baseline, and the lifecycle smoke (completed; milestone and release status live in the [roadmap](../roadmap/README.md)).
- [2026-11-28-project-rename.md](./completed/2026-11-28-project-rename.md) — renamed the project: package name, repository URL, patch rows, service keys, environment variable, and channel now use `dsh-fusion-mode`; rewrote the root README and CHANGELOG (completed; milestone and release status live in the [roadmap](../roadmap/README.md)).
- [2026-11-28-docs-migration.md](./completed/2026-11-28-docs-migration.md) — migrated the four `dsh-fusion-mode` volumes into the nine-part documentation system, removed the scaffold documents, and repaired broken links (completed; milestone and release status live in the [roadmap](../roadmap/README.md)).
- [2026-11-28-m1-native-integration.md](./completed/2026-11-28-m1-native-integration.md) — M1: native interface contracts, the independent Fusion mode (agent preset), native PTC integration, the M1-A–D verification, and the G1 evidence (completed; milestone and release state live in the [roadmap](../roadmap/README.md)).
- [2026-11-28-m2-domain-state-and-persistence.md](./completed/2026-11-28-m2-domain-state-and-persistence.md) — M2: domain contracts, the SQLite v2 migration, session isolation and trusted actors, transactional state and the command queue, the handoff/effect journal, idempotency, cross-process recovery, and the G2 acceptance (completed; milestone and release state live in the [roadmap](../roadmap/README.md)).
- [2026-11-28-m3-native-dual-agent-core.md](./completed/2026-11-28-m3-native-dual-agent-core.md) — M3: the native dual-agent main chain and control-handoff protocol, the Batch/Sidekick lifecycle, five handoff kinds, same-batch native resume, independent routing, unified effect dispatch, schema v3, the single-writer lock, and the G3 acceptance (completed; milestone and release state live in the [roadmap](../roadmap/README.md)).
- [2026-11-29-m4-communication-evidence-continuation.md](./completed/2026-11-29-m4-communication-evidence-continuation.md) — M4: communication-pool Search/Query, the raw tool-evidence index, joint Continuation submission and version resolution, the Lead repair supplement and activation context snapshot, and dual-role Compaction verification (completed; milestone and release status live in the [roadmap](../roadmap/README.md)).
- [2026-11-29-m5-global-plan-batch-acceptance.md](./completed/2026-11-29-m5-global-plan-batch-acceptance.md) — M5: the Global Plan, batch workflow, and overall acceptance (completed; milestone and release status live in the [roadmap](../roadmap/README.md)).
- [2026-11-29-m6-user-control-approval-runtime-fallback.md](./completed/2026-11-29-m6-user-control-approval-runtime-fallback.md) — M6: user control (Stop/Pause/Steering), independent approval safety, conservative recovery, and the event-driven runtime fallback, plus the low-memory build and the DSH `0.2.2-rc.5` compatibility baseline, with the G6 acceptance (completed; milestone and release status live in the [roadmap](../roadmap/README.md)).

## Naming Convention

Use lowercase kebab-case, for example:

```text
YYYY-MM-DD-<short-title>.md
```

See the `.agent/templates/plan.md` template.

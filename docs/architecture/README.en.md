<div align="center">

# Architecture

[中文](./README.md) | English

</div>

## What Belongs Here

- Current Architecture;
- Target Architecture;
- Subsystem design;
- Component boundaries;
- Data flow;
- Interfaces.

## What Does Not Belong Here

- Requirements (goes to `../requirements/`);
- Decision records (goes to `../decisions/`);
- Implementation plans (goes to `../plans/`).

## Important Rule

Do not present Proposals or Target Architecture as facts about the currently implemented system.

Documents describing future designs must clearly state their status.

## Current State

- [dsh-fusion-mode.md](./dsh-fusion-mode.md) — target architecture and interface design (ADD): technology choices, module responsibilities, isolation domains and lifecycle, data model and SQLite storage, state machines, the handoff protocol, independent Sidekick approval, tool/Ports/Remote contracts, and the project layout (status: design draft, awaiting review; not implemented).

This document describes a target design; it does not mean the code exists or the native interfaces have been verified.

## Naming Convention

Use lowercase kebab-case, for example:

```text
<subsystem-or-topic>.md
```

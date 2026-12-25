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

- [dsh-fusion-preset.md](./dsh-fusion-preset.md) — ADD: M1–M6 implementation contracts and subsequent target architecture; section 11 describes the M7 native-first Client target. Product behavior is defined in the [UI/UX specification](../requirements/m7-client-ui-design.md).

Distinguish as-built contracts from target designs; M7 native interfaces still require verification.

## Naming Convention

Use lowercase kebab-case, for example:

```text
<subsystem-or-topic>.md
```

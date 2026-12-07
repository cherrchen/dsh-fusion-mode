<div align="center">

# M8-B2 Native UI Runtime Seam Facts

[中文](./m8-b2-native-ui-runtime-seams.md) | English

</div>

This note preserves long-lived rc.5 runtime facts learned during M8-B2 that are expensive to rediscover. The authoritative acceptance evidence is `docs/reference/m8-b2-verification-report.md`; this note is engineering knowledge only.

## 1. ApprovalCard interaction semantics

- In rc.5 `dsh-client-ui-approval`, the caller owns authorization and persistence; the native Approval Card only renders the request and returns the user's choice.
- A harness must record whether Enter really caused settlement, for example `enter-key` versus `fallback-click`. A visible focus ring or a final state change alone does not prove keyboard activation.
- Do not infer Escape or Always/allow-always semantics from the old Fusion M7 custom card; inspect the exact rc.5 source.

## 2. Ordered PTC serializes approval exposure

- Two `run_code` probes started with `Promise.all` inside one Sidekick / one ordered PTC lane do not imply that two approvals are exposed simultaneously.
- Upstream serializes pending approval exposure in that lane. Such a scenario can prove independent first/second cards, but not simultaneous card stacking.
- If simultaneous stacking must be verified, use genuinely independent agents or independent approval lanes. Never fabricate it through projection, DOM, or timing manipulation.

## 3. Fusion projections are boundary-published

- M8-B2 observed a durable task audit sequence `running→blocked→implemented` while the projection stream jumped directly from running to implemented.
- `taskProgress` commits durable state and refreshes coordinator internals; projections are published by the service at legitimate turn/model/approval/control boundaries.
- A user “observation” prompt is not a neutral boundary: it may be recorded as user steering, cancel the active activation, and interrupt the batch.
- Visual/E2E harnesses must record the actually visible state and must not claim a blocked live projection that was never published.
- **DEC-B2-04 (2026-12-06) fixed the boundary semantics**: only a real blocked state that persists to a legitimate projection boundary must be visible. The E2 oracle in `tests/native/m7-projection.spec.ts` proves that a real `collab_task_progress({status:'blocked'})` followed by the real `publishProjection` yields a Host projection and published record carrying blocked; the client blocked row is covered by the E1 surface oracle. A transient blocked state that never crosses a boundary is not a defect.

## 4. TodoPanel / StatsPills / nested sandbox

- rc.5 `TodoPanel` exists in source but is not exported from the package entrypoint and has no content-replacement API. Fusion Plan may only register its own `conversation.input.dock` entry and replicate the visual structure within the authorized P3 boundary; it must not write the native Todo store.
- The rc.5 StatsPills cache-hit denominator is `uncachedInputTokens + cacheReadTokens + cacheWriteTokens`; do not use output tokens or total tokens.
- Nested sandbox environments may deny process inspection or long browser/e2e commands. Formal evidence must run in an allowed non-nested/maintainer context; background-agent auto-denial is not a product failure.

## 5. Fusion Status Dock DOM seams (2026-12-07)

- The FR-Closeout Status Dock rework removed the old `[data-fusion-controls]` / `data-fusion-online` hooks; the only stable probe today is `[data-fusion-panel][data-fusion-phase][data-fusion-offline][data-fusion-archived-notice]`.
- E2E/visual harnesses must query the current product seam. The old M7 archive harness kept querying the removed controls attribute and produced four false failures; reading `data-fusion-offline` from the panel and rerunning the real lane gave 159/159.
- Only `data-fusion-offline === 'false'` means online; `sessionArchived` is represented by the presence of `[data-fusion-archived-notice]`. Do not equate “the panel exists” with “online” or “not archived”.

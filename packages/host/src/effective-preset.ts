/**
 * Effective native Agent preset of one Session.
 *
 * A Session's creation header records the preset it started with, but the
 * native preset registry lets the user select another preset for a blank
 * Session (the Hero mode picker) and appends a durable
 * `agent-preset/selected` event. DSH reconstructs the applied preset from that
 * selection projection rather than from the header, so a Fusion role must be
 * recognized the same way: otherwise a Fusion preset chosen in the Hero of a
 * deployment whose default preset is not Fusion would run the Fusion
 * composition without ever binding its collaboration domain.
 *
 * The header stays the initial value and the only fallback for a Session whose
 * log carries no selection event.
 *
 * @module @dsh-fusion-preset/host/effective-preset
 */

/** Durable event the native preset registry appends for one applied selection. */
const PRESET_SELECTION_EVENT = 'agent-preset/selected'

/** The Session surface this resolution needs. */
export interface PresetBearingSession {
  /** Durable creation header; its preset is the initial value. */
  readonly header: { readonly agentPreset?: string | null }
  /** Own durable events in append order. */
  ownEvents(): readonly { readonly type: string; readonly data: unknown }[]
}

/**
 * Read the preset id carried by one selection event payload.
 * @param data - raw `agent-preset/selected` payload.
 * @returns the selected preset id, or undefined when the payload is malformed.
 */
function selectedPresetOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const value = (data as { readonly agentPreset?: unknown }).agentPreset
  return typeof value === 'string' ? value : undefined
}

/**
 * Resolve the effective preset of one Session.
 *
 * The last durable selection wins over the creation header, matching the
 * native registry's own reconstruction rule. A malformed or unrelated event
 * never clears a previously known preset.
 * @param session - Session log and header.
 * @returns the effective preset id, or undefined when neither source names one.
 */
export function effectiveAgentPreset(session: PresetBearingSession): string | undefined {
  let preset = session.header.agentPreset ?? undefined
  for (const event of session.ownEvents()) {
    if (event.type !== PRESET_SELECTION_EVENT) continue
    const selected = selectedPresetOf(event.data)
    if (selected !== undefined) preset = selected
  }
  return preset
}

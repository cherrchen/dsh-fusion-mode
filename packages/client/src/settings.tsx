/**
 * Native plugin settings page of the Fusion bundle.
 *
 * The page is the bundle's own configuration in the profile patch, rendered on
 * the native Plugins page through the keyed plugins.bundle.config slot. It
 * edits the deployment defaults a NEW Fusion Lead Session freezes into its own
 * configuration, the first-Sidekick auto-open preference and the About facts;
 * it never edits an existing Session and never exposes internal settings. Saves
 * go through the shared configuration form's revision-fenced write, so the
 * native settings document stays the single authority.
 *
 * @module @dsh-fusion-preset/client/settings
 */

import { useEffect, useId, useState, type ReactNode } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: the native slot map entry and its owner props.
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
// Type-only: the shared configuration form and the configForms service.
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import {
  SettingsForm, SettingsFormModel, settingsTextField, Switch,
  type SettingsFieldSpec, type SettingsFieldState, type SettingsFormActions,
  type SettingsFormLabels, type SettingsFormPathOp, type SettingsFormScope,
  type SettingsFormScopeSnapshot, type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { FUSION_MODE_PACKAGE_NAME, FUSION_SERVICE_ENTRY_ID } from '@dsh-fusion-preset/contracts'
import { fusionBuildInfo } from './build-info.ts'
import { catalogSelectionOf, type FusionModelCatalogLike } from './catalog.ts'
import { FUSION_NS } from './locales.ts'

/** Editable field of this page, as the shared form model addresses it. */
type FusionSettingsField =
  | 'leadProvider' | 'leadModel' | 'leadEffort'
  | 'sidekickProvider' | 'sidekickModel' | 'sidekickEffort'
  | 'autoOpenSidekick'

/** Every editable field, in presentation order. */
const SETTINGS_FIELDS: readonly FusionSettingsField[] = [
  'leadProvider', 'leadModel', 'leadEffort',
  'sidekickProvider', 'sidekickModel', 'sidekickEffort',
  'autoOpenSidekick',
]

/** Path of each flat field inside the plugin config document. */
const FIELD_PATHS: Readonly<Record<FusionSettingsField, readonly string[]>> = {
  leadProvider: ['defaults', 'lead', 'provider'],
  leadModel: ['defaults', 'lead', 'model'],
  leadEffort: ['defaults', 'lead', 'reasoningEffort'],
  sidekickProvider: ['defaults', 'sidekick', 'provider'],
  sidekickModel: ['defaults', 'sidekick', 'model'],
  sidekickEffort: ['defaults', 'sidekick', 'reasoningEffort'],
  autoOpenSidekick: ['ui', 'autoOpenSidekick'],
}

/** Flat value the shared form model reads; one key per editable field. */
type FusionSettingsValue = Readonly<Partial<Record<FusionSettingsField, unknown>>>

/**
 * Read one layer of the config document in the form model's flat vocabulary.
 * @param layer - the document layer, or undefined before it was read.
 * @returns the flat layer, or undefined when the document carries none.
 */
function flattenLayer(layer: unknown): FusionSettingsValue | undefined {
  if (layer === undefined) return undefined
  const flat: Partial<Record<FusionSettingsField, unknown>> = {}
  for (const field of SETTINGS_FIELDS) {
    let node: unknown = layer
    for (const key of FIELD_PATHS[field]) {
      if (typeof node !== 'object' || node === null || Array.isArray(node)) { node = undefined; break }
      node = (node as Record<string, unknown>)[key]
    }
    if (node !== undefined) flat[field] = node
  }
  return flat
}

/**
 * Map one flat form path back to the nested config document path.
 *
 * Exported for the defensive empty-path arm: the shared form model only stages
 * edits for the fields this page declares.
 * @internal
 * @param path - flat field path.
 * @returns the nested document path.
 */
export function nestedPathOf(path: readonly string[]): readonly string[] {
  const field = path[0] as FusionSettingsField | undefined
  return field === undefined ? path : FIELD_PATHS[field]
}

/** Adapt the shared configuration form to the flat names the form model uses. */
class FusionSettingsScope implements SettingsFormScope<FusionSettingsValue> {
  /**
   * @param form - the shared form of this plugin's settings namespace.
   */
  constructor(private readonly form: ConfigForm<unknown>) {}

  /** @returns the current snapshot in the form model's flat vocabulary. */
  getSnapshot(): SettingsFormScopeSnapshot<FusionSettingsValue> {
    const snapshot = this.form.getSnapshot()
    return {
      status: snapshot.status,
      value: flattenLayer(snapshot.value),
      base: flattenLayer(snapshot.base),
      user: flattenLayer(snapshot.user),
      writable: snapshot.writable,
      revision: snapshot.revision,
    }
  }

  /**
   * @param listener - change callback.
   * @returns the disposer removing it.
   */
  subscribe(listener: () => void): () => void { return this.form.subscribe(listener) }

  /**
   * Write ordered field edits through the native revision fence.
   * @param ops - flat field edits.
   * @param expectedRevision - revision the drafts were staged against.
   * @returns whether the Host accepted the write.
   */
  mutate(ops: readonly SettingsFormPathOp[], expectedRevision?: number): Promise<boolean> {
    return this.form.mutate(ops.map(op => op.op === 'set'
      ? { op: 'set' as const, path: [...nestedPathOf(op.path)], value: op.value as JsonValue }
      : { op: 'unset' as const, path: [...nestedPathOf(op.path)] }), expectedRevision)
  }
}

/** The switch field's conversion: a staged true/false writes the boolean. */
const AUTO_OPEN_SPEC: SettingsFieldSpec = {
  field: 'autoOpenSidekick',
  format: value => value === false ? 'false' : 'true',
  parse: text => text === 'true' ? { kind: 'set', value: true } : text === 'false' ? { kind: 'set', value: false } : undefined,
}

/** Current drafts and the shared form status of this page. */
export interface FusionSettingsState extends SettingsFormShell {
  /** Lead default provider draft. */
  readonly leadProvider: SettingsFieldState
  /** Lead default model draft. */
  readonly leadModel: SettingsFieldState
  /** Lead default effort draft. */
  readonly leadEffort: SettingsFieldState
  /** Sidekick default provider draft. */
  readonly sidekickProvider: SettingsFieldState
  /** Sidekick default model draft. */
  readonly sidekickModel: SettingsFieldState
  /** Sidekick default effort draft. */
  readonly sidekickEffort: SettingsFieldState
  /** First-Sidekick auto-open draft. */
  readonly autoOpenSidekick: SettingsFieldState
}

/** The form's observable drafts and edit callbacks, before the catalog loader. */
export interface FusionSettingsFormFace extends SettingsFormActions {
  /** The page's draft store and shared form status. */
  readonly hooks: { readonly fusionSettings: SnapshotStore<FusionSettingsState> }
}

/** Everything the page receives: the form face plus the native catalog loader. */
export interface FusionSettingsInjected extends FusionSettingsFormFace {
  /** Load the native model catalog of this deployment. */
  readonly catalog: () => Promise<FusionModelCatalogLike>
}

/** Full props of the Fusion settings page. */
export type FusionSettingsProps = PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof FUSION_NS> & InjectFace<FusionSettingsInjected>

/** Stages the plugin's settings edits until the user saves them. */
export class FusionSettingsForm {
  private readonly form: SettingsFormModel<FusionSettingsValue>

  private readonly state: SnapshotStore<FusionSettingsState>

  /** @param scope - Host-backed configuration form of the service entry. */
  constructor(scope: ConfigForm<unknown>) {
    this.form = new SettingsFormModel(new FusionSettingsScope(scope), [
      settingsTextField('leadProvider'),
      settingsTextField('leadModel'),
      settingsTextField('leadEffort'),
      settingsTextField('sidekickProvider'),
      settingsTextField('sidekickModel'),
      settingsTextField('sidekickEffort'),
      AUTO_OPEN_SPEC,
    ])
    this.state = this.form.bind(() => ({
      ...this.form.shell(),
      leadProvider: this.form.field('leadProvider'),
      leadModel: this.form.field('leadModel'),
      leadEffort: this.form.field('leadEffort'),
      sidekickProvider: this.form.field('sidekickProvider'),
      sidekickModel: this.form.field('sidekickModel'),
      sidekickEffort: this.form.field('sidekickEffort'),
      autoOpenSidekick: this.form.field('autoOpenSidekick'),
    }))
  }

  /**
   * Build the registration face of the page.
   * @returns draft observable and the shared edit/save actions.
   */
  inject(): FusionSettingsFormFace { return { hooks: { fusionSettings: this.state }, ...this.form.actions() } }

  /** Release the accepted-value subscription. */
  dispose(): void { this.form.dispose() }
}

const labelStyle = { color: 'var(--dsw-alias-text-secondary)', fontSize: 12 } as const
const selectStyle = {
  padding: '2px 6px', background: 'transparent', color: 'inherit',
  border: '1px solid var(--dsw-alias-border-subtle, var(--dsw-alias-border))', borderRadius: 6,
} as const

/** Render one select with its overridden marker and reset. */
function FieldSelect(props: {
  readonly id: string
  /** Stable setting id the browser evidence selects on. */
  readonly setting: string
  readonly label: string
  readonly value: string
  readonly options: readonly { readonly value: string; readonly label: string }[]
  readonly missing: string | null
  readonly overridden: boolean
  readonly disabled: boolean
  readonly edit: (value: string) => void
  readonly reset: () => void
  readonly t: FusionSettingsProps['t']
}): ReactNode {
  return (
    <label style={{ display: 'grid', gap: 2 }}>
      <span style={labelStyle}>{props.label}</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <select id={props.id} data-fusion-setting={props.setting} value={props.value} disabled={props.disabled}
          style={selectStyle} onChange={(event) => { props.edit(event.currentTarget.value) }}>
          {props.missing === null ? null : <option value={props.value} disabled>{props.missing}</option>}
          {props.options.map(option => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        {props.overridden
          ? <button type="button" disabled={props.disabled} onClick={props.reset}
              style={{ ...labelStyle, background: 'transparent', border: 'none', cursor: 'pointer' }}>
              {props.t('settingsResetField')}
            </button>
          : null}
      </span>
    </label>
  )
}

/** Render one role's provider, model and effort selects. */
function RoleFields(props: {
  readonly role: 'lead' | 'sidekick'
  readonly title: string
  readonly state: FusionSettingsState
  readonly catalog: FusionModelCatalogLike
  readonly disabled: boolean
  readonly edit: (field: FusionSettingsField, value: string) => void
  readonly reset: (field: FusionSettingsField) => void
  readonly t: FusionSettingsProps['t']
}): ReactNode {
  const providerId = useId(), modelId = useId(), effortId = useId()
  const provider = props.role === 'lead' ? props.state.leadProvider : props.state.sidekickProvider
  const model = props.role === 'lead' ? props.state.leadModel : props.state.sidekickModel
  const effort = props.role === 'lead' ? props.state.leadEffort : props.state.sidekickEffort
  const providerField: FusionSettingsField = props.role === 'lead' ? 'leadProvider' : 'sidekickProvider'
  const modelField: FusionSettingsField = props.role === 'lead' ? 'leadModel' : 'sidekickModel'
  const effortField: FusionSettingsField = props.role === 'lead' ? 'leadEffort' : 'sidekickEffort'
  const selection = catalogSelectionOf(props.catalog, provider.text, model.text)
  const models = selection.models
  const efforts = selection.efforts
  const missingProvider = provider.text !== '' && selection.group === undefined
  const missingModel = model.text !== '' && selection.model === undefined
  const missingEffort = effort.text !== '' && !efforts.some(item => item.id === effort.text)
  const chooseProvider = (value: string): void => {
    const nextModel = props.catalog.groups.find(item => item.id === value)?.models[0]
    props.edit(providerField, value)
    props.edit(modelField, nextModel?.id ?? '')
    // A different model may not offer the staged effort; it becomes the default
    // instead of an unsupported value the Host would have to refuse.
    const keepsEffort = nextModel?.reasoning?.efforts.some(item => item.id === effort.text) === true
    props.edit(effortField, keepsEffort ? effort.text : '')
  }
  const chooseModel = (value: string): void => {
    const nextEntry = models.find(item => item.id === value)
    // A model without a provider is an incomplete deployment default: stage both
    // when the user picks the first model of an unconfigured deployment.
    if (provider.text === '' && selection.group !== undefined) props.edit(providerField, selection.group.id)
    props.edit(modelField, value)
    if (nextEntry?.reasoning?.efforts.some(item => item.id === effort.text) !== true) props.edit(effortField, '')
  }
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <strong style={{ fontSize: 12 }}>{props.title}</strong>
      <FieldSelect id={providerId} setting={props.role + 'Provider'} label={props.t('settingsProvider')} value={provider.text}
        options={props.catalog.groups.map(item => ({ value: item.id, label: item.name }))}
        missing={missingProvider ? props.t('settingsUnavailableModel') : null}
        overridden={provider.overridden} disabled={props.disabled}
        edit={chooseProvider} reset={() => { props.reset(providerField) }} t={props.t} />
      <FieldSelect id={modelId} setting={props.role + 'Model'} label={props.t('settingsModel')} value={model.text}
        options={model.text === '' ? [{ value: '', label: props.t('settingsUnset') }, ...models.map(item => ({ value: item.id, label: item.name }))] : models.map(item => ({ value: item.id, label: item.name }))}
        missing={missingModel ? props.t('settingsUnavailableModel') : null}
        overridden={model.overridden} disabled={props.disabled}
        edit={chooseModel} reset={() => { props.reset(modelField) }} t={props.t} />
      <FieldSelect id={effortId} setting={props.role + 'Effort'} label={props.t('settingsEffort')} value={effort.text}
        options={[{ value: '', label: props.t('defaultEffort') }, ...efforts.map(item => ({ value: item.id, label: item.name }))]}
        missing={missingEffort ? props.t('settingsUnavailableModel') : null}
        overridden={effort.overridden} disabled={props.disabled}
        edit={(value) => { props.edit(effortField, value) }} reset={() => { props.reset(effortField) }} t={props.t} />
    </div>
  )
}

/**
 * Render the Fusion bundle's configuration page.
 * @param props - slot props, the shared form face and the native catalog loader.
 * @returns the configuration page.
 */
export function FusionSettings(props: FusionSettingsProps): ReactNode {
  const { t } = props
  const state = props.useFusionSettings(value => value)
  const [catalog, setCatalog] = useState<FusionModelCatalogLike | null>(null)
  const [catalogFailed, setCatalogFailed] = useState(false)
  useEffect(() => {
    let live = true
    void props.catalog().then(value => { if (live) setCatalog(value) }).catch(() => { if (live) setCatalogFailed(true) })
    return () => { live = false }
  }, [props.catalog])
  const labels: SettingsFormLabels = {
    unavailable: t('settingsUnavailable'),
    readOnly: t('settingsReadOnly'),
    saveFailed: t('settingsSaveFailed'),
    save: t('settingsSave'),
    saving: t('settingsSaving'),
  }
  const disabled = !state.writable || state.saving
  const about = fusionBuildInfo()
  const edit = (field: FusionSettingsField, value: string): void => { props.edit(field, value) }
  const reset = (field: FusionSettingsField): void => { props.resetField(field) }
  return (
    <SettingsForm labels={labels} state={state} onSave={props.save} onDiscard={props.discard}>
      <div data-fusion-settings="" data-fusion-settings-status={state.available ? (state.writable ? 'ready' : 'read-only') : 'unavailable'}
        data-fusion-settings-dirty={String(state.dirty)} data-fusion-settings-saving={String(state.saving)}
        style={{ display: 'grid', gap: 14 }}>
      <section style={{ display: 'grid', gap: 6 }}>
        <h4 style={{ margin: 0, fontSize: 13 }}>{t('settingsDefaultsTitle')}</h4>
        <p style={labelStyle}>{t('settingsDefaultsHint')}</p>
        {catalog === null
          ? <p role="status" style={labelStyle}>{catalogFailed ? t('settingsCatalogFailed') : t('settingsLoading')}</p>
          : (
            <>
              <RoleFields role="lead" title={t('leadLabel')} state={state} catalog={catalog} disabled={disabled}
                edit={edit} reset={reset} t={t} />
              <RoleFields role="sidekick" title={t('sidekickLabel')} state={state} catalog={catalog} disabled={disabled}
                edit={edit} reset={reset} t={t} />
            </>
          )}
        {state.autoOpenSidekick.invalid ? <p role="status" style={labelStyle}>{t('settingsInvalid')}</p> : null}
      </section>
      <section style={{ display: 'grid', gap: 6 }}>
        <h4 style={{ margin: 0, fontSize: 13 }}>{t('settingsInterfaceTitle')}</h4>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Switch checked={state.autoOpenSidekick.text !== 'false'} label={t('settingsAutoOpen')}
            disabled={disabled} onChange={(next) => { props.edit('autoOpenSidekick', next ? 'true' : 'false') }} />
          <span data-fusion-setting="autoOpenSidekick" data-fusion-setting-value={state.autoOpenSidekick.text}
            data-fusion-setting-overridden={String(state.autoOpenSidekick.overridden)} style={{ display: 'none' }} />
          <span>{t('settingsAutoOpen')}</span>
        </label>
        <p style={labelStyle}>{t('settingsAutoOpenHint')}</p>
      </section>
      <section style={{ display: 'grid', gap: 4 }}>
        <h4 style={{ margin: 0, fontSize: 13 }}>{t('settingsAboutTitle')}</h4>
        <span data-fusion-about-version="" style={labelStyle}>{t('settingsVersion')}: {about.pluginVersion}</span>
        <span data-fusion-about-dsh="" style={labelStyle}>{t('settingsDshSupport')}: {about.dshSupport}</span>
      </section>
      </div>
    </SettingsForm>
  )
}

/**
 * Register the bundle's native configuration page.
 *
 * The page exists only while the settings domain serves this plugin's entry, so
 * a deployment without the native settings surface shows no trace of it. The
 * shared form owns the lifecycle and is released with the registering fiber.
 * @param ctx - browser client context.
 */
export function registerFusionSettings(ctx: ClientContext): void {
  ctx.inject(['configForms'], (scope) => {
    const form = new FusionSettingsForm(scope.configForms.get<unknown>(FUSION_SERVICE_ENTRY_ID))
    scope.effect(() => () => { form.dispose() }, 'dsh-fusion-preset:settings-form')
    scope.effect(() => scope.slots.inject('plugins.bundle.config', () => scope.slots.register({
      name: 'plugins.bundle.config',
      key: FUSION_MODE_PACKAGE_NAME,
      locale: FUSION_NS,
      inject: () => ({
        ...form.inject(),
        catalog: async (): Promise<FusionModelCatalogLike> => {
          const result = await scope.remote.models.catalog()
          if (!result.ok) throw new Error(result.error.code + ': ' + result.error.message)
          return result.value
        },
      }),
    } as never, FusionSettings as never)), 'dsh-fusion-preset:settings-page')
  })
}

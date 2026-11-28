/**
 * Browser half of the dsh-fusion-mode plugin.
 *
 * M1 establishes the client-module seam, not the final Fusion UI: the Web
 * client-module scan mounts this module from the bare-package-name loader row,
 * and the module registers its own locale namespace through the real client
 * locale service. That proves the end-to-end client path (bundle shape → client
 * graph row → Cordis plugin in the browser → a client service registration)
 * without freezing a layout the M7 review owns.
 *
 * The Fusion Mode's user-visible surface in M1 is delivered by the shipped
 * client plugins the mode composes through the native preset registry: the
 * agent-preset selector lists `Fusion`, and the subagent catalog surfaces the
 * Sidekick Session with its activity. A dedicated role view, Sidekick approval
 * panel and collaboration Stop control are M7 work; an out-of-tree client
 * cannot add a Remote endpoint (the client Remote surface comes from generated
 * artifacts), which is recorded as a prerequisite in the M1 completion report.
 *
 * @module dsh-fusion-mode/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
export { CHANNEL, FUSION_MODE_ID, FUSION_MODE_PACKAGE_NAME } from '@dsh-fusion-mode/contracts'
// Type-only: the CLIENT face that publishes `ctx.locale` on the browser context.
import type {} from '@deepseek-ai/dsh-client-locale/client'

/** Controlled vocabulary of this module's copy. */
export interface FusionClientStrings {
  /** Name of the collaboration mode. */
  modeLabel: string
  /** Lead role label. */
  leadLabel: string
  /** Sidekick role label. */
  sidekickLabel: string
}

/** Locale namespace owned by this plugin. */
export const LOCALE_NAMESPACE = 'fusion'

/** English dictionary. */
export const en: FusionClientStrings = {
  modeLabel: 'Fusion',
  leadLabel: 'Lead',
  sidekickLabel: 'Sidekick',
}

/** Chinese dictionary. */
export const zh: FusionClientStrings = {
  modeLabel: '融合',
  leadLabel: '主导智能体',
  sidekickLabel: '协作智能体',
}

/** The client-side services this module consumes. */
export const inject = ['locale']

/**
 * Register this plugin's client-side contributions.
 *
 * Registration rides the caller's fiber effect, so unloading the plugin removes
 * the namespace with it. The console marker is the observable proof used by the
 * real-browser verification that this module executed in the client graph.
 * @param ctx - the browser client context.
 */
export function apply(ctx: ClientContext): void {
  console.info('[dsh-fusion-mode] client module loaded')
  ctx.effect(() => {
    const disposeEn = ctx.locale.register(LOCALE_NAMESPACE, 'en', en as unknown as Record<string, string>)
    const disposeZh = ctx.locale.register(LOCALE_NAMESPACE, 'zh', zh as unknown as Record<string, string>)
    return () => {
      disposeEn()
      disposeZh()
    }
  }, 'dsh-fusion-mode:locale')
}
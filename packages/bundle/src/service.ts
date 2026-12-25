/**
 * `dsh-fusion-preset/service`: the host service row.
 *
 * It re-exports the host package's default service; tsdown inlines it into
 * `lib/service.js` so the row resolves inside the published package.
 *
 * @module dsh-fusion-preset/service
 */

export { default } from '@dsh-fusion-preset/host/service'

/**
 * `dsh-fusion-preset/compat`: the startup gate row.
 *
 * It re-exports the host package's gate; tsdown inlines it into `lib/compat.js`
 * so the row resolves inside the published package.
 *
 * @module dsh-fusion-preset/compat
 */

export * from '@dsh-fusion-preset/host/compat'

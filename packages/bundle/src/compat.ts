/**
 * `dsh-fusion-mode/compat`: the startup gate row.
 *
 * It re-exports the host package's gate; tsdown inlines it into `lib/compat.js`
 * so the row resolves inside the published package.
 *
 * @module dsh-fusion-mode/compat
 */

export * from '@dsh-fusion-mode/host/compat'

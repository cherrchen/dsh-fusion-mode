/**
 * Browser half entry of the `dsh-fusion-preset` bundle.
 *
 * The client graph reads this module only through the bare-package-name anchor
 * row. It re-exports the client package so the browser bundle stays a single
 * module (`lib/client.js`) with no private runtime dependency.
 *
 * @module dsh-fusion-preset/client
 */

export * from '@dsh-fusion-preset/client'

/**
 * Public entry of the single user-facing `dsh-fusion-preset` package.
 *
 * The bundle re-exports the host barrel so a bare-name loader row still carries
 * the no-op `apply` the client-graph scan needs, while all host
 * responsibilities stay in `@dsh-fusion-preset/host`. tsdown inlines the
 * workspace packages into `lib/`, so the published tarball has no private
 * package dependencies.
 *
 * @module dsh-fusion-preset
 */

export * from '@dsh-fusion-preset/host'

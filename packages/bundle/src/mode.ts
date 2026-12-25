/**
 * \`dsh-fusion-preset/mode\` build entry.
 *
 * The bundle re-exports the private host workspace package so the published
 * artifact is a single module tree with no private runtime dependency.
 *
 * @module dsh-fusion-preset/mode
 */

export * from '@dsh-fusion-preset/host/mode'

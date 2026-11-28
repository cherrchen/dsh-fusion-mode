/**
 * \`dsh-fusion-mode/mode\` build entry.
 *
 * The bundle re-exports the private host workspace package so the published
 * artifact is a single module tree with no private runtime dependency.
 *
 * @module dsh-fusion-mode/mode
 */

export * from '@dsh-fusion-mode/host/mode'

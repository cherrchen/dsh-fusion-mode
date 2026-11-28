/**
 * Shared contracts for the `dsh-fusion-mode` workspace.
 *
 * This package is deliberately dependency-free: it carries only the package
 * name, the Connection channel shared by the host and client halves, and the
 * public service shape. Node, React, and DSH SDK imports are forbidden here so
 * both faces can depend on it without pulling a runtime into the wrong side.
 *
 * @module @dsh-fusion-mode/contracts
 */

/** The single user-facing package name; the client graph anchors on it. */
export const FUSION_MODE_PACKAGE_NAME = 'dsh-fusion-mode'

/** The Connection channel between the client half and the host service. */
export const CHANNEL = '/dsh-fusion-mode'

/**
 * The public shape of the host service the browser half reaches over
 * {@link CHANNEL}. It grows with the collaboration behavior in later
 * milestones; for initialization it only exposes the verified DSH release.
 */
export interface FusionModeReleaseInfo {
  /** The single DSH release this composition started under. */
  readonly release: string | undefined
}

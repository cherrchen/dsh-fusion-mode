/**
 * Barrel for the plugin bundle's host face.
 *
 * The loader mounts the plugin's responsibilities through the subpath entries
 * declared in `package.json` and `cordis.patch.yml` (`./compat`,
 * `./service`, `./mode`, `./role`, `./collab-tools`); this entry carries
 * only the no-op `apply` below. The patch still inserts a row with THIS
 * specifier (the bare package name) because the web client-module scan reads a
 * package's `dsh.client` declaration solely from a loader row mounted at its
 * package root — subpath rows are never client rows — so without that row the
 * browser is never served `lib/client.js`.
 *
 * The barrel itself stays side-effect free so tests can import the whole
 * public surface from a single specifier.
 *
 * @module dsh-fusion-mode
 */

export { DshCompatUnsupportedError, DshFusionModeCompatService, assertSupportedInstallation } from './compat.ts'
export { CHANNEL, FUSION_MODE_ID, FUSION_MODE_PACKAGE_NAME } from '@dsh-fusion-mode/contracts'
export {
  classifyInstallation,
  compatEnforcement,
  CORE_PACKAGES,
  HOST_SERVICE_PACKAGES,
  OPTIONAL_CORE_PACKAGES,
  RUNTIME_OPTIONAL_PACKAGES,
  readInstalledVersion,
  REQUIRED_CORE_PACKAGES,
  MINIMUM_COMPATIBLE_DSH_RELEASE,
  SUPPORTED_DSH_RELEASES,
} from './compat/dsh-version.ts'
export type {
  CompatEnforcement,
  CompatReport,
  CompatVerdict,
  InspectedPackage,
  SupportedDshRelease,
  VersionReader,
} from './compat/dsh-version.ts'
export { FusionModeError } from './errors.ts'
export { FusionCoordinator } from './coordinator.ts'
export type {
  CommunicationRecord,
  DomainActor,
  DomainSnapshot,
  HandoffRecord,
  HandoffState,
  PrepareActivationInput,
  StopRecord,
} from './coordinator.ts'
export type { ActivationBinding } from './coordinator-types.ts'
export { registerActivationSection, registerRoleProtocol, renderActivationSection, roleProtocol } from './roles.ts'
export { fusionPresetDefinitions } from './presets.ts'
export type { FusionPresetInputs, SidekickRoute } from './presets.ts'
export { collabToolDefinitions } from './tools.ts'
export type { CollabToolsConfig } from './tools.ts'
export { default as DshFusionModeService, sessionIdOf } from './service.ts'
export type { DelegationRequest, PendingApproval } from './service.ts'

/**
 * Carrier plugin face for the bare-package-name loader row (see the module
 * doc). It deliberately provides nothing: every host responsibility is owned
 * by a subpath entry, and this row exists only so the web client-module scan
 * can locate the package root and read its `dsh.client` declaration.
 */
export const inject: string[] = []

export function apply(): void {}
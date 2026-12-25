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
 * @module dsh-fusion-preset
 */

export { DshCompatUnsupportedError, DshFusionPresetCompatService, assertSupportedInstallation } from './compat.ts'
export { CHANNEL, FUSION_MODE_ID, FUSION_MODE_PACKAGE_NAME } from '@dsh-fusion-preset/contracts'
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
  AbandonBatchRequest,
  AcceptBatchRequest,
  ActivationAcceptance,
  ActivationStartPlan,
  BatchDecisionOutcome,
  BoundaryOutcome,
  CommunicateRequest,
  CompleteUserTaskRequest,
  DomainSnapshot,
  ExecutionDecision,
  FusionCoordinatorOptions,
  FusionLogger,
  HandoffAcceptance,
  HandoffOperationContext,
  LeadSessionObservation,
  PrepareHandoffRequest,
  ReportDeliveryPlan,
  ResumeActivationPlan,
  SettlementOutcome,
  SidekickClaim,
  SidekickClaimRequest,
  StopOutcome,
  StoppedActivation,
  TrustedActor,
  UserInputObservation,
  UserTaskCompletion,
} from './coordinator-types.ts'
export { DomainCommandQueue } from './application/command-queue.ts'
export {
  assertCanExecuteBusinessTools,
  assertEpochCurrent,
  canExecuteBusinessTools,
  executionAuthorityOf,
  EXECUTION_PHASES,
  isFrozenPhase,
} from './domain/execution.ts'
export {
  assertBatchAcceptsActivation,
  assertBatchTransition,
  assertHandoffKindForRole,
  assertHandoffTransition,
  assertRoleLifecycleTransition,
  assertUserTaskStatusTransition,
} from './domain/handoff.ts'
export { deriveEffectKey, deriveOperationKey, hashPayload } from './domain/identity.ts'
export { FusionDatabase, FUSION_APPLICATION_ID, RESTORE_OVERWRITE_CONFIRMATION, restorePreMigrationBackup, StorageUnavailableError } from './infrastructure/persistence/sqlite/database.ts'
export type { FusionDatabaseOptions, RestorePreMigrationBackupOptions, StaticRestoreResult, StorageFailureReason, StorageLogger } from './infrastructure/persistence/sqlite/database.ts'
export { FusionStore, FusionTransaction } from './infrastructure/persistence/sqlite/fusion-store.ts'
export type { StoredEvidenceRecord } from './infrastructure/persistence/sqlite/fusion-store.ts'
export { FUSION_SCHEMA_VERSION, MIGRATIONS, runMigrations } from './infrastructure/persistence/sqlite/migrations.ts'
export { recoverFusionState } from './infrastructure/persistence/sqlite/recovery.ts'
export type { RecoveredDomain, RecoveryOptions, RecoveryReport } from './infrastructure/persistence/sqlite/recovery.ts'
export { registerActivationSection, registerRoleProtocol, renderActivationSection, roleProtocol } from './roles.ts'
export { fusionPresetDefinitions } from './presets.ts'
export { collabToolDefinitions } from './tools.ts'
export type { CollabToolsConfig } from './tools.ts'
export { dispatchNativeEffect, KnownEffectFailure } from './application/effect-executor.ts'
export type { DispatchOutcome, EffectDispatch, EffectPublication, NativeReceipt } from './application/effect-executor.ts'
export { ActivationHandleRegistry } from './infrastructure/dsh/activation/handle-registry.ts'
export type { ActivationHandle } from './infrastructure/dsh/activation/handle-registry.ts'
export { default as DshFusionPresetService, sessionIdOf } from './service.ts'
export { FUSION_PROJECTION_KEY, FUSION_PROJECTION_RECORD, appendFusionProjection, fusionProjectionDefinition, parseProjectionView, registerFusionProjection } from './projection.ts'
export type { FusionStorageStatus, FusionStopResult, PendingApproval } from './service.ts'
export { resolveDshHome, resolveFusionDatabasePath, profileScopeOf } from './storage-path.ts'

/**
 * Carrier plugin face for the bare-package-name loader row (see the module
 * doc). It deliberately provides nothing: every host responsibility is owned
 * by a subpath entry, and this row exists only so the web client-module scan
 * can locate the package root and read its `dsh.client` declaration.
 */
export const inject: string[] = []

export function apply(): void {}
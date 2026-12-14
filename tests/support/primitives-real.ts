/**
 * Real upstream implementations of the primitives an interactive surface
 * test exercises.
 *
 * The published `@deepseek-ai/dsh-client-ui-primitives` bundle cannot load in
 * this workspace: its unbundled leaf dependencies are part of the real
 * application's module loader, not of this repository. The package ships its
 * TypeScript sources through the `./src/*` export, so the test runner resolves
 * the bare package to this module (vitest.config.ts) and the components under
 * test stay the real rc.5 implementations, file by file. Only the atoms the
 * interactive surfaces under test use are re-exported; specs that substitute
 * the package with a test double are unaffected because their mock replaces
 * this module entirely.
 *
 * @module tests/support/primitives-real
 */

export { Button } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/Button.tsx'
export { Switch } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/Switch.tsx'
export { DisclosureRow } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/DisclosureRow.tsx'
export { SettingsForm } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/settings-form/SettingsForm.tsx'
export {
  SettingsFormModel,
  settingsTextField,
} from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/settings-form/form-model.ts'
export { StateDot } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/StateDot.tsx'
export { Tag } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/Tag.tsx'
export { Menu } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/Menu.tsx'
export { MenuSurface } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/MenuSurface.tsx'
export { Tooltip } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/Tooltip.tsx'
export {
  IconAgentPresetOutlineRegular,
  IconApiOutlineRegular,
  IconChecklistOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconChevronUpOutlineRegular,
  IconDatabaseOutlineRegular,
  IconStopFillRegular,
  IconUsersOutlineRegular,
  IconWarningOutlineRegular,
} from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/icons/index.tsx'
export { isBehindModal } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/useModalLayer.ts'
export { observeComposition } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/keyboard-composition.ts'
export { useDismissOnOutsidePointer } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/useDismissOnOutsidePointer.ts'
export { usePointerGrace } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/pointer-grace.ts'

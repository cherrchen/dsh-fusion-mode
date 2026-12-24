/**
 * Real upstream implementations of the primitives an interactive surface
 * test exercises.
 *
 * The published `@deepseek-ai/dsh-client-ui-primitives` bundle cannot load in
 * this workspace: its unbundled leaf dependencies are part of the real
 * application's module loader, not of this repository. The package ships its
 * TypeScript sources through the `./src/*` export, so the test runner resolves
 * the bare package to this module (vitest.config.ts) and the components under
 * test stay the real rc.4 implementations, file by file. Only the atoms the
 * interactive surfaces under test use are re-exported; specs that substitute
 * the package with a test double are unaffected because their mock replaces
 * this module entirely.
 *
 * @module tests/support/primitives-real
 */

export { Button } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Button.tsx'
export { Switch } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Switch.tsx'
export { DisclosureRow } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/DisclosureRow.tsx'
export { SettingsForm } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/settings-form/SettingsForm.tsx'
export {
  SettingsFormModel,
  settingsTextField,
} from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/settings-form/form-model.ts'
export { StateDot } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/StateDot.tsx'
export { Tag } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Tag.tsx'
export { Menu } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Menu.tsx'
export { MenuSurface } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/MenuSurface.tsx'
export { Tooltip } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/Tooltip.tsx'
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
} from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/icons/index.tsx'
export { isBehindModal } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/useModalLayer.ts'
export { observeComposition } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/keyboard-composition.ts'
export { useDismissOnOutsidePointer } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/useDismissOnOutsidePointer.ts'
export { usePointerGrace } from '../../packages/client/node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/pointer-grace.ts'

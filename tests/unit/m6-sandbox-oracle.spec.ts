import { describe, expect, it } from 'vitest'
import { hasLinuxReadOnlySandboxDenials } from '../../scripts/e2e/m6-scenario.mjs'

const paths = {
  outsideMarker: '/evidence/external-b/outside-marker.txt',
  outsideAfterMarker: '/evidence/external-b/outside-after-marker.txt',
}

function deniedWrite(marker: string) {
  return {
    kind: 'foreground',
    exitCode: 1,
    signal: null,
    timedOut: false,
    aborted: false,
    stderr: { text: 'bash: line 2: ' + marker + ': Read-only file system\n' },
    sandbox: { mode: 'workspace-write', denied: true, enforcement: 'full' },
  }
}

const negativeBefore = deniedWrite(paths.outsideMarker)
const negativeAfter = deniedWrite(paths.outsideAfterMarker)
const toolResult = (value: object) => '[tool] ' + JSON.stringify(value, null, 2)

describe('M6 native Linux sandbox denial evidence', () => {
  it('accepts the bwrap read-only filesystem error for both controlled outside writes', () => {
    const capture = '[user] Verify write protection\n' + toolResult({ negativeBefore, negativeAfter })
    expect(hasLinuxReadOnlySandboxDenials(capture, paths)).toBe(true)
  })

  it('requires each actual full-enforcement failure in the native tool result', () => {
    for (const result of [
      { negativeBefore },
      { negativeBefore, negativeAfter: negativeBefore },
      { negativeBefore, negativeAfter: { ...negativeAfter, exitCode: 0 } },
      { negativeBefore, negativeAfter: { ...negativeAfter, timedOut: true } },
      { negativeBefore, negativeAfter: { ...negativeAfter, sandbox: { ...negativeAfter.sandbox, denied: false } } },
      { negativeBefore, negativeAfter: { ...negativeAfter, sandbox: { ...negativeAfter.sandbox, enforcement: 'partial' } } },
      { negativeBefore, negativeAfter: { ...negativeAfter, stderr: { text: 'unrelated: Read-only file system\n' } } },
    ]) {
      expect(hasLinuxReadOnlySandboxDenials(toolResult(result), paths)).toBe(false)
    }
    expect(hasLinuxReadOnlySandboxDenials(toolResult({ negativeBefore }) + '\n' + toolResult({ negativeAfter }), paths)).toBe(false)
    expect(hasLinuxReadOnlySandboxDenials('[user] ' + JSON.stringify({ negativeBefore, negativeAfter }, null, 2), paths)).toBe(false)
  })
})

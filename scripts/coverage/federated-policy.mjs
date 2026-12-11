/** M8-D admission policy. The execution matrix is independent of measured hits. */
export const ACCEPTED_BASELINE_SHA = '38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459'
export const CHANGED_BASES = Object.freeze({
  incremental: '905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e',
  cumulative: '01ebeae7924aa33a8c16e87595fe7bbb72c41403',
})
export const PLATFORMS = ['darwin', 'linux', 'win32']

export const SKIPS = [
  ['tests/compat.spec.ts', 'is a candidate the warn mode deliberately let through', PLATFORMS, 'The pinned DSH release is an allowed release'],
  ['tests/unit/e2e-host-lifecycle.spec.ts', 'H01 registers the Host before readiness and releases it on SIGTERM', ['win32'], 'POSIX graceful signals'],
  ['tests/unit/e2e-host-lifecycle.spec.ts', 'H04 SIGTERM before ready releases the Host, the port and the temporary state', ['win32'], 'POSIX graceful signals'],
  ['tests/unit/e2e-host-lifecycle.spec.ts', 'H05 SIGINT before ready releases the Host, the port and the temporary state', ['win32'], 'POSIX graceful signals'],
  ['tests/unit/e2e-browser-lifecycle.spec.ts', 'T13 a parent runner cleans every owned browser and child on SIGTERM/SIGINT', ['win32'], 'POSIX graceful signals'],
  ['tests/unit/m4-artifact-store.spec.ts', 'creates private directories and files', ['win32'], 'POSIX file modes'],
]

export const OBLIGATIONS = [
  {
    id: 'CGE-T09', requirement: 'M8D-F28', kind: 'native-platform-behavior', quantifier: 'PLATFORM_ALL',
    platforms: PLATFORMS, lane: 'vitest', level: 'native-process',
    test: ['tests/unit/e2e-browser-lifecycle.spec.ts', 'T09 the parent runner reaps the browser it owns after the driver is SIGKILLed'],
    limitations: ['Managed Chrome fixture with live OS process ownership'],
  },
  {
    id: 'CGE-T14', requirement: 'M8D-F28', kind: 'native-platform-behavior', quantifier: 'PLATFORM_ALL',
    platforms: PLATFORMS, lane: 'vitest', level: 'native-process',
    test: ['tests/unit/e2e-browser-lifecycle.spec.ts', 'T14 after a parent SIGKILL the targeted reaper recovers the owned run'],
    limitations: ['Managed Chrome fixture with live OS process ownership'],
  },
  {
    id: 'CGE-TWO-LEAD', requirement: 'M8D-F29', kind: 'native-platform-behavior', quantifier: 'PLATFORM_ALL',
    platforms: PLATFORMS, lane: 'vitest', level: 'native-testkit',
    test: ['tests/unit/m8-b3-native-task-decision-queue.spec.ts', 'keeps queue admission and Stop epochs independent across two Fusion Leads'],
    limitations: ['Native queue oracle with local mock transport'],
  },
  {
    id: 'CGE-POSIX-MODE', requirement: 'M8DE-13', kind: 'os-security-enforcement', quantifier: 'PLATFORM_ALL',
    platforms: ['darwin', 'linux'], lane: 'vitest', level: 'native-filesystem',
    test: ['tests/unit/m4-artifact-store.spec.ts', 'creates private directories and files'], limitations: ['Artifact store modes'],
  },
  {
    id: 'CGE-PACKED-STOP', requirement: 'M8D-F28/M8DE-36', kind: 'native-platform-behavior', quantifier: 'PLATFORM_ALL',
    platforms: PLATFORMS, lane: 'm7-stop', level: 'packed-host-chromium', limitations: [],
  },
  {
    id: 'CGE-SANDBOX', requirement: 'M8DE-36..38', kind: 'os-security-enforcement', quantifier: 'PLATFORM_ALL',
    platforms: PLATFORMS, lane: 'm6-sandbox', level: 'packed-host-chromium', limitations: ['Windows upstream reports partial enforcement'],
  },
  {
    id: 'CGE-ACL-CODE', requirement: 'M8DE-13/M8DE-41', kind: 'source-coverage', quantifier: 'PLATFORM_SPECIFIC',
    platforms: ['win32'], lane: 'vitest', level: 'source-statement',
    source: 'packages/host/src/infrastructure/persistence/windows-private-acl.ts', limitations: ['ACL coverage alone does not certify the DACL privacy contract'],
  },
]

export const MATRIX = PLATFORMS.flatMap(platform => ['vitest', 'm7-stop', 'm6-sandbox'].map(lane => ({ platform, lane })))

export function evaluateObligations(inputs, obligations = OBLIGATIONS) {
  return obligations.map((rule) => {
    const platforms = rule.platforms.map((platform) => {
      const eligible = inputs.filter(input => input.platform === platform && input.lane === rule.lane)
      const matching = eligible.filter((input) => {
        if (rule.test) {
          const [file, title] = rule.test
          return input.tests.some(test => test.file === file && test.title === title && test.status === 'passed')
        }
        if (rule.source) return Object.values(input.report.get(rule.source)?.s ?? {}).some(count => count > 0)
        return input.runtime === true
      })
      return { platform, verdict: matching.length > 0 ? 'PASS' : eligible.length > 0 ? 'FAIL' : 'INCOMPLETE', evidence: matching.map(input => input.digest) }
    })
    const hits = platforms.filter(item => item.verdict === 'PASS').length
    const pass = ['GLOBAL', 'PLATFORM_ANY'].includes(rule.quantifier) ? hits > 0 : hits === platforms.length
    return { id: rule.id, verdict: pass ? 'PASS' : platforms.some(item => item.verdict === 'FAIL') ? 'FAIL' : 'INCOMPLETE', platforms }
  })
}

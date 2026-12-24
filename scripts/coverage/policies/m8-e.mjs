/**
 * M8-E milestone-independent coverage policy.
 *
 * M8-E keeps every M8-D obligation but stops treating one milestone's lane
 * list as the policy itself: the sealed Vitest lane is required on every
 * platform, while `node-command` lanes are admitted by descriptor (name,
 * command(s), admitted sources) without editing this file. A lane descriptor
 * lives in the layer directory as `lane.json`; the evidence index names the
 * layer directories and the policy matrix decides what is required.
 *
 * Descriptor schema: see `scripts/coverage/policy.mjs` and
 * `scripts/coverage/policies/m8-d.mjs`. The differences from the archived
 * M8-D policy are deliberate and machine-checkable:
 *   - `allowedLaneKinds` includes `node-command`;
 *   - `matrix` requires only the sealed Vitest lane per platform, so an
 *     engineering lane is additional evidence instead of a second policy;
 *   - `completion.required` is true, so every consumer must judge the exact
 *     100% gate and cannot report PASS while a deficit exists.
 *
 * @module scripts/coverage/policies/m8-e
 */

const PLATFORMS = ['darwin', 'linux', 'win32']

export default Object.freeze({
  schemaVersion: 2,
  id: 'm8-e',
  label: 'M8-E milestone-independent coverage policy',
  baseline: {
    acceptedSha: '38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459',
    changedBases: {
      incremental: '905b5fb9e8f1df33bdbdecbf0e817e792b4ba68e',
      cumulative: '01ebeae7924aa33a8c16e87595fe7bbb72c41403',
    },
  },
  platforms: PLATFORMS,
  lanes: {
    vitest: { kind: 'sealed-run', builtin: 'vitest' },
    // Any additional node-command lane is declared by its own layer descriptor
    // (`lane.json`); its name is validated there, never hard-coded here.
    'node-command': { kind: 'node-command' },
    'm7-stop': { kind: 'node-scenario', builtin: 'm7-stop' },
    'm6-sandbox': { kind: 'node-scenario', builtin: 'm6-sandbox' },
    'm2-cross-process': { kind: 'node-scenario', builtin: 'm2-cross-process' },
    'm3-lock': { kind: 'node-scenario', builtin: 'm3-lock' },
  },
  allowedLaneKinds: ['sealed-run', 'node-scenario', 'node-command'],
  requiredLanes: ['vitest'],
  matrix: PLATFORMS.map(platform => ({ platform, lane: 'vitest' })),
  skips: [
    ['tests/compat.spec.ts', 'is a candidate the warn mode deliberately let through', PLATFORMS, 'The pinned DSH release is an allowed release'],
    ['tests/unit/e2e-host-lifecycle.spec.ts', 'H01 registers the Host before readiness and releases it on SIGTERM', ['win32'], 'POSIX graceful signals'],
    ['tests/unit/e2e-host-lifecycle.spec.ts', 'H04 SIGTERM before ready releases the Host, the port and the temporary state', ['win32'], 'POSIX graceful signals'],
    ['tests/unit/e2e-host-lifecycle.spec.ts', 'H05 SIGINT before ready releases the Host, the port and the temporary state', ['win32'], 'POSIX graceful signals'],
    ['tests/unit/e2e-browser-lifecycle.spec.ts', 'T13 a parent runner cleans every owned browser and child on SIGTERM/SIGINT', ['win32'], 'POSIX graceful signals'],
    ['tests/unit/m4-artifact-store.spec.ts', 'creates private directories and files', ['win32'], 'POSIX file modes'],
    // The Python argv suite reads macOS libproc/sysctl structures and is only
    // executable on darwin; macOS owns that platform branch.
    ['tests/engineering/m8e-eng-darwin-argv.spec.ts', 'reads the real argv boundaries and instance identity of a live process', ['linux', 'win32'], 'macOS libproc/sysctl boundary'],
    ['tests/engineering/m8e-eng-darwin-argv.spec.ts', 'refuses an invalid pid and a pid that cannot be read', ['linux', 'win32'], 'macOS libproc/sysctl boundary'],
    ['tests/engineering/m8e-eng-darwin-argv.spec.ts', 'refuses an absent argc, an argv count mismatch and invalid UTF-8', ['linux', 'win32'], 'macOS libproc/sysctl boundary'],
    ['tests/engineering/m8e-eng-darwin-argv.spec.ts', 'emits the argv and identity through the stubbed sysctl/libproc contract', ['linux', 'win32'], 'macOS libproc/sysctl boundary'],
    ['tests/engineering/m8e-eng-darwin-argv.spec.ts', 'keeps the script source stable enough to prove the documented contract', ['linux', 'win32'], 'macOS libproc/sysctl boundary'],
    // The refusal needs a config that git still reads through to a real file
    // while lstat reports it as non-regular; only a symlink satisfies both and
    // unprivileged win32 cannot create one (a junction or directory makes
    // `git rev-parse` fail before the check runs).
    ['tests/engineering/m8e-eng-tooling-lefthook.spec.ts', 'refuses a common config that is not a regular file', ['win32'], 'unprivileged win32 cannot create a git-readable non-regular file'],
    ['tests/engineering/m8e-eng-tooling-lefthook.spec.ts', 'refuses an invalid worktree config file while the extension is active', ['win32'], 'unprivileged win32 cannot create a git-readable non-regular file'],
    ['tests/engineering/m8e-eng-tooling-lefthook.spec.ts', 'rethrows a worktree config lstat failure that is not a missing file', ['win32'], 'win32 maps lstat-through-a-file to ENOENT instead of ENOTDIR'],
    // On win32 lstat through a file maps to ENOENT (treated as absent), not
    // ENOTDIR, so the ENOTDIR refusal path has no trigger.
    // The release rehearsal exercises real npm CLI child processes, loopback
    // registries and POSIX SIGKILL breakpoints; win32 cannot witness those
    // process semantics. The pure scenario definitions still run everywhere.
    ['tests/engineering/release-rehearse.spec.ts', 'packs the real workspace bundle and reports the identity of the bytes', ['win32'], 'real npm pack fixture relies on POSIX process semantics'],
    ['tests/engineering/release-rehearse.spec.ts', 'S04 transport hooks seed once on the first publish and never again', ['win32'], 'real npm CLI spawn semantics'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario executes S11 end-to-end against a fresh real registry', ['win32'], 'real npm CLI spawn and local registry process'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario executes S01 as the full real pipeline with a zero-mutation rerun', ['win32'], 'real npm CLI spawn and POSIX process semantics'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario executes S09 against a pre-converged world as a first-run noop', ['win32'], 'real npm CLI spawn and local registry process'],
    ['tests/engineering/release-rehearse.spec.ts', 'childMain runs the whole pipeline in-process through the serialized config', ['win32'], 'real npm CLI spawn semantics'],
    ['tests/engineering/release-rehearse.spec.ts', 'runMatrix runs a filtered real selection and shapes the evidence object', ['win32'], 'real npm pack and registry process'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario reports machinery failure instead of throwing when the world cannot be arranged', ['win32'], 'real npm CLI spawn and local registry process'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario wires a scenario transport when one is defined', ['win32'], 'real npm CLI spawn semantics'],
    ['tests/engineering/release-rehearse.spec.ts', 'runMatrix aggregates a machinery failure into the FAIL verdict with non-Error formatting', ['win32'], 'real npm pack and registry process'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario executes S03: foreign bytes in the registry freeze the pipeline at zero mutations', ['win32'], 'real npm CLI spawn and local registry process'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario executes S10a: SIGKILL after the draft commit, recovery never recreates it', ['win32'], 'POSIX SIGKILL process truth'],
    ['tests/engineering/release-rehearse.spec.ts', 'runScenario executes S10d: SIGKILL after the release publish converges as a zero-mutation noop', ['win32'], 'POSIX SIGKILL process truth'],
    ['tests/engineering/release-rehearse.spec.ts', 'runs a vacuously-empty matrix selection to a passing exit', ['win32'], 'real npm pack and registry process'],
  ],
  obligations: [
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
  ],
  completion: {
    required: true,
    metrics: ['statements', 'branches', 'functions', 'lines'],
    zeroDenominator: 'domain',
    requireLanes: true,
  },
})

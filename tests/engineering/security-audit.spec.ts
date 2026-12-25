import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  advisoryChains,
  advisoryDecision,
  auditContext,
  classifyAdvisory,
  evaluateAudit,
  main as auditMain,
  parseArgs,
  runPnpmAudit,
  validateExceptions,
} from '../../scripts/security-audit.mjs'
import { loadRepositoryFacts } from '../../scripts/release-closure.mjs'

/**
 * The tiered audit gate is release-blocking machinery: every classification
 * rule, every exception validation rule and every verdict path gets a direct
 * test, including the fail-closed shapes.
 */

const temporaryDirectories: string[] = []

function scratch(prefix = 'm8f-audit-'): string {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  vi.restoreAllMocks()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

function logger() {
  const logs: string[] = []
  const errors: string[] = []
  return {
    logs,
    errors,
    log: (...values: unknown[]) => { logs.push(values.map(String).join(' ')) },
    error: (...values: unknown[]) => { errors.push(values.map(String).join(' ')) },
  }
}

const CONTEXT = {
  shippedNames: new Set(['zod', '@deepseek-ai/schemastery']),
  peerNames: new Set(['react', '@deepseek-ai/cordis']),
}

function advisory(module: string, severity: string, paths: string[], extra: Record<string, unknown> = {}) {
  return {
    id: 12345,
    module_name: module,
    severity,
    title: `${module} issue`,
    url: 'https://github.com/advisories/GHSA-test',
    github_advisory_id: `GHSA-${module}-test`,
    findings: [{ version: '1.0.0', paths }],
    ...extra,
  }
}

function auditOf(entries: Array<ReturnType<typeof advisory>>) {
  return { advisories: Object.fromEntries(entries.map((entry, index) => [String(index), entry])) }
}

function validException(overrides: Record<string, unknown> = {}) {
  return {
    advisory: 'GHSA-cross-spawn-test',
    package: 'cross-spawn',
    scope: 'peer-host',
    path: '.>@deepseek-ai/dsh>@deepseek-ai/dsh-mcp-client>cross-spawn',
    reason: 'upstream host dependency; exploitable surface not reachable through the plugin interface',
    owner: 'cherrchen',
    expiry: '2027-06-30',
    link: 'https://github.com/advisories/GHSA-test',
    ...overrides,
  }
}

describe('advisory chains', () => {
  it('splits paths into clean package segments without importers', () => {
    const chains = advisoryChains(advisory('x', 'high', ['.>@deepseek-ai/dsh>fflate', 'packages/bundle>zod']))
    expect(chains).toEqual([['@deepseek-ai/dsh', 'fflate'], ['packages/bundle', 'zod']])
  })

  it('accepts advisories without findings', () => {
    expect(advisoryChains({ module_name: 'x' })).toEqual([])
    expect(advisoryChains({ module_name: 'x', findings: [{}] })).toEqual([])
  })
})

describe('classification', () => {
  it('prefers shipped membership over every other signal', () => {
    expect(classifyAdvisory(advisory('zod', 'high', ['.>@deepseek-ai/dsh>zod']), CONTEXT)).toBe('shipped')
  })

  it('classifies peer modules and chains through peer or host packages', () => {
    expect(classifyAdvisory(advisory('react', 'high', ['.>react']), CONTEXT)).toBe('peer-host')
    expect(classifyAdvisory(advisory('undici', 'high', ['.>@deepseek-ai/dsh>undici']), CONTEXT)).toBe('peer-host')
    expect(classifyAdvisory(advisory('x', 'high', ['.>tool>@deepseek-ai/cordis>x']), CONTEXT)).toBe('peer-host')
  })

  it('classifies pure development chains as dev-test', () => {
    expect(classifyAdvisory(advisory('vite', 'critical', ['@vitest/coverage-v8>vitest>vite']), CONTEXT)).toBe('dev-test')
    expect(classifyAdvisory(advisory('lintonly', 'low', []), CONTEXT)).toBe('dev-test')
  })
})

describe('decisions', () => {
  it('ships moderate+ as gate failures and the rest as reports', () => {
    expect(advisoryDecision('shipped', 'critical')).toBe('gate-failure')
    expect(advisoryDecision('shipped', 'high')).toBe('gate-failure')
    expect(advisoryDecision('shipped', 'moderate')).toBe('gate-failure')
    expect(advisoryDecision('shipped', 'low')).toBe('report')
    expect(advisoryDecision('shipped', 'info')).toBe('report')
  })

  it('requires exceptions for peer-host critical/high only', () => {
    expect(advisoryDecision('peer-host', 'critical')).toBe('exception-required')
    expect(advisoryDecision('peer-host', 'high')).toBe('exception-required')
    expect(advisoryDecision('peer-host', 'moderate')).toBe('report')
  })

  it('never blocks on dev-test', () => {
    expect(advisoryDecision('dev-test', 'critical')).toBe('report')
  })
})

describe('exception validation', () => {
  it('accepts a sound registry', () => {
    expect(validateExceptions({ schemaVersion: 1, exceptions: [validException()] }, '2026-12-22')).toEqual([])
    expect(validateExceptions({ schemaVersion: 1, exceptions: [] }, '2026-12-22')).toEqual([])
  })

  it('rejects a malformed registry container', () => {
    expect(validateExceptions(null, '2026-12-22')).toEqual(['registry is not an object with an exceptions array'])
    expect(validateExceptions({}, '2026-12-22')).toEqual(['registry is not an object with an exceptions array'])
  })

  it('requires the registry schemaVersion', () => {
    expect(validateExceptions({ exceptions: [] }, '2026-12-22')).toEqual(['registry schemaVersion must be 1'])
    expect(validateExceptions({ schemaVersion: 2, exceptions: [] }, '2026-12-22')).toEqual(['registry schemaVersion must be 1'])
  })

  it('rejects impossible calendar dates while accepting real ones', () => {
    const errors = validateExceptions({
      schemaVersion: 1,
      exceptions: [
        validException({ expiry: '2027-02-30' }),
        validException({ expiry: '2027-13-01' }),
        validException({ expiry: '2027-02-29' }),
        validException({ expiry: '2028-02-29' }),
        validException({ expiry: '2026-2-3' }),
      ],
    }, '2026-12-22')
    expect(errors).toEqual([
      'exceptions[0].expiry is not an ISO date',
      'exceptions[1].expiry is not an ISO date',
      'exceptions[2].expiry is not an ISO date',
      'exceptions[4].expiry is not an ISO date',
    ])
  })

  it('reports every missing field, bad scope, bad date and expiry', () => {
    const errors = validateExceptions({
      schemaVersion: 1,
      exceptions: [
        {},
        'not-an-object',
        validException({ scope: 'everywhere' }),
        validException({ expiry: 'not-a-date' }),
        validException({ expiry: '2026-01-01' }),
        validException({ expiry: '2026-12-22' }),
      ],
    }, '2026-12-22')
    expect(errors.some(line => line.includes('exceptions[0].advisory is missing'))).toBe(true)
    expect(errors.some(line => line.includes('exceptions[0].expiry is missing'))).toBe(true)
    expect(errors.some(line => line.includes('exceptions[1] is not an object'))).toBe(true)
    expect(errors.some(line => line.includes('scope must be one of'))).toBe(true)
    expect(errors.some(line => line.includes('expiry is not an ISO date'))).toBe(true)
    expect(errors.some(line => line.includes('expired on 2026-01-01'))).toBe(true)
    // An expiry of exactly today is already expired: the gate evaluates
    // `expiry <= today` so the exception is dead on its final morning.
    expect(errors.some(line => line.includes('expired on 2026-12-22'))).toBe(true)
  })
})

describe('audit evaluation', () => {
  it('passes a clean inventory', () => {
    const report = evaluateAudit({ advisories: {} }, CONTEXT, { schemaVersion: 1, exceptions: [] }, '2026-12-22')
    expect(report.verdict).toBe('pass')
    expect(report.failures).toEqual([])
  })

  it('fails shipped moderate+ without any exception escape', () => {
    const audit = auditOf([advisory('zod', 'moderate', ['packages/bundle>zod'])])
    const report = evaluateAudit(audit, CONTEXT, { schemaVersion: 1, exceptions: [validException({ advisory: 'GHSA-zod-test', package: 'zod', scope: 'shipped' })] }, '2026-12-22')
    expect(report.verdict).toBe('fail')
    expect(report.failures.some(line => line.includes('shipped vulnerability') && line.includes('accepts fixes, not exceptions'))).toBe(true)
  })

  it('fails peer-host critical/high without exceptions and passes with sound ones', () => {
    const audit = auditOf([advisory('cross-spawn', 'critical', ['.>@deepseek-ai/dsh>cross-spawn'])])
    const bare = evaluateAudit(audit, CONTEXT, { schemaVersion: 1, exceptions: [] }, '2026-12-22')
    expect(bare.verdict).toBe('fail')
    expect(bare.failures.some(line => line.includes('no maintainer exception'))).toBe(true)
    const covered = evaluateAudit(audit, CONTEXT, { schemaVersion: 1, exceptions: [validException()] }, '2026-12-22')
    expect(covered.verdict).toBe('pass')
    expect(covered.advisories[0]?.decision).toBe('excepted')
  })

  it('refuses expired or malformed exceptions as covering approvals', () => {
    const audit = auditOf([advisory('cross-spawn', 'critical', ['.>@deepseek-ai/dsh>cross-spawn'])])
    const expired = evaluateAudit(audit, CONTEXT, { schemaVersion: 1, exceptions: [validException({ expiry: '2020-01-01' })] }, '2026-12-22')
    expect(expired.verdict).toBe('fail')
    expect(expired.failures.some(line => line.includes('no maintainer exception'))).toBe(true)
    expect(expired.registryErrors.some(line => line.includes('expired'))).toBe(true)
  })

  it('fails stale exceptions that match no live advisory', () => {
    const report = evaluateAudit({ advisories: {} }, CONTEXT, { schemaVersion: 1, exceptions: [validException()] }, '2026-12-22')
    expect(report.verdict).toBe('fail')
    expect(report.failures.some(line => line.includes('matches no live advisory'))).toBe(true)
  })

  it('reports moderate/low/dev-test without blocking and counts every tier', () => {
    const audit = auditOf([
      advisory('undici', 'moderate', ['.>@deepseek-ai/dsh>undici']),
      advisory('fast-uri', 'low', ['.>@deepseek-ai/dsh>fast-uri']),
      advisory('vite', 'critical', ['@vitest/coverage-v8>vite']),
      advisory('zod', 'low', ['packages/bundle>zod']),
    ])
    const report = evaluateAudit(audit, CONTEXT, { schemaVersion: 1, exceptions: [] }, '2026-12-22')
    expect(report.verdict).toBe('pass')
    expect(report.summary['peer-host'].moderate).toBe(1)
    expect(report.summary['peer-host'].low).toBe(1)
    expect(report.summary['dev-test'].critical).toBe(1)
    expect(report.summary.shipped.low).toBe(1)
  })

  it('tolerates missing advisories, titles and urls', () => {
    const bare = evaluateAudit({}, CONTEXT, { schemaVersion: 1, exceptions: [] }, '2026-12-22')
    expect(bare.verdict).toBe('pass')
    const noMeta = auditOf([advisory('vite', 'critical', ['x'], { title: undefined, url: undefined })])
    const report = evaluateAudit(noMeta, CONTEXT, { schemaVersion: 1, exceptions: [] }, '2026-12-22')
    expect(report.advisories[0]?.title).toBe('')
    expect(report.advisories[0]?.url).toBe('')
  })

  it('continues the evaluation when the registry itself is malformed', () => {
    const audit = auditOf([advisory('cross-spawn', 'critical', ['.>@deepseek-ai/dsh>cross-spawn'])])
    const report = evaluateAudit(audit, CONTEXT, {}, '2026-12-22')
    expect(report.verdict).toBe('fail')
    expect(report.registryErrors).toContain('registry is not an object with an exceptions array')
    expect(report.failures.some(line => line.includes('no maintainer exception'))).toBe(true)
  })

  it('ignores severities outside the known scale in the summary', () => {
    const audit = auditOf([advisory('vite', 'criticalish', ['x'])])
    const report = evaluateAudit(audit, CONTEXT, { schemaVersion: 1, exceptions: [] }, '2026-12-22')
    expect(report.summary['dev-test'].critical).toBe(0)
    expect(report.advisories[0]?.severity).toBe('criticalish')
  })

  it('falls back to the numeric id when no ghsa is recorded', () => {
    const audit = auditOf([advisory('zod', 'low', ['x'], { github_advisory_id: '' })])
    const report = evaluateAudit(audit, CONTEXT, { schemaVersion: 1, exceptions: [] }, '2026-12-22')
    expect(report.advisories[0]?.advisory).toBe('12345')
  })
})

describe('context derivation against the real workspace', () => {
  it('classifies the real closure and peer contract', () => {
    // The real repository facts: zod/schemastery ship, react/cordis are peers.
    const { lock, manifest } = loadRepositoryFacts(process.cwd())
    const context = auditContext(lock, manifest)
    expect(context.shippedNames.has('zod')).toBe(true)
    expect(context.peerNames.has('react')).toBe(true)
    expect(context.peerNames.has('@deepseek-ai/cordis')).toBe(true)
  })
})

describe('pnpm audit invocation', () => {
  it('parses stdout even when the exit code is non-zero', () => {
    const audit = runPnpmAudit(process.cwd(), () => ({ status: 1, stdout: '{"advisories":{}}', stderr: '' }) as never)
    expect(audit).toEqual({ advisories: {} })
  })

  it('fails closed when the output is not json', () => {
    expect(() => runPnpmAudit(process.cwd(), () => ({ status: 2, stdout: 'not json', stderr: 'spawn exploded' }) as never))
      .toThrow('pnpm audit did not produce JSON')
  })

  it('tolerates a missing stdout and a missing stderr in failure reports', () => {
    expect(() => runPnpmAudit(process.cwd(), () => ({ status: 2 }) as never))
      .toThrow('pnpm audit did not produce JSON')
  })

  it('propagates spawn errors', () => {
    expect(() => runPnpmAudit(process.cwd(), () => ({ error: new Error('spawn missing'), status: null, stdout: '' }) as never))
      .toThrow('spawn missing')
  })
})

describe('cli argument parsing', () => {
  it('parses every option', () => {
    expect(parseArgs(['--input', 'a.json', '--json', 'r.json', '--today', '2026-12-22', '--exceptions', 'e.json']))
      .toEqual({ input: 'a.json', json: 'r.json', today: '2026-12-22', exceptions: 'e.json' })
  })

  it('accepts no options at all', () => {
    expect(parseArgs([])).toEqual({})
  })

  it('refuses unknown options and missing values', () => {
    expect(() => parseArgs(['--verbose'])).toThrow('unknown option --verbose')
    expect(() => parseArgs(['--input'])).toThrow('--input requires a value')
  })
})

describe('cli behaviour', () => {
  function auditFixture() {
    return {
      advisories: {
        '1': advisory('cross-spawn', 'critical', ['.>@deepseek-ai/dsh>cross-spawn']),
        '2': advisory('vite', 'critical', ['@vitest/coverage-v8>vite']),
        '3': advisory('undici', 'moderate', ['.>@deepseek-ai/dsh>undici']),
      },
    }
  }

  function writeJson(dir: string, name: string, value: unknown) {
    const file = join(dir, name)
    writeFileSync(file, JSON.stringify(value))
    return file
  }

  it('prints the tiered summary and the failing verdict with machine output', () => {
    const dir = scratch()
    const input = writeJson(dir, 'audit.json', auditFixture())
    const exceptions = writeJson(dir, 'exceptions.json', { schemaVersion: 1, exceptions: [] })
    const reportFile = join(dir, 'report.json')
    const stream = logger()
    const code = auditMain(['--input', input, '--exceptions', exceptions, '--today', '2026-12-22', '--json', reportFile], stream, process.cwd())
    expect(code).toBe(1)
    expect(stream.logs).toContain('[security-audit] shipped: clean')
    expect(stream.logs.some(line => line.includes('peer-host: critical=1 moderate=1'))).toBe(true)
    expect(stream.logs.some(line => line.includes('dev-test: critical=1'))).toBe(true)
    expect(stream.errors.some(line => line.includes('no maintainer exception'))).toBe(true)
    expect(stream.logs.some(line => line.includes('verdict: FAIL'))).toBe(true)
    const report = JSON.parse(readFileSync(reportFile, 'utf8'))
    expect(report.verdict).toBe('fail')
    expect(report.today).toBe('2026-12-22')
  })

  it('passes with sound exceptions and exits zero', () => {
    const dir = scratch()
    const input = writeJson(dir, 'audit.json', auditFixture())
    const exceptions = writeJson(dir, 'exceptions.json', { schemaVersion: 1, exceptions: [validException()] })
    const stream = logger()
    expect(auditMain(['--input', input, '--exceptions', exceptions, '--today', '2026-12-22'], stream, process.cwd())).toBe(0)
    expect(stream.logs.some(line => line.includes('verdict: PASS'))).toBe(true)
  })

  it('prints registry errors through the cli', () => {
    const dir = scratch()
    const input = writeJson(dir, 'audit.json', { advisories: {} })
    const exceptions = writeJson(dir, 'exceptions.json', { schemaVersion: 1, exceptions: [validException({ expiry: '2020-01-01' })] })
    const stream = logger()
    expect(auditMain(['--input', input, '--exceptions', exceptions, '--today', '2026-12-22'], stream, process.cwd())).toBe(1)
    expect(stream.errors.some(line => line.startsWith('[security-audit] registry:') && line.includes('expired'))).toBe(true)
  })

  it('uses the repository defaults for today and the registry path', () => {
    // No --today/--exceptions: the cli reads `security/audit-exceptions.json`
    // under its root and the wall-clock date, exactly like the CI invocation.
    const root = scratch('m8f-audit-root-')
    mkdirSync(join(root, 'packages', 'bundle'), { recursive: true })
    mkdirSync(join(root, 'security'), { recursive: true })
    writeFileSync(join(root, 'pnpm-lock.yaml'), [
      "lockfileVersion: '9.0'",
      'importers:',
      '  packages/bundle:',
      '    dependencies:',
      '      zod:',
      '        specifier: 4.6.6',
      '        version: 4.6.6',
      'packages:',
      '  zod@4.6.6:',
      '    resolution:',
      '      integrity: sha512-AAAA',
      'snapshots:',
      '  zod@4.6.6: {}',
      '',
    ].join('\n'))
    writeFileSync(join(root, 'packages', 'bundle', 'package.json'), JSON.stringify({
      name: 'dsh-fusion-preset',
      version: '0.0.0',
      dependencies: { zod: '4.6.6' },
      peerDependencies: { react: '^18.3.1' },
    }))
    writeJson(join(root, 'security'), 'audit-exceptions.json', { schemaVersion: 1, exceptions: [] })
    const stream = logger()
    const spawn = () => ({ status: 1, stdout: JSON.stringify({ advisories: {} }), stderr: '' })
    expect(auditMain([], stream, root, spawn as never)).toBe(0)
    expect(stream.logs.some(line => line.includes('verdict: PASS'))).toBe(true)
  })

  it('runs the live pnpm audit when no input file is given', () => {
    const dir = scratch()
    const exceptions = writeJson(dir, 'exceptions.json', { schemaVersion: 1, exceptions: [] })
    const stream = logger()
    const spawn = () => ({ status: 1, stdout: JSON.stringify({ advisories: {} }), stderr: '' })
    expect(auditMain(['--exceptions', exceptions, '--today', '2026-12-22'], stream, process.cwd(), spawn as never)).toBe(0)
  })
})

describe('direct invocation', () => {
  async function invokeDirect(args: string[]) {
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...values: unknown[]) => { errors.push(values.map(String).join(' ')) })
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const script = fileURLToPath(new URL('../../scripts/security-audit.mjs', import.meta.url))
    const savedArgv = process.argv
    process.argv = [process.execPath, script, ...args]
    process.exitCode = undefined
    vi.resetModules()
    try {
      await import('../../scripts/security-audit.mjs?direct=' + String(Math.random()))
    } finally {
      process.argv = savedArgv
      process.exitCode = undefined
    }
    return { errors }
  }

  it('runs the audit as a command against an input fixture', async () => {
    const dir = scratch()
    const input = join(dir, 'audit.json')
    writeFileSync(input, JSON.stringify({ advisories: {} }))
    const exceptions = join(dir, 'exceptions.json')
    writeFileSync(exceptions, JSON.stringify({ schemaVersion: 1, exceptions: [] }))
    const { errors } = await invokeDirect(['--input', input, '--exceptions', exceptions, '--today', '2026-12-22'])
    expect(errors).toEqual([])
  })

  it('converts usage errors into a clean message and a non-zero exit', async () => {
    const { errors } = await invokeDirect(['--bogus'])
    expect(errors.some(line => line.includes('[security-audit] unknown option --bogus'))).toBe(true)
  })

  it('converts even a non-Error throw into a clean message', async () => {
    vi.doMock('node:fs', async importOriginal => ({
      ...(await importOriginal<typeof import('node:fs')>()),
      readFileSync: () => { throw new String('primitive failure') },
    }))
    const dir = scratch()
    const input = join(dir, 'audit.json')
    const { errors } = await invokeDirect(['--input', input])
    expect(errors.some(line => line.includes('[security-audit] primitive failure'))).toBe(true)
    vi.doUnmock('node:fs')
    vi.resetModules()
  })
})

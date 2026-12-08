/**
 * G6-10 crash-recovery evidence with real operating-system processes.
 *
 * Process A (role `crash`) journals a native start effect as SENT and then
 * SIGKILLs itself. Process B (role `recover`) opens the same database, runs the
 * production recovery pass, and must freeze the unknown effect: the domain is
 * uncertain, the effect stays unknown, and no native call is replayed.
 *
 * @module scripts/e2e/m6-crash-recovery
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const CHILD = join(REPO, 'scripts', 'e2e', 'm6-crash-child.mjs')
const EVIDENCE = join(REPO, 'evidence', 'm6', 'crash-recovery')
const KEEP = process.env.DSH_FUSION_E2E_KEEP === '1'

const checks = []
const failures = []
function check(ok, label, detail = '') {
  checks.push({ label, ok, detail })
  if (!ok) failures.push({ label, detail })
  console.log((ok ? '[PASS] ' : '[FAIL] ') + label + (detail === '' ? '' : ' — ' + detail))
}

rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(EVIDENCE, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'm6-crash-recovery-'))
const databasePath = join(work, 'state.sqlite')
const nativeMarkerPath = join(work, 'native-start-marker')
const progressPath = join(work, 'progress.json')

try {
  // 1. A real child process journals a sent effect and SIGKILLs itself.
  const crashed = spawnSync(process.execPath, [CHILD, 'crash', databasePath, nativeMarkerPath, progressPath], { cwd: REPO, encoding: 'utf8' })
  const crashTerminated = process.platform === 'win32'
    ? crashed.status !== 0 && crashed.status !== null
    : crashed.signal === 'SIGKILL'
  check(crashTerminated, 'the first OS process really died by the platform terminate operation with the native start unconfirmed', 'signal=' + String(crashed.signal) + ' status=' + String(crashed.status))
  check(existsSync(progressPath), 'the sent-effect journal row was written before the crash', progressPath)
  check(existsSync(nativeMarkerPath + '.would-have-started') && !existsSync(nativeMarkerPath), 'the crashed process reached the sent-effect journal but never performed the native call', '')
  const progress = existsSync(progressPath) ? JSON.parse(readFileSync(progressPath, 'utf8')) : {}

  // 2. A fresh OS process runs the production recovery pass on the same file.
  const recovered = spawnSync(process.execPath, [CHILD, 'recover', databasePath, nativeMarkerPath], { cwd: REPO, encoding: 'utf8' })
  check(recovered.status === 0, 'the recovered OS process exits cleanly', 'status=' + String(recovered.status) + ' stderr=' + String(recovered.stderr ?? '').slice(0, 500))
  const line = String(recovered.stdout ?? '').split('\n').find(entry => entry.startsWith('[crash-child] '))
  check(line !== undefined, 'the recovered process reports the production recovery result', line ?? 'missing')
  const result = line === undefined ? null : JSON.parse(line.slice('[crash-child] '.length))
  check(result !== null && result.uncertainDomains >= 1, 'recovery froze the domain instead of resuming it', JSON.stringify(result?.uncertainDomains))
  check(result !== null && result.unknownEffects >= 1, 'recovery recorded the unconfirmed native effect as unknown', JSON.stringify(result?.unknownEffects))
  check(result !== null && result.phase === 'uncertain', 'the recovered domain phase is uncertain', String(result?.phase))
  check(result !== null && result.convergence === 'uncertain', 'the recovered convergence is explicitly uncertain', String(result?.convergence))
  check(result !== null && result.startEffectStates.every(state => state === 'uncertain'), 'the sent-without-receipt effect stays uncertain and is never replayed', JSON.stringify(result?.startEffectStates))
  check(!existsSync(nativeMarkerPath), 'the recovery process performed no replayed native start', nativeMarkerPath)

  writeFileSync(join(EVIDENCE, 'crash-recovery.json'), JSON.stringify({
    databasePath,
    progress,
    result,
    checks,
    failures,
  }, null, 2) + '\n')
} finally {
  if (!KEEP) rmSync(work, { recursive: true, force: true })
}

console.log(failures.length === 0
  ? '\n[E2P-M6-CRASH] ' + String(checks.length) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E2P-M6-CRASH] ' + String(failures.length) + ' of ' + String(checks.length) + ' check(s) failed')
process.exit(failures.length === 0 ? 0 : 1)

/**
 * M7 PF-12 evidence: two independent Host faults are two recovery occurrences.
 *
 * Four real OS processes share one database: a crash, a recovery+confirmation,
 * a second crash after the domain legally resumed, and a final recovery where
 * the late confirmation of the first case must be refused while the second
 * case stays independently actionable.
 *
 * @module scripts/e2e/m7-recovery-crash
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const CHILD = join(REPO, 'scripts', 'e2e', 'm7-recovery-child.mjs')
const EVIDENCE = join(REPO, 'evidence', 'm7', 'recovery-two-faults')
const KEEP = process.env.DSH_FUSION_E2E_KEEP === '1'

const checks = []
const failures = []
function check(ok, label, detail = '') {
  checks.push({ label, ok, detail })
  if (!ok) failures.push({ label, detail })
  console.log((ok ? '[PASS] ' : '[FAIL] ') + label + (detail === '' ? '' : ' — ' + detail))
}

function run(role, db, progress, extra) {
  const args = [CHILD, role, db, progress ?? '-']
  if (extra !== undefined) args.push(extra)
  const result = spawnSync(process.execPath, args, { cwd: REPO, encoding: 'utf8' })
  const line = String(result.stdout ?? '').split('\n').find(entry => entry.startsWith('[recovery-child] '))
  let value = null
  if (line !== undefined) {
    try { value = JSON.parse(line.slice('[recovery-child] '.length)) } catch { value = null }
  }
  return { result, value }
}

rmSync(EVIDENCE, { recursive: true, force: true })
mkdirSync(EVIDENCE, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'm7-recovery-'))
const databasePath = join(work, 'state.sqlite')
const progress1 = join(work, 'fault-1.json')
const progress2 = join(work, 'fault-2.json')
const nativeMarker = join(work, 'native-marker')

try {
  const crash1 = run('crash', databasePath, progress1)
  check(crash1.result.signal === 'SIGKILL', 'the first OS process died by SIGKILL after a real started activation', 'signal=' + String(crash1.result.signal))
  check(existsSync(progress1), 'the first fault recorded its activation and effect', progress1)
  const firstFault = existsSync(progress1) ? JSON.parse(readFileSync(progress1, 'utf8')) : {}

  const recover1 = run('recover', databasePath, join(work, 'report-1.json'))
  const r1 = recover1.value
  check(recover1.result.status === 0 && r1 !== null, 'the first recovery process exited cleanly with a report', 'status=' + String(recover1.result.status))
  check(r1 !== null && r1.report.uncertain >= 1, 'the first fault froze one uncertain domain', JSON.stringify(r1?.report))
  check(r1 !== null && r1.cases.length === 1, 'the first fault opened exactly one recovery case', JSON.stringify(r1?.cases))
  check(r1 !== null && r1.reused.every(Boolean), 're-running recovery on the same facts reused the same case', JSON.stringify(r1?.reused))
  check(r1 !== null && r1.stale?.confirmed === false, 'a stale aggregate version cannot confirm even the open case', JSON.stringify(r1?.stale))
  check(r1 !== null && r1.confirmed?.confirmed === true, 'the user confirmation with the observed version was accepted', JSON.stringify(r1?.confirmed))
  check(r1 !== null && r1.afterConfirm?.phase === 'lead-active', 'the confirmed domain returned to a legal Lead generation', String(r1?.afterConfirm?.phase))
  check(r1 !== null && r1.afterConfirm?.convergence === 'uncertain', 'confirmation did not pretend the unknown activation converged', String(r1?.afterConfirm?.convergence))
  const caseA = r1?.cases?.[0]?.caseId ?? null
  check(typeof caseA === 'string' && caseA.startsWith('recovery-'), 'case A carries a per-occurrence identity', String(caseA))

  const crash2 = run('crash', databasePath, progress2)
  check(crash2.result.signal === 'SIGKILL', 'the second, independent OS process died by SIGKILL during a new activation', 'signal=' + String(crash2.result.signal))
  const secondFault = existsSync(progress2) ? JSON.parse(readFileSync(progress2, 'utf8')) : {}
  check(String(secondFault.activationId) !== String(firstFault.activationId), 'the second fault has its own activation identity', String(secondFault.activationId))
  check(String(secondFault.sidekickSessionId) !== String(firstFault.sidekickSessionId), 'the second fault has its own Sidekick Session', String(secondFault.sidekickSessionId))

  const recover2 = run('recover', databasePath, join(work, 'report-2.json'), caseA)
  const r2 = recover2.value
  check(recover2.result.status === 0 && r2 !== null, 'the second recovery process exited cleanly with a report', 'status=' + String(recover2.result.status))
  check(r2 !== null && r2.report.uncertain >= 1, 'the second fault froze the domain again', JSON.stringify(r2?.report))
  const caseB = r2?.cases?.[0]?.caseId ?? null
  check(typeof caseB === 'string' && caseB !== caseA, 'the second fault opened an independent recovery case', String(caseB) + ' vs ' + String(caseA))
  check(r2 !== null && r2.reused.every(Boolean), 'repeated observation of the second fault kept its own case', JSON.stringify(r2?.reused))
  check(r2 !== null && r2.late?.confirmed === false, 'a late confirmation of case A was refused', JSON.stringify(r2?.late))
  check(r2 !== null && r2.stale?.confirmed === false, 'a stale version cannot confirm case B', JSON.stringify(r2?.stale))
  check(r2 !== null && r2.confirmed?.confirmed === true, 'case B was confirmed with its own observed version', JSON.stringify(r2?.confirmed))
  check(r2 !== null && r2.afterConfirm?.phase === 'lead-active', 'case B returned the domain to a legal Lead generation', String(r2?.afterConfirm?.phase))
  check(r2 !== null && r2.afterConfirm?.convergence === 'uncertain', 'unknown native work stayed uncertain after the confirmation', String(r2?.afterConfirm?.convergence))
  check(r2 !== null && r2.approval?.state === 'uncertain', 'the approval occurrence from the dead process is durable uncertain', JSON.stringify(r2?.approval))
  check(r2 !== null && r2.approvalDecision?.settle === false, 'an approval request of a dead process is never settled', JSON.stringify(r2?.approvalDecision))
  check(r2 !== null && r2.activations.length >= 2 && r2.activations.every(entry => entry.state === 'uncertain'), 'neither crashed activation is replayed or rewritten as completed', JSON.stringify(r2?.activations))
  check(r2 !== null && r2.effects.every(entry => entry.state === 'confirmed'), 'recovery did not replay or fabricate a native effect', JSON.stringify(r2?.effects))
  check(!existsSync(nativeMarker), 'no recovery process performed a native call', nativeMarker)

  writeFileSync(join(EVIDENCE, 'two-faults.json'), JSON.stringify({
    databasePath,
    firstFault,
    secondFault,
    caseA,
    caseB,
    recover1: r1,
    recover2: r2,
    checks,
    failures,
  }, null, 2) + '\n')
} finally {
  if (!KEEP) rmSync(work, { recursive: true, force: true })
}

console.log(failures.length === 0
  ? '\n[E2P-M7-RECOVERY] ' + String(checks.length) + ' checks passed; evidence in ' + EVIDENCE
  : '\n[E2P-M7-RECOVERY] ' + String(failures.length) + ' of ' + String(checks.length) + ' check(s) failed')
process.exit(failures.length === 0 ? 0 : 1)

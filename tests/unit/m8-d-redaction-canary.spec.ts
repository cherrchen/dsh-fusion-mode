/**
 * M8DE-18 cross-entry secret canary contract.
 *
 * Durable evidence is intentionally authoritative and is not rewritten. The
 * canaries below may therefore remain in canonical operation fingerprints, but
 * every operator-facing log/diagnostic/status/approval rendering boundary must
 * redact their secret shapes. Redaction also makes the affected approval view
 * incomplete, which removes the Allow affordance instead of silently approving
 * an operation the user could not inspect byte-for-byte.
 *
 * @module tests/unit/m8-d-redaction-canary
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { redactSecretText } from '../../packages/host/src/security/redaction.ts'
import { resolveOperationFacts, type OperationEventView } from '../../packages/host/src/service.ts'
import { brandAs, FUSION_BUDGET } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { normalizeEvidenceEvent } from '../../packages/host/src/evidence/index.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'
import { mountFusionHarness } from '../native/support/fusion-harness.ts'

const CANARIES = {
  openai: 'sk-fusionRegressionCanary123456',
  bearer: 'Bearer abcdefghijklmnopqrstuvwxyz',
  github: 'ghp_abcdefghijklmnopqrstuvwxyz123456',
  gitlab: 'glpat-abcdefghijklmnopqrstuvwxyz',
  aws: 'AKIAABCDEFGHIJKLMNOP',
  google: 'AIza' + 'g'.repeat(35),
  jwt: 'eyJabcdefghijklmnop.' + 'eyJabcdefghijklmnop.' + 'signatureabcdefghij',
} as const

function event(type: string, seq: number, data: unknown): OperationEventView {
  return { type, seq, data }
}

describe('M8DE-18 secret-shape redaction', () => {
  it('redacts keyed credentials, bearer tokens and common provider token shapes', () => {
    const input = [
      `OPENAI_API_KEY=${CANARIES.openai}`,
      `token: ${CANARIES.openai} trailing secret material`,
      `authorization: ${CANARIES.bearer}`,
      CANARIES.bearer,
      CANARIES.github,
      CANARIES.gitlab,
      CANARIES.aws,
      CANARIES.google,
      CANARIES.jwt,
    ].join('\n')
    const output = redactSecretText(input)
    for (const secret of Object.values(CANARIES)) expect(output).not.toContain(secret)
    expect(output).toContain('[redacted]')
    expect(output).toContain('OPENAI_API_KEY=')
  })

  it('redacts a complete PEM private-key block without redacting ordinary hashes or prose', () => {
    const pem = '-----BEGIN PRIVATE KEY-----\nabc123SECRET\n-----END PRIVATE KEY-----'
    expect(redactSecretText('before ' + pem + ' after')).toBe('before [redacted] after')
    const ordinary = 'sha256 0123456789abcdef0123456789abcdef; tokenless diagnostic prose'
    expect(redactSecretText(ordinary)).toBe(ordinary)
  })

  it('keeps raw canonical evidence but redacts the approval view and removes Allow completeness', () => {
    const command = `printf %s ${CANARIES.openai} && curl -H "authorization: ${CANARIES.bearer}" https://example.invalid`
    const events = [
      event('turn/start', 10, {}),
      event('tool/ptc-dispatch-start', 11, {
        rootCallId: 'root-1', parentCallId: 'root-1', subCallId: 'sub-1', name: 'bash',
        arguments: { command, workdir: '/tmp', description: 'uses credential canaries' },
      }),
      event('approval/asked', 12, { id: 'req-1', toolName: 'bash', callId: 'sub-1' }),
    ]
    const facts = resolveOperationFacts(events, { callId: 'sub-1', seq: 12, nativeTurn: '10' }, 'bash')
    expect(facts).not.toBeNull()
    expect(facts!.canonical).toContain(CANARIES.openai)
    expect(facts!.canonical).toContain(CANARIES.bearer)
    for (const secret of [CANARIES.openai, CANARIES.bearer]) expect(facts!.summary).not.toContain(secret)
    expect(facts!.summary).toContain('[redacted]')
    expect(facts!.complete).toBe(false)
  })
  it('redacts the in-memory diagnostic export, /fusion status rendering and default logger buffer', async () => {
    const harness = await mountFusionHarness({ script: [] })
    try {
      const lead = 'lead-redaction-canary'
      const agent = await harness.createLead(lead)
      const secret = CANARIES.openai
      ;(harness.service as unknown as { note(message: string): void }).note('provider failed with OPENAI_API_KEY=' + secret)
      expect(harness.service.diagnostics.join('\n')).not.toContain(secret)
      const status = await harness.service.runControlCommand(agent, { action: 'status', args: [] }, 'cmd-redaction-status')
      expect(status.text).toContain('diagnostics=')
      expect(status.text).not.toContain(secret)
      const loggerBuffer = JSON.stringify((harness.ctx.logger as unknown as { buffer: unknown }).buffer)
      expect(loggerBuffer).not.toContain(secret)
      expect(loggerBuffer).toContain('[redacted]')
    } finally {
      await harness.dispose()
    }
  })

  it('keeps authoritative SQLite evidence bytes intact while display boundaries redact them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fusion-m8d-redaction-evidence-'))
    const database = FusionDatabase.open({ path: join(dir, 'state.sqlite') })
    try {
      const store = new FusionStore(database)
      let counter = 0
      const coordinator = new FusionCoordinator({ store, nextSessionId: () => 'sk-redaction-' + String(++counter), generateId: prefix => prefix + '-redaction-' + String(++counter) })
      const lead = 'lead-redaction-authoritative'
      coordinator.ensureLeadDomain(brandAs<'NativeSessionId'>(lead))
      coordinator.leadTurnStarted(brandAs<'NativeSessionId'>(lead))
      const secret = CANARIES.openai
      const argumentsJson = JSON.stringify({ command: 'printf %s ' + secret })
      const normalized = normalizeEvidenceEvent({
        sessionId: lead,
        event: { type: 'tool/call', seq: 7, data: { name: 'bash', callId: 'call-secret', arguments: argumentsJson } },
      }, FUSION_BUDGET.queryResponseBytes)
      expect(normalized).not.toBeNull()
      await coordinator.recordToolOccurrence({ leadSessionId: brandAs<'LeadSessionId'>(lead), phase: normalized!.phase, occurrence: normalized!.occurrence })
      const snapshot = coordinator.snapshot(brandAs<'LeadSessionId'>(lead))
      expect(snapshot?.toolEvidence).toHaveLength(1)
      expect(snapshot!.toolEvidence[0]!.argumentsJson).toBe(argumentsJson)
      expect(snapshot!.toolEvidence[0]!.argumentsJson).toContain(secret)
    } finally {
      database.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

})

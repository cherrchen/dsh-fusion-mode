/**
 * M8-C / C0 — SQL Query Plan Audit.
 *
 * Opens a real migrated Fusion SQLite database, seeds a representative
 * collaboration domain (every projection-relevant table has rows; cold history
 * is large), captures the exact SQL and bindings the production coordinator
 * issues, then runs `EXPLAIN QUERY PLAN` with those bindings on the same
 * database. The artifact is the formal query-plan inventory for M8-C.
 *
 * No production code is modified: the capture wraps the database handle inside
 * this benchmark process only.
 *
 * @module tests/bench/m8-c-query-plan
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { brandAs, type LeadSessionId } from '../../packages/contracts/src/index.ts'
import { FusionCoordinator } from '../../packages/host/src/coordinator.ts'
import { FusionDatabase } from '../../packages/host/src/infrastructure/persistence/sqlite/database.ts'
import { FusionStore } from '../../packages/host/src/infrastructure/persistence/sqlite/fusion-store.ts'

const workspaces: string[] = []
afterAll(() => {
  while (workspaces.length > 0) {
    const directory = workspaces.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

const LEAD = brandAs<'LeadSessionId'>('lead-bench')
const STAMP = '2026-12-08T00:00:00.000Z'

const SEEDED_TABLES = [
  'user_tasks', 'role_bindings', 'activation_intents', 'plans', 'plan_tasks', 'batches',
  'communications', 'handoffs', 'effects', 'continuations', 'repair_supplements',
  'acceptances', 'approvals', 'audit_events', 'tool_evidence', 'activation_contexts',
  'artifacts', 'plan_revisions', 'batch_revisions', 'batch_tasks', 'task_progress',
  'control_commands', 'steering_records', 'recovery_cases', 'runtime_interventions',
  'route_overrides',
] as const

/** Rows per table; the cold collections get a history-scale tier. */
function rowCountOf(table: string): number {
  if (table === 'audit_events') return 5_000
  if (table === 'route_overrides') return 2
  if (table === 'communications' || table === 'tool_evidence') return 2_000
  return 200
}

interface ColumnInfo {
  readonly name: string
  readonly type: string
  readonly notnull: number
  readonly dflt_value: unknown
  readonly pk: number
}

/** Deterministic value for one seeded column, keyed by name. */
function valueOf(table: string, column: ColumnInfo, row: number): unknown {
  const name = column.name
  if (name === 'lead_session_id') return LEAD
  if (name.endsWith('_json')) return name === 'tags_json' || name === 'task_ids_json' || name === 'communication_refs_json' ? '[]' : '{}'
  if (name === 'seq') return row + 2
  if (name === 'revision' || name === 'plan_revision' || name === 'version' || name === 'epoch') return 1
  if (name === 'position') return row
  if (name.endsWith('_ms') || name.endsWith('_steps')) return 0
  if (name === 'role') return table === 'route_overrides' && row === 0 ? 'lead' : 'sidekick'
  if (name === 'state') return table === 'approvals' ? 'decided' : table === 'recovery_cases' ? 'resolved' : table === 'effects' ? 'sent' : 'idle'
  if (name === 'status') return table === 'plan_tasks' ? 'pending' : table === 'batches' ? 'planned' : table === 'user_tasks' ? 'active' : 'active'
  if (name === 'phase') return 'completed'
  if (name === 'lifecycle') return 'ended'
  if (name === 'kind') return 'delegation'
  if (name === 'enabled') return 1
  if (name === 'stop_requested' || name === 'pause_requested') return 0
  if (name === 'owner_session_id' || name === 'native_session_id' || name === 'source_session_id') return `${table}-${row}-session`
  if (name.endsWith('_at') || name === 'updated_at' || name === 'created_at') return STAMP
  if (name.endsWith('_id') || name.endsWith('_key') || name.endsWith('_hash') || name.endsWith('_fingerprint') || name.endsWith('_token')) return `${table}-${row}-${name}`
  if (name === 'content' || name === 'message' || name === 'title' || name === 'objective' || name === 'summary' || name === 'prompt' || name === 'reason_code' || name === 'convergence' || name === 'strategy' || name === 'tool_name' || name === 'summary_json') return `${table}-${row}`
  if (name === 'criteria_json' || name === 'constraints_json' || name === 'route_json' || name === 'detail_json' || name === 'payload_json' || name === 'native_receipt' || name === 'arguments_json' || name === 'result_json' || name === 'snapshot_json' || name === 'tasks_json') return '{}'
  return `${table}-${row}-${name}`
}

/** Seed one row per column of a table, leaving nullable columns unset. */
function seedRows(database: FusionDatabase, table: string, rows: number): number {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[]
  const insertColumns = columns.filter(column => column.notnull === 1 || column.pk > 0)
  const sql = `INSERT INTO ${table} (${insertColumns.map(column => column.name).join(', ')}) VALUES (${insertColumns.map(() => '?').join(', ')})`
  const statement = database.prepare(sql)
  for (let row = 0; row < rows; row += 1) {
    statement.run(...insertColumns.map(column => valueOf(table, column, row)))
  }
  return rows
}

interface CapturedQuery {
  readonly sql: string
  readonly args: readonly unknown[]
  readonly source: string
}

interface PlanRow {
  readonly id: number
  readonly parent: number
  readonly detail: string
}

/** Build the fixture and return the captured production queries with plans. */
function audit(): unknown {
  const directory = mkdtempSync(join(tmpdir(), 'fusion-m8c-query-plan-'))
  workspaces.push(directory)
  const database = FusionDatabase.open({ path: join(directory, 'state.sqlite') })
  try {
    const store = new FusionStore(database)
    store.transaction(LEAD, tx => {
      tx.insertCollaboration({
        leadSessionId: LEAD,
        enabled: true,
        stateVersion: 1,
        seq: 1,
        epoch: 1,
        phase: 'idle',
        ownerSessionId: null,
        activeUserTaskId: null,
        activeBatchId: null,
        pendingHandoffId: null,
        stopRequested: false,
        pauseRequested: false,
        stopReason: null,
        pauseReason: null,
        convergence: 'idle',
        convergenceReason: null,
        reasonCode: null,
        createdAt: STAMP,
        updatedAt: STAMP,
      })
    })
    const rowCounts: Record<string, number> = {}
    for (const table of SEEDED_TABLES) rowCounts[table] = seedRows(database, table, rowCountOf(table))

    const captured: CapturedQuery[] = []
    const originalPrepare = database.prepare.bind(database)
    let source = 'snapshot'
    database.prepare = (sql: string) => {
      const statement = originalPrepare(sql)
      return new Proxy(statement, {
        get(target, property) {
          const value = Reflect.get(target, property, target)
          if (property !== 'all' && property !== 'get') return value
          return (...args: unknown[]) => {
            captured.push({ sql, args, source })
            return (value as (...params: unknown[]) => unknown).apply(target, args)
          }
        },
      })
    }
    const coordinator = new FusionCoordinator({ store })
    coordinator.snapshot(LEAD)
    source = 'taskDecision'
    coordinator.taskDecisionOf(LEAD)
    source = 'projectionFacts'
    const narrow = coordinator as FusionCoordinator & { projectionFacts?: (lead: LeadSessionId) => unknown }
    narrow.projectionFacts?.(LEAD)
    database.prepare = originalPrepare

    const unique = new Map<string, { sql: string; args: readonly unknown[]; sources: Set<string> }>()
    for (const query of captured) {
      const key = query.sql + '\u0000' + query.source
      const existing = unique.get(key)
      if (existing === undefined) unique.set(key, { sql: query.sql, args: query.args, sources: new Set([query.source]) })
      else existing.sources.add(query.source)
    }
    const plans = []
    for (const query of unique.values()) {
      let rows: PlanRow[]
      let error: string | null = null
      try {
        rows = database.prepare('EXPLAIN QUERY PLAN ' + query.sql).all(...query.args) as PlanRow[]
      } catch (caught) {
        rows = []
        error = String(caught)
      }
      const detail = rows.map(row => row.detail).join(' | ')
      plans.push({
        sql: query.sql,
        args: query.args.map(arg => typeof arg === 'string' ? arg.slice(0, 80) : arg),
        sources: [...query.sources],
        plan: rows,
        error,
        classification: {
          scan: /SCAN/u.test(detail),
          search: /SEARCH/u.test(detail),
          tempBTree: /TEMP B-TREE/u.test(detail),
          covering: /COVERING INDEX/u.test(detail),
        },
      })
    }
    const indexes: Record<string, unknown> = {}
    for (const table of SEEDED_TABLES) {
      indexes[table] = database.prepare(`PRAGMA index_list(${table})`).all()
    }
    return { rowCounts, plans, indexes }
  } finally {
    database.close()
  }
}

describe('M8-C SQL query plan inventory', () => {
  it('captures the production snapshot, decision and projection reads with their plans', () => {
    const result = audit() as {
      rowCounts: Record<string, number>
      plans: readonly { sql: string; sources: readonly string[]; plan: readonly PlanRow[] }[]
      indexes: Record<string, unknown>
    }
    const directory = new URL('../../evidence/m8-c/query-plans/', import.meta.url)
    mkdirSync(directory, { recursive: true })
    writeFileSync(new URL('query-plan-inventory.json', directory), JSON.stringify({
      benchmark: 'm8-c-query-plan',
      environment: { node: process.version, platform: process.platform + '-' + process.arch },
      note: 'Real migrated Fusion SQLite database; exact SQL/bindings captured from the production coordinator; EXPLAIN QUERY PLAN executed with those bindings.',
      dataset: { lead: LEAD, rows: result.rowCounts },
      planCount: result.plans.length,
      plans: result.plans,
      indexes: result.indexes,
    }, null, 2) + '\n')
    expect(result.plans.length).toBeGreaterThan(15)
    // Every captured read must have a plan; an EXPLAIN failure is not evidence.
    for (const plan of result.plans) expect(plan.plan.length, plan.sql).toBeGreaterThan(0)
  })
})

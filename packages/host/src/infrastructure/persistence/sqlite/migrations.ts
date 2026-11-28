/**
 * Monotonic schema migrations of the plugin-private database.
 *
 * Version 1 is the M1 PTC evidence schema and is kept byte-for-byte compatible
 * so an existing M1 database opens without data loss. Version 2 adds the
 * durable collaboration domain. Unknown newer versions are refused before any
 * write; a failed migration rolls back and leaves the database at its previous
 * version.
 *
 * @module @dsh-fusion-mode/host/infrastructure/persistence/sqlite/migrations
 */

import type { DatabaseSync } from 'node:sqlite'

/** Highest schema version this build understands. */
export const FUSION_SCHEMA_VERSION = 3

/** One schema migration step. */
export interface Migration {
  /** Monotonic version this step installs. */
  readonly version: number
  /** Short description recorded in review notes. */
  readonly description: string
  /** Apply the step inside the caller-owned transaction. */
  readonly apply: (db: DatabaseSync) => void
}

/** Create the M1 PTC evidence table exactly as M1 shipped it. */
function applyV1(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS ptc_tool_calls (
    session_id TEXT NOT NULL,
    sub_call_id TEXT NOT NULL,
    root_call_id TEXT NOT NULL,
    parent_call_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    status TEXT NOT NULL,
    arguments_json TEXT,
    content_json TEXT,
    error_text TEXT,
    started_seq INTEGER NOT NULL,
    settled_seq INTEGER,
    PRIMARY KEY (session_id, sub_call_id)
  )`)
}

/**
 * Create the durable collaboration domain.
 *
 * Every business table carries `lead_session_id` as the first primary-key
 * column and references the `collaborations` aggregate, so a query can never
 * cross a collaboration domain. Native Session bindings are unique across the
 * whole database, which makes a reserved Sidekick Session id unusable by any
 * other domain. Cross-entity references inside one transaction (handoff ↔
 * activation ↔ effect) are recorded as explicit columns with same-domain
 * indexes instead of foreign keys because they are written in creation order
 * that cannot satisfy both directions at once.
 */
function applyV2(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS collaborations (
      lead_session_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      state_version INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      epoch INTEGER NOT NULL,
      phase TEXT NOT NULL,
      owner_session_id TEXT,
      active_user_task_id TEXT,
      active_batch_id TEXT,
      pending_handoff_id TEXT,
      stop_requested INTEGER NOT NULL DEFAULT 0,
      stop_reason TEXT,
      reason_code TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_tasks (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      user_task_id TEXT NOT NULL,
      status TEXT NOT NULL,
      objective TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, user_task_id)
    );

    CREATE TABLE IF NOT EXISTS role_bindings (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      native_session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      user_task_id TEXT,
      batch_id TEXT,
      activation_id TEXT,
      route_json TEXT NOT NULL,
      lifecycle TEXT NOT NULL,
      bound_at TEXT NOT NULL,
      ended_at TEXT,
      PRIMARY KEY (lead_session_id, native_session_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS role_bindings_native_unique ON role_bindings (native_session_id);

    CREATE TABLE IF NOT EXISTS activation_intents (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      activation_id TEXT NOT NULL,
      native_session_id TEXT NOT NULL,
      source_session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      strategy TEXT NOT NULL,
      route_json TEXT NOT NULL,
      continuation_id TEXT,
      user_task_id TEXT,
      batch_id TEXT,
      handoff_id TEXT,
      epoch INTEGER NOT NULL,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, activation_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS activation_intents_native_unique ON activation_intents (native_session_id);
    CREATE INDEX IF NOT EXISTS activation_intents_handoff ON activation_intents (lead_session_id, handoff_id);
    CREATE INDEX IF NOT EXISTS activation_intents_batch ON activation_intents (lead_session_id, batch_id);

    CREATE TABLE IF NOT EXISTS plans (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      objective TEXT NOT NULL,
      constraints_json TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, plan_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS plans_user_task_unique ON plans (lead_session_id, user_task_id);

    CREATE TABLE IF NOT EXISTS plan_tasks (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      plan_task_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      assignee TEXT NOT NULL,
      depends_on_json TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      status TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, plan_task_id)
    );

    CREATE TABLE IF NOT EXISTS batches (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      batch_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      plan_revision INTEGER NOT NULL,
      revision INTEGER NOT NULL,
      objective TEXT NOT NULL,
      constraints_json TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      task_ids_json TEXT NOT NULL,
      sidekick_session_id TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, batch_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS batches_sidekick_unique ON batches (lead_session_id, sidekick_session_id) WHERE sidekick_session_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS communications (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      record_id TEXT NOT NULL,
      operation_key TEXT NOT NULL,
      source_session_id TEXT NOT NULL,
      source_role TEXT NOT NULL,
      user_task_id TEXT,
      batch_id TEXT,
      seq INTEGER NOT NULL,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, record_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS communications_operation_unique ON communications (lead_session_id, operation_key);
    CREATE UNIQUE INDEX IF NOT EXISTS communications_seq_unique ON communications (lead_session_id, seq);

    CREATE TABLE IF NOT EXISTS handoffs (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      handoff_id TEXT NOT NULL,
      operation_key TEXT NOT NULL,
      source_session_id TEXT NOT NULL,
      source_role TEXT NOT NULL,
      kind TEXT NOT NULL,
      target_session_id TEXT,
      user_task_id TEXT,
      batch_id TEXT,
      epoch INTEGER NOT NULL,
      payload_hash TEXT NOT NULL,
      message TEXT NOT NULL,
      communication_refs_json TEXT NOT NULL,
      phase TEXT NOT NULL,
      activation_id TEXT,
      continuation_id TEXT,
      reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, handoff_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS handoffs_operation_unique ON handoffs (lead_session_id, operation_key);
    CREATE INDEX IF NOT EXISTS handoffs_phase ON handoffs (lead_session_id, phase);

    CREATE TABLE IF NOT EXISTS effects (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      effect_id TEXT NOT NULL,
      operation_key TEXT NOT NULL,
      handoff_id TEXT,
      activation_id TEXT,
      effect_type TEXT NOT NULL,
      target_session_id TEXT,
      expected_epoch INTEGER NOT NULL,
      payload_hash TEXT NOT NULL,
      state TEXT NOT NULL,
      native_receipt TEXT,
      failure_reason TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, effect_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS effects_operation_unique ON effects (lead_session_id, operation_key);
    CREATE INDEX IF NOT EXISTS effects_state ON effects (lead_session_id, state);

    CREATE TABLE IF NOT EXISTS continuations (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      continuation_id TEXT NOT NULL,
      batch_id TEXT,
      source_session_id TEXT NOT NULL,
      user_task_id TEXT,
      version INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      evidence_refs_json TEXT NOT NULL,
      created_by_handoff_id TEXT,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      PRIMARY KEY (lead_session_id, continuation_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS continuations_version_unique ON continuations (lead_session_id, batch_id, version);

    CREATE TABLE IF NOT EXISTS repair_supplements (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      supplement_id TEXT NOT NULL,
      batch_id TEXT,
      source_session_id TEXT NOT NULL,
      base_continuation_id TEXT,
      user_task_id TEXT,
      revision INTEGER NOT NULL,
      facts TEXT NOT NULL,
      evidence_refs_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, supplement_id)
    );

    CREATE TABLE IF NOT EXISTS acceptances (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      acceptance_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      batch_id TEXT,
      revision INTEGER NOT NULL,
      verdict TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      source_session_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, acceptance_id)
    );

    CREATE TABLE IF NOT EXISTS approvals (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      approval_id TEXT NOT NULL,
      native_approval_id TEXT NOT NULL,
      source_session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      user_task_id TEXT,
      batch_id TEXT,
      epoch INTEGER NOT NULL,
      operation_fingerprint TEXT NOT NULL,
      state TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, approval_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS approvals_native_unique ON approvals (lead_session_id, native_approval_id);

    CREATE TABLE IF NOT EXISTS audit_events (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      actor_session_id TEXT,
      handoff_id TEXT,
      payload_json TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, seq)
    );

    ALTER TABLE ptc_tool_calls ADD COLUMN lead_session_id TEXT;
    CREATE INDEX IF NOT EXISTS ptc_tool_calls_lead ON ptc_tool_calls (lead_session_id, started_seq);
  `)
}


/**
 * Decouple a Native Session from a single Activation and record the handoff
 * strategy.
 *
 * M2 made `activation_intents.native_session_id` globally unique, which fits a
 * one-shot Sidekick but cannot express "the same Sidekick runs another
 * Activation inside the same batch". v3 replaces that constraint with a partial
 * unique index over the active states, so a Session may accumulate delivered
 * history while never holding two effective Activations at once. Existing rows
 * are preserved unchanged; the new `handoffs.strategy` column is backfilled from
 * the recorded continuation.
 */
function applyV3(db: DatabaseSync): void {
  db.exec(`
    DROP INDEX IF EXISTS activation_intents_native_unique;
    CREATE INDEX IF NOT EXISTS activation_intents_session ON activation_intents (native_session_id, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS activation_intents_active_unique
      ON activation_intents (native_session_id)
      WHERE state IN ('prepared', 'starting', 'started');
    ALTER TABLE handoffs ADD COLUMN strategy TEXT NOT NULL DEFAULT 'fresh';
    UPDATE handoffs SET strategy = CASE WHEN continuation_id IS NULL THEN 'fresh' ELSE 'continue' END;
    ALTER TABLE effects ADD COLUMN payload_text TEXT;
  `)
}

/** Every migration of this build, in ascending version order. */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, description: 'M1 PTC evidence index', apply: applyV1 },
  { version: 2, description: 'durable collaboration domain', apply: applyV2 },
  { version: 3, description: 'multi-activation lifecycle and handoff strategy', apply: applyV3 },
]

/** Raised when the database records a newer schema than this build understands. */
export class FusionSchemaTooNewError extends Error {
  constructor(readonly found: number, readonly supported: number) {
    super(`fusion-mode database schema v${found} is newer than the supported v${supported}; refusing to modify it`)
    this.name = 'FusionSchemaTooNewError'
  }
}

/**
 * Read the recorded schema version.
 * @param db - open database handle.
 * @returns the highest applied migration version, or 0 for an empty database.
 */
export function readSchemaVersion(db: DatabaseSync): number {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  const row = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as { version: number | null } | undefined
  return row?.version ?? 0
}

/**
 * Apply pending migrations, each in its own transaction.
 * @param db - open database handle.
 * @param now - clock used for the migration row timestamp.
 * @returns the versions applied by this call, in order.
 * @throws {FusionSchemaTooNewError} when the database is newer than this build.
 */
export function runMigrations(db: DatabaseSync, now: () => Date = () => new Date()): number[] {
  const current = readSchemaVersion(db)
  if (current > FUSION_SCHEMA_VERSION) throw new FusionSchemaTooNewError(current, FUSION_SCHEMA_VERSION)
  const applied: number[] = []
  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      migration.apply(db)
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, now().toISOString())
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    applied.push(migration.version)
  }
  return applied
}
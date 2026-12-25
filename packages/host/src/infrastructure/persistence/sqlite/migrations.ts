/**
 * Monotonic schema migrations of the plugin-private database.
 *
 * Version 1 is the M1 PTC evidence schema and is kept byte-for-byte compatible
 * so an existing M1 database opens without data loss. Version 2 adds the
 * durable collaboration domain. Unknown newer versions are refused before any
 * write; a failed migration rolls back and leaves the database at its previous
 * version.
 *
 * @module @dsh-fusion-preset/host/infrastructure/persistence/sqlite/migrations
 */

import type { DatabaseSync } from 'node:sqlite'

/** Highest schema version this build understands. */
export const FUSION_SCHEMA_VERSION = 12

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

/**
 * Add the formal evidence index, budget accounting, scope tags and the
 * deterministic activation-context snapshot.
 *
 * Every statement is additive: v1–v3 rows are preserved unchanged and the
 * backfill only derives values the older rows already imply (byte lengths,
 * continuation versions, requested/effective strategy). The M1
 * `ptc_tool_calls` table stays untouched as history; `tool_evidence` becomes the
 * single authority for evidence written from M4 on.
 */
function applyV4(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE communications ADD COLUMN content_bytes INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE communications ADD COLUMN integrity TEXT NOT NULL DEFAULT 'full';
    ALTER TABLE communications ADD COLUMN scope_tag TEXT NOT NULL DEFAULT '';
    UPDATE communications SET content_bytes = length(CAST(content AS BLOB));
    CREATE INDEX IF NOT EXISTS communications_batch ON communications (lead_session_id, batch_id, seq);
    CREATE INDEX IF NOT EXISTS communications_role ON communications (lead_session_id, source_role, seq);

    CREATE TABLE IF NOT EXISTS tool_evidence (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      evidence_id TEXT NOT NULL,
      native_session_id TEXT NOT NULL,
      native_call_id TEXT NOT NULL,
      root_call_id TEXT,
      parent_call_id TEXT,
      sub_call_id TEXT,
      call_event_seq INTEGER,
      result_event_seq INTEGER,
      occurrence_seq INTEGER NOT NULL,
      tool_name TEXT NOT NULL,
      category TEXT NOT NULL,
      arguments_json TEXT,
      result_json TEXT,
      error_text TEXT,
      result_status TEXT NOT NULL,
      completeness TEXT NOT NULL,
      content_hash TEXT,
      bytes INTEGER NOT NULL DEFAULT 0,
      source_role TEXT,
      user_task_id TEXT,
      batch_id TEXT,
      activation_id TEXT,
      origin_known INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, evidence_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS tool_evidence_occurrence_unique
      ON tool_evidence (lead_session_id, native_session_id, native_call_id, occurrence_seq);
    CREATE INDEX IF NOT EXISTS tool_evidence_session ON tool_evidence (lead_session_id, native_session_id, occurrence_seq);
    CREATE INDEX IF NOT EXISTS tool_evidence_batch ON tool_evidence (lead_session_id, batch_id, occurrence_seq);
    CREATE INDEX IF NOT EXISTS tool_evidence_tool ON tool_evidence (lead_session_id, tool_name, occurrence_seq);
    CREATE INDEX IF NOT EXISTS tool_evidence_status ON tool_evidence (lead_session_id, result_status, occurrence_seq);

    ALTER TABLE handoffs ADD COLUMN selected_evidence_refs_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE handoffs ADD COLUMN requested_strategy TEXT;
    ALTER TABLE handoffs ADD COLUMN effective_strategy TEXT;
    ALTER TABLE handoffs ADD COLUMN fallback_reason TEXT;
    ALTER TABLE handoffs ADD COLUMN context_snapshot_id TEXT;
    ALTER TABLE handoffs ADD COLUMN selected_repair_ids_json TEXT NOT NULL DEFAULT '[]';
    UPDATE handoffs SET requested_strategy = strategy, effective_strategy = strategy;

    ALTER TABLE continuations ADD COLUMN state_reason TEXT;
    ALTER TABLE continuations ADD COLUMN superseded_by TEXT;
    ALTER TABLE continuations ADD COLUMN prompt_bytes INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE continuations ADD COLUMN integrity TEXT NOT NULL DEFAULT 'full';
    ALTER TABLE continuations ADD COLUMN scope_tag TEXT NOT NULL DEFAULT '';
    UPDATE continuations SET prompt_bytes = length(CAST(prompt AS BLOB));

    ALTER TABLE repair_supplements ADD COLUMN base_continuation_version INTEGER;
    ALTER TABLE repair_supplements ADD COLUMN operation_key TEXT;
    ALTER TABLE repair_supplements ADD COLUMN scope_tag TEXT NOT NULL DEFAULT '';
    ALTER TABLE repair_supplements ADD COLUMN facts_bytes INTEGER NOT NULL DEFAULT 0;
    UPDATE repair_supplements SET facts_bytes = length(CAST(facts AS BLOB));
    CREATE UNIQUE INDEX IF NOT EXISTS repair_supplements_operation_unique
      ON repair_supplements (lead_session_id, operation_key) WHERE operation_key IS NOT NULL;

    ALTER TABLE activation_intents ADD COLUMN context_snapshot_id TEXT;

    CREATE TABLE IF NOT EXISTS activation_contexts (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      context_id TEXT NOT NULL,
      activation_id TEXT NOT NULL,
      requested_strategy TEXT NOT NULL,
      effective_strategy TEXT NOT NULL,
      fallback_reason TEXT,
      continuation_id TEXT,
      continuation_version INTEGER,
      repair_ids_json TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      budget_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, context_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS activation_contexts_activation_unique
      ON activation_contexts (lead_session_id, activation_id);

    CREATE TABLE IF NOT EXISTS artifacts (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      artifact_id TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      relative_path TEXT NOT NULL,
      media_type TEXT,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, artifact_id)
    );
    CREATE INDEX IF NOT EXISTS artifacts_hash ON artifacts (lead_session_id, content_hash);
  `)
}

/**
 * Add the formal Global Plan, batch-definition and acceptance workflow.
 *
 * Every statement is additive. v1–v4 rows keep their meaning: existing batches
 * are marked as the bounded lightweight path, existing acceptance rows are
 * marked `legacy` so no formal conclusion treats them as criteria evidence, and
 * the new snapshot tables start empty. No historical criterion is invented.
 */
function applyV5(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE plans ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
    ALTER TABLE plans ADD COLUMN reason TEXT;
    UPDATE plans SET created_at = updated_at WHERE created_at = '';

    CREATE TABLE IF NOT EXISTS plan_tasks_v5 (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL,
      plan_task_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      assignee TEXT NOT NULL,
      depends_on_json TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      status TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 0,
      superseded_by TEXT,
      updated_at TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (lead_session_id, plan_id, plan_task_id)
    );
    INSERT INTO plan_tasks_v5 (
      lead_session_id, plan_id, plan_task_id, user_task_id, title, description, assignee,
      depends_on_json, criteria_json, status, revision, position, superseded_by, updated_at
    )
    SELECT plan_tasks.lead_session_id, plan_tasks.plan_id, plan_tasks.plan_task_id, plan_tasks.user_task_id,
      plan_tasks.title, plan_tasks.description, plan_tasks.assignee, plan_tasks.depends_on_json,
      plan_tasks.criteria_json, plan_tasks.status, 1, 0, NULL, COALESCE(plans.updated_at, '')
    FROM plan_tasks LEFT JOIN plans
      ON plans.lead_session_id = plan_tasks.lead_session_id AND plans.plan_id = plan_tasks.plan_id;
    DROP TABLE plan_tasks;
    ALTER TABLE plan_tasks_v5 RENAME TO plan_tasks;

    CREATE TABLE IF NOT EXISTS plan_revisions (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      objective TEXT NOT NULL,
      constraints_json TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      tasks_json TEXT NOT NULL,
      status TEXT NOT NULL,
      reason TEXT,
      operation_key TEXT,
      payload_hash TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, plan_id, revision)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS plan_revisions_operation_unique
      ON plan_revisions (lead_session_id, operation_key) WHERE operation_key IS NOT NULL;

    ALTER TABLE batches ADD COLUMN plan_id TEXT;
    ALTER TABLE batches ADD COLUMN definition_kind TEXT NOT NULL DEFAULT 'minimal';
    ALTER TABLE batches ADD COLUMN reason TEXT;
    UPDATE batches SET definition_kind = 'minimal';

    CREATE TABLE IF NOT EXISTS batch_revisions (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      batch_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      plan_id TEXT,
      plan_revision INTEGER NOT NULL,
      revision INTEGER NOT NULL,
      objective TEXT NOT NULL,
      constraints_json TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      tasks_json TEXT NOT NULL,
      reason TEXT,
      operation_key TEXT,
      payload_hash TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, batch_id, revision)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS batch_revisions_operation_unique
      ON batch_revisions (lead_session_id, operation_key) WHERE operation_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS batch_tasks (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      batch_id TEXT NOT NULL,
      plan_task_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, batch_id, plan_task_id)
    );
    CREATE INDEX IF NOT EXISTS batch_tasks_task ON batch_tasks (lead_session_id, plan_task_id);

    ALTER TABLE acceptances ADD COLUMN kind TEXT NOT NULL DEFAULT 'legacy';
    ALTER TABLE acceptances ADD COLUMN plan_id TEXT;
    ALTER TABLE acceptances ADD COLUMN plan_revision INTEGER;
    ALTER TABLE acceptances ADD COLUMN batch_revision INTEGER;
    ALTER TABLE acceptances ADD COLUMN operation_key TEXT;
    ALTER TABLE acceptances ADD COLUMN payload_hash TEXT;
    ALTER TABLE acceptances ADD COLUMN note TEXT;
    ALTER TABLE acceptances ADD COLUMN summary TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS acceptances_operation_unique
      ON acceptances (lead_session_id, operation_key) WHERE operation_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS acceptances_scope ON acceptances (lead_session_id, user_task_id, created_at);

    CREATE TABLE IF NOT EXISTS task_progress (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      operation_key TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      plan_task_id TEXT NOT NULL,
      batch_id TEXT,
      from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,
      actor_session_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      note TEXT,
      evidence_refs_json TEXT NOT NULL DEFAULT '[]',
      batch_revision INTEGER,
      payload_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, operation_key)
    );
    CREATE INDEX IF NOT EXISTS task_progress_task ON task_progress (lead_session_id, plan_id, plan_task_id, created_at);

    ALTER TABLE repair_supplements ADD COLUMN payload_hash TEXT;
    ALTER TABLE repair_supplements ADD COLUMN base_batch_id TEXT;
    ALTER TABLE repair_supplements ADD COLUMN base_user_task_id TEXT;
    ALTER TABLE repair_supplements ADD COLUMN base_source_session_id TEXT;
  `)
}


/**
 * Add the M6 user-control, approval-decision, steering, recovery and Runtime
 * intervention records.
 *
 * The control latches live on the aggregate row so one short transaction can
 * freeze a domain; the journal tables keep the trusted command identity that
 * makes a repeated user action idempotent. Approval rows gain the identity of
 * the native request generation they belong to, which is what makes a late or
 * wrong-generation decision refusable instead of merely unlikely.
 */
function applyV6(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE collaborations ADD COLUMN pause_requested INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE collaborations ADD COLUMN pause_reason TEXT;
    ALTER TABLE collaborations ADD COLUMN convergence TEXT NOT NULL DEFAULT 'idle';
    ALTER TABLE collaborations ADD COLUMN convergence_reason TEXT;

    ALTER TABLE approvals ADD COLUMN activation_id TEXT;
    ALTER TABLE approvals ADD COLUMN tool_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE approvals ADD COLUMN call_id TEXT;
    ALTER TABLE approvals ADD COLUMN native_turn TEXT;
    ALTER TABLE approvals ADD COLUMN state_updated_at TEXT NOT NULL DEFAULT '';
    ALTER TABLE approvals ADD COLUMN decision_command_id TEXT;
    ALTER TABLE approvals ADD COLUMN decided_at TEXT;
    CREATE INDEX IF NOT EXISTS approvals_state ON approvals (lead_session_id, state, created_at);

    CREATE TABLE IF NOT EXISTS control_commands (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      command_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      state TEXT NOT NULL,
      reason_code TEXT,
      message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, command_id)
    );
    CREATE INDEX IF NOT EXISTS control_commands_kind ON control_commands (lead_session_id, kind, created_at);

    CREATE TABLE IF NOT EXISTS steering_records (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      steering_id TEXT NOT NULL,
      user_task_id TEXT NOT NULL,
      ordinal INTEGER NOT NULL,
      text_hash TEXT NOT NULL,
      text TEXT NOT NULL,
      state TEXT NOT NULL,
      epoch INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, steering_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS steering_records_ordinal
      ON steering_records (lead_session_id, user_task_id, ordinal);

    CREATE TABLE IF NOT EXISTS recovery_cases (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      case_id TEXT NOT NULL,
      state_version INTEGER NOT NULL,
      phase TEXT NOT NULL,
      convergence TEXT NOT NULL,
      reason_code TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      state TEXT NOT NULL,
      confirmation_command_id TEXT,
      confirmation_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, case_id)
    );
    CREATE INDEX IF NOT EXISTS recovery_cases_state ON recovery_cases (lead_session_id, state, created_at);

    CREATE TABLE IF NOT EXISTS runtime_interventions (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      intervention_id TEXT NOT NULL,
      fault TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      trigger_json TEXT NOT NULL,
      action TEXT NOT NULL,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, intervention_id)
    );
    CREATE INDEX IF NOT EXISTS runtime_interventions_scope
      ON runtime_interventions (lead_session_id, fault, scope_key, created_at);
  `)
}

/**
 * Give every approval row its native occurrence identity (M7 Foundation, PF-09).
 *
 * Before v7 the unique association key was the asker's Call ID, which a native
 * tool may reuse across turns, activations and even Sessions, so two real
 * requests could collide and one durable row (or one in-process hold) could
 * stand for the wrong occurrence. The `approval/asked` event carries a fresh
 * service-issued `ApprovalRequestId`; that value becomes the only unique
 * occurrence key. Rows written before v7 keep their historical association and
 * stay without an occurrence identity: they are legacy audit records that a
 * decision can never target, never silently re-identified.
 */
function applyV7(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE approvals ADD COLUMN native_request_id TEXT;
    ALTER TABLE approvals ADD COLUMN request_seq INTEGER;
    DROP INDEX IF EXISTS approvals_native_unique;
    CREATE UNIQUE INDEX IF NOT EXISTS approvals_request_unique
      ON approvals (lead_session_id, native_request_id)
      WHERE native_request_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS approvals_native_legacy ON approvals (lead_session_id, native_approval_id);
  `)
}

/**
 * Persist the per-domain routing preference of each role (M7 GAP-06).
 *
 * The deployment routing block stays the global default. A Lead Session may
 * choose the next legal request of its Lead or Sidekick explicitly; the value
 * is business configuration and is re-validated through the native LLM registry
 * before it is applied to a live Agent or the next activation.
 */
function applyV8(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS route_overrides (
      lead_session_id TEXT NOT NULL REFERENCES collaborations(lead_session_id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('lead', 'sidekick')),
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      reasoning_effort TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (lead_session_id, role)
    );
  `)
}

/**
 * Persist the bounded operation facts an approval decision is really about
 * (M7 Foundation Review Fix, PF-15).
 *
 * The native approval request carries only the tool name, the Call ID and the
 * asker's justification. The Host resolves the exact native tool-call event of
 * that Call ID and stores a bounded, redacted operation summary beside the
 * model's reason, so the user-facing decision can be bound to the operation
 * rather than to a UUID or to prose the model wrote.
 */
function applyV9(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE approvals ADD COLUMN operation_summary TEXT NOT NULL DEFAULT '';
  `)
}

/**
 * Persist deployment-level model defaults (M7-E).
 *
 * Global default routing is deployment configuration, not business state, but
 * it must survive a Host restart and be readable by every Session. A small
 * key/value table keeps it beside the domain authority without inventing a
 * second settings service. Existing Sessions never read it after creation: a
 * Session's effective routing keeps its durable override or its creation-time
 * snapshot.
 */
function applyV10(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fusion_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
}

/**
 * Record the original result of one task-progress operation.
 *
 * The operation journal already made the write idempotent, but a replay rebuilt
 * its return value from the *current* task head: a late retry of an old
 * transition reported whatever a later operation produced. The task revision the
 * transition itself produced is the missing immutable fact. Historical rows stay
 * NULL, which means their original value cannot be proven; a replay of such a
 * row reports the current head and never invents a revision.
 */
function applyV11(db: DatabaseSync): void {
  db.exec('ALTER TABLE task_progress ADD COLUMN task_revision INTEGER;')
}

/**
 * v12 — content-generation provenance (CMRR CC-02, 2026-12).
 *
 * `status === 'accepted'` and an old `implemented` progress row were the only
 * durable facts: they could not say *which* content they proved, so a semantic
 * plan edit, a content reversion, or a legacy record could silently inherit a
 * pass written for different work. Three additive columns record the missing
 * identities:
 *
 * - `plan_tasks.content_revision` — the plan revision that produced the current
 *   semantic content. A semantic edit advances it and resets the nonterminal
 *   status; an unrelated edit leaves it alone.
 * - `task_progress.content_revision` — the generation a transition observed, so
 *   only an `implemented` row of the exact current generation counts as proof.
 * - `acceptances.task_content_json` — the `{taskId, contentRevision}` subset one
 *   conclusion actually verified.
 * - `tool_evidence.causal_verified` — whether the result was causally paired to
 *   its exact call inside one native Turn. Historical rows keep the default 0:
 *   no migration ever backfills a causal proof it cannot verify.
 * - `tool_evidence.observed_plan_revision` — the owning Plan revision observable
 *   when the call was recorded; NULL when there was none or the row predates
 *   the column.
 *
 * All five stay NULL/0 on historical rows: absence grants no positive inference
 * and is never backfilled by a guess.
 */
function applyV12(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE plan_tasks ADD COLUMN content_revision INTEGER;
    ALTER TABLE task_progress ADD COLUMN content_revision INTEGER;
    ALTER TABLE acceptances ADD COLUMN task_content_json TEXT;
    ALTER TABLE tool_evidence ADD COLUMN causal_verified INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE tool_evidence ADD COLUMN observed_plan_revision INTEGER;
  `)
}

/** Every migration of this build, in ascending version order. */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, description: 'M1 PTC evidence index', apply: applyV1 },
  { version: 2, description: 'durable collaboration domain', apply: applyV2 },
  { version: 3, description: 'multi-activation lifecycle and handoff strategy', apply: applyV3 },
  { version: 4, description: 'formal evidence index, budgets, scope tags and activation context snapshots', apply: applyV4 },
  { version: 5, description: 'global plan, batch delegation snapshots and formal acceptance', apply: applyV5 },
  { version: 6, description: 'user control, approval decisions, steering, recovery and runtime interventions', apply: applyV6 },
  { version: 7, description: 'native approval occurrence identity', apply: applyV7 },
  { version: 8, description: 'per-domain routing preference', apply: applyV8 },
  { version: 9, description: 'approval operation facts', apply: applyV9 },
  { version: 10, description: 'deployment-level model defaults', apply: applyV10 },
  { version: 11, description: 'original task-progress result for exact operation replay', apply: applyV11 },
  { version: 12, description: 'task content-generation provenance for tasks, progress and acceptances', apply: applyV12 },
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
/**
 * Argument readers shared by the collaboration tool modules.
 *
 * Model-supplied arguments are a JSON boundary: every value is validated here
 * once, so a tool body only sees contract-typed data. Failures are typed
 * FusionModeError refusals the model can act on.
 *
 * @module @dsh-fusion-preset/host/tool-args
 */

import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { CriterionResultInput, RepairSupplementSubmission } from '@dsh-fusion-preset/contracts'
import { FusionModeError } from './errors.ts'

/**
 * Read the calling Agent, refusing a call that has no trusted agent context.
 * @param exec - tool run context.
 * @returns the calling Agent.
 * @throws {FusionModeError} NATIVE_UNAVAILABLE when the call has no agent identity.
 */
export function requireAgent(exec: ToolRunContext): Agent {
  if (exec.agent === undefined) {
    throw new FusionModeError('NATIVE_UNAVAILABLE', 'this tool requires a calling agent')
  }
  return exec.agent
}

/**
 * Read a required string argument.
 * @param value - raw argument.
 * @param field - argument name used in the refusal.
 * @returns the non-empty string.
 */
export function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a non-empty string')
  }
  return value
}

/**
 * Read an optional string argument.
 * @param value - raw argument.
 * @param field - argument name used in the refusal.
 * @returns the non-empty string, or undefined when absent.
 */
export function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a non-empty string when present')
  }
  return value
}

/**
 * Project one lossless domain value onto the tool output JSON value.
 *
 * The collaboration records are plain JSON data; the projection only restates
 * that fact for the tool-output contract, which cannot carry index signatures.
 * @param value - lossless JSON-compatible value.
 * @returns the same value as the tool output contract types it.
 */
export function asToolJson(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

/**
 * Read the optional string list argument.
 * @param value - raw argument.
 * @param field - argument name used in the refusal.
 * @returns the list, or undefined when absent.
 */
export function optionalStringList(value: unknown, field: string): readonly string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || item.length === 0)) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be an array of non-empty strings')
  }
  return value as readonly string[]
}

/**
 * Read a required non-empty string list argument.
 * @param value - raw argument.
 * @param field - argument name used in the refusal.
 * @returns the non-empty list.
 */
export function requiredStringList(value: unknown, field: string): readonly string[] {
  const list = optionalStringList(value, field)
  if (list === undefined || list.length === 0) throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a non-empty array of references')
  return list
}

/**
 * Read an optional reference list argument.
 * @param value - raw argument.
 * @returns the list, or undefined when absent.
 */
export function optionalRefs(value: unknown): readonly string[] | undefined {
  return optionalStringList(value, 'references')
}

/**
 * Read the optional finite number argument.
 * @param value - raw argument.
 * @param field - argument name used in the refusal.
 * @returns the number, or undefined when absent.
 */
export function optionalNumber(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new FusionModeError('INVALID_ARGUMENT', field + ' must be a finite number when present')
  }
  return value
}

/**
 * Read one criterion result argument into the contract type.
 * @param result - validated tool argument.
 * @returns the criterion result contract value.
 */
export function toCriterionResult(result: {
  readonly criterionId: string
  readonly result: 'pass' | 'fail' | 'unverified' | 'not-applicable'
  readonly evidenceRefs?: readonly string[]
  readonly explanation?: string
}): CriterionResultInput {
  return {
    criterionId: requiredString(result.criterionId, 'criterionId'),
    result: result.result,
    ...result.evidenceRefs === undefined ? {} : { evidenceRefs: result.evidenceRefs },
    ...result.explanation === undefined ? {} : { explanation: result.explanation },
  }
}

/**
 * Read the optional repair supplement arguments of one acceptance call.
 * @param args - validated tool arguments.
 * @returns the repair submission, or undefined when no repair facts were sent.
 */
export function repairSubmissionOf(args: {
  readonly repairFacts?: string
  readonly repairEvidenceRefs?: readonly string[]
  readonly repairBaseContinuationRef?: string
}): RepairSupplementSubmission | undefined {
  const facts = optionalString(args.repairFacts, 'repairFacts')
  if (facts === undefined) return undefined
  const evidenceRefs = optionalRefs(args.repairEvidenceRefs)
  const baseContinuationRef = optionalString(args.repairBaseContinuationRef, 'repairBaseContinuationRef')
  return {
    facts,
    ...evidenceRefs === undefined ? {} : { evidenceRefs },
    ...baseContinuationRef === undefined ? {} : { baseContinuationRef },
  }
}

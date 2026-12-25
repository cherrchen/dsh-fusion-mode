/**
 * Secret-shape redaction for operator-facing diagnostics and approval display.
 *
 * This module is deliberately one-way and display-only. Durable business
 * evidence keeps the authoritative bytes it must prove; redaction applies only
 * when a value crosses a log, diagnostic, status or approval-view boundary.
 * The patterns are conservative secret shapes, not a promise that arbitrary
 * user text is safe to log: callers must still avoid logging user content.
 *
 * @module @dsh-fusion-preset/host/security/redaction
 */

/** Redact well-known secret shapes and key-value credentials from one string. */
export function redactSecretText(value: string): string {
  return value
    // PEM/OpenSSH private-key blocks are opaque ciphertext material, never diagnostics.
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gu, '[redacted]')
    // Keyed credential assignments, including OPENAI_API_KEY=..., token: ...,
    // password = ... and authorization headers. The value runs to a line or
    // field boundary so a space inside the secret cannot leak its tail.
    .replace(/([A-Za-z0-9_.-]*(?:api[-_]?key|token|secret|password|credential|authorization)[A-Za-z0-9_.-]*\s*[:=]\s*["']?)[^\n,;]{4,}/giu, '$1[redacted]')
    // Bearer tokens that did not sit behind an authorization key.
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/giu, '$1[redacted]')
    // Common provider token shapes. These rules are intentionally shape-based:
    // they do not redact ordinary English words or content hashes.
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gu, '[redacted]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}\b/gu, '[redacted]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{16,}\b/gu, '[redacted]')
    .replace(/\bglpat-[A-Za-z0-9_-]{16,}\b/gu, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/gu, '[redacted]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu, '[redacted]')
    .replace(/\bAIza[0-9A-Za-z_-]{35}\b/gu, '[redacted]')
    .replace(/\b(?:hf|npm|pypi)_[A-Za-z0-9_-]{16,}\b/gu, '[redacted]')
    // Unencrypted JWTs are bearer credentials even when the word token is absent.
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu, '[redacted]')
}

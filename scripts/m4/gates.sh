#!/usr/bin/env bash
# M4 gates excluding build (the build is run separately after the E3 lanes).
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
mkdir -p evidence/m4
LOG=evidence/m4/gates.log
: > "$LOG"

run() {
  local label="$1"
  shift
  echo "=== $label: $* ===" | tee -a "$LOG"
  if "$@" >> "$LOG" 2>&1; then
    echo "--- $label: PASS" | tee -a "$LOG"
  else
    echo "--- $label: FAIL" | tee -a "$LOG"
    echo "GATES_EXIT:1" >> "$LOG"
    exit 1
  fi
}

run compat    pnpm compat:check
run lint      pnpm lint
run typecheck pnpm typecheck
run test      pnpm test
run pack      pnpm pack:check
run docs      pnpm docs:check
echo "GATES_EXIT:0" | tee -a "$LOG"

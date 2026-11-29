#!/usr/bin/env bash
# M4 regression lanes. Appends to evidence/m4/regressions.log; the first failure stops.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
mkdir -p evidence/m4
LOG=evidence/m4/regressions.log
: > "$LOG"

run() {
  local label="$1"
  shift
  echo "=== $label: $* ===" | tee -a "$LOG"
  if "$@" >> "$LOG" 2>&1; then
    echo "--- $label: PASS" | tee -a "$LOG"
  else
    echo "--- $label: FAIL" | tee -a "$LOG"
    echo "REGRESSIONS_EXIT:1" >> "$LOG"
    exit 1
  fi
}

run e2e-m1 pnpm e2e:m1
run e2e-m2 pnpm e2e:m2
run e2e-m3-lock pnpm e2e:m3:lock
run e2e-m3 pnpm e2e:m3
run e2e-m3-headless pnpm e2e:m3:headless
echo "REGRESSIONS_EXIT:0" | tee -a "$LOG"

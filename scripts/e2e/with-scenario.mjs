/** Cross-platform scenario launcher: package scripts cannot use POSIX `VAR=value command` on Windows. */
import { spawnSync } from 'node:child_process'

const [, , envName, value, script, ...args] = process.argv
if (envName === undefined || value === undefined || script === undefined) {
  console.error('usage: node scripts/e2e/with-scenario.mjs <env-name> <value> <script> [args...]')
  process.exit(2)
}
const result = spawnSync(process.execPath, [script, ...args], {
  env: { ...process.env, [envName]: value },
  stdio: 'inherit',
})
if (result.error) throw result.error
if (result.signal !== null) process.kill(process.pid, result.signal)
process.exitCode = result.status ?? 1

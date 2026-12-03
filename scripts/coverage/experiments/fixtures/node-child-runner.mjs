/**
 * Independent Node child process used by the FC-03 layered collection experiment.
 *
 * The process executes exactly one scenario, so NODE_V8_COVERAGE captures a run
 * that covers one branch and leaves the other unexecuted.
 */

import { classify, label } from './branching.mjs'

const scenario = process.argv[2]
const value = scenario === 'positive' ? 42 : -7
const expected = scenario === 'positive' ? 'positive' : 'non-positive'
const actual = classify(value)
const described = label(value)

if (actual !== expected) {
  console.error('classify(' + String(value) + ') returned ' + String(actual) + ' instead of ' + expected)
  process.exitCode = 1
} else if (typeof described !== 'string' || described.length === 0) {
  console.error('label(' + String(value) + ') returned no description')
  process.exitCode = 1
} else {
  console.log(scenario + ':' + actual + ':' + described)
}

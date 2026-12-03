/**
 * Plain JavaScript page script for the FC-03 Chromium coverage experiment.
 *
 * `classify(1)` executes the positive branch and leaves the negative branch
 * unexecuted, so precise coverage must distinguish a covered and an uncovered
 * code path inside one executed script.
 */

function classify(value) {
  if (value > 0) {
    globalThis.__fc03Plain = 'positive'
    return 'positive'
  }
  globalThis.__fc03Plain = 'non-positive'
  return 'non-positive'
}

globalThis.__fc03PlainResult = classify(1)

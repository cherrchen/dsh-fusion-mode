/**
 * Real Node child-process coverage fixture.
 *
 * Scenario `positive` executes the positive branch and scenario `negative`
 * executes the negative branch, so one run must leave part of this file
 * unexecuted while the two complementary runs together cover all of it.
 */

/**
 * Classify one number.
 * @param value - input value.
 * @returns a branch label.
 */
export function classify(value) {
  if (value > 0) {
    return 'positive'
  }
  return 'non-positive'
}

/**
 * Render one label for a number.
 * @param value - input value.
 * @returns a sentence describing the number.
 */
export function label(value) {
  return classify(value) === 'positive' ? 'number is positive' : 'number is not positive'
}

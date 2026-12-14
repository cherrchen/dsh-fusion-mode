/**
 * Exact 100% completion gate.
 *
 * The anti-regression gate answers "did anything get worse"; this gate answers
 * "is everything covered, exactly". It is deliberately arithmetic and closed:
 *
 *   - every declared domain and every declared file must be measured;
 *   - statements, branches, functions and lines must satisfy covered == total;
 *   - a domain metric with an empty denominator is invalid, because 100% of
 *     nothing is not evidence (per-file empty denominators are configurable:
 *     `domain` treats them as vacuous, `domain-and-file` refuses them too);
 *   - the declared required lanes must be present in the run's layer list, so
 *     a partial run or a run missing a lane can never satisfy the gate;
 *   - any problem makes the gate FAIL; there is no percentage rounding.
 *
 * The gate never executes tests and never reads a baseline. It is reported
 * separately from the test execution gate and from the anti-regression gate.
 *
 * @module scripts/coverage/completion
 */

/** Metric names in report order. */
export const COMPLETION_METRICS = Object.freeze(['statements', 'branches', 'functions', 'lines'])

/** Denominator policies understood by this gate. */
export const ZERO_DENOMINATOR_MODES = Object.freeze(['domain', 'domain-and-file', 'none'])

/** Machine-readable completion problem codes. */
export const COMPLETION_PROBLEM_CODES = Object.freeze([
  'report-missing',
  'required-lane-missing',
  'domain-missing',
  'zero-denominator',
  'metric-deficit',
  'file-not-measured',
  'file-metric-deficit',
  'invalid-metric',
])

/** Whether one value is a plain object. */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Read one metric entry into a plain covered/total pair. */
function metricCounts(metric) {
  if (!isPlainObject(metric)) return null
  if (!Number.isFinite(metric.covered) || !Number.isFinite(metric.total)) return null
  return { covered: metric.covered, total: metric.total }
}

/**
 * Decide the exact completion state of one collected report.
 *
 * @param options - completion inputs.
 * @param options.report - report assembled by `collect.mjs` (`domains[*].files[*]`).
 * @param options.requiredLanes - lanes the selected policy requires in this run.
 * @param options.layers - lane names the sealed run / evidence set actually produced.
 * @param options.zeroDenominator - `domain` (default), `domain-and-file` or `none`.
 * @returns the completion verdict with per-domain and per-file detail.
 */
export function evaluateCompletion({ report, requiredLanes = [], layers = [], zeroDenominator = 'domain' } = {}) {
  if (!ZERO_DENOMINATOR_MODES.includes(zeroDenominator)) throw new Error('unknown zeroDenominator mode: ' + String(zeroDenominator))
  const problems = []
  const presentLanes = [...new Set(layers)]
  const missingLanes = requiredLanes.filter(lane => !presentLanes.includes(lane))
  for (const lane of missingLanes) {
    problems.push({ code: 'required-lane-missing', lane, detail: 'the run produced no evidence for the required lane ' + lane })
  }
  const result = {
    required: true, verdict: 'PASS', zeroDenominator, metrics: [...COMPLETION_METRICS],
    lanes: { required: [...requiredLanes], present: presentLanes, missing: missingLanes },
    domains: [], problems,
  }
  if (!isPlainObject(report) || !isPlainObject(report.domains)) {
    problems.push({ code: 'report-missing', detail: 'no collected report is available to certify' })
    result.verdict = 'FAIL'
    return result
  }
  for (const id of Object.keys(report.domains).sort((left, right) => left.localeCompare(right, 'en'))) {
    const domain = report.domains[id]
    if (!isPlainObject(domain)) {
      problems.push({ code: 'domain-missing', domain: id, detail: 'the report carries no domain object' })
      continue
    }
    const detail = {
      id,
      files: { total: Number(domain.fileCount) || 0, measured: Number(domain.measuredFileCount) || 0 },
      metrics: {},
      problems: [],
    }
    const domainProblems = []
    for (const metric of COMPLETION_METRICS) {
      const counts = metricCounts(domain[metric])
      if (counts === null) {
        domainProblems.push({ code: 'invalid-metric', domain: id, metric, detail: 'the domain metric is missing or not numeric' })
        detail.metrics[metric] = { covered: 0, total: 0, complete: false, vacuous: false }
        continue
      }
      const vacuous = counts.total === 0
      const complete = !vacuous && counts.covered === counts.total
      detail.metrics[metric] = { ...counts, complete, vacuous }
      if (vacuous) {
        if (zeroDenominator !== 'none') domainProblems.push({ code: 'zero-denominator', domain: id, metric, detail: 'the domain declares no ' + metric + ' objects' })
        continue
      }
      if (!complete) {
        const uncovered = counts.total - counts.covered
        domainProblems.push({ code: 'metric-deficit', domain: id, metric, covered: counts.covered, total: counts.total, uncovered, detail: uncovered + ' ' + metric + ' objects are uncovered' })
      }
    }
    if (detail.files.measured !== detail.files.total) {
      domainProblems.push({ code: 'file-not-measured', domain: id, detail: detail.files.measured + ' of ' + detail.files.total + ' declared files were measured' })
    }
    const files = Array.isArray(domain.files) ? domain.files : []
    for (const file of files) {
      if (!isPlainObject(file) || typeof file.file !== 'string') {
        domainProblems.push({ code: 'file-not-measured', domain: id, detail: 'the report carries a file entry without a path' })
        continue
      }
      if (file.measured !== true) {
        domainProblems.push({ code: 'file-not-measured', domain: id, file: file.file, detail: 'the provider did not measure this file' })
        continue
      }
      for (const metric of COMPLETION_METRICS) {
        const counts = metricCounts(file[metric])
        if (counts === null) {
          domainProblems.push({ code: 'invalid-metric', domain: id, file: file.file, metric, detail: 'the file metric is missing or not numeric' })
          continue
        }
        if (counts.total === 0) {
          if (zeroDenominator === 'domain-and-file') {
            domainProblems.push({ code: 'zero-denominator', domain: id, file: file.file, metric, detail: 'the file declares no ' + metric + ' objects' })
          }
          continue
        }
        if (counts.covered !== counts.total) {
          const uncovered = counts.total - counts.covered
          domainProblems.push({
            code: 'file-metric-deficit', domain: id, file: file.file, metric, covered: counts.covered, total: counts.total, uncovered,
            detail: uncovered + ' ' + metric + ' objects are uncovered',
          })
        }
      }
    }
    detail.problems = domainProblems
    result.domains.push(detail)
    problems.push(...domainProblems)
  }
  if (result.domains.length === 0 && !problems.some(problem => problem.code === 'report-missing')) {
    problems.push({ code: 'domain-missing', detail: 'the report declares no domain' })
  }
  result.verdict = problems.length === 0 ? 'PASS' : 'FAIL'
  return result
}

/**
 * Compact completion summary for a machine-readable manifest.
 * @param completion - result of `evaluateCompletion`.
 * @returns the verdict, uncovered totals and the first bounded problem list.
 */
export function summarizeCompletion(completion) {
  const uncovered = {}
  for (const metric of COMPLETION_METRICS) uncovered[metric] = 0
  for (const problem of completion.problems) {
    if (typeof problem.uncovered === 'number') uncovered[problem.metric] += problem.uncovered
  }
  return {
    verdict: completion.verdict,
    exact: completion.verdict === 'PASS',
    lanes: completion.lanes,
    uncovered,
    problems: completion.problems.slice(0, 50),
    problemCount: completion.problems.length,
  }
}

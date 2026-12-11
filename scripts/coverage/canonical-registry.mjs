/** An execution-independent denominator using the same AST provider as Vitest. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createVitest } from 'vitest/node'
import { buildCoverageSummary, validateCoverageEntry } from './merge.mjs'
import { sha256 } from './run-manifest.mjs'

export const CANONICAL_POLICY = 'vitest-v8-ast/full-exact-structure/v1'

const sorted = (items) => items.sort(([left], [right]) => left.localeCompare(right, 'en'))
const json = (item) => JSON.stringify(item)
const location = ({ start, end }) => [start.line, start.column, end.line, end.column]

/** Compare source structure, independent of JSON field order or provider numbering. */
export function providerObjects(file, entry) {
  const problems = validateCoverageEntry(file, entry)
  if (problems.length > 0) throw new Error('invalid provider entry: ' + JSON.stringify(problems))
  const statements = Object.entries(entry.statementMap).map(([id, span]) => [json(location(span)), id])
  const functions = Object.entries(entry.fnMap).map(([id, fn]) => [
    json([fn.name, location(fn.decl), location(fn.loc)]), id,
  ])
  const branches = Object.entries(entry.branchMap).map(([id, branch]) => {
    const arms = unique(file, 'branch arms', branch.locations.map((span, index) => [json(location(span)), index]))
    return [json([branch.type, branch.line, location(branch.loc), [...arms.keys()]]), { id, arms }]
  })
  return {
    s: unique(file, 'statements', statements),
    f: unique(file, 'functions', functions),
    b: unique(file, 'branch groups', branches),
  }
}

function unique(file, kind, rows) {
  const map = new Map(sorted(rows))
  if (map.size !== rows.length) throw new Error('ambiguous ' + kind + ' in ' + file)
  return map
}

/** A provider inventory comes from its unloaded-file enumerator, before any tests run. */
export async function generateInventory(repoRoot) {
  return withCoverageProvider(repoRoot, async (provider) => {
    const map = await provider.getCoverageMapForUncoveredFiles([])
    return JSON.parse(json(map.toJSON()))
  })
}

export async function withCoverageProvider(repoRoot, operation) {
  const vitest = await createVitest('test', { root: repoRoot, coverage: { enabled: true } })
  try {
    await vitest.initCoverageProvider()
    return await operation(vitest.coverageProvider)
  } finally {
    await vitest.close()
  }
}

/** Resolve paths against the producing checkout, with case folding only on Windows. */
export function resolveCoverageFile(raw, { root, platform, files }) {
  let path = raw.replaceAll('\\', '/')
  if (path.startsWith('file:')) {
    const url = new URL(path)
    if (url.host || url.search || url.hash) throw new Error('unrecognized file URL: ' + raw)
    path = decodeURIComponent(url.pathname)
    if (platform === 'win32') path = path.replace(/^\/(?=[a-z]:\/)/i, '')
  }
  const checkout = root.replaceAll('\\', '/').replace(/\/$/, '')
  const fold = (value) => platform === 'win32' ? value.toLowerCase() : value
  if (path.startsWith('/') || /^[a-z]:\//i.test(path)) {
    if (!fold(path).startsWith(fold(checkout + '/'))) throw new Error('coverage file outside recorded checkout: ' + raw)
    path = path.slice(checkout.length + 1)
  }
  const matches = files.get(fold(path)) ?? []
  if (matches.length !== 1) throw new Error('coverage file absent or ambiguous in scope: ' + raw)
  return matches[0]
}

export function normalizeLayerReport(report, { files, root, platform }) {
  const index = new Map()
  for (const file of files) {
    const key = platform === 'win32' ? file.toLowerCase() : file
    index.set(key, [...(index.get(key) ?? []), file])
  }
  const result = new Map()
  for (const [raw, entry] of Object.entries(report)) {
    const file = resolveCoverageFile(raw, { root, platform, files: index })
    if (result.has(file) || resolveCoverageFile(entry.path, { root, platform, files: index }) !== file) {
      throw new Error('ambiguous coverage file entry: ' + raw)
    }
    result.set(file, { ...entry, path: file })
  }
  return result
}

export function createRegistry({ inventory, files, repoRoot, mappingContract }) {
  const entries = normalizeLayerReport(inventory, { files, root: repoRoot, platform: process.platform })
  const objects = new Map()
  const identity = []
  for (const file of [...files].sort()) {
    const entry = entries.get(file)
    if (!entry) throw new Error('incomplete provider inventory: ' + file)
    const summary = buildCoverageSummary({ [file]: entry }).total
    if (Object.values(summary).some((metric) => metric.covered !== 0)) throw new Error('inventory records execution: ' + file)
    const keys = providerObjects(file, entry)
    objects.set(file, keys)
    identity.push([file, sha256(readFileSync(join(repoRoot, file))), Object.values(keys).map((metric) => [...metric.keys()])])
  }
  return { entries, objects, digest: sha256(json([CANONICAL_POLICY, mappingContract, identity])) }
}

/** Map exact structures and associate counts with the canonical provider IDs. */
export function mergeIntoRegistry(registry, reports) {
  const coverage = Object.fromEntries([...registry.entries].sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([file, entry]) => [file, structuredClone(entry)]))
  for (const { report, complete } of reports) {
    for (const [file, source] of report) {
      const canonical = registry.objects.get(file)
      if (canonical === undefined) throw new Error('coverage outside registry: ' + file)
      const incoming = providerObjects(file, source)
      const target = coverage[file]
      for (const metric of ['s', 'f', 'b']) {
        if (complete && incoming[metric].size !== canonical[metric].size) throw new Error('incomplete object inventory: ' + file + ' ' + metric)
        for (const [key, id] of incoming[metric]) {
          const destination = canonical[metric].get(key)
          if (destination === undefined) throw new Error('mapping mismatch: ' + file + ' ' + metric + ' ' + key)
          if (metric === 'b') {
            for (const [arm, index] of id.arms) {
              const canonicalIndex = destination.arms.get(arm)
              target.b[destination.id][canonicalIndex] = Math.max(target.b[destination.id][canonicalIndex], source.b[id.id][index])
            }
          } else {
            target[metric][destination] = Math.max(target[metric][destination], source[metric][id])
          }
        }
      }
    }
    if (complete && report.size !== registry.entries.size) throw new Error('incomplete layer inventory')
  }
  return coverage
}

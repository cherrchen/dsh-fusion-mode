import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { historicalObjectUniverseFingerprint, sha256 } from './run-manifest.mjs'

/** DEC-B3-15 (FR): exact source and provider identity, never a hit-count override. */
export const STATS_MAPPING = {
  file: 'packages/client/src/stats.ts',
  baselineSha: '38f2d170244e4d28acfce6caef2bbf5f01e8fb09df17fd68646ae68febb48459',
  runId: 'caa03602-b465-453f-a352-ac8f347dba6a',
  base: '21d0272fd6a2beeba0c150e9f38083a86e1f9590',
  universe: '417318a9cc4f9a641e847f9ab125be8d93b4dd2636f7b37ff090eae996bb0dc6',
  originalSource: 'b30acb3af4d9b566c859cd23e8f8e78cd6a6518de6f189306a40728a9046c101',
  // Package rename changes the module comment, import specifier and effect label
  // in stats.ts. Object coordinates and the historical provider fixture remain
  // unchanged. Formal coverage evidence must still be collected for the new source.
  candidateSource: 'cc496c52f11a7ee62bd9a3b2cbdc9a6e58478f0886953fffe7b3a61a1c5e9287',
  provider: {
    statements: '42588dd8ec42e28f5f21ceea8a3742763f4089ae9f94d80b019049c6e47a4772',
    branches: '9ca9e7d9f734eff28e6a84c45373fea48c2ed48b447c2f77b976da73bce26890',
  },
  // metric, original key, line-only translation, actual provider key.
  // Per-operand semantic proofs are in the R4 and FR historical object ledgers.
  objects: [
    ['statements', '206:2:212:null', '252:2:258:null', '252:2:262:null'],
    ['branches', '370:binary-expr:8:378:7', '445:binary-expr:8:457:7', '445:binary-expr:12:457:7'],
    ['branches', '370:binary-expr:9:379:7', '445:binary-expr:9:458:7', '445:binary-expr:13:458:7'],
    ['branches', '389:binary-expr:4:393:7', '478:binary-expr:4:488:7', '478:binary-expr:10:488:7'],
    ['branches', '389:binary-expr:5:394:7', '478:binary-expr:5:489:7', '478:binary-expr:11:489:7'],
    ['branches', '389:binary-expr:6:395:7', '478:binary-expr:6:491:7', '478:binary-expr:13:491:7'],
    ['branches', '389:binary-expr:7:396:7', '478:binary-expr:7:492:7', '478:binary-expr:14:492:7'],
    ['branches', '389:binary-expr:8:397:7', '478:binary-expr:8:493:7', '478:binary-expr:15:493:7'],
    ['branches', '389:binary-expr:9:398:7', '478:binary-expr:9:494:7', '478:binary-expr:16:494:7'],
    ['branches', '389:binary-expr:10:399:7', '478:binary-expr:10:495:7', '478:binary-expr:17:495:7'],
    ['branches', '389:binary-expr:11:400:7', '478:binary-expr:11:496:7', '478:binary-expr:18:496:7'],
  ],
}

/** Resolve the reviewed mappings against the sealed provider map on every run. */
export function applyExactHistoricalMappings({
  repoRoot, baseline, baselinePath, pairing, plane, currentObjects, translateObjectKey, binding = STATS_MAPPING,
}) {
  if (pairing.mode !== 'changed' || pairing.base !== binding.base) return []
  if (baseline.measurementContext?.runId !== binding.runId || sha256(readFileSync(baselinePath)) !== binding.baselineSha
    || historicalObjectUniverseFingerprint(baseline) !== binding.universe) return []

  const file = binding.file
  const original = baseline.domains.product?.files[file]
  const current = currentObjects.get(file)
  const comparable = plane.comparable.get(file)
  // Missing/deleted files already have their own proof obligations in the plane.
  if (original === undefined || current === undefined || comparable === undefined) return []
  const sourceMatches = original.sourceSha256 === binding.originalSource
    && sha256(readFileSync(join(repoRoot, file))) === binding.candidateSource
  const hunks = pairing.changes.files.get(file)?.hunks ?? []
  const mappings = []
  for (const [metric, baselineKey, oldKey, targetKey] of binding.objects) {
    const originalKeys = original.objects.covered[metric]
    if (!originalKeys.includes(baselineKey)) continue
    const target = current[metric].objects.filter(object => object.key === targetKey)
    const translated = translateObjectKey(baselineKey, metric, hunks)
    const covered = comparable.covered[metric]
    const unique = binding.objects.filter(row => row[0] === metric && (row[1] === baselineKey || row[3] === targetKey)).length === 1
    const ownsOldKey = translated.key === oldKey && covered.has(oldKey)
      && !originalKeys.some(key => key !== baselineKey && translateObjectKey(key, metric, hunks).key === oldKey)
    if (!sourceMatches || current.fingerprints[metric] !== binding.provider[metric] || !unique
      || !ownsOldKey || covered.has(targetKey)
      || current[metric].objects.some(object => object.key === oldKey) || target.length !== 1) {
      if (ownsOldKey) covered.delete(oldKey)
      plane.unverified.push({ file, metric, key: baselineKey, reason: 'exact-historical-mapping-not-proven' })
      continue
    }
    // Submit the replacement to the normal comparator, even when count is 0.
    covered.delete(oldKey)
    covered.add(targetKey)
    mappings.push({ file, metric, baselineKey, oldKey, targetKey, count: target[0].count })
  }
  return mappings
}

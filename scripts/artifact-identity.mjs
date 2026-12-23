/**
 * artifact-identity — dependency-free tarball identity digests.
 *
 * The release publish job runs on bare Node with no installed dependencies,
 * so the tarball reader and identity computation live here with node
 * builtins only; check-pack re-exports them for the packing gates and the
 * artifact receipt uses them from the publish driver.
 *
 * @module scripts/artifact-identity
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

/** Parse one pax extended-header body for its `path=` record. */
function paxPathOf(body) {
  const text = body.toString('utf8')
  let cursor = 0
  while (cursor < text.length) {
    const space = text.indexOf(' ', cursor)
    if (space < 0) break
    const length = Number.parseInt(text.slice(cursor, space), 10)
    if (!Number.isFinite(length) || length <= 0) break
    const record = text.slice(space + 1, cursor + length - 1)
    cursor += length
    if (record.startsWith('path=')) return record.slice(5)
  }
  return undefined
}

/**
 * A minimal gzip+tar reader covering ustar, GNU longnames and pax paths —
 * everything a `pnpm pack` archive can contain. Returns `Map<name, Buffer>`.
 */
export function readTarGz(file) {
  const data = gunzipSync(readFileSync(file))
  const entries = new Map()
  let offset = 0
  let pendingName
  while (offset + 512 <= data.length) {
    const header = data.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    const size = Number.parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8)
    const type = String.fromCharCode(header[156])
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '')
    const body = data.subarray(offset + 512, offset + 512 + size)
    offset += 512 + Math.ceil(size / 512) * 512
    if (type === 'x') { pendingName = paxPathOf(body); continue }
    if (type === 'L') { pendingName = body.toString('utf8').replace(/\0.*$/s, ''); continue }
    const full = pendingName ?? (prefix === '' ? name : `${prefix}/${name}`)
    pendingName = undefined
    entries.set(full, body)
  }
  return entries
}

/** Cross-platform identity digests for one packed tarball. */
export function artifactIdentity(file) {
  const compressed = readFileSync(file)
  const uncompressed = gunzipSync(compressed)
  const members = readTarGz(file)
  const names = [...members.keys()].sort()
  const manifestText = names.map(name => `${createHash('sha256').update(members.get(name)).digest('hex')}  ${name}`).join('\n') + '\n'
  const keyMembers = {}
  for (const name of ['package/package.json', 'package/lib/index.js', 'package/lib/client.js']) {
    if (members.has(name)) keyMembers[name] = createHash('sha256').update(members.get(name)).digest('hex')
  }
  return {
    compressedSha256: createHash('sha256').update(compressed).digest('hex'),
    compressedBytes: compressed.length,
    compressedSha512: createHash('sha512').update(compressed).digest('hex'),
    // The exact string npm records as `dist.integrity` for this gzip: the
    // remote read-back oracle compares it without repacking anything.
    integrity: `sha512-${createHash('sha512').update(compressed).digest('base64')}`,
    uncompressedSha256: createHash('sha256').update(uncompressed).digest('hex'),
    uncompressedBytes: uncompressed.length,
    memberCount: names.length,
    memberManifestSha256: createHash('sha256').update(manifestText).digest('hex'),
    keyMembers,
  }
}

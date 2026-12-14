/**
 * Shared raw V8 evidence primitives.
 *
 * Node writes one `coverage-<pid>-<timestamp>-<sequence>.json` file per
 * process into `NODE_V8_COVERAGE`. Both the legacy scenario lane and the
 * generic node-command lane must identify, digest and refuse those files the
 * same way, so the primitives live here instead of being duplicated per
 * collector.
 *
 * @module scripts/coverage/layers/v8-raw
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha256 } from '../run-manifest.mjs'

/** Subdirectory of a layer directory holding raw V8 reports. */
export const RAW_DIRECTORY = 'raw'

/** File name pattern Node uses for a raw V8 report, with the owning pid first. */
export const RAW_FILE_PATTERN = /^coverage-(\d+)-\d+-\d+\.json$/

/** Read one JSON document. */
export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

/** Write one JSON document; `wx` keeps evidence directories append-only. */
export const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value) + '\n', { flag: 'wx' })

/** sha256 digest of one file's exact bytes. */
export const fileDigest = (file) => sha256(readFileSync(file))

/**
 * Describe every raw report of one layer directory.
 *
 * An unexpected file name is refused rather than skipped: silently ignoring a
 * file would make the recorded evidence differ from what the process wrote.
 * @param directory - layer directory.
 * @returns sorted `{name, pid, sha256}` records.
 */
export function rawDocuments(directory) {
  return readdirSync(join(directory, RAW_DIRECTORY)).sort().map((name) => {
    const match = RAW_FILE_PATTERN.exec(name)
    if (match === null) throw new Error('unexpected V8 evidence file: ' + name)
    return { name, pid: Number(match[1]), sha256: fileDigest(join(directory, RAW_DIRECTORY, name)) }
  })
}

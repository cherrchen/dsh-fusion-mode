/**
 * assemble-declarations — modular TypeScript declarations for the bundle.
 *
 * The published package is a single npm package assembled from three private
 * workspace packages. Rather than bundling their declaration graphs through a
 * declaration bundler (which needs several GB of RAM), this script copies the
 * declaration files `tsc` already emitted, rewrites the private
 * `@dsh-fusion-preset/*` specifiers to package-relative paths, and adds one thin
 * re-export declaration per public entry. The result is a real type closure:
 * generics, module augmentation and declaration dependencies are preserved
 * because the files are the compiler's own output, not hand-maintained types.
 *
 * @module scripts/assemble-declarations
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)))
const BUNDLE_DIR = join(REPO, 'packages', 'bundle')
const LIB_DIR = join(BUNDLE_DIR, 'lib')
const TYPES_DIR = join(LIB_DIR, 'types')

/** Workspace package declaration sources emitted by their own tsc build. */
const WORKSPACES = [
  { name: 'contracts', dist: join(REPO, 'packages', 'contracts', 'dist') },
  { name: 'host', dist: join(REPO, 'packages', 'host', 'dist') },
  { name: 'client', dist: join(REPO, 'packages', 'client', 'dist') },
]

/**
 * Private workspace specifier -> declaration file inside `lib/types`.
 * Mirrors the workspace packages' own `exports` contracts exactly.
 */
const TARGETS = new Map([
  ['@dsh-fusion-preset/contracts', 'contracts/index.d.ts'],
  ['@dsh-fusion-preset/host', 'host/index.d.ts'],
  ['@dsh-fusion-preset/host/compat', 'host/compat.d.ts'],
  ['@dsh-fusion-preset/host/service', 'host/service.d.ts'],
  ['@dsh-fusion-preset/host/mode', 'host/mode.d.ts'],
  ['@dsh-fusion-preset/host/role', 'host/role-row.d.ts'],
  ['@dsh-fusion-preset/host/collab-tools', 'host/collab-tools-row.d.ts'],
  ['@dsh-fusion-preset/client', 'client/index.d.ts'],
])

/** Public entry declarations; the JS faces are bundled by tsdown. */
const ENTRIES = [
  ['index.d.ts', "export * from './types/host/index.js'"],
  ['compat.d.ts', "export * from './types/host/compat.js'"],
  ['service.d.ts', "export { default } from './types/host/service.js'"],
  ['mode.d.ts', "export * from './types/host/mode.js'"],
  ['role.d.ts', "export * from './types/host/role-row.js'"],
  ['collab-tools.d.ts', "export * from './types/host/collab-tools-row.js'"],
  ['client.d.ts', "export * from './types/client/index.js'"],
]

/** Package whitelist read from the published manifest. */
const manifest = JSON.parse(readFileSync(join(BUNDLE_DIR, 'package.json'), 'utf8'))
const DECLARED_PACKAGES = new Set([
  ...Object.keys(manifest.dependencies ?? {}),
  ...Object.keys(manifest.peerDependencies ?? {}),
  ...Object.keys(manifest.optionalDependencies ?? {}),
])

/** Recursively collect every `.d.ts` file under one directory. */
function collectDeclarations(root, current = root, out = []) {
  for (const name of readdirSync(current)) {
    const absolute = join(current, name)
    const stat = statSync(absolute)
    if (stat.isDirectory()) {
      collectDeclarations(root, absolute, out)
      continue
    }
    if (name.endsWith('.d.ts')) out.push(absolute)
  }
  return out
}

/** Package name of one bare module specifier. */
export function packageName(specifier) {
  if (!specifier.startsWith('@')) return specifier.split('/')[0] ?? specifier
  return specifier.split('/').slice(0, 2).join('/')
}

/** Relative specifier from one declaration file to a target declaration file. */
function specifierTo(fromFileRel, targetRel) {
  const fromDir = posix.dirname(fromFileRel)
  let target = posix.relative(fromDir, targetRel).replace(/\.d\.ts$/u, '.js')
  if (!target.startsWith('.')) target = './' + target
  return target
}

/** Rewrite one module specifier: private workspace paths and `.ts` extensions. */
function rewriteSpecifier(specifier, fileRel) {
  const target = TARGETS.get(specifier)
  if (target !== undefined) return specifierTo(fileRel, target)
  // tsc keeps the source extension in declaration imports; a published
  // NodeNext package must use the emitted JavaScript extension.
  if (specifier.startsWith('.') && /\.tsx?$/u.test(specifier)) return specifier.replace(/\.tsx?$/u, '.js')
  return undefined
}

/** Visit every module specifier in one declaration source file. */
function specifierLiterals(sourceFile) {
  const found = []
  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier
      if (specifier !== undefined && ts.isStringLiteral(specifier)) found.push(specifier)
    }
    if (ts.isImportEqualsDeclaration(node)
      && ts.isExternalModuleReference(node.moduleReference)
      && node.moduleReference.expression !== undefined
      && ts.isStringLiteral(node.moduleReference.expression)) {
      found.push(node.moduleReference.expression)
    }
    if (ts.isImportTypeNode(node)
      && ts.isLiteralTypeNode(node.argument)
      && ts.isStringLiteral(node.argument.literal)) {
      found.push(node.argument.literal)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return found
}

/** Replace the quoted body of one string literal by its exact source offset. */
function literalEdit(text, literal, replacement) {
  const start = literal.getStart() + 1
  const end = literal.getEnd() - 1
  return { start, end, replacement }
}

/** Rewrite one declaration file and copy it into `lib/types`. */
function emitDeclaration(workspaceName, absoluteSource) {
  const relativeToDist = relative(join(REPO, 'packages', workspaceName, 'dist'), absoluteSource).split(sep).join(posix.sep)
  const fileRel = posix.join(workspaceName, relativeToDist)
  const text = readFileSync(absoluteSource, 'utf8')
  const sourceFile = ts.createSourceFile(fileRel, text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const edits = []
  for (const literal of specifierLiterals(sourceFile)) {
    const specifier = literal.text
    const replacement = rewriteSpecifier(specifier, fileRel)
    if (replacement !== undefined) edits.push(literalEdit(text, literal, replacement))
  }
  edits.sort((left, right) => right.start - left.start)
  let rewritten = text
  for (const edit of edits) rewritten = rewritten.slice(0, edit.start) + edit.replacement + rewritten.slice(edit.end)
  // Documentation comments name the private source module (`@module
  // @dsh-fusion-preset/host/x`); the published package must present only its own
  // public name. Inert text — no module specifier can slip through here.
  rewritten = rewritten.replaceAll('@dsh-fusion-preset/', 'dsh-fusion-preset/')
  const destination = join(TYPES_DIR, fileRel)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, rewritten)
  return { fileRel, rewritten }
}

/** Verify one rewritten declaration file: closure, package allowlist, no absolute paths. */
export function validateDeclaration(fileRel, text) {
  if (text.includes('@dsh-fusion-preset/')) throw new Error(fileRel + ' still references a private workspace package')
  if (text.includes(REPO) || /(?:^|[\s'"])\/(?:Users|home|tmp|var)\//u.test(text) || text.includes('file://')) {
    throw new Error(fileRel + ' contains an absolute path outside the package')
  }
  const sourceFile = ts.createSourceFile(fileRel, text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  for (const literal of specifierLiterals(sourceFile)) {
    const specifier = literal.text
    if (specifier.startsWith('.')) {
      if (/\.tsx?$/u.test(specifier)) throw new Error(fileRel + ' keeps a source extension in a published declaration: ' + specifier)
      const target = posix.join(posix.dirname(fileRel), specifier)
      const declaration = target.endsWith('.js') ? target.slice(0, -3) + '.d.ts' : target + '.d.ts'
      if (!existsSync(join(TYPES_DIR, declaration))) {
        throw new Error(fileRel + ' has an unresolved declaration reference: ' + specifier + ' -> ' + declaration)
      }
      continue
    }
    if (specifier.startsWith('node:')) continue
    const name = packageName(specifier)
    if (!DECLARED_PACKAGES.has(name)) {
      throw new Error(fileRel + ' references an undeclared external type dependency: ' + name)
    }
  }
}

/** Validate every public entry declaration against the emitted type closure. */
export function validateEntries(entries = ENTRIES, libDir = LIB_DIR) {
  for (const [name, body] of entries) {
    const sourceFile = ts.createSourceFile(name, body, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
    for (const literal of specifierLiterals(sourceFile)) {
      const target = posix.join('', literal.text).replace(/^\.\//u, '')
      const declaration = target.endsWith('.js') ? target.slice(0, -3) + '.d.ts' : target + '.d.ts'
      if (!existsSync(join(libDir, declaration))) throw new Error(name + ' targets a missing declaration: ' + literal.text)
    }
  }
}

/** Run the assembly. */
function main() {
  rmSync(TYPES_DIR, { recursive: true, force: true })
  mkdirSync(TYPES_DIR, { recursive: true })
  const emitted = []
  for (const workspace of WORKSPACES) {
    if (!existsSync(join(workspace.dist, 'index.d.ts'))) {
      throw new Error('missing ' + workspace.name + ' declarations at ' + workspace.dist + ' (run the workspace build first)')
    }
    for (const source of collectDeclarations(workspace.dist)) {
      emitted.push(emitDeclaration(workspace.name, source))
    }
  }
  for (const [name, body] of ENTRIES) {
    writeFileSync(join(LIB_DIR, name), body + '\n')
  }
  for (const { fileRel, rewritten } of emitted) validateDeclaration(fileRel, rewritten)
  validateEntries()
  const files = collectDeclarations(TYPES_DIR).length
  console.log('[assemble-declarations] entries=' + ENTRIES.length + ' declaration files=' + files + ' maxRSS=' + Math.round(process.memoryUsage().rss / 1048576) + 'MB')
}

try {
  main()
} catch (error) {
  console.error('[assemble-declarations] ' + (error instanceof Error ? error.message : String(error)))
  process.exit(1)
}

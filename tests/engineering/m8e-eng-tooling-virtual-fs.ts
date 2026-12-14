import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * An in-memory filesystem for engineering scripts whose paths are anchored at
 * the repository root.
 *
 * Those scripts derive `REPO_ROOT` from their own module URL, so a test cannot
 * redirect them at a temporary directory without copying the script. Serving
 * the reads and writes from an explicit virtual tree keeps the script's real
 * path arithmetic, its real parsers and its real verdicts, while ensuring a
 * test never reads or mutates the actual checkout.
 */
export interface VirtualDirent {
  name: string
  isDirectory: () => boolean
  isFile: () => boolean
}

export class VirtualFileSystem {
  readonly root: string
  private readonly files = new Map<string, string | Buffer>()
  private readonly directories = new Set<string>()

  constructor(root: string) {
    this.root = resolve(root)
    this.directories.add(this.root)
  }

  private key(path: string | URL): string {
    return resolve(path instanceof URL ? fileURLToPath(path) : path)
  }

  addFile(relative: string, content: string | Buffer): this {
    const absolute = resolve(this.root, relative)
    this.files.set(absolute, content)
    let directory = resolve(absolute, '..')
    while (directory.startsWith(this.root)) {
      this.directories.add(directory)
      if (directory === this.root) break
      directory = resolve(directory, '..')
    }
    return this
  }

  addDirectory(relative: string): this {
    let directory = resolve(this.root, relative)
    while (directory.startsWith(this.root)) {
      this.directories.add(directory)
      if (directory === this.root) break
      directory = resolve(directory, '..')
    }
    return this
  }

  exists(path: string | URL): boolean {
    const absolute = this.key(path)
    return this.files.has(absolute) || this.directories.has(absolute)
  }

  readFile(path: string | URL, encoding?: string): string | Buffer {
    const absolute = this.key(path)
    const content = this.files.get(absolute)
    if (content === undefined) {
      throw Object.assign(new Error(`ENOENT: no such file or directory, open '${absolute}'`), { code: 'ENOENT' })
    }
    return encoding === undefined ? content : content.toString()
  }

  writeFile(path: string | URL, content: string | Buffer): void {
    const absolute = this.key(path)
    this.files.set(absolute, content)
    let directory = resolve(absolute, '..')
    while (directory.startsWith(this.root)) {
      this.directories.add(directory)
      if (directory === this.root) break
      directory = resolve(directory, '..')
    }
  }

  mkdir(path: string | URL): void {
    this.addDirectory(this.key(path))
  }

  rm(path: string | URL): void {
    const absolute = this.key(path)
    for (const key of [...this.files.keys()]) if (key === absolute || key.startsWith(absolute + '/')) this.files.delete(key)
    for (const key of [...this.directories]) if (key === absolute || key.startsWith(absolute + '/')) this.directories.delete(key)
  }

  stat(path: string | URL): { isDirectory: () => boolean; isFile: () => boolean } {
    const absolute = this.key(path)
    if (!this.exists(absolute)) {
      throw Object.assign(new Error(`ENOENT: no such file or directory, stat '${absolute}'`), { code: 'ENOENT' })
    }
    return {
      isDirectory: () => this.directories.has(absolute) && !this.files.has(absolute),
      isFile: () => this.files.has(absolute),
    }
  }

  readdir(path: string | URL, options?: { withFileTypes?: boolean }): string[] | VirtualDirent[] {
    const absolute = this.key(path)
    if (!this.directories.has(absolute)) {
      throw Object.assign(new Error(`ENOENT: no such file or directory, scandir '${absolute}'`), { code: 'ENOENT' })
    }
    const names = new Set<string>()
    for (const key of this.files.keys()) if (resolve(key, '..') === absolute) names.add(key.slice(absolute.length + 1))
    for (const key of this.directories) if (key !== absolute && resolve(key, '..') === absolute) names.add(key.slice(absolute.length + 1))
    const ordered = [...names].sort()
    if (options?.withFileTypes !== true) return ordered
    return ordered.map(name => {
      const child = resolve(absolute, name)
      return {
        name,
        isDirectory: () => this.directories.has(child) && !this.files.has(child),
        isFile: () => this.files.has(child),
      }
    })
  }
}

/**
 * Replace the node:fs functions one engineering script imports with the
 * virtual tree, delegating everything else to the real module.
 * @param tree - the virtual filesystem to serve.
 * @returns the mocked module namespace.
 */
export async function virtualFsModule(tree: VirtualFileSystem): Promise<Record<string, unknown>> {
  const real = await import('node:fs')
  return {
    ...real,
    existsSync: (path: string | URL) => tree.exists(path),
    readFileSync: (path: string | URL, encoding?: string) => tree.readFile(path, encoding),
    readdirSync: (path: string | URL, options?: { withFileTypes?: boolean }) => tree.readdir(path, options),
    writeFileSync: (path: string | URL, content: string | Buffer) => tree.writeFile(path, content),
    mkdirSync: (path: string | URL) => tree.mkdir(path),
    rmSync: (path: string | URL) => tree.rm(path),
    statSync: (path: string | URL) => tree.stat(path),
  }
}

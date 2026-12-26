/**
 * Going back to how the project was before one of your messages.
 *
 * Before each message the project's files are written down as a git tree. The objects live in the
 * chat's own folder, not in the project's .git, and your index, branch and commits are never
 * touched: undoing only writes files. Files that git ignores are not part of it.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isSecretPath } from './policy.js'

const MAX_FILES = 5000
const MAX_BYTES = 100 * 1024 * 1024

export interface Change {
  file: string
  /** what undoing does to it */
  what: 'restore' | 'bring back' | 'remove'
}

/** git rechecks files that are as new as its index, so a copy that looks newer would miss changes */
export function copyIndex(from: string, to: string): void {
  if (!fs.existsSync(from)) return
  fs.copyFileSync(from, to)
  const age = new Date(Math.floor(fs.statSync(from).mtimeMs))
  fs.utimesSync(to, age, age)
}

function inRepo<T>(repo: string, store: string, work: (git: (...a: string[]) => string, top: string) => T): T {
  const index = path.join(os.tmpdir(), `orchestra-undo-${crypto.randomBytes(6).toString('hex')}`)
  const plain = (...a: string[]) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const top = plain('rev-parse', '--show-toplevel')
  const at = (p: string) => path.resolve(repo, plain('rev-parse', '--git-path', p))
  fs.mkdirSync(store, { recursive: true, mode: 0o700 })
  const env = { ...process.env, GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: store, GIT_ALTERNATE_OBJECT_DIRECTORIES: at('objects') }
  try {
    copyIndex(at('index'), index)
    return work((...a) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', top, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, env }), top)
  } finally {
    fs.rmSync(index, { force: true })
    fs.rmSync(`${index}.lock`, { force: true })
  }
}

/** write down how the files are now. Undefined without git, or when there is too much to keep */
export function snapshot(repo: string, store: string): string | undefined {
  try {
    return inRepo(repo, store, (git, top) => {
      const changed = git('ls-files', '-z', '--others', '--modified', '--exclude-standard').split('\0').filter(Boolean)
      if (changed.length > MAX_FILES) return
      let bytes = 0
      for (const f of changed) bytes += fs.lstatSync(path.join(top, f), { throwIfNoEntry: false })?.size ?? 0
      if (bytes > MAX_BYTES) return
      git('add', '-A', '--', '.')
      return git('write-tree').trim()
    })
  } catch {
    return
  }
}

const TREE = /^[0-9a-f]{40,64}$/

/** what has to happen to get from the tree `now` back to the tree `then` */
export function changesBack(repo: string, store: string, then: string, now: string): Change[] {
  if (!TREE.test(then) || !TREE.test(now)) throw new Error('no such point')
  const parts = inRepo(repo, store, (git) => git('diff-tree', '-r', '-z', '--no-renames', '--name-status', '--ignore-submodules=all', now, then)).split('\0')
  const out: Change[] = []
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ file: parts[i + 1], what: parts[i] === 'A' ? 'bring back' : parts[i] === 'D' ? 'remove' : 'restore' })
  return out
}

/** everything that changed from `then` to `now`, as a patch without secrets and Orchestra's own files */
export function patch(repo: string, store: string, then: string, now: string): { text: string; files: string[] } {
  const files = changesBack(repo, store, then, now)
    .map((c) => c.file)
    .filter((f) => !isSecretPath(f) && !/(^|\/)\.(orchestra|claude)\//.test(f))
  let text = ''
  for (let i = 0; i < files.length; i += 200)
    text += inRepo(repo, store, (git) => git('diff-tree', '-r', '-p', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', then, now, '--', ...files.slice(i, i + 200).map((f) => `:(literal)${f}`)))
  return { text, files }
}

/** make the files what they were at `then`. `now` must still be how they are */
export function goBack(repo: string, store: string, then: string, now: string): Change[] {
  if (snapshot(repo, store) !== now) throw new Error('the files changed in the meantime. Look at the list again')
  const list = changesBack(repo, store, then, now)
  inRepo(repo, store, (git, top) => {
    const root = fs.realpathSync(top)
    for (const { file } of list.filter((c) => c.what === 'remove')) {
      const full = path.join(root, file)
      const dir = fs.realpathSync(path.dirname(full))
      if (dir !== path.dirname(full)) throw new Error(`${file} is behind a link`)
      fs.unlinkSync(full)
      // folders that are empty now came with the files
      for (let d = dir; d !== root && !fs.readdirSync(d).length; d = path.dirname(d)) fs.rmdirSync(d)
    }
    const back = list.filter((c) => c.what !== 'remove').map((c) => c.file)
    git('read-tree', then)
    for (let i = 0; i < back.length; i += 200) git('checkout-index', '-f', '--', ...back.slice(i, i + 200))
  })
  return list
}

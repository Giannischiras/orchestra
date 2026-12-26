/**
 * Projects: where they live, the memory the team keeps for each one, and publishing to GitHub.
 *
 * Memory lives in <project>/.orchestra/memory.md. That folder is always git-ignored (through
 * .git/info/exclude), so the memory stays on your computer and is never committed or pushed.
 *
 * GitHub uses your own `gh` login. Orchestra never stores a GitHub token, and nothing is pushed
 * unless you press the button. Before a push, the tracked files are scanned for secrets.
 */
import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { HOME } from './paths.js'

const execFileP = promisify(execFile)
export const home = os.homedir()

/** put this file in a folder to hide it from Orchestra completely */
export const IGNORE_MARKER = '.orchestra-ignore'
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function gitOr(cwd: string, fallback: string, ...args: string[]): string {
  try {
    return git(cwd, ...args).trim()
  } catch {
    return fallback
  }
}

/** commit with your own git name and email, like a repo you made yourself */
export function commitAll(cwd: string, message: string) {
  try {
    git(cwd, 'commit', '-qm', message)
  } catch (e) {
    if (gitOr(cwd, '', 'config', 'user.email')) throw e
    git(cwd, '-c', 'user.name=orchestra', '-c', 'user.email=orchestra@localhost', 'commit', '-qm', message)
  }
}

// ---- config -----------------------------------------------------------------

const CONFIG_FILE = path.join(HOME, 'config.json')

export function readConfig(): { projectsDir?: string } {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
  } catch {
    return {}
  }
}

export function writeConfig(c: { projectsDir?: string }) {
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 })
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2), { mode: 0o600 })
}

/** folders offered for new projects. a Desktop/Projects folder is used first when it exists */
export function locations(): { label: string; path: string }[] {
  const list = [
    { label: 'Desktop/Projects', path: path.join(home, 'Desktop', 'Projects') },
    { label: 'Desktop', path: path.join(home, 'Desktop') },
    { label: 'Documents', path: path.join(home, 'Documents') },
  ].filter((l) => fs.existsSync(l.path))
  if (process.env.ORCHESTRA_PROJECTS_DIR)
    list.unshift({ label: process.env.ORCHESTRA_PROJECTS_DIR, path: path.resolve(process.env.ORCHESTRA_PROJECTS_DIR) })
  const saved = readConfig().projectsDir
  if (saved && fs.existsSync(saved) && !list.some((l) => l.path === saved)) list.push({ label: saved.replace(home, '~'), path: saved })
  return list
}

export function defaultLocation(): string {
  const saved = readConfig().projectsDir
  if (saved && fs.existsSync(saved)) return saved
  return locations()[0]?.path ?? home
}

// ---- memory -------------------------------------------------------------------

export const memoryFile = (dir: string) => path.join(dir, '.orchestra', 'memory.md')

export function memoryTemplate(name: string) {
  return `# ${name}: project memory

The team reads this at the start of every chat and keeps it up to date.
It stays on this computer: it is never committed or pushed.

## About
(what this project is and who it is for)

## How to run
(install, run, test commands)

## Where we are
(what works, what is half done, what comes next)

## Decisions
(choices made and why, and what the user likes or does not want)

## History
`
}

export function readMemory(dir: string): string {
  try {
    return fs.readFileSync(memoryFile(dir), 'utf8')
  } catch {
    return ''
  }
}

export function writeMemory(dir: string, text: string) {
  fs.mkdirSync(path.dirname(memoryFile(dir)), { recursive: true })
  fs.writeFileSync(memoryFile(dir), text.slice(0, 200_000))
}

/** never let git see the .orchestra folder (works for every repo, also old ones) */
export function excludeFile(repo: string): string {
  const rel = gitOr(repo, '', 'rev-parse', '--git-path', 'info/exclude')
  return !rel ? '' : path.isAbsolute(rel) ? rel : path.join(repo, rel)
}

export function excludeOrchestraDir(repo: string) {
  const file = excludeFile(repo)
  if (!file) return
  const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  if (now.split('\n').some((l) => l.trim() === '.orchestra/')) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${now && !now.endsWith('\n') ? '\n' : ''}.orchestra/\n`)
}

// ---- create / list ------------------------------------------------------------

/** a new project may only be created inside your home folder, never over something that exists */
export function checkNewProject(name: string, parent: string): string | null {
  if (!NAME_RE.test(name)) return 'use letters, numbers, - and _ only (max 64)'
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) return 'that folder does not exist'
  const real = fs.realpathSync(parent)
  const realHome = fs.realpathSync(home)
  if (real !== realHome && !real.startsWith(realHome + path.sep)) return 'projects can only be created inside your home folder'
  if (real.split(path.sep).some((part) => part.startsWith('.') && part.length > 1)) return 'pick a normal (not hidden) folder'
  if (fs.existsSync(path.join(real, name))) return `${name} already exists there`
  return null
}

const GITIGNORE = 'node_modules/\n.venv/\n__pycache__/\ndist/\n.env\n.DS_Store\n.orchestra/\n'

export function createProject(name: string, parent: string, about = ''): string {
  const dir = path.join(fs.realpathSync(parent), name)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${name}\n${about ? `\n${about}\n` : ''}`)
  fs.writeFileSync(path.join(dir, '.gitignore'), GITIGNORE)
  writeMemory(dir, memoryTemplate(name).replace('(what this project is and who it is for)', about || '(what this project is and who it is for)'))
  git(dir, 'init', '-q')
  excludeOrchestraDir(dir)
  git(dir, 'add', '.')
  commitAll(dir, 'first commit')
  return dir
}

/** turn an existing folder into a git repo so the team can work in it */
export function enableGit(dir: string) {
  if (fs.existsSync(path.join(dir, IGNORE_MARKER))) throw new Error('this folder is marked as off-limits for Orchestra')
  if (fs.existsSync(path.join(dir, '.git'))) return
  const gi = path.join(dir, '.gitignore')
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, GITIGNORE)
  git(dir, 'init', '-q')
  excludeOrchestraDir(dir)
  if (!fs.existsSync(memoryFile(dir))) writeMemory(dir, memoryTemplate(path.basename(dir)))
  git(dir, 'add', '.')
  commitAll(dir, 'first commit')
}

export interface ProjectInfo {
  path: string
  name: string
  group: 'projects' | 'other'
  isGit: boolean
  lastChange: number
  github?: string
  hasMemory: boolean
  /** one line from the memory: where you stopped, or what the project is */
  note?: string
  /** Orchestra needs this folder itself */
  fixed?: boolean
}

/** the first real line under a heading of the memory, as plain text */
export function memoryNote(memory: string, name = ''): string | undefined {
  for (const title of ['Where we are', 'About']) {
    const part = memory.split(new RegExp(`^## ${title}[ \\t]*$`, 'm'))[1]?.split(/^## /m)[0] ?? ''
    const line = part.split('\n').map((l) => l.replace(/^[\s>*-]+/, '').replace(/[*`]/g, '').trim())
      .map((l) => (name && l.startsWith(`${name}:`) ? l.slice(name.length + 1).trim() : l === name ? '' : l)).find((l) => l && !/^\(.*\)$/.test(l))
    if (line) return line.slice(0, 200)
  }
}

/** Orchestra's own code */
const SELF = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'))

export function githubUrl(dir: string): string | undefined {
  const url = gitOr(dir, '', 'remote', 'get-url', 'origin')
  const m = url.match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(\.git)?$/)
  return m ? `https://github.com/${m[1]}/${m[2]}` : undefined
}

function info(dir: string, group: ProjectInfo['group']): ProjectInfo {
  const isGit = fs.existsSync(path.join(dir, '.git'))
  let t = isGit ? Number(gitOr(dir, '0', 'log', '-1', '--format=%ct')) * 1000 : 0
  try {
    t = Math.max(t, fs.statSync(memoryFile(dir)).mtimeMs) // work that is not committed yet
  } catch {
    /* no memory */
  }
  const memory = readMemory(dir)
  return {
    path: dir,
    name: path.basename(dir),
    group,
    isGit,
    lastChange: t || fs.statSync(dir).mtimeMs,
    github: isGit ? githubUrl(dir) : undefined,
    hasMemory: !!memory,
    note: memoryNote(memory, path.basename(dir)),
    fixed: (SELF + path.sep).startsWith(fs.realpathSync(dir) + path.sep) || dir === path.join(HOME, 'playground'),
  }
}

function childDirs(d: string): string[] {
  try {
    return fs
      .readdirSync(d)
      .filter((n) => !n.startsWith('.'))
      .map((n) => path.join(d, n))
      .filter((p) => {
        try {
          return fs.statSync(p).isDirectory() && !fs.existsSync(path.join(p, IGNORE_MARKER))
        } catch {
          return false
        }
      })
  } catch {
    return []
  }
}

export function listProjects(playground: string): ProjectInfo[] {
  const main = defaultLocation()
  const seen = new Set<string>()
  const key = (p: string) => {
    try {
      return fs.realpathSync(p).toLowerCase()
    } catch {
      return p.toLowerCase()
    }
  }
  const out: ProjectInfo[] = []
  for (const p of childDirs(main)) {
    seen.add(key(p))
    out.push(info(p, 'projects'))
  }
  const scan = [
    path.join(home, 'Desktop'),
    path.join(home, 'Desktop', 'Projects'),
    path.join(home, 'projects'),
    path.join(home, 'code'),
    path.join(home, 'Documents'),
  ]
  const others: ProjectInfo[] = []
  for (const d of [playground, ...scan.flatMap(childDirs)]) {
    if (seen.has(key(d)) || !fs.existsSync(path.join(d, '.git'))) continue
    seen.add(key(d))
    others.push(info(d, 'other'))
  }
  out.sort((a, b) => b.lastChange - a.lastChange)
  return [...out, ...others]
}

/** only paths that Orchestra itself listed may be used by the API */
export function findProject(p: string, playground: string): ProjectInfo | null {
  let real: string
  try {
    real = fs.realpathSync(path.resolve(String(p).replace(/^~/, home)))
  } catch {
    return null
  }
  return listProjects(playground).find((x) => fs.realpathSync(x.path) === real) ?? null
}

// ---- delete ---------------------------------------------------------------------

/** to the Trash, so a mistake can be undone */
async function toTrash(dir: string) {
  try {
    if (process.platform !== 'darwin') await execFileP('gio', ['trash', '--', dir])
    else if (fs.existsSync('/usr/bin/trash')) await execFileP('/usr/bin/trash', [dir])
    else fs.renameSync(dir, path.join(home, '.Trash', `${path.basename(dir)} ${Date.now()}`))
  } catch (e: any) {
    throw new Error(`could not move the folder to the Trash: ${String(e?.stderr || e?.message || e).trim().slice(0, 200)}`)
  }
}

/** why this project may not be deleted, or null */
export function checkDelete(p: ProjectInfo, confirm: unknown, all: ProjectInfo[]): string | null {
  if (confirm !== p.name) return 'the project was not confirmed'
  if (p.fixed) return 'Orchestra needs this folder itself'
  if (all.some((x) => x.path.startsWith(p.path + path.sep))) return 'there are other projects inside this folder'
  return null
}

export async function deleteProject(p: ProjectInfo, trash: (dir: string) => Promise<void> = toTrash) {
  await trash(p.path)
  if (fs.existsSync(p.path)) throw new Error('the folder is still there')
}

// ---- publish safety scan --------------------------------------------------------

export interface Finding {
  file: string
  line?: number
  why: string
}

const BAD_NAMES: [RegExp, string][] = [
  [/(^|\/)\.env(\.(?!example$|sample$|template$)[^/]*)?$/i, 'environment file with secrets'],
  [/\.(pem|key|p12|pfx|keystore|jks)$/i, 'private key or certificate'],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/i, 'SSH private key'],
  [/(^|\/)(credentials|secrets?)\.(json|ya?ml|toml)$/i, 'credentials file'],
  [/(^|\/)\.(npmrc|pypirc|netrc|git-credentials)$/i, 'file that can hold tokens'],
  [/(^|\/)\.orchestra\//, 'Orchestra memory (private)'],
  [/(^|\/)\.claude\//, 'Claude Code settings'],
]

const BAD_TEXT: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\bsk-(ant-)?[A-Za-z0-9_-]{20,}/, 'API key (sk-...)'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{30,}/, 'GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/\b(api[_-]?key|secret|passw(or)?d|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i, 'hard-coded secret'],
]

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** scan what would be pushed: the tracked files and the commit messages */
export function scanForPublish(dir: string): Finding[] {
  const found: Finding[] = []
  const add = (f: Finding) => found.length < 60 && found.push(f)
  const personal: [RegExp, string][] = [[new RegExp(escapeRe(home) + '(?=/|\\b)'), 'your home folder path (shows your username)']]
  const email = gitOr(dir, '', 'config', 'user.email')
  if (email) personal.push([new RegExp(escapeRe(email), 'i'), 'your email address'])

  const files = gitOr(dir, '', 'ls-files', '-z').split('\0').filter(Boolean)
  for (const f of files) {
    const bad = BAD_NAMES.find(([re]) => re.test(f))
    if (bad) {
      add({ file: f, why: bad[1] })
      continue
    }
    const full = path.join(dir, f)
    let text: string
    try {
      const st = fs.statSync(full)
      if (!st.isFile() || st.size > 1_000_000) continue
      const buf = fs.readFileSync(full)
      if (buf.includes(0)) continue
      text = buf.toString('utf8')
    } catch {
      continue
    }
    const lines = text.split('\n')
    lines.forEach((l, i) => {
      for (const [re, why] of [...BAD_TEXT, ...personal]) if (re.test(l)) add({ file: f, line: i + 1, why })
    })
  }
  const log = gitOr(dir, '', 'log', '--format=%B')
  if (/co-authored-by:[^\n]*(claude|anthropic)|generated with \[?claude/i.test(log))
    add({ file: '(commit messages)', why: 'a commit message credits Claude' })
  return found
}

// ---- GitHub (through your own gh login) -----------------------------------------

const GH_ENV = { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }

async function gh(args: string[], cwd?: string): Promise<string> {
  try {
    const { stdout } = await execFileP('gh', args, { cwd, env: GH_ENV, timeout: 90_000, maxBuffer: 4_000_000 })
    return stdout
  } catch (e: any) {
    if (e?.code === 'ENOENT') throw new Error('GitHub CLI (gh) is not installed. Install it and run `gh auth login`.')
    const msg = String(e?.stderr || e?.message || e).trim()
    if (/auth login|not logged/i.test(msg)) throw new Error('You are not logged in to GitHub. Run `gh auth login` in a terminal.')
    throw new Error(msg.split('\n').slice(-3).join(' ').slice(0, 400))
  }
}

function slug(dir: string): string | undefined {
  return githubUrl(dir)?.replace('https://github.com/', '')
}

export interface GithubStatus {
  published: boolean
  url?: string
  visibility?: 'public' | 'private'
  /** commits on this computer that are not on GitHub yet */
  ahead?: number
  user?: string
}

export async function githubStatus(dir: string): Promise<GithubStatus> {
  const s = slug(dir)
  if (!s) {
    let user: string | undefined
    try {
      user = (await gh(['api', 'user', '--jq', '.login'])).trim()
    } catch {
      /* not logged in: shown when publishing */
    }
    return { published: false, user }
  }
  const j = JSON.parse(await gh(['repo', 'view', s, '--json', 'url,visibility']))
  const ahead = Number(gitOr(dir, 'NaN', 'rev-list', '--count', '@{u}..HEAD'))
  return {
    published: true,
    url: j.url,
    visibility: String(j.visibility).toLowerCase() === 'public' ? 'public' : 'private',
    ahead: Number.isFinite(ahead) ? ahead : undefined,
  }
}

export async function publish(dir: string, name: string, visibility: string, description: string): Promise<GithubStatus> {
  if (!NAME_RE.test(name)) throw new Error('repo name: letters, numbers, - and _ only')
  if (visibility !== 'public' && visibility !== 'private') throw new Error('choose public or private')
  if (slug(dir)) throw new Error('this project is already on GitHub')
  if (gitOr(dir, '', 'rev-parse', 'HEAD') === '') throw new Error('the project has no commits yet')
  const desc = description.replace(/[\r\n]+/g, ' ').trim().slice(0, 300)
  const args = ['repo', 'create', name, `--${visibility}`, '--source', dir, '--remote', 'origin', '--push']
  if (desc) args.push('--description', desc)
  await gh(args, dir)
  return githubStatus(dir)
}

export async function setVisibility(dir: string, visibility: string): Promise<GithubStatus> {
  const s = slug(dir)
  if (!s) throw new Error('this project is not on GitHub')
  if (visibility !== 'public' && visibility !== 'private') throw new Error('choose public or private')
  await gh(['repo', 'edit', s, '--visibility', visibility, '--accept-visibility-change-consequences'])
  return githubStatus(dir)
}

export async function pushChanges(dir: string): Promise<GithubStatus> {
  if (!slug(dir)) throw new Error('this project is not on GitHub')
  try {
    await execFileP('git', ['-C', dir, 'push', '-u', 'origin', 'HEAD'], { env: GH_ENV, timeout: 90_000 })
  } catch (e: any) {
    throw new Error(String(e?.stderr || e?.message).trim().split('\n').slice(-2).join(' ').slice(0, 400))
  }
  return githubStatus(dir)
}

/** uncommitted files in the project folder (these are not pushed) */
export function uncommitted(dir: string): number {
  return gitOr(dir, '', 'status', '--porcelain').split('\n').filter(Boolean).length
}

export { NAME_RE }

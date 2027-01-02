/**
 * A run = one conversation with the team: a real, interactive Claude Code session in a
 * pseudo-terminal, using the user's own Claude Code login. It works in the project folder itself,
 * like `claude` in a terminal there. Hooks from it come back to us over HTTP (see hooks.ts).
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import pty from 'node-pty'
import { HOME, KEY_FILE } from './paths.js'
import { kickoff, type Auto } from './auto.js'
import { excludeOrchestraDir, memoryFile, memoryTemplate, readMemory, writeMemory } from './projects.js'
import { isInstalled, provideSkills } from './skills.js'
import { statusLine, type Usage } from './usage.js'
import { isHeld } from './presentation.js'
import { copyIndex } from './undo.js'
import { forgetRead } from './quality.js'
import { readCrew } from './crew.js'
import { notesDir, readOptions } from './options.js'
import { agentsJson, foldersNote, freeNote, ORCHESTRATOR_PROMPT, ORCHESTRATOR_SKILLS, wishes } from './team.js'

export { HOME }

export type PermissionMode = 'default' | 'acceptEdits'

export interface RunEvent {
  seq: number
  ts: number
  runId: string
  kind: string
  agentId: string // 'main' for the orchestrator, else Claude Code's agent_id
  agentType: string // 'orchestrator', 'coder', ...
  tool?: string
  text?: string
  blocked?: boolean
  /** full text for the chat: what the user wrote, or the orchestrator's answer (Markdown) */
  body?: string
  /** the part of a report the chat keeps behind 'Details' */
  more?: string
  /** an agent stopped without being sure, missing something, or without a way on */
  ended?: 'doubts' | 'needs' | 'stuck'
  /** links nobody opened and quotes nobody read, still in a report after it was sent back once */
  unproven?: string
  /** the page a web call opened */
  url?: string
  /** the agent a brief or message is for */
  to?: string
  /** how the project's files were just before this, to go back to (see undo.ts) */
  tree?: string
}

/** a permission or question Claude Code is waiting on, answered from the page */
export interface Ask {
  id: string
  runId: string
  agentId: string
  agentType: string
  tool: string
  text: string
  input: Record<string, unknown>
  /** allow rules Claude Code suggests, so it won't ask again in this session */
  rules: { toolName: string; ruleContent?: string }[]
}

export interface Run {
  id: string
  repo: string
  prompt: string
  status: 'running' | 'exited'
  createdAt: number
  hookToken: string
  events: RunEvent[]
  /** this session was started with commands in the sandbox running without asking */
  free?: boolean
  /** it works like your own Claude Code, in auto mode */
  like?: boolean
  /** it reads the web without asking */
  reads?: boolean
  /** folders outside the project it may read */
  folders?: string[]
  /** the last part of the terminal output, replayed to a browser that (re)connects */
  scrollback: string
  /** messages sent from the page that Claude Code has not picked up yet */
  sent: string[]
  asks: Map<string, { ask: Ask; reply: (decision: Record<string, unknown> | null) => void }>
  /** the question whether you trust the project was shown in the chat */
  trustAsked?: boolean
  /** Claude Code is past its start screens (it sent a hook) */
  ready?: boolean
  /** Claude Code's own id of the conversation, to bring it back later */
  sessionId?: string
  permissionMode: PermissionMode
  /** the team works alone until a set time */
  auto?: Auto
  /** since when nothing has been running */
  idleSince?: number
  lastSign: number
  /** what the team has to hear with your next message */
  news?: string
  /** deleted by the user */
  gone?: boolean
  /** where Claude Code writes this session down */
  transcript?: string
  term?: pty.IPty
  exitCode?: number
}

const MAX_SCROLLBACK = 400_000
const MAX_GIT = 64 * 1024 * 1024

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_GIT })
}

export function isGitRepo(p: string): boolean {
  try {
    return git(p, 'rev-parse', '--is-inside-work-tree').trim() === 'true'
  } catch {
    return false
  }
}

/**
 * Look at the project without touching it: git needs new files in its index to show them in a
 * diff, so it gets a copy of the index and your own staged changes stay as they are.
 */
function gitDiff(repo: string, ...args: string[]): string {
  const index = path.join(os.tmpdir(), `orchestra-index-${crypto.randomBytes(6).toString('hex')}`)
  try {
    const real = path.resolve(repo, git(repo, 'rev-parse', '--git-path', 'index').trim())
    copyIndex(real, index)
    const run = (...a: string[]) =>
      execFileSync('git', ['-C', repo, '-c', 'core.quotepath=off', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_GIT, env: { ...process.env, GIT_INDEX_FILE: index } })
    run('add', '-A', '--intent-to-add', '--', '.')
    return run('diff', ...args, 'HEAD', '--', '.')
  } catch {
    return '' // no git, or no commits yet
  } finally {
    fs.rmSync(index, { force: true })
  }
}

/** what is different in the project since its last commit */
export function changeStats(run: Run): { files: number; added: number; removed: number; list: { file: string; added: number; removed: number }[] } {
  const list: { file: string; added: number; removed: number }[] = []
  for (const line of gitDiff(run.repo, '--numstat').split('\n')) {
    const [a, r, file] = line.split('\t')
    if (file) list.push({ file, added: Number(a) || 0, removed: Number(r) || 0 })
  }
  return { files: list.length, added: list.reduce((s, x) => s + x.added, 0), removed: list.reduce((s, x) => s + x.removed, 0), list }
}

export const diff = (run: Run): string => gitDiff(run.repo)

/** end the session. The conversation stays, and the next message brings it back */
export function stopRun(run: Run): void {
  const term = run.term
  run.term = undefined
  run.status = 'exited'
  for (const a of [...run.asks.values()]) a.reply(null)
  term?.kill()
}

/** forget the conversation. The project's files are not touched */
export function deleteRun(run: Run): void {
  run.gone = true
  forgetRead(run.id)
  stopRun(run)
  fs.rmSync(runDir(run.id), { recursive: true, force: true })
}

/**
 * Conversations from before worked on a copy of the project (a git worktree). Bring one over: its
 * changes go into the project as ordinary uncommitted changes, and the copy is removed. If they
 * do not fit any more, the copy stays and the chat says where it is.
 */
export function moveIntoProject(s: Run & { worktree?: string; branch?: string; base?: string }): void {
  const { worktree, branch, base } = s
  delete s.worktree
  delete s.branch
  delete s.base
  if (!worktree || !branch || !base) return
  if (s.transcript && s.sessionId) {
    // Claude Code keeps conversations per folder
    const from = s.transcript.replace(/\.jsonl$/, '')
    const to = path.join(path.dirname(path.dirname(from)), fs.realpathSync(s.repo).replace(/[^a-zA-Z0-9]/g, '-'), path.basename(from))
    fs.mkdirSync(path.dirname(to), { recursive: true })
    if (fs.existsSync(`${from}.jsonl`) && !fs.existsSync(`${to}.jsonl`)) fs.copyFileSync(`${from}.jsonl`, `${to}.jsonl`)
    if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true, force: false })
    s.transcript = `${to}.jsonl`
  }
  if (!fs.existsSync(path.join(worktree, '.git'))) return
  try {
    const mine = readMemory(worktree)
    if (mine.trim() && (!readMemory(s.repo) || fs.statSync(memoryFile(worktree)).mtimeMs > fs.statSync(memoryFile(s.repo)).mtimeMs)) writeMemory(s.repo, mine)
    git(worktree, 'add', '-A')
    const raw = { stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'], maxBuffer: MAX_GIT }
    const patch = execFileSync('git', ['-C', worktree, 'diff', '--cached', '--binary', base], raw)
    if (patch.length) execFileSync('git', ['-C', git(s.repo, 'rev-parse', '--show-toplevel').trim(), 'apply', '--binary', '-'], { ...raw, input: patch })
    git(s.repo, 'worktree', 'remove', '--force', worktree)
    git(s.repo, 'branch', '-D', branch)
  } catch {
    if (fs.existsSync(worktree))
      s.events.push({ seq: s.events.length, ts: Date.now(), runId: s.id, kind: 'turn_end', agentId: 'main', agentType: 'orchestrator', body: `We work in your project folder now. The changes from this older chat could not be added to it, because the same files changed since. They are safe in \`${worktree}\`.` })
  }
  saveRun(s)
}

const HOOK_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PermissionRequest',
  'PostToolUse',
  'PostToolUseFailure',
  'SubagentStart',
  'SubagentStop',
  'Notification',
  'Stop',
  'StopFailure',
  'SessionEnd',
]

/**
 * Commands run in Claude Code's sandbox: they can write only in the project and the cache, and
 * reach only package registries. Outside it they need your permission.
 */
function sandbox(cache: string, port: number, free: boolean) {
  return {
    sandbox: {
      enabled: true,
      // off unless you turned it on. What still asks then: asksAnyway in policy.ts
      autoAllowBashIfSandboxed: free,
      filesystem: { allowWrite: [cache], denyRead: [KEY_FILE, '~/Library/Application Support/Google', '~/Library/Safari'] },
      network: {
        strictAllowlist: true,
        allowLocalBinding: true,
        // our own hooks go through the sandbox's proxy too
        allowedDomains: [`127.0.0.1:${port}`, 'registry.npmjs.org', 'pypi.org', 'files.pythonhosted.org', 'index.crates.io', 'static.crates.io', 'proxy.golang.org', 'sum.golang.org', 'rubygems.org'],
      },
    },
    // after a usage limit Claude Code goes on by itself when it resets
    autoContinueAtUsageLimit: true,
  }
}

/** settings for this run's Claude Code session: every hook event is POSTed to our server */
export function hookSettings(port: number, runId: string) {
  const hook = {
    type: 'http',
    url: `http://127.0.0.1:${port}/hooks/${runId}`,
    timeout: 15,
    // the token is read from the session's environment, so it is never written to disk
    headers: { 'X-Orchestra-Token': '$ORCHESTRA_HOOK_TOKEN' },
    allowedEnvVars: ['ORCHESTRA_HOOK_TOKEN'],
  }
  const hooks: Record<string, unknown[]> = {}
  for (const ev of HOOK_EVENTS) {
    // a security hook that cannot be reached must stop the tool call, not let it through
    // a permission waits for you to answer on the page (or in the terminal)
    const h = ev === 'PreToolUse' ? { ...hook, onFailure: 'block' } : ev === 'PermissionRequest' ? { ...hook, timeout: 3600 } : hook
    hooks[ev] = [{ matcher: '*', hooks: [h] }]
  }
  // commits never credit Claude
  return { hooks, includeCoAuthoredBy: false }
}

/** where a run is written down, so a conversation survives a restart of Orchestra */
export const runDir = (id: string) => path.join(HOME, 'runs', id)
/** the skills a run may read, outside the project */
export const kitDir = (id: string) => path.join(runDir(id), 'kit')
/** how the project was before each message */
export const undoDir = (id: string) => path.join(runDir(id), 'undo')
const stateFile = (id: string) => path.join(runDir(id), 'state.json')

export function saveRun(run: Run): void {
  if (run.gone) return
  const { id, repo, prompt, status, createdAt, events, transcript, sessionId, permissionMode, auto, news } = run
  fs.mkdirSync(runDir(id), { recursive: true, mode: 0o700 })
  const tmp = `${stateFile(id)}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ id, repo, prompt, status, createdAt, events, transcript, sessionId, permissionMode, auto, news }), { mode: 0o600 })
  fs.renameSync(tmp, stateFile(id))
}

const timers = new Map<string, NodeJS.Timeout>()
/** save soon; many events in a row are one write */
export function saveSoon(run: Run): void {
  if (timers.has(run.id)) return
  timers.set(run.id, setTimeout(() => {
    timers.delete(run.id)
    try {
      saveRun(run)
    } catch {
      /* the next event tries again */
    }
  }, 1000))
}

/** the conversations of last time. They sleep until you write to them */
export function loadRuns(): Run[] {
  let ids: string[] = []
  try {
    ids = fs.readdirSync(path.join(HOME, 'runs'))
  } catch {
    return []
  }
  return ids.flatMap((id) => {
    try {
      const s = JSON.parse(fs.readFileSync(stateFile(id), 'utf8'))
      if (!fs.existsSync(s.repo) || !s.sessionId || !s.prompt) return []
      if (s.worktree) moveIntoProject(s)
      return [{ ...s, hookToken: newToken(), scrollback: '', sent: [], asks: new Map(), lastSign: Date.now() } as Run]
    } catch {
      return []
    }
  })
}

const newToken = () => crypto.randomBytes(24).toString('hex')

export interface LaunchOptions {
  port: number
  cols?: number
  rows?: number
  onData: (run: Run, data: string) => void
  onExit: (run: Run) => void
}

export interface StartOptions extends LaunchOptions {
  repo: string
  prompt: string
  permissionMode: PermissionMode
  auto?: Auto
}

export function startRun(o: StartOptions): Run {
  const id = crypto.randomBytes(4).toString('hex')
  excludeOrchestraDir(o.repo)
  if (!readMemory(o.repo)) writeMemory(o.repo, memoryTemplate(path.basename(o.repo)))
  const run: Run = {
    id,
    repo: o.repo,
    prompt: o.prompt,
    status: 'running',
    createdAt: Date.now(),
    hookToken: newToken(),
    events: [],
    scrollback: '',
    sent: [],
    asks: new Map(),
    permissionMode: o.permissionMode,
    auto: o.auto,
    lastSign: Date.now(),
  }
  launch(run, o, o.auto ? `${o.prompt}\n\n${kickoff(o.auto)}` : o.prompt || undefined)
  return run
}

const readNotes = (dir: string) => {
  try {
    return fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8').slice(0, 25_000)
  } catch {
    return ''
  }
}

/** start Claude Code for a run, or bring its conversation back. Without a message it just opens and waits for you to type */
export function launch(run: Run, o: LaunchOptions, text?: string): void {
  const memory = readMemory(run.repo)
  const crew = readCrew()
  // the skills are in a folder of this run, so nothing is added to the project
  const kit = kitDir(run.id)
  const skills = provideSkills(kit)
  const leadSkills = ORCHESTRATOR_SKILLS.filter((n) => skills.includes(n))
  fs.mkdirSync(runDir(run.id), { recursive: true, mode: 0o700 })
  // package managers get a cache of their own, so they need nothing in your home folder
  const cache = path.join(HOME, 'cache')
  fs.mkdirSync(cache, { recursive: true })
  const settingsPath = path.join(runDir(run.id), 'settings.json')
  const options = readOptions()
  run.like = options.likeClaude
  run.free = options.freeCommands
  run.reads = options.freeReading
  run.folders = options.folders
  const notes = notesDir()
  const limits = run.like ? { autoContinueAtUsageLimit: true } : sandbox(cache, o.port, run.free)
  fs.writeFileSync(settingsPath, JSON.stringify({ ...hookSettings(o.port, run.id), ...limits, statusLine: statusLine(runDir(run.id)) }, null, 2), { mode: 0o600 })

  if (text) run.sent.push(text)
  run.status = 'running'
  run.exitCode = undefined
  run.idleSince = text ? undefined : Date.now()
  run.lastSign = Date.now()
  run.ready = false
  run.trustAsked = false
  run.scrollback = ''
  const args = [
    '--agents', agentsJson(isInstalled, crew, run.like ? freeNote(notes) : undefined),
    '--settings', settingsPath,
    '--append-system-prompt', `${ORCHESTRATOR_PROMPT}${leadSkills.length ? `\n\nSkills you can open with the Skill tool when useful: ${leadSkills.join(', ')}.` : ''}${crew.orchestrator?.note ? `\n\n${wishes(crew.orchestrator.note)}` : ''}${run.folders.length ? `\n\n${foldersNote(run.folders)}` : ''}${run.like ? `\n\n${freeNote(notes, readNotes(notes))}` : ''}\n\n<project_memory file=".orchestra/memory.md">\n${memory.slice(0, 20_000)}\n</project_memory>`,
    '--model', crew.orchestrator?.model ?? 'opus',
    '--permission-mode', run.like ? 'auto' : run.permissionMode,
    '-n', `orchestra ${run.id}`,
    `--add-dir=${kit}`,
    ...(run.sessionId ? ['--resume', run.sessionId] : []),
    ...(text ? [text] : []),
  ]
  const claude = process.env.ORCHESTRA_CLAUDE_BIN ?? 'claude'
  const term = pty.spawn(claude, args, {
    name: 'xterm-256color',
    cols: o.cols ?? 110,
    rows: o.rows ?? 32,
    cwd: run.repo,
    env: {
      ...process.env, ORCHESTRA_HOOK_TOKEN: run.hookToken, ORCHESTRA_RUN_ID: run.id,
      npm_config_cache: path.join(cache, 'npm'), PIP_CACHE_DIR: path.join(cache, 'pip'), UV_CACHE_DIR: path.join(cache, 'uv'),
    } as Record<string, string>,
  })
  run.term = term
  term.onData((d) => {
    run.scrollback = (run.scrollback + d).slice(-MAX_SCROLLBACK)
    o.onData(run, d)
  })
  term.onExit(({ exitCode }) => {
    if (run.term !== term) return // stopped from the page, and maybe already started again
    run.status = 'exited'
    run.exitCode = exitCode
    run.term = undefined
    for (const a of run.asks.values()) a.reply(null)
    o.onExit(run)
  })
}

/** type a message into the session, the way a paste and Enter would */
export function sendMessage(run: Run, text: string) {
  // control characters could press keys in the terminal, so only text and line breaks go in
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ').trim()
  const term = run.term
  if (!clean || !term) return
  run.sent.push(clean)
  // the spaces keep a leading / or ! from being a command, and close an @file menu
  term.write(`\x1b[200~${/^[/!#&]/.test(clean) ? ' ' : ''}${clean} \x1b[201~`)
  setTimeout(() => term.write('\r'), 150)
}

export function publicRun(r: Run, usage?: Usage) {
  return {
    id: r.id,
    repo: r.repo,
    repoName: path.basename(r.repo),
    prompt: r.prompt,
    status: r.status,
    createdAt: r.createdAt,
    exitCode: r.exitCode,
    presents: isHeld(runDir(r.id)),
    auto: r.auto && { mode: r.auto.mode ?? 'build', hours: r.auto.hours, startedAt: r.auto.startedAt, until: r.auto.until, round: r.auto.round, state: r.auto.state, paused: !!r.auto.paused, usedUp: r.auto.usedUp },
    usage,
  }
}

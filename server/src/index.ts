/**
 * Orchestra server. Local only: it listens on 127.0.0.1, checks the Host and Origin of every
 * request (so other websites in your browser cannot talk to it), and needs a per-start token
 * for the API and the websocket.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import { canRest, decideAlone, isOn, kickoff, newAuto, nextStep, NUDGE, roundPrompt, runsLow, wrapPrompt, type Mode } from './auto.js'
import { dropPresentation, heldPresentation, holdPresentation, listPresentations, readPresentation } from './presentation.js'
import { readCrew, saveWish } from './crew.js'
import { readOptions, saveOptions } from './options.js'
import { listDesigns, stopDesigns } from './designs.js'
import { changeTodo, readTodo, type TodoChange } from './todo.js'
import { addFile, MAX_FILE, readFile, readPicture } from './files.js'
import { askFrom, decisionFor, handleHook, type HookPayload } from './hooks.js'
import {
  checkDelete, checkNewProject, createProject, defaultLocation, deleteProject, enableGit, findProject, githubStatus, listProjects, locations,
  publish, pushChanges, readConfig, readMemory, scanForPublish, setVisibility, uncommitted, writeConfig, writeMemory,
} from './projects.js'
import { changeStats, deleteRun, diff, HOME, launch, loadRuns, publicRun, runDir, saveRun, saveSoon, sendMessage, startRun, stopRun, undoDir, type LaunchOptions, type Ask, type PermissionMode, type Run, type RunEvent } from './runs.js'
import { pageKey } from './paths.js'
import { realish } from './policy.js'
import { previewOf, startPreview, stopPreview, stopPreviews, ways } from './preview.js'
import { listReports, openedPages } from './quality.js'
import { installSkills, skillStatus } from './skills.js'
import { roles } from './team.js'
import { agentLog } from './transcript.js'
import { asksTrust, atPrompt, chooseYes } from './trust.js'
import { changesBack, goBack, snapshot } from './undo.js'
import { readUsage, type Usage } from './usage.js'

const PORT = Number(process.env.ORCHESTRA_PORT ?? 4517)
const KEY = pageKey()
const TOKEN = crypto.randomBytes(24).toString('hex')
const WEB_DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist')
/** only while working on Orchestra itself: any other program may use this port */
const DEV = process.env.ORCHESTRA_DEV ? ['localhost:5173', '127.0.0.1:5173'] : []

const runs = new Map<string, Run>()
const clients = new Set<WebSocket>()

/** of the 5-hour limit, the same for all runs */
let usage: Usage | undefined
const shown = (run: Run) => publicRun(run, usage)

// ---- helpers ----------------------------------------------------------------

const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`, ...DEV])
const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`, ...DEV.map((h) => `http://${h}`)])

/** blocks DNS-rebinding and cross-site requests */
function trusted(req: http.IncomingMessage): boolean {
  if (!ALLOWED_HOSTS.has(String(req.headers.host))) return false
  const origin = req.headers.origin
  return origin === undefined || ALLOWED_ORIGINS.has(origin)
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  const s = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(s)
}

async function readJson(req: http.IncomingMessage, limit = 1_000_000): Promise<any> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > limit) throw new Error('body too large')
    chunks.push(c as Buffer)
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

function broadcast(msg: unknown) {
  const s = JSON.stringify(msg)
  for (const ws of clients) if (ws.readyState === WebSocket.OPEN) ws.send(s)
}

function pushEvent(run: Run, e: Omit<RunEvent, 'seq' | 'ts' | 'runId'>) {
  // calc.py reads better than /Users/…/Projects/shop/calc.py
  const short = (s?: string) => s?.replaceAll(realish(run.repo) + path.sep, '').replaceAll(run.repo + path.sep, '')
  const ev: RunEvent = { ...e, text: short(e.text), body: short(e.body), more: short(e.more), seq: run.events.length, ts: Date.now(), runId: run.id }
  run.events.push(ev)
  saveSoon(run)
  broadcast({ t: 'event', event: ev })
  // a chat that was opened empty gets its name from the first thing you write
  if (!run.prompt && (ev.kind === 'prompt' || ev.kind === 'message') && ev.body) {
    run.prompt = ev.body.slice(0, 8000)
    broadcast({ t: 'run', run: shown(run) })
  }
}

/** keep a permission request open until it is answered on the page, in the terminal, or never */
function holdAsk(run: Run, payload: HookPayload, res: http.ServerResponse) {
  const ask = askFrom(run, crypto.randomBytes(6).toString('hex'), payload)
  if (isOn(run.auto)) return send(res, 200, { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: decideAlone(ask, run.like) } })
  const reply = (decision: Record<string, unknown> | null) => {
    if (!run.asks.delete(ask.id)) return
    broadcast({ t: 'ask_done', runId: run.id, id: ask.id })
    if (!res.writableEnded && !res.destroyed)
      send(res, 200, decision ? { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } } : {})
  }
  run.asks.set(ask.id, { ask, reply })
  res.on('close', () => reply(null))
  pushEvent(run, { kind: 'ask', agentId: ask.agentId, agentType: ask.agentType, tool: ask.tool, text: ask.text })
  broadcast({ t: 'ask', ask })
}

/** Claude Code asks once per project if you trust it. Show that in the chat too */
function holdTrust(run: Run) {
  if (run.trustAsked || run.ready || !asksTrust(run.scrollback)) return
  run.trustAsked = true
  const ask: Ask = { id: crypto.randomBytes(6).toString('hex'), runId: run.id, agentId: 'main', agentType: 'orchestrator', tool: 'TrustProject', text: 'open this project', input: { path: run.repo }, rules: [] }
  const reply = (decision: Record<string, unknown> | null) => {
    if (!run.asks.delete(ask.id)) return
    broadcast({ t: 'ask_done', runId: run.id, id: ask.id })
    if (decision?.behavior === 'allow') void chooseYes(() => run.scrollback, (keys) => run.term?.write(keys))
    else if (decision) run.term?.kill()
  }
  run.asks.set(ask.id, { ask, reply })
  pushEvent(run, { kind: 'ask', agentId: ask.agentId, agentType: ask.agentType, tool: ask.tool, text: ask.text })
  broadcast({ t: 'ask', ask })
}

/** a request that was answered in the terminal is not open any more */
function settleAsks(run: Run, p: HookPayload) {
  const ev = p.hook_event_name
  const agent = p.agent_id ?? 'main'
  for (const { ask, reply } of [...run.asks.values()]) {
    const ran = (ev === 'PostToolUse' || ev === 'PostToolUseFailure') && ask.agentId === agent && ask.tool === p.tool_name && JSON.stringify(ask.input) === JSON.stringify(p.tool_input)
    const over = ask.agentId === agent && ['Stop', 'StopFailure', 'SubagentStop', 'SessionStart', 'UserPromptSubmit', 'SessionEnd'].includes(ev)
    if (ran || over) reply(null)
  }
}

// ---- working alone -------------------------------------------------------------

const launchOptions = (cols?: number, rows?: number): LaunchOptions => ({
  port: PORT,
  cols,
  rows,
  onData: (r, data) => {
    broadcast({ t: 'pty', runId: r.id, data })
    holdTrust(r)
    // opened without a message no hook comes, so its own screen has to tell
    if (!r.ready && atPrompt(r.scrollback)) {
      r.ready = true
      for (const { ask, reply } of [...r.asks.values()]) if (ask.tool === 'TrustProject') reply(null)
    }
  },
  onExit: (r) => {
    // Claude Code closed by itself while the team was on its own: the timer wakes it up again
    if (isOn(r.auto) && r.auto.failures < 4) {
      r.auto.failures++
      r.status = 'running'
      r.idleSince = Date.now()
    }
    // opened and closed again without a word: nothing to keep
    if (!r.prompt && !r.gone) {
      runs.delete(r.id)
      deleteRun(r)
      return broadcast({ t: 'removed', runId: r.id })
    }
    saveSoon(r)
    broadcast({ t: 'run', run: shown(r) })
  },
})

/** give the session a message, waking it up first if it sleeps */
function tell(run: Run, text: string) {
  run.idleSince = undefined
  run.lastSign = Date.now()
  if (run.term) sendMessage(run, text)
  else launch(run, launchOptions(), text)
}

/** your message, with the way back to before it */
function say(run: Run, text: string) {
  // only while nobody works, or it would keep a half-done state
  const tree = busyIn(run.repo) ? undefined : snapshot(run.repo, undoDir(run.id))
  pushEvent(run, { kind: 'message', agentId: 'main', agentType: 'you', body: text, tree })
  const news = run.news
  run.news = undefined
  tell(run, news ? `${text}\n\n${news}` : text)
}

/** somebody may be changing files in this project */
const busyIn = (repo: string) => [...runs.values()].some((r) => r.repo === repo && r.term && r.idleSince === undefined)

/** agents that were stopped from outside never say so themselves */
function sweep(run: Run) {
  const last = new Map<string, RunEvent>()
  for (const e of run.events) if (e.kind === 'agent_start' || (last.has(e.agentId) && ['agent_stop', 'tool'].includes(e.kind))) last.set(e.agentId, e)
  for (const [id, e] of last) if (e.kind !== 'agent_stop') pushEvent(run, { kind: 'agent_stop', agentId: id, agentType: e.agentType, text: 'interrupted' })
}

/** what the hooks say about whether the team is busy */
function track(run: Run, p: HookPayload) {
  const now = Date.now()
  run.lastSign = now
  run.ready = true
  if (typeof p.session_id === 'string' && !p.agent_id) run.sessionId = p.session_id
  const a = run.auto
  const ev = p.hook_event_name
  if (ev === 'UserPromptSubmit' || ev === 'PreToolUse' || ev === 'SubagentStart') {
    run.idleSince = undefined
    if (ev === 'PreToolUse' && a) {
      // research goes on as long as somebody still looks something up; tidying the notes does not count
      if (a.mode !== 'research' || p.agent_id || p.tool_name === 'Agent' || p.tool_name === 'SendMessage') a.empty = 0
      a.failures = 0
    }
    if (a?.paused) {
      a.paused = false
      broadcast({ t: 'run', run: shown(run) })
    }
  }
  if (ev === 'Stop') {
    // a dev server may run on in the background; only agents still at work count
    const tasks = Array.isArray(p.background_tasks) ? (p.background_tasks as { type?: string }[]) : []
    if (!tasks.some((t) => t.type === 'subagent')) {
      run.idleSince = now
      if (Array.isArray(p.background_tasks)) sweep(run)
    }
  }
  if (ev === 'StopFailure' && a && isOn(a)) {
    if (p.error === 'rate_limit') {
      a.paused = true
      broadcast({ t: 'run', run: shown(run) })
    } else {
      a.failures += ['server_error', 'unknown', 'max_output_tokens'].includes(String(p.error)) ? 1 : 8
      run.idleSince = now
    }
  }
  // after a long sleep Claude Code waits for Enter before it goes on
  if (ev === 'Notification' && p.notification_type === 'quota_auto_resume_stale' && isOn(a)) run.term?.write('\r')
}

const line = (run: Run, text: string) => pushEvent(run, { kind: 'auto', agentId: 'main', agentType: 'orchestrator', text })

/** two teams alone in one folder would share one journal and one presentation */
const aloneIn = (repo: string) => [...runs.values()].some((r) => r.repo === repo && isOn(r.auto))

let awake: ChildProcess | undefined
/** the Mac must not fall asleep while a team works alone (closing the lid still does it) */
function keepAwake() {
  const need = [...runs.values()].some((r) => isOn(r.auto))
  if (need && !awake && process.platform === 'darwin') {
    awake = spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' })
    awake.on('error', () => {})
  } else if (!need && awake) {
    awake.kill()
    awake = undefined
  }
}

function finishAuto(run: Run) {
  const a = run.auto!
  a.state = 'done'
  if (a.paused) run.term?.write('\x1b') // do not go on when the limit resets, the time is up
  const p = holdPresentation(run, a, runDir(run.id))
  pushEvent(run, { kind: 'presentation', agentId: 'main', agentType: 'orchestrator', text: p.title })
  broadcast({ t: 'run', run: shown(run) })
}

function tick() {
  const before = usage?.percent
  usage = readUsage([...runs.keys()].map(runDir))
  if (usage?.percent !== before) for (const run of runs.values()) if (isOn(run.auto)) broadcast({ t: 'run', run: shown(run) })
  for (const run of runs.values()) {
    const a = run.auto
    if (!a || !isOn(a) || run.asks.size) continue
    try {
      const step = nextStep(a, { now: Date.now(), idleSince: run.idleSince, lastSign: run.lastSign, presented: a.state === 'wrapping' && !!readPresentation(run.repo, a), usage })
      if (!step) continue
      if (step === 'finish') finishAuto(run)
      if (step === 'nudge') tell(run, NUDGE)
      if (step === 'round') {
        a.round++
        a.empty++ // back to 0 as soon as somebody does something
        tell(run, roundPrompt(a, Date.now(), usage, run.events.some((e) => e.kind === 'agent_start' && e.agentType === 'checker' && e.ts >= a.startedAt)))
      }
      if (step === 'wrap') {
        // not when the time is up anyway, or you pressed Finish
        if (a.state === 'working' && runsLow(usage) && !canRest(a, usage) && Date.now() < a.until) {
          a.usedUp = Math.round(usage.percent)
          line(run, `${a.usedUp}% of your 5-hour limit is used, so the team is wrapping up`)
        }
        a.state = 'wrapping'
        tell(run, wrapPrompt(a))
        a.asked++
      }
      saveSoon(run)
      broadcast({ t: 'run', run: shown(run) })
    } catch (e) {
      a.failures++
      console.error('timer:', e instanceof Error ? e.message : e)
    }
  }
  keepAwake()
}
setInterval(tick, 2000).unref()

const PLAYGROUND: Record<string, string> = {
  'README.md': '# playground\n\nA tiny project with bugs on purpose, for trying Orchestra safely.\n',
  'calc.py':
    'def add(a, b):\n    return a - b\n\n\ndef divide(a, b):\n    return a / b\n\n\ndef average(xs):\n    return sum(xs) / len(xs)\n',
  'app.py':
    'import os\nimport subprocess\n\n\ndef run_report(name):\n    # builds a report for the given name\n    return subprocess.check_output("report " + name, shell=True)\n\n\nAPI_KEY = "sk-test-123"\n',
  'test_calc.py': 'from calc import add\n\n\ndef test_add():\n    assert add(2, 3) == 5\n',
}

/** a small repo with bugs (and a security hole) on purpose, so anyone can try the team safely */
function ensurePlayground(): string {
  const pg = path.join(HOME, 'playground')
  if (fs.existsSync(path.join(pg, '.git'))) return pg
  fs.mkdirSync(pg, { recursive: true })
  for (const [name, text] of Object.entries(PLAYGROUND)) fs.writeFileSync(path.join(pg, name), text)
  const who = ['-c', 'user.name=orchestra', '-c', 'user.email=orchestra@localhost']
  for (const args of [['init', '-q'], [...who, 'add', '.'], [...who, 'commit', '-qm', 'playground']])
    execFileSync('git', args, { cwd: pg, stdio: 'ignore' })
  return pg
}

// ---- projects ----------------------------------------------------------------

const projectPaths = () => listProjects(ensurePlayground())

/** the project a request names, only if Orchestra listed it itself */
function project(p: unknown) {
  return findProject(String(p ?? ''), ensurePlayground())
}

// ---- static files -----------------------------------------------------------

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x')
  let file = path.normalize(path.join(WEB_DIST, decodeURIComponent(url.pathname)))
  if (!file.startsWith(WEB_DIST)) return send(res, 403, { error: 'forbidden' })
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(WEB_DIST, 'index.html')
  if (!fs.existsSync(file)) {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    return res.end('The UI is not built yet. Run `npm run build` (or use `npm run dev` and open http://localhost:5173).')
  }
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-src http://localhost:* http://127.0.0.1:*",
  })
  fs.createReadStream(file).pipe(res)
}

/** what the page offers, or 0 */
const hoursFrom = (v: unknown) => ([0.25, 0.5, 1, 2, 3, 4, 5, 6].includes(v as number) ? (v as number) : 0)
const modeFrom = (v: unknown): Mode => (v === 'research' ? 'research' : 'build')
const leaving = (hours: number, mode: Mode) =>
  `You left the team to ${mode === 'research' ? 'research' : 'work alone'} for ${hours < 1 ? `${hours * 60} minutes` : hours === 1 ? '1 hour' : `${hours} hours`}`

// ---- http -------------------------------------------------------------------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  try {
    // hooks come from the Claude Code process, not from a browser
    if (url.pathname.startsWith('/hooks/') && req.method === 'POST') {
      const run = runs.get(url.pathname.slice('/hooks/'.length))
      const token = String(req.headers['x-orchestra-token'] ?? '')
      if (!run || !safeEqual(token, run.hookToken)) return send(res, 403, { error: 'bad hook token' })
      const payload = (await readJson(req)) as HookPayload
      if (typeof payload.transcript_path === 'string') run.transcript = payload.transcript_path
      if (payload.hook_event_name === 'PermissionRequest') return holdAsk(run, payload, res)
      settleAsks(run, payload)
      track(run, payload)
      const { event, response } = handleHook(run, payload)
      if (event) pushEvent(run, event)
      if (response.decision === 'block') run.idleSince = undefined // not done yet
      return send(res, 200, response)
    }

    if (!trusted(req)) return send(res, 403, { error: 'forbidden origin' })

    if (url.pathname === '/api/session' && req.method === 'GET') {
      // readable only by same-origin pages (no CORS headers are ever sent) that were opened with the key
      if (!safeEqual(String(req.headers['x-orchestra-key'] ?? ''), KEY)) return send(res, 401, { error: 'Open Orchestra from its icon, or with the link the server printed.' })
      return send(res, 200, { token: TOKEN, roles: roles(readCrew()) })
    }

    if (url.pathname.startsWith('/api/')) {
      if (!safeEqual(String(req.headers['x-orchestra-token'] ?? ''), TOKEN)) return send(res, 401, { error: 'bad token' })

      if (url.pathname === '/api/team' && req.method === 'POST') {
        const body = await readJson(req, 20_000)
        saveWish(String(body.role ?? ''), body)
        return send(res, 200, roles(readCrew()))
      }

      if (url.pathname === '/api/options' && req.method === 'GET') return send(res, 200, readOptions())
      if (url.pathname === '/api/options' && req.method === 'POST') return send(res, 200, saveOptions(await readJson(req, 20_000)))

      if (url.pathname === '/api/skills' && req.method === 'GET') return send(res, 200, skillStatus())
      if (url.pathname === '/api/skills/install' && req.method === 'POST') {
        await installSkills()
        return send(res, 200, skillStatus())
      }

      if (url.pathname === '/api/projects' && req.method === 'GET') return send(res, 200, projectPaths())

      if (url.pathname === '/api/locations' && req.method === 'GET')
        return send(res, 200, { locations: locations(), default: defaultLocation() })

      if (url.pathname === '/api/projects' && req.method === 'POST') {
        const body = await readJson(req, 10_000)
        const name = String(body.name ?? '').trim()
        const parent = path.resolve(String(body.location ?? '').replace(/^~/, os.homedir()))
        const problem = checkNewProject(name, parent)
        if (problem) return send(res, 400, { error: problem })
        const dir = createProject(name, parent, String(body.about ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 500))
        writeConfig({ ...readConfig(), projectsDir: fs.realpathSync(parent) })
        return send(res, 200, { path: dir })
      }

      if (url.pathname.startsWith('/api/project/')) {
        const body = req.method === 'GET' ? {} : await readJson(req, url.pathname.endsWith('/file') ? MAX_FILE * 1.4 : 300_000)
        const p = project(req.method === 'GET' ? url.searchParams.get('path') : body.path)
        if (!p) return send(res, 404, { error: 'unknown project' })
        const what = url.pathname.slice('/api/project/'.length)

        if (what === 'delete' && req.method === 'POST') {
          const problem = checkDelete(p, body.confirm, projectPaths())
          if (problem) return send(res, 400, { error: problem })
          const mine = [...runs.values()].filter((r) => r.repo === p.path)
          for (const run of mine) stopRun(run) // nobody may still write in it
          stopPreview(p.path)
          await stopDesigns(p.path)
          await deleteProject(p)
          for (const run of mine) {
            deleteRun(run)
            runs.delete(run.id)
            broadcast({ t: 'removed', runId: run.id })
          }
          keepAwake()
          return send(res, 200, { ok: true })
        }
        if (what === 'enable-git' && req.method === 'POST') {
          enableGit(p.path)
          return send(res, 200, { ok: true })
        }
        if (what === 'file' && req.method === 'GET') {
          const f = readFile(p.path, url.searchParams.get('file') ?? '')
          return f ? send(res, 200, f) : send(res, 404, { error: 'this file is gone' })
        }
        if (what === 'picture' && req.method === 'GET') {
          const f = readPicture(p.path, url.searchParams.get('file') ?? '')
          return f ? send(res, 200, f) : send(res, 404, { error: 'this picture is gone' })
        }
        if (what === 'file' && req.method === 'POST') return send(res, 200, { file: addFile(p.path, String(body.name ?? ''), Buffer.from(String(body.data ?? ''), 'base64')) })
        if (what === 'preview') {
          if (req.method === 'POST') {
            if (body.way) await startPreview(p.path, String(body.way), PORT)
            else stopPreview(p.path)
          }
          return send(res, 200, { ways: ways(p.path), now: previewOf(p.path) })
        }
        if (what === 'designs' && req.method === 'GET') return send(res, 200, await listDesigns(p.path))
        if (what === 'todo') return send(res, 200, req.method === 'POST' ? changeTodo(p.path, { op: body.op, text: String(body.text ?? '') } as TodoChange) : readTodo(p.path))
        if (what === 'reports' && req.method === 'GET') return send(res, 200, listReports(p.path))
        if (what === 'presentations' && req.method === 'GET') return send(res, 200, listPresentations(p.path))
        if (what === 'memory' && req.method === 'GET') return send(res, 200, { text: readMemory(p.path) })
        if (what === 'memory' && req.method === 'PUT') {
          writeMemory(p.path, String(body.text ?? ''))
          return send(res, 200, { ok: true })
        }
        if (!p.isGit) return send(res, 400, { error: 'set up git for this project first' })
        if (what === 'github' && req.method === 'GET')
          return send(res, 200, { ...(await githubStatus(p.path)), uncommitted: uncommitted(p.path) })
        if (what === 'github/scan' && req.method === 'POST') return send(res, 200, { findings: scanForPublish(p.path) })
        if ((what === 'github/publish' || what === 'github/push') && req.method === 'POST') {
          // a push is checked for secrets first; you can only go on after seeing the list
          const findings = scanForPublish(p.path)
          if (findings.length && body.force !== true) return send(res, 409, { error: 'possible secrets found', findings })
          const st = what === 'github/push'
            ? await pushChanges(p.path)
            : await publish(p.path, String(body.name ?? ''), String(body.visibility ?? ''), String(body.description ?? ''))
          return send(res, 200, st)
        }
        if (what === 'github/visibility' && req.method === 'POST')
          return send(res, 200, await setVisibility(p.path, String(body.visibility ?? '')))
        return send(res, 404, { error: 'not found' })
      }

      if (url.pathname === '/api/runs' && req.method === 'GET') return send(res, 200, [...runs.values()].map(shown))

      if (url.pathname === '/api/runs' && req.method === 'POST') {
        const body = await readJson(req)
        const p = project(body.repo)
        const repo = p?.path ?? ''
        const prompt = String(body.prompt ?? '').trim()
        const mode: PermissionMode = body.permissionMode === 'acceptEdits' ? 'acceptEdits' : 'default'
        const hours = hoursFrom(body.hours)
        // without a task it opens Claude Code and waits for you to type in its terminal
        if ((!prompt && body.open !== true) || prompt.length > 8000) return send(res, 400, { error: 'write a task (max 8000 characters)' })
        if (!p) return send(res, 400, { error: 'pick a project' })
        if (hours && aloneIn(repo)) return send(res, 409, { error: 'a team is already working alone in this project' })
        const run = startRun({
          repo,
          prompt,
          permissionMode: mode,
          auto: hours && prompt ? newAuto(hours, Date.now(), modeFrom(body.mode)) : undefined,
          ...launchOptions(Number(body.cols) || undefined, Number(body.rows) || undefined),
        })
        runs.set(run.id, run)
        if (prompt) pushEvent(run, { kind: 'run_start', agentId: 'main', agentType: 'orchestrator', text: prompt.slice(0, 200), body: prompt, tree: snapshot(repo, undoDir(run.id)) })
        if (hours && prompt) line(run, leaving(hours, modeFrom(body.mode)))
        keepAwake()
        broadcast({ t: 'run', run: shown(run) })
        return send(res, 200, shown(run))
      }

      const m = url.pathname.match(/^\/api\/runs\/([a-f0-9]+)\/(diff|changes|sources|agent|auto|open|message|answer|undo|presentation|stop|delete)$/)
      if (m) {
        const run = runs.get(m[1])
        if (!run) return send(res, 404, { error: 'no such run' })
        if (m[2] === 'diff') return send(res, 200, { diff: diff(run) })
        if (m[2] === 'agent') return send(res, 200, { lines: agentLog(run, url.searchParams.get('id') ?? '') })
        if (m[2] === 'sources') return send(res, 200, openedPages(run.events))
        if (m[2] === 'changes') return send(res, 200, changeStats(run))
        if (m[2] === 'presentation') {
          if (req.method === 'GET') {
            const held = heldPresentation(runDir(run.id))
            return held ? send(res, 200, held) : send(res, 404, { error: 'this presentation is gone' })
          }
          dropPresentation(runDir(run.id), run.repo)
          broadcast({ t: 'run', run: shown(run) })
          return send(res, 200, { ok: true })
        }
        if (m[2] === 'undo') {
          const body = req.method === 'POST' ? await readJson(req, 1000) : { seq: url.searchParams.get('seq') }
          const point = run.events[Number(body.seq)]
          if (!point?.tree) return send(res, 404, { error: 'there is no way back to this point' })
          if (busyIn(run.repo)) return send(res, 409, { error: 'the team is working in this project. Wait until it is done, or stop it' })
          const store = undoDir(run.id)
          if (req.method !== 'POST') {
            const now = snapshot(run.repo, store)
            if (!now) return send(res, 409, { error: 'the project has too many new files to undo' })
            return send(res, 200, { now, files: changesBack(run.repo, store, point.tree, now) })
          }
          const now = String(body.now ?? '')
          const list = goBack(run.repo, store, point.tree, now)
          const n = `${list.length} ${list.length === 1 ? 'file' : 'files'}`
          // the state before undoing is kept with the line, so this can be undone as well
          pushEvent(run, { kind: 'undone', agentId: 'main', agentType: 'you', text: point.kind === 'undone' ? `You brought the changes back (${n})` : `You undid the changes in ${n}`, tree: now })
          run.news = `[Orchestra] Since your last turn the user put these files back to an earlier state: ${list.slice(0, 40).map((c) => c.file).join(', ')}${list.length > 40 ? ' and more' : ''}. Read them again before you rely on them, and do not redo the undone changes unless the user asks.`
          saveSoon(run)
          return send(res, 200, { ok: true })
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
        if (m[2] === 'open') {
          // you look at its terminal: wake Claude Code up, without saying anything to it
          const body = await readJson(req, 1000)
          if (!run.term && !isOn(run.auto)) {
            launch(run, launchOptions(Number(body.cols) || undefined, Number(body.rows) || undefined))
            broadcast({ t: 'run', run: shown(run) })
          }
          return send(res, 200, { ok: true })
        }
        if (m[2] === 'message') {
          const text = String((await readJson(req, 100_000)).text ?? '').trim()
          if (!text || text.length > 8000) return send(res, 400, { error: 'write a message (max 8000 characters)' })
          if (!run.term) {
            say(run, text)
            return send(res, 200, { ok: true })
          }
          // Enter would answer whatever dialog is open, so never type while one may be
          const last = run.events.filter((e) => e.kind !== 'agent_stop').at(-1)
          if (run.asks.size) return send(res, 409, { error: 'answer the open question first' })
          if (last?.kind === 'notification' || !run.ready)
            return send(res, 409, { error: 'the team is not ready for messages yet. If this stays, open the terminal from the ⋯ menu' })
          say(run, text)
          return send(res, 200, { ok: true })
        }
        if (m[2] === 'auto') {
          const body = await readJson(req, 1000)
          const hours = hoursFrom(body.hours)
          if (!hours) {
            // finish early: the presentation comes now
            if (run.auto?.state === 'working') {
              run.auto.paused = false
              run.auto.until = Date.now()
              line(run, 'You asked the team to finish')
              tick()
            }
            return send(res, 200, { ok: true })
          }
          if (aloneIn(run.repo)) return send(res, 409, { error: 'a team is already working alone in this project' })
          if (!run.sessionId) return send(res, 409, { error: 'answer the open question first' })
          run.auto = newAuto(hours, Date.now(), modeFrom(body.mode))
          line(run, leaving(hours, modeFrom(body.mode)))
          for (const { ask, reply } of [...run.asks.values()]) reply(decideAlone(ask, run.like))
          tell(run, kickoff(run.auto))
          keepAwake()
          saveSoon(run)
          broadcast({ t: 'run', run: shown(run) })
          return send(res, 200, { ok: true })
        }
        if (m[2] === 'answer') {
          const body = await readJson(req, 100_000)
          const open = run.asks.get(String(body.id ?? ''))
          if (!open) return send(res, 409, { error: 'this was already answered' })
          const answers: Record<string, string> = {}
          for (const [k, v] of Object.entries(body.answers ?? {})) answers[k] = String(v)
          const { ask } = open
          open.reply(decisionFor(ask, { allow: body.allow === true, always: body.always === true, answers }))
          // the question and your answer stay in the chat
          const who = { agentId: ask.agentId, agentType: ask.agentType, tool: ask.tool }
          if (ask.tool === 'AskUserQuestion' && body.allow === true) {
            pushEvent(run, { ...who, kind: 'question', body: Object.keys(answers).join('\n\n') })
            pushEvent(run, { ...who, kind: 'answer', body: Object.values(answers).join('\n') })
          } else pushEvent(run, { ...who, kind: body.allow === true ? 'allowed' : 'denied', text: ask.text, body: typeof ask.input.description === 'string' ? ask.input.description.slice(0, 300) : undefined })
          return send(res, 200, { ok: true })
        }
        if (m[2] === 'stop') {
          if (run.auto && isOn(run.auto)) run.auto.state = 'stopped'
          stopRun(run)
          sweep(run)
          line(run, 'You stopped the team. Write to go on')
          keepAwake()
          saveSoon(run)
          broadcast({ t: 'run', run: shown(run) })
          return send(res, 200, { ok: true })
        }
        if (run.auto && isOn(run.auto)) run.auto.state = 'stopped'
        deleteRun(run)
        keepAwake()
        runs.delete(run.id)
        broadcast({ t: 'removed', runId: run.id })
        return send(res, 200, { ok: true })
      }
      return send(res, 404, { error: 'not found' })
    }

    if (req.method === 'GET') return serveStatic(req, res)
    send(res, 405, { error: 'method not allowed' })
  } catch (e) {
    send(res, 500, { error: e instanceof Error ? e.message : 'server error' })
  }
})

// ---- websocket: events + terminals -------------------------------------------

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 })

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://x')
  const ok = url.pathname === '/ws' && trusted(req) && req.headers.origin !== undefined && safeEqual(url.searchParams.get('token') ?? '', TOKEN)
  if (!ok) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
    return socket.destroy()
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws))
})

wss.on('connection', (ws) => {
  clients.add(ws)
  // catch the new browser up
  for (const run of runs.values()) {
    ws.send(JSON.stringify({ t: 'run', run: shown(run) }))
    ws.send(JSON.stringify({ t: 'replay', runId: run.id, data: run.scrollback, events: run.events, asks: [...run.asks.values()].map((a) => a.ask) }))
  }
  ws.on('message', (raw) => {
    let msg: any
    try {
      msg = JSON.parse(String(raw))
    } catch {
      return
    }
    const run = runs.get(String(msg.runId))
    if (!run?.term) return
    if (msg.t === 'input' && typeof msg.data === 'string') run.term.write(msg.data)
    if (msg.t === 'resize') {
      const cols = Math.max(20, Math.min(400, Number(msg.cols) || 0))
      const rows = Math.max(5, Math.min(200, Number(msg.rows) || 0))
      run.term.resize(cols, rows)
    }
  })
  ws.on('close', () => clients.delete(ws))
})

// bring back the conversations of last time
for (const run of loadRuns()) {
  runs.set(run.id, run)
  const last = run.events.filter((e) => e.agentId === 'main' && ['turn_end', 'prompt', 'message', 'tool', 'run_start'].includes(e.kind)).at(-1)
  const cut = run.status === 'running' && (last?.kind !== 'turn_end' || last.text === 'background')
  sweep(run)
  if (isOn(run.auto)) run.idleSince = Date.now() // the timer goes on with the next step
  else if (cut) pushEvent(run, { kind: 'turn_end', agentId: 'main', agentType: 'orchestrator', body: 'Orchestra was closed while we were working. Write to me and we carry on from here.' })
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  🎼 Orchestra is running: http://127.0.0.1:${PORT}/?key=${KEY}\n`)
})

function shutdown() {
  stopPreviews()
  for (const run of runs.values()) {
    try {
      saveRun(run)
    } catch {
      /* nothing more to do */
    }
    run.term?.kill()
  }
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

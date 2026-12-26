/**
 * Runs the project's own program, so you can see it beside the chat. Only a click of yours starts
 * it, with the command shown on the button. It runs like in your terminal: outside the sandbox of
 * the team, which has no way to start it.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { isSecretPath } from './policy.js'

const MAX_LOG = 20_000
const SCRIPTS = ['dev', 'start', 'serve', 'preview']
const PAGES = ['', 'public', 'site', 'www', 'dist', 'build', 'docs']
const APPS = ['', 'web', 'app', 'client', 'frontend', 'site']

/** something in a project that can be shown */
export interface Way {
  id: string
  /** what is run, or the page that is shown */
  label: string
  /** what the script in package.json does */
  does?: string
  problem?: string
}
interface Found extends Way {
  dir: string
  command?: [string, string[]]
}
export interface Preview {
  way: string
  label: string
  /** a folder with plain pages, which can be loaded again after every change */
  pages: boolean
  state: 'starting' | 'ready' | 'failed'
  url?: string
  log: string
}

const has = (...p: string[]) => fs.existsSync(path.join(...p))

function find(repo: string): Found[] {
  const out: Found[] = []
  for (const sub of APPS) {
    const dir = path.join(repo, sub)
    let scripts: Record<string, unknown>
    try {
      scripts = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts ?? {}
    } catch {
      continue
    }
    const name = SCRIPTS.find((s) => typeof scripts[s] === 'string')
    if (!name) continue
    const at = (f: string) => has(dir, f) || has(repo, f)
    const pm = at('pnpm-lock.yaml') ? 'pnpm' : at('yarn.lock') ? 'yarn' : at('bun.lockb') || at('bun.lock') ? 'bun' : 'npm'
    out.push({
      id: `script:${sub}`,
      dir,
      command: [pm, ['run', name]],
      label: `${pm} run ${name}${sub ? ` in ${sub}` : ''}`,
      does: String(scripts[name]).slice(0, 200),
      problem: has(dir, 'node_modules') || has(repo, 'node_modules') ? undefined : 'Its packages are not installed yet. Ask the team to install them.',
    })
  }
  for (const sub of PAGES) if (has(repo, sub, 'index.html') && !out.some((w) => w.dir === path.join(repo, sub))) out.push({ id: `pages:${sub}`, dir: path.join(repo, sub), label: path.join(sub, 'index.html') })
  return out
}

export const ways = (repo: string): Way[] => find(repo).map(({ id, label, does, problem }) => ({ id, label, does, problem }))

// ---- running ----------------------------------------------------------------

interface Running extends Preview {
  child?: ChildProcess
  server?: http.Server
}
const running = new Map<string, Running>()

export function previewOf(repo: string): Preview | null {
  const r = running.get(repo)
  return r ? { way: r.way, label: r.label, pages: r.pages, state: r.state, url: r.url, log: r.log } : null
}

// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n')

/** the address a dev server prints when it is up. `own` is Orchestra's port */
export function addressIn(log: string, own: number): string | undefined {
  for (const m of log.matchAll(/\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})(\/[^\s'"<>)\]]*)?/g)) {
    if (Number(m[1]) === own || Number(m[1]) > 65535) continue
    return m[0].replace(/\/\/(0\.0\.0\.0|\[::1?\]):/, '//localhost:')
  }
}

export async function startPreview(repo: string, id: string, own: number): Promise<Preview> {
  const way = find(repo).find((w) => w.id === id)
  if (!way) throw new Error('there is nothing to run here any more')
  if (way.problem) throw new Error(way.problem)
  stopPreview(repo)
  const r: Running = { way: way.id, label: way.label, pages: !way.command, state: 'starting', log: '' }
  running.set(repo, r)
  if (!way.command) {
    r.server = pages(way.dir)
    await new Promise<void>((ok, no) => r.server!.once('error', no).listen(0, '127.0.0.1', ok))
    r.url = `http://127.0.0.1:${(r.server.address() as { port: number }).port}/`
    r.state = 'ready'
    return previewOf(repo) ?? r
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ORCHESTRA_')))
  // a group of its own, so that stopping it also stops what it started
  const child = spawn(way.command[0], way.command[1], { cwd: way.dir, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, BROWSER: 'none', NO_COLOR: '1', FORCE_COLOR: '0' } })
  r.child = child
  const read = (d: Buffer) => {
    r.log = plain(r.log + d.toString('utf8')).slice(-MAX_LOG)
    r.url ??= addressIn(r.log, own)
    if (r.url && r.state === 'starting') r.state = 'ready'
  }
  child.stdout.on('data', read)
  child.stderr.on('data', read)
  child.on('error', (e) => {
    r.state = 'failed'
    r.log += `\n${e.message}`
  })
  child.on('exit', (code, signal) => {
    r.state = 'failed'
    r.url = undefined
    r.child = undefined
    r.log += `\nIt stopped (${signal ?? `code ${code}`}).`
  })
  return previewOf(repo)!
}

export function stopPreview(repo: string): void {
  const r = running.get(repo)
  if (!r) return
  running.delete(repo)
  r.server?.close()
  r.server?.closeAllConnections()
  const pid = r.child?.pid
  if (!pid) return
  const end = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal)
    } catch {
      // gone already
    }
  }
  end('SIGTERM')
  const child = r.child!
  setTimeout(() => child.exitCode === null && child.signalCode === null && end('SIGKILL'), 3000).unref()
}

export function stopPreviews(): void {
  for (const repo of [...running.keys()]) stopPreview(repo)
}

// ---- plain pages ------------------------------------------------------------

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.pdf': 'application/pdf',
}

/** the file for an address, only if it is really inside `dir` and nothing private */
export function pageFile(dir: string, url: string): string | undefined {
  try {
    const root = fs.realpathSync(dir)
    let file = fs.realpathSync(path.join(root, path.posix.normalize(decodeURIComponent(new URL(url, 'http://x').pathname))))
    if (fs.statSync(file).isDirectory()) file = fs.realpathSync(path.join(file, 'index.html'))
    const rel = path.relative(root, file)
    if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some((p) => p.startsWith('.')) || isSecretPath(rel)) return
    return fs.statSync(file).isFile() ? file : undefined
  } catch {
    return
  }
}

export function pages(dir: string): http.Server {
  return http.createServer((req, res) => {
    // another website could give its own name to this address
    const file = /^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '') && ['GET', 'HEAD'].includes(req.method ?? '') ? pageFile(dir, req.url ?? '/') : undefined
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      return res.end('Not found')
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    if (req.method === 'HEAD') return res.end()
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res)
  })
}

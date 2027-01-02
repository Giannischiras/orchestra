import type { DesignSet, Todo, TodoOp, AgentLine, Ask, Changes, Finding, GithubStatus, Mode, Options, Page, Presentation, Preview, PreviewWay, Report, Project, RoleInfo, RunEvent, RunInfo, SkillStatus, UndoPlan } from './types'

export interface Session {
  token: string
  roles: RoleInfo[]
}

let token = ''

export class ApiError extends Error {
  status: number
  data: any
  constructor(message: string, status: number, data: any) {
    super(message)
    this.status = status
    this.data = data
  }
}

const q = (p: string) => `?path=${encodeURIComponent(p)}`
const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body) })

/** the key comes in the link that opens Orchestra, and is remembered by this browser */
function pageKey(): string {
  const url = new URL(location.href)
  const key = url.searchParams.get('key')
  if (key) {
    localStorage.setItem('key', key)
    url.searchParams.delete('key')
    history.replaceState(null, '', url)
  }
  return localStorage.getItem('key') ?? ''
}

export async function getSession(): Promise<Session> {
  const r = await fetch('/api/session', { headers: { 'x-orchestra-key': pageKey() } })
  if (!r.ok) throw new Error(r.status === 401 ? (await r.json()).error : 'cannot reach the Orchestra server')
  const s = (await r.json()) as Session
  token = s.token
  return s
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'x-orchestra-token': token, ...(init.headers ?? {}) },
  })
  const j = await r.json()
  if (!r.ok) throw new ApiError(j.error ?? `request failed (${r.status})`, r.status, j)
  return j as T
}

type PreviewState = { ways: PreviewWay[]; now: Preview | null }

export const api = {
  projects: () => call<Project[]>('/api/projects'),
  saveMember: (role: string, model: string | undefined, note: string) => call<RoleInfo[]>('/api/team', post({ role, model, note })),
  options: () => call<Options>('/api/options'),
  saveOptions: (o: Partial<Options>) => call<Options>('/api/options', post(o)),
  skills: () => call<SkillStatus>('/api/skills'),
  installSkills: () => call<SkillStatus>('/api/skills/install', { method: 'POST' }),
  locations: () => call<{ locations: { label: string; path: string }[]; default: string }>('/api/locations'),
  createProject: (name: string, location: string, about: string) => call<{ path: string }>('/api/projects', post({ name, location, about })),
  preview: (path: string) => call<PreviewState>(`/api/project/preview${q(path)}`),
  designs: (path: string) => call<DesignSet[]>(`/api/project/designs${q(path)}`),
  startPreview: (path: string, way: string) => call<PreviewState>('/api/project/preview', post({ path, way })),
  stopPreview: (path: string) => call<PreviewState>('/api/project/preview', post({ path })),
  enableGit: (path: string) => call<{ ok: boolean }>('/api/project/enable-git', post({ path })),
  deleteProject: (path: string, confirm: string) => call<{ ok: boolean }>('/api/project/delete', post({ path, confirm })),
  todo: (path: string) => call<Todo[]>(`/api/project/todo${q(path)}`),
  changeTodo: (path: string, op: TodoOp, text: string) => call<Todo[]>('/api/project/todo', post({ path, op, text })),
  memory: (path: string) => call<{ text: string }>('/api/project/memory' + q(path)),
  saveMemory: (path: string, text: string) => call<{ ok: boolean }>('/api/project/memory', { method: 'PUT', body: JSON.stringify({ path, text }) }),
  github: (path: string) => call<GithubStatus>('/api/project/github' + q(path)),
  publish: (path: string, name: string, visibility: string, description: string, force = false) =>
    call<GithubStatus>('/api/project/github/publish', post({ path, name, visibility, description, force })),
  push: (path: string, force = false) => call<GithubStatus>('/api/project/github/push', post({ path, force })),
  setVisibility: (path: string, visibility: string) => call<GithubStatus>('/api/project/github/visibility', post({ path, visibility })),
  runs: () => call<RunInfo[]>('/api/runs'),
  start: (body: { repo: string; prompt: string; open?: boolean; permissionMode: string; hours?: number; mode?: Mode; cols: number; rows: number }) =>
    call<RunInfo>('/api/runs', post(body)),
  /** wakes Claude Code up so that you can type in its terminal */
  open: (id: string, cols: number, rows: number) => call<{ ok: boolean }>(`/api/runs/${id}/open`, post({ cols, rows })),
  stop: (id: string) => call<{ ok: boolean }>(`/api/runs/${id}/stop`, { method: 'POST' }),
  auto: (id: string, hours: number, mode: Mode = 'build') => call<{ ok: boolean }>(`/api/runs/${id}/auto`, post({ hours, mode })),
  presentations: (path: string) => call<Presentation[]>('/api/project/presentations' + q(path)),
  presentation: (id: string) => call<Presentation>(`/api/runs/${id}/presentation`),
  dropPresentation: (id: string) => call<{ ok: boolean }>(`/api/runs/${id}/presentation`, { method: 'POST' }),
  picture: (path: string, file: string) => call<{ type: string; data: string }>(`/api/project/picture${q(path)}&file=${encodeURIComponent(file)}`),
  undoPlan: (id: string, seq: number) => call<UndoPlan>(`/api/runs/${id}/undo?seq=${seq}`),
  undo: (id: string, seq: number, now: string) => call<{ ok: boolean }>(`/api/runs/${id}/undo`, post({ seq, now })),
  addFile: (path: string, name: string, data: string) => call<{ file: string }>('/api/project/file', post({ path, name, data })),
  file: (path: string, file: string) => call<{ type: string; data: string }>(`/api/project/file${q(path)}&file=${encodeURIComponent(file)}`),
  reports: (path: string) => call<Report[]>('/api/project/reports' + q(path)),
  sources: (id: string) => call<Page[]>(`/api/runs/${id}/sources`),
  message: (id: string, text: string) => call<{ ok: boolean }>(`/api/runs/${id}/message`, post({ text })),
  answer: (id: string, body: { id: string; allow: boolean; always?: boolean; answers?: Record<string, string> }) =>
    call<{ ok: boolean }>(`/api/runs/${id}/answer`, post(body)),
  remove: (id: string) => call<{ ok: boolean }>(`/api/runs/${id}/delete`, { method: 'POST' }),
  changes: (id: string) => call<Changes>(`/api/runs/${id}/changes`),
  agent: (id: string, agentId: string) => call<{ lines: AgentLine[] }>(`/api/runs/${id}/agent?id=${encodeURIComponent(agentId)}`),
  diff: (id: string) => call<{ diff: string }>(`/api/runs/${id}/diff`),
}

export type { Finding }

export type ServerMsg =
  | { t: 'event'; event: RunEvent }
  | { t: 'pty'; runId: string; data: string }
  | { t: 'run'; run: RunInfo }
  | { t: 'replay'; runId: string; data: string; events: RunEvent[]; asks?: Ask[] }
  | { t: 'ask'; ask: Ask }
  | { t: 'ask_done'; runId: string; id: string }
  | { t: 'removed'; runId: string }

type Listener = (m: ServerMsg) => void

/** one websocket for everything, reconnecting if the server restarts */
export class Socket {
  private ws?: WebSocket
  private listeners = new Set<Listener>()
  private closed = false

  connect() {
    this.closed = false
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    this.ws = new WebSocket(`${proto}://${location.host}/ws?token=${token}`)
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data) as ServerMsg
      for (const l of this.listeners) l(m)
    }
    this.ws.onclose = () => {
      // the server makes a new token each time it starts, so ask again before reconnecting
      if (!this.closed) setTimeout(() => getSession().then(() => this.connect(), () => this.ws?.onclose?.(new CloseEvent('close'))), 1500)
    }
  }

  on(l: Listener) {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  close() {
    this.closed = true
    this.ws?.close()
  }
}

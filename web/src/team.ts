import type { Ask, RunEvent, RunInfo } from './types'

/** who you can tag, in the order they usually work */
export const TEAM = [
  { role: 'orchestrator', does: 'plans and shares out the work' },
  { role: 'explorer', does: 'finds things in the code' },
  { role: 'researcher', does: 'finds things out on the web' },
  { role: 'checker', does: 'checks that sources are right' },
  { role: 'architect', does: 'designs the change' },
  { role: 'designer', does: 'makes it look good' },
  { role: 'coder', does: 'writes the code' },
  { role: 'tester', does: 'writes and runs tests' },
  { role: 'reviewer', does: 'looks for bugs' },
  { role: 'security', does: 'looks for security holes' },
  { role: 'docs', does: 'writes the docs' },
]

const ROLES = TEAM.map((t) => t.role).join('|')
/** @coder, but not the middle of an email address */
export const TAG = new RegExp(`(^|[^\\w@./-])@(${ROLES})\\b`, 'gi')

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** a name per agent. coders get a number, because several can work at once */
export function namesOf(events: RunEvent[]): Map<string, string> {
  const names = new Map<string, string>()
  const busy = new Map<string, number>()
  for (const e of events) {
    if (e.kind === 'agent_stop') busy.delete(e.agentId)
    if (e.kind !== 'agent_start' || busy.has(e.agentId)) continue
    if (names.has(e.agentId) || (e.agentType !== 'coder' && e.agentType !== 'researcher')) {
      if (!names.has(e.agentId)) names.set(e.agentId, capital(e.agentType))
      continue
    }
    let n = 1
    const name = capital(e.agentType)
    while ([...busy.keys()].some((id) => names.get(id) === `${name} ${n}`)) n++
    busy.set(e.agentId, n)
    names.set(e.agentId, `${name} ${n}`)
  }
  return names
}

/** sub-agents at work now, each with the last thing it did */
export function busyOf(events: RunEvent[]): Map<string, RunEvent> {
  const busy = new Map<string, RunEvent>()
  for (const e of events) {
    if (e.kind === 'agent_stop') busy.delete(e.agentId)
    else if (e.agentId !== 'main' && (e.kind === 'agent_start' || e.kind === 'tool')) busy.set(e.agentId, e)
  }
  return busy
}

/** who is 'typing': agents at work, or the orchestrator when it works alone. not those waiting for you */
export function typingNow(events: RunEvent[], asks: Ask[]): { id: string; role: string; name: string; doing: string }[] {
  const names = namesOf(events)
  const waiting = new Set(asks.map((a) => a.agentId))
  const busy = [...busyOf(events).values()]
  if (busy.length)
    return busy
      .filter((e) => names.has(e.agentId) && !waiting.has(e.agentId))
      .map((e) => ({ id: e.agentId, role: e.agentType, name: names.get(e.agentId)!, doing: e.kind === 'agent_start' ? 'getting started' : (e.text ?? '') }))
  if (waiting.has('main')) return []
  const last = events.filter((e) => e.agentId === 'main' && ['tool', 'prompt', 'message', 'run_start'].includes(e.kind)).at(-1)
  return [{ id: 'main', role: 'orchestrator', name: 'Orchestrator', doing: last?.kind === 'tool' && !last.to ? (last.text ?? '') : 'thinking' }]
}

export function statusOf(run: RunInfo, events: RunEvent[], asks: Ask[]): { text: string; needs?: 'Chat' | 'Terminal'; working: boolean } {
  if (run.status === 'exited') return { text: 'Stopped', working: false }
  if (asks.length) return { text: 'Waiting for your answer', needs: 'Chat', working: false }
  const alone = run.auto?.state === 'working' || run.auto?.state === 'wrapping'
  if (alone) return { text: run.auto!.paused ? 'Paused' : 'Working', working: !run.auto!.paused }
  // Claude Code's own helpers may still report after the turn ended, so only these count
  if (!run.prompt) return { text: 'Ready', working: false }
  const last = events
    .filter((e) => ['run_start', 'prompt', 'message', 'tool', 'agent_start', 'notification'].includes(e.kind) || (e.kind === 'turn_end' && e.agentId === 'main'))
    .at(-1)
  if (last?.kind === 'notification') return { text: 'Claude Code needs an answer in the terminal', needs: 'Terminal', working: false }
  if (last?.kind === 'turn_end' && last.text !== 'background' && last.text !== 'memory') return { text: 'Done', working: false }
  return { text: 'Working', working: true }
}

/** one piece of work that somebody was given */
export interface Job {
  key: number
  id: string
  role: string
  name: string
  task: string
  state: 'working' | 'done' | 'stopped'
  /** the last thing they did */
  doing: string
  startedAt: number
  endedAt?: number
  result?: string
  more?: string
  ended?: RunEvent['ended']
}

/** who was asked to do what, and how far it is. Read from what really happened, oldest first */
export function jobsOf(events: RunEvent[], live: boolean): Job[] {
  const names = namesOf(events)
  const briefs = new Map<string, string[]>()
  const jobs: Job[] = []
  const now = new Map<string, Job>()
  for (const e of events) {
    if (e.kind === 'tool' && !e.blocked && e.agentId === 'main' && e.to && e.body) {
      const role = e.to.replace(/-\d+$/, '')
      briefs.set(role, [...(briefs.get(role) ?? []), e.body])
    }
    if (e.agentId === 'main') continue
    if (e.kind === 'agent_start' && !now.has(e.agentId)) {
      const job: Job = { key: e.seq, id: e.agentId, role: e.agentType, name: names.get(e.agentId) ?? capital(e.agentType), task: briefs.get(e.agentType)?.shift() ?? '', state: 'working', doing: 'getting started', startedAt: e.ts }
      now.set(e.agentId, job)
      jobs.push(job)
    }
    const job = now.get(e.agentId)
    if (!job) continue
    if (e.kind === 'tool' && e.text && !e.blocked) job.doing = e.text
    if (e.kind === 'agent_stop') {
      Object.assign(job, { state: e.text === 'interrupted' ? 'stopped' : 'done', endedAt: e.ts, result: e.body, more: e.more, ended: e.ended })
      now.delete(e.agentId)
    }
  }
  if (!live) for (const job of now.values()) job.state = 'stopped'
  return jobs
}

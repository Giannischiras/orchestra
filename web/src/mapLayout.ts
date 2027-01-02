import { capital, jobsOf, statusOf, TEAM, type Job } from './team'
import type { Ask, RunEvent, RunInfo } from './types'

/** the open chat when it has not started yet */
export const NEW = 'new'

/** one person on the map, as a small terminal */
export interface Node {
  key: string
  role: string
  name: string
  /** whose terminal it opens. nobody's until they have worked in this chat */
  id?: string
  state: 'idle' | 'done' | 'working' | 'needs'
  lines: string[]
  task: string
  since?: number
  x: number
  y: number
  w: number
  h: number
}

/** the team in the order the work goes */
const GROUPS = [
  { title: 'Find out', roles: ['explorer', 'researcher', 'checker'] },
  { title: 'Design', roles: ['architect', 'designer'] },
  { title: 'Build', roles: ['coder', 'docs'] },
  { title: 'Check', roles: ['tester', 'reviewer', 'security'] },
]

/** the open project: you, the orchestrator under you, and the team in four columns */
export interface Tree {
  nodes: Node[]
  columns: { title: string; x: number; y: number }[]
  w: number
  h: number
  /** the middle, where the line from you to the orchestrator runs */
  you: { x: number; y: number }
}

const ROOT = { w: 260, h: 150, y: 96 }
const CARD = 200
/** people who do nothing yet need less room */
const HIGH = { idle: 54, done: 96, working: 122, needs: 122 }
const GAP = 22
/** between two columns. the line to everybody in a column runs down in it */
const AISLE = 64
const SPINE = 26
const BUS = ROOT.y + ROOT.h + 38
const TOP = BUS + 46

const clean = (s: string) => s.replace(/[*`#]/g, '').replace(/\s+/g, ' ').trim()

/** the last few things everybody did or said */
function linesOf(events: RunEvent[]) {
  const all = new Map<string, string[]>()
  for (const e of events) {
    const mine = ['run_start', 'message', 'prompt', 'answer'].includes(e.kind)
    if (!mine && !['tool', 'agent_stop', 'turn_end', 'question'].includes(e.kind)) continue
    const text = clean((e.kind === 'tool' ? e.text : (e.body ?? e.text)) ?? '').slice(0, 120)
    if (!text || text === 'background') continue
    const list = all.get(e.agentId) ?? []
    list.push(`${mine ? '>' : e.blocked ? '✕' : '•'} ${text}`)
    if (list.length > 6) list.shift()
    all.set(e.agentId, list)
  }
  return all
}

type Past = { jobs: Job[]; lines: Map<string, string[]> }
const past = new WeakMap<RunEvent[], Past>()
/** reading thousands of events again for every chat would be slow, and only one of them changed */
function read(events: RunEvent[]): Past {
  let p = past.get(events)
  if (!p) past.set(events, (p = { jobs: jobsOf(events, true), lines: linesOf(events) }))
  return p
}

type Plain = Omit<Node, 'x' | 'y' | 'w' | 'h'>

function teamOf(run: RunInfo | undefined, events: RunEvent[], asks: Ask[]): Plain[] {
  const { jobs, lines } = run ? read(events) : { jobs: [], lines: new Map<string, string[]>() }
  const live = run?.status === 'running'
  const latest = new Map<string, Job>()
  for (const j of jobs) latest.set(j.name, j)
  const status = run && statusOf(run, events, asks)
  const waits = (id: string) => asks.some((a) => a.agentId === id)
  const person = (j: Job): Plain => ({
    key: j.name,
    role: j.role,
    name: j.name,
    id: j.id,
    state: waits(j.id) ? 'needs' : live && j.state === 'working' ? 'working' : 'done',
    lines: lines.get(j.id) ?? [],
    task: clean(j.task),
    since: j.startedAt,
  })
  const team: Plain[] = [{
    key: 'main',
    role: 'orchestrator',
    name: 'Orchestrator',
    id: run && 'main',
    state: waits('main') || status?.needs === 'Terminal' ? 'needs' : status?.working ? 'working' : run?.prompt ? 'done' : 'idle',
    lines: lines.get('main') ?? [],
    task: run ? clean(run.prompt) : '',
  }]
  for (const { role, does } of TEAM.slice(1)) {
    const here = [...latest.values()].filter((j) => j.role === role).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    if (here.length) team.push(...here.map(person))
    else team.push({ key: role, role, name: capital(role), state: 'idle', lines: [], task: does })
  }
  // helpers that are not part of the usual team
  for (const j of latest.values()) if (!TEAM.some((t) => t.role === j.role)) team.push(person(j))
  return team
}

export function treeOf(run: RunInfo | undefined, events: RunEvent[], asks: Ask[]): Tree {
  const [root, ...others] = teamOf(run, events, asks)
  const w = SPINE + GROUPS.length * CARD + (GROUPS.length - 1) * AISLE
  const mid = w / 2
  const nodes: Node[] = [{ ...root, x: mid - ROOT.w / 2, y: ROOT.y, w: ROOT.w, h: ROOT.h }]
  const known = new Set(GROUPS.flatMap((g) => g.roles))
  let h = TOP
  const columns = GROUPS.map((g, i) => {
    const x = SPINE + i * (CARD + AISLE)
    let y = TOP
    // helpers that are not part of the usual team build too
    for (const n of g.roles.flatMap((role) => others.filter((o) => o.role === role)).concat(g.title === 'Build' ? others.filter((o) => !known.has(o.role)) : [])) {
      nodes.push({ ...n, x, y, w: CARD, h: HIGH[n.state] })
      y += HIGH[n.state] + GAP
    }
    h = Math.max(h, y - GAP)
    return { title: g.title, x, y: TOP - 26 }
  })
  return { nodes, columns, w, h, you: { x: mid, y: 28 } }
}

/** the line from the orchestrator to somebody: down, along, and down beside the column. never behind a card */
export function wayTo(t: Tree, n: Node): string {
  const from = t.nodes[0].y + t.nodes[0].h
  if (n.key === 'main') return `M${t.you.x} ${t.you.y}V${n.y}`
  const spine = n.x - SPINE
  const y = n.y + Math.min(27, n.h / 2)
  const side = Math.sign(spine - t.you.x)
  const c = 10
  return `M${t.you.x} ${from}V${BUS - c}q0 ${c} ${side * c} ${c}H${spine - side * c}q${side * c} 0 ${side * c} ${c}V${y - c}q0 ${c} ${c} ${c}H${n.x}`
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
/** how much of the window the chat and the panel cover */
export interface Insets {
  left: number
  right: number
}
export const BAR = 52
export const FOOT = 36

/** the open terminal: in the middle of what is left of the window, with the shape of its card */
export function windowFor(vw: number, vh: number, i: Insets): Rect {
  const free = vw - i.left - i.right
  const high = vh - BAR - FOOT
  const w = Math.max(300, Math.min(1180, free - 48))
  // between the bar with the project's name and the one of the team
  const h = high - 94
  return { x: i.left + (free - w) / 2, y: BAR + 56, w, h }
}

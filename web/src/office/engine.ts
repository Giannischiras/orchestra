/**
 * The office simulation: one character per agent, driven by the run's events.
 * Characters walk tile by tile (BFS paths), sit at their desk while working, and show what
 * they are doing in a speech bubble. Art: pixel-agents (MIT), see sprites.ts.
 */
import type { Ask, RunEvent } from '../types'
import { drawBubble } from './draw'
import { COLORS, COLS, DEFS, DOOR, findPath, FURNITURE, LOUNGE, ROWS, SEATS, TILE, TILES, VIEW_H, VOID, WALL, type Dir, type Spot } from './map'
import { characterSheet, floorTile, img, ready, wallPiece, type Look } from './sprites'

type Activity = 'idle' | 'reading' | 'typing' | 'terminal' | 'browsing' | 'talking' | 'blocked' | 'done' | 'waiting'

export interface Character {
  id: string
  role: string
  label: string
  look: Look
  x: number // pixels, tile centre
  y: number
  path: Spot[]
  target: Spot
  seat: Spot | null
  activity: Activity
  bubble: { text: string; kind: 'normal' | 'blocked' | 'done' | 'alert'; until: number } | null
  dir: Dir
  shakeUntil: number
  /** on the way out: there is no free place to rest */
  leaving?: boolean
  tools: number
  blocked: number
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** everyone is in the office from the start; agents take over the person with their role */
const RESIDENTS = ['explorer', 'researcher', 'checker', 'architect', 'designer', 'coder', 'tester', 'reviewer', 'security', 'docs']

const pick = <T,>(list: T[], h: number) => list[h % list.length]

const HAIR = ['short', 'spiky', 'parted', 'mop', 'bob', 'slicked_back', 'side_swept', 'long', 'high_ponytail', 'bowl_cut']
const HAIR_COLORS = ['#2b1d16', '#5a3a22', '#c99a4b', '#1c1c24', '#8a3b2a', '#d9c7a0', '#6b4a2e']
const SKINS: Look['skin'][] = ['', 'Pale', 'Tan', 'Dark', '']
const EYES = ['#3b2a20', '#6b4a2e', '#2f6fd0', '#3fa37a', '#8c8c9e']

/** each role has its own outfit; hair, skin and eyes vary per agent */
function lookFor(role: string, id: string): Look {
  const h = hash(id + role)
  const base: Look = {
    skin: pick(SKINS, h >>> 2),
    hair: pick(HAIR, h >>> 5),
    hairColor: pick(HAIR_COLORS, h >>> 9),
    eyes: pick(EYES, h >>> 13),
    pants: 'jeans',
    pantsColor: '#35406b',
    shoes: 'sneakers',
    shoesColor: '#e8e6e0',
  }
  switch (role) {
    case 'orchestrator':
      return { ...base, full: 'suit_and_tie', fullColor: '#2b2d3a', tieColor: '#e07a3f', shoes: 'boots', shoesColor: '#2a1d16' }
    case 'explorer':
      return { ...base, top: 'tshirt', topColor: '#4fb6a6', cap: '#2f8f80', pants: 'shorts', pantsColor: '#7a6a4f' }
    case 'researcher':
      return { ...base, top: 'turtleneck', topColor: pick(['#c9713f', '#b8863b', '#c25b4e'], h >>> 3), glasses: true, pantsColor: '#4a3f38' }
    case 'checker':
      return { ...base, top: 'long_sleeved_shirt', topColor: '#e8e6e0', jacket: 'vest', jacketColor: '#3f6f5a', lanyard: '#e0b13f', pantsColor: '#2f3442' }
    case 'architect':
      return { ...base, top: 'turtleneck', topColor: '#2b2b33', glasses: true, pantsColor: '#3d3a52' }
    case 'designer':
      return { ...base, top: 'tshirt', topColor: '#f0ece2', jacket: 'blazer', jacketColor: '#c2477f', pantsColor: '#2b2b33' }
    case 'coder':
      return { ...base, top: 'tshirt', topColor: pick(['#4f86d8', '#6a5acd', '#3f7cc9', '#5aa0e0'], h >>> 3), pantsColor: '#2f3442' }
    case 'tester':
      return { ...base, top: 'long_sleeved_shirt', topColor: '#d8c24f', lanyard: '#3fa37a' }
    case 'reviewer':
      return { ...base, top: 'long_sleeved_shirt', topColor: '#d86b9a', glasses: true, pantsColor: '#2f3442' }
    case 'security':
      return { ...base, top: 'long_sleeved_shirt', topColor: '#e8e6e0', jacket: 'vest', jacketColor: '#a83232', lanyard: '#d84f4f', shoes: 'boots', shoesColor: '#2a2a33' }
    case 'docs':
      return { ...base, top: 'tshirt', topColor: '#7fae5a', jacket: 'blazer', jacketColor: '#6b5a4a' }
    default:
      return { ...base, top: 'tshirt', topColor: '#9a96a8' }
  }
}

const centre = (s: Spot) => ({ x: s.x * TILE + TILE / 2, y: s.y * TILE + TILE / 2 })
const tileOf = (c: Character): Spot => ({ x: Math.floor(c.x / TILE), y: Math.floor(c.y / TILE) })
const DIR_ROW: Record<Dir, number> = { down: 0, up: 1, right: 2, left: 2 }

export class Office {
  chars = new Map<string, Character>()
  private seatsTaken = new Map<string, string>()
  private loungeTaken = new Map<string, string>()
  private looks = new Map<string, Look>()
  private floor?: HTMLCanvasElement
  private seen = new Set<string>()
  private loaded = false
  /** open questions to you, by their id: who asks and what */
  private asking = new Map<string, { who: string; text: string }>()
  /** the event being shown happened a while ago: nobody says it again or walks because of it */
  private past = false

  constructor() {
    this.spawn('resident:orchestrator', 'orchestrator')
    for (const role of RESIDENTS) this.spawn(`resident:${role}`, role, true)
    ready.then(() => {
      this.loaded = true
      this.floor = undefined
    })
  }

  private takeSeat(role: string, id: string): Spot | null {
    for (const s of SEATS[role] ?? []) {
      const k = `${s.x},${s.y}`
      if (!this.seatsTaken.has(k)) {
        this.seatsTaken.set(k, id)
        return s
      }
    }
    return null
  }

  private freeSeat(c: Character) {
    if (c.seat) this.seatsTaken.delete(`${c.seat.x},${c.seat.y}`)
    c.seat = null
  }

  private takeLounge(id: string): Spot | undefined {
    for (const s of LOUNGE) {
      const k = `${s.x},${s.y}`
      if (!this.loungeTaken.has(k)) {
        this.loungeTaken.set(k, id)
        return s
      }
    }
    return undefined
  }

  /** to a free place to rest, or home when all are taken */
  private rest(c: Character) {
    this.freeSeat(c)
    const spot = this.takeLounge(c.id)
    c.leaving = !spot
    this.walkTo(c, spot ?? DOOR)
  }

  private freeLounge(id: string) {
    for (const [k, v] of this.loungeTaken) if (v === id) this.loungeTaken.delete(k)
  }

  private spawn(id: string, role: string, resting = false): Character {
    const isBoss = role === 'orchestrator'
    const start = (resting ? this.takeLounge(id) : isBoss ? SEATS.orchestrator[0] : undefined) ?? DOOR
    const p = centre(start)
    const c: Character = {
      id,
      role,
      label: role,
      look: lookFor(role, id),
      x: p.x,
      y: p.y,
      path: [],
      target: start,
      seat: null,
      activity: 'idle',
      bubble: null,
      dir: start.dir ?? 'down',
      shakeUntil: 0,
      tools: 0,
      blocked: 0,
    }
    this.chars.set(id, c)
    this.looks.set(id, c.look)
    if (role === 'coder' || role === 'researcher') c.label = `${role} ${[...this.chars.values()].filter((o) => o.role === role).length}`
    if (resting) return c
    const seat = this.takeSeat(role, id)
    if (seat) {
      c.seat = seat
      this.walkTo(c, seat)
    } else this.walkTo(c, this.takeLounge(id) ?? LOUNGE[hash(id) % LOUNGE.length])
    return c
  }

  private walkTo(c: Character, to: Spot) {
    c.target = to
    if (this.past) Object.assign(c, centre(to), { path: [] })
    else c.path = findPath(tileOf(c), to)
  }

  private say(c: Character, text: string, kind: 'normal' | 'blocked' | 'done' | 'alert' = 'normal', ms = 5000) {
    if (this.past) return
    c.bubble = { text, kind, until: performance.now() + ms }
  }

  /** hand a resting person (or one whose job is done) over to a new agent with the same role */
  private claim(id: string, role: string): Character | undefined {
    const free = [...this.chars.values()].filter((c) => c.role === role && (c.id.startsWith('resident:') || c.activity === 'done'))
    for (const c of free.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }))) {
      for (const taken of [this.seatsTaken, this.loungeTaken]) for (const [k, v] of taken) if (v === c.id) taken.set(k, id)
      this.chars.delete(c.id)
      c.id = id
      c.activity = 'idle'
      c.leaving = false
      c.tools = 0
      c.blocked = 0
      this.chars.set(id, c)
      this.looks.set(id, c.look)
      this.sit(c)
      return c
    }
  }

  /** go (back) to a desk of your role, if one is free */
  private sit(c: Character) {
    if (c.seat) return
    const seat = this.takeSeat(c.role, c.id)
    if (!seat) return
    this.freeLounge(c.id)
    c.seat = seat
    this.walkTo(c, seat)
  }

  /** how an agent looks, also after someone else took over their desk */
  lookOf(id: string, role: string): Look | undefined {
    return this.looks.get(id) ?? [...this.chars.values()].find((c) => c.role === role)?.look
  }

  private get(e: RunEvent): Character {
    return this.chars.get(e.agentId) ?? this.claim(e.agentId, e.agentType) ?? this.spawn(e.agentId, e.agentType === 'agent' ? 'agent' : e.agentType)
  }

  /** feed one event. events are idempotent by run/seq so replays are safe */
  apply(e: RunEvent) {
    const k = `${e.runId}:${e.seq}`
    if (this.seen.has(k)) return
    this.seen.add(k)
    this.past = Date.now() - e.ts > 15_000

    switch (e.kind) {
      case 'run_start': {
        const boss = this.get({ ...e, agentId: 'main', agentType: 'orchestrator' })
        boss.activity = 'talking'
        this.say(boss, 'new task! let me plan this…', 'normal', 6000)
        break
      }
      case 'agent_start': {
        const c = this.get(e)
        c.activity = 'idle'
        this.sit(c)
        this.say(c, 'on it!', 'normal', 2500)
        break
      }
      case 'tool': {
        const c = this.get(e)
        c.tools += 1
        this.sit(c) // an agent that is asked again comes back from the sofa
        if (e.blocked) {
          c.blocked += 1
          c.activity = 'blocked'
          c.shakeUntil = performance.now() + 900
          this.say(c, `blocked: ${e.text ?? ''}`, 'blocked', 6000)
          break
        }
        const t = e.tool ?? ''
        c.activity =
          t === 'Read' || t === 'Grep' || t === 'Glob'
            ? 'reading'
            : t === 'Edit' || t === 'Write' || t === 'MultiEdit' || t === 'NotebookEdit'
              ? 'typing'
              : t === 'Bash'
                ? 'terminal'
                : t.startsWith('Web')
                  ? 'browsing'
                  : t === 'Agent' || t === 'Task'
                    ? 'talking'
                    : 'typing'
        this.say(c, e.text ?? t, 'normal', 6000)
        break
      }
      case 'agent_stop': {
        // internal helpers of Claude Code stop without ever starting; they are not team members
        const c = this.chars.get(e.agentId)
        if (!c) break
        c.activity = 'done'
        this.say(c, e.text ?? 'done', 'done', 5000)
        if (this.past) this.rest(c)
        else setTimeout(() => {
          if (c.activity !== 'done' || !c.seat) return
          this.past = false
          this.rest(c)
        }, 3500)
        break
      }
      case 'ask': {
        this.say(this.get(e), e.tool === 'AskUserQuestion' ? 'I have a question for you' : `may I? ${e.text ?? ''}`, 'alert', 15000)
        break
      }
      case 'notification': {
        const boss = this.get({ ...e, agentId: 'main', agentType: 'orchestrator' })
        this.say(boss, `${e.text ?? 'I need you'} (see terminal)`, 'alert', 10000)
        break
      }
      case 'turn_end': {
        if (e.agentId !== 'main') break
        const boss = this.get(e)
        boss.activity = 'waiting'
        this.say(boss, e.text === 'background' ? 'waiting for the others' : 'done for now, your turn', 'normal', 8000)
        break
      }
      case 'prompt': {
        const boss = this.get({ ...e, agentId: 'main', agentType: 'orchestrator' })
        boss.activity = 'talking'
        this.say(boss, 'got your message, thinking…', 'normal', 4000)
        break
      }
    }
  }

  /** somebody waits for your answer, and says so until they have it */
  ask(a: Ask) {
    this.asking.set(a.id, { who: a.agentId, text: a.tool === 'AskUserQuestion' ? 'I have a question for you' : `may I? ${a.text}` })
  }

  answered(id: string) {
    this.asking.delete(id)
  }

  /** advance movement. dt in ms */
  step(dt: number) {
    const speed = 0.05 * dt // pixels per ms
    for (const c of this.chars.values()) {
      if (!c.path.length) {
        if (c.leaving) this.chars.delete(c.id)
        if (c.target.dir) c.dir = c.target.dir
        continue
      }
      const next = centre(c.path[0])
      const dx = next.x - c.x
      const dy = next.y - c.y
      const d = Math.hypot(dx, dy)
      c.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
      if (d <= speed) {
        c.x = next.x
        c.y = next.y
        c.path.shift()
      } else {
        c.x += (dx / d) * speed
        c.y += (dy / d) * speed
      }
    }
  }

  private seated(c: Character) {
    return !c.path.length && !!c.seat && c.target === c.seat
  }

  /** which frame of the sheet: walk 0-2, type 3-4, read 5-6, seated 7 */
  private frame(c: Character, t: number): number {
    if (c.path.length) return [0, 1, 2, 1][Math.floor(t / 130) % 4]
    const atSeat = this.seated(c)
    const inLounge = !c.seat && LOUNGE.includes(c.target)
    switch (c.activity) {
      case 'typing':
      case 'terminal':
      case 'blocked':
        return atSeat ? 3 + (Math.floor(t / 160) % 2) : 1
      case 'reading':
      case 'browsing':
        return atSeat ? 5 + (Math.floor(t / 900) % 2) : 1
      default:
        return atSeat || inLounge ? 7 : 1
    }
  }

  private buildFloor(): HTMLCanvasElement {
    const c = document.createElement('canvas')
    c.width = COLS * TILE
    c.height = ROWS * TILE
    const g = c.getContext('2d')!
    for (let r = 0; r < ROWS; r++)
      for (let col = 0; col < COLS; col++) {
        const k = TILES[r][col]
        if (k === VOID || k === WALL) continue
        const tile = floorTile(k, COLORS[k] ?? COLORS[1])
        if (tile) g.drawImage(tile, col * TILE, r * TILE)
      }
    return c
  }

  /** scale: art pixel to CSS pixel. dpr: CSS pixel to screen pixel */
  render(canvas: HTMLCanvasElement, scale: number, dpr = 1) {
    const t = performance.now()
    const g = canvas.getContext('2d')!
    const W = COLS * TILE
    const cw = Math.round(W * scale * dpr)
    const ch = Math.round(VIEW_H * scale * dpr)
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw
      canvas.height = ch
    }
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, canvas.width, canvas.height)
    if (!this.loaded) return
    this.floor ??= this.buildFloor()
    g.imageSmoothingEnabled = false
    g.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0)
    g.drawImage(this.floor, 0, 0)

    // everything with height is sorted by its base so people walk behind desks and in front of chairs
    const items: { z: number; draw: () => void }[] = []
    const isWall = (x: number, y: number) => y >= 0 && x >= 0 && y < ROWS && x < COLS && TILES[y][x] === WALL

    for (let r = 0; r < ROWS; r++)
      for (let col = 0; col < COLS; col++) {
        if (TILES[r][col] !== WALL) continue
        const mask = (isWall(col, r - 1) ? 1 : 0) | (isWall(col + 1, r) ? 2 : 0) | (isWall(col, r + 1) ? 4 : 0) | (isWall(col - 1, r) ? 8 : 0)
        const piece = wallPiece(mask, COLORS[WALL])
        if (piece) items.push({ z: (r + 1) * TILE, draw: () => g.drawImage(piece, col * TILE, r * TILE + TILE - piece.height) })
      }

    // whose PC is on
    const busy = new Set<string>()
    for (const c of this.chars.values()) {
      if (this.seated(c) && ['typing', 'terminal', 'reading', 'browsing', 'blocked'].includes(c.activity)) busy.add(c.role)
    }

    for (const f of FURNITURE) {
      const d = DEFS[f.type]
      let file = d.file
      if (d.frames && f.owner && busy.has(f.owner)) file = d.frames[Math.floor(t / 200) % d.frames.length]
      const image = img(`furniture/${file}.png`)
      if (!image) continue
      const x = f.col * TILE
      const y = f.row * TILE
      let z = y + d.h
      if (d.kind === 'chair') z = (f.row + 1) * TILE
      if (d.kind === 'surface') z = y + d.h + 1
      if (d.kind === 'wall') z = (f.row + d.fh) * TILE + 0.25 // hung on the wall, so drawn just after it
      items.push({
        z,
        draw: () => {
          if (f.mirror) {
            g.save()
            g.translate(x + d.w, y)
            g.scale(-1, 1)
            g.drawImage(image, 0, 0)
            g.restore()
          } else g.drawImage(image, x, y)
        },
      })
    }

    const list = [...this.chars.values()]
    for (const c of list) {
      const sheet = characterSheet(c.look)
      if (!sheet) continue
      const frame = this.frame(c, t + (hash(c.id) % 1000))
      const sitting = frame >= 3 ? 6 : 0
      const shake = t < c.shakeUntil ? Math.round(Math.sin(t / 25) * 1.5) : 0
      const dx = Math.round(c.x - 8) + shake
      const dy = Math.round(c.y + sitting - 32 + 8)
      items.push({
        z: c.y + TILE / 2 + 0.5,
        draw: () => {
          const sx = frame * 16
          const sy = DIR_ROW[c.dir] * 32
          if (c.dir === 'left') {
            g.save()
            g.translate(dx + 16, dy)
            g.scale(-1, 1)
            g.drawImage(sheet, sx, sy, 16, 32, 0, 0, 16, 32)
            g.restore()
          } else g.drawImage(sheet, sx, sy, 16, 32, dx, dy, 16, 32)
        },
      })
    }

    items.sort((a, b) => a.z - b.z)
    for (const it of items) it.draw()

    // names and bubbles in screen pixels (crisp text)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.font = '600 10px "JetBrains Mono", ui-monospace, Menlo, monospace'
    g.textAlign = 'center'
    for (const c of list) {
      // resting people have no tag, hover shows who they are
      if (c.id.startsWith('resident:') || c.activity === 'done') continue
      const sx = c.x * scale
      // people side by side (on the sofa) get their name tags staggered
      const crowded = list.some((o) => o !== c && Math.abs(o.y - c.y) < 4 && Math.abs(o.x - c.x) < 24 && o.x < c.x)
      const sy = (c.y + 9) * scale + (crowded ? 14 : 0)
      g.fillStyle = 'rgba(0,0,0,0.6)'
      const w = g.measureText(c.label).width + 8
      g.fillRect(sx - w / 2, sy, w, 13)
      g.fillStyle = '#ecebf2'
      g.fillText(c.label, sx, sy + 10)
    }
    g.textAlign = 'left'
    const taken: { x: number; y: number; w: number; h: number }[] = []
    const asks = new Map([...this.asking.values()].map((a) => [a.who, a.text]))
    const said = list.flatMap((c) => {
      const ask = asks.get(c.id)
      const b = ask ? { text: ask, kind: 'alert' as const, until: Infinity } : c.bubble
      return b && t <= b.until ? [{ c, b }] : []
    })
    // who needs you comes first, then the newest: when there is no room left, the oldest stay silent
    said.sort((a, b) => Number(b.b.kind === 'alert') - Number(a.b.kind === 'alert') || b.b.until - a.b.until)
    // many voices: everyone keeps it short, so you still see the people
    const short = said.length > 4
    for (const { c, b } of said) {
      const small = short && b.kind !== 'alert'
      drawBubble(g, c.x * scale, (c.y - 22) * scale, b.text, b.kind, W * scale, VIEW_H * scale, small ? 130 : 200, taken, small ? 1 : 2)
    }
  }

  /** which character is under a point of the canvas (screen pixels) */
  hit(sx: number, sy: number, scale: number): Character | null {
    for (const c of this.chars.values()) {
      if (Math.abs(sx / scale - c.x) < 7 && sy / scale > c.y - 22 && sy / scale < c.y + 8) return c
    }
    return null
  }
}

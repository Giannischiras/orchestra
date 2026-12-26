/**
 * The office layout: tiles, furniture and who sits where.
 *
 * The art (floors, walls, furniture, characters) comes from the pixel-agents project by
 * Pablo De Lucca (MIT, see public/office/LICENSE-pixel-agents.txt). The layout below is our own.
 */
export const TILE = 16
export const COLS = 25
export const ROWS = 16
/** visible height in art pixels: the front wall is cut to its top edge */
export const VIEW_H = 14.5 * TILE

/** tile kinds: VOID is empty space (above the top wall), WALL, or a floor pattern 1..9 */
export const VOID = 255
export const WALL = 0

export interface Hsbc {
  h: number
  s: number
  b: number
  c: number
}

/** colours for floor patterns and walls (Photoshop style colorize of the gray art) */
export const COLORS: Record<number, Hsbc> = {
  [WALL]: { h: 214, s: 30, b: -100, c: -55 },
  1: { h: 209, s: 39, b: -25, c: -80 }, // main room
  7: { h: 25, s: 48, b: -43, c: -88 }, // boss office, wood
  9: { h: 209, s: 0, b: -16, c: -8 }, // coding room
}

function buildTiles(): number[][] {
  const t: number[][] = []
  for (let r = 0; r < ROWS; r++) {
    const row: number[] = []
    for (let c = 0; c < COLS; c++) {
      let k = 1
      if (r === 0) k = VOID
      else if (r === 1 || r === ROWS - 1 || c === 0 || c === COLS - 1) k = WALL
      else if (c === 10) k = [5, 6, 11, 12].includes(r) ? 1 : WALL // doors between the rooms
      else if (r === 7 && c < 10) k = WALL
      else if (c < 10) k = r < 7 ? 7 : 9
      row.push(k)
    }
    t.push(row)
  }
  t[11][COLS - 1] = 1 // the front door
  return t
}

export const TILES = buildTiles()

export type Kind = 'block' | 'chair' | 'surface' | 'wall'

interface Def {
  file: string
  w: number
  h: number
  fw: number
  fh: number
  bg: number // top rows of the footprint people can walk behind
  kind: Kind
  frames?: string[] // animated "on" state
}

export const DEFS: Record<string, Def> = {
  DESK: { file: 'DESK_FRONT', w: 48, h: 32, fw: 3, fh: 2, bg: 1, kind: 'block' },
  PC: { file: 'PC_FRONT_OFF', w: 16, h: 32, fw: 1, fh: 2, bg: 1, kind: 'surface', frames: ['PC_FRONT_ON_1', 'PC_FRONT_ON_2', 'PC_FRONT_ON_3'] },
  PC_SIDE: { file: 'PC_SIDE', w: 16, h: 32, fw: 1, fh: 2, bg: 1, kind: 'surface' },
  BENCH: { file: 'CUSHIONED_BENCH', w: 16, h: 16, fw: 1, fh: 1, bg: 0, kind: 'chair' },
  CHAIR_SIDE: { file: 'WOODEN_CHAIR_SIDE', w: 16, h: 32, fw: 1, fh: 2, bg: 1, kind: 'chair' },
  TABLE: { file: 'TABLE_FRONT', w: 48, h: 64, fw: 3, fh: 4, bg: 1, kind: 'block' },
  SOFA_FRONT: { file: 'SOFA_FRONT', w: 32, h: 16, fw: 2, fh: 1, bg: 0, kind: 'chair' },
  SOFA_BACK: { file: 'SOFA_BACK', w: 32, h: 16, fw: 2, fh: 1, bg: 0, kind: 'chair' },
  SOFA_SIDE: { file: 'SOFA_SIDE', w: 16, h: 32, fw: 1, fh: 2, bg: 0, kind: 'chair' },
  COFFEE_TABLE: { file: 'COFFEE_TABLE', w: 32, h: 32, fw: 2, fh: 2, bg: 0, kind: 'block' },
  SMALL_TABLE: { file: 'SMALL_TABLE_FRONT', w: 32, h: 32, fw: 2, fh: 2, bg: 1, kind: 'block' },
  COFFEE: { file: 'COFFEE', w: 16, h: 16, fw: 1, fh: 1, bg: 0, kind: 'surface' },
  BIN: { file: 'BIN', w: 16, h: 16, fw: 1, fh: 1, bg: 0, kind: 'block' },
  PLANT: { file: 'PLANT', w: 16, h: 32, fw: 1, fh: 2, bg: 1, kind: 'block' },
  PLANT_2: { file: 'PLANT_2', w: 16, h: 32, fw: 1, fh: 2, bg: 1, kind: 'block' },
  CACTUS: { file: 'CACTUS', w: 16, h: 32, fw: 1, fh: 2, bg: 1, kind: 'block' },
  LARGE_PLANT: { file: 'LARGE_PLANT', w: 32, h: 48, fw: 2, fh: 3, bg: 2, kind: 'block' },
  DOUBLE_BOOKSHELF: { file: 'DOUBLE_BOOKSHELF', w: 32, h: 32, fw: 2, fh: 2, bg: 0, kind: 'wall' },
  CLOCK: { file: 'CLOCK', w: 16, h: 32, fw: 1, fh: 2, bg: 0, kind: 'wall' },
  HANGING_PLANT: { file: 'HANGING_PLANT', w: 16, h: 32, fw: 1, fh: 2, bg: 0, kind: 'wall' },
  WHITEBOARD: { file: 'WHITEBOARD', w: 32, h: 32, fw: 2, fh: 2, bg: 0, kind: 'wall' },
  LARGE_PAINTING: { file: 'LARGE_PAINTING', w: 32, h: 32, fw: 2, fh: 2, bg: 0, kind: 'wall' },
  SMALL_PAINTING: { file: 'SMALL_PAINTING', w: 16, h: 32, fw: 1, fh: 2, bg: 0, kind: 'wall' },
  SMALL_PAINTING_2: { file: 'SMALL_PAINTING_2', w: 16, h: 32, fw: 1, fh: 2, bg: 0, kind: 'wall' },
}

export interface Placed {
  type: keyof typeof DEFS
  col: number
  row: number
  mirror?: boolean
  /** a PC belongs to the seat at this key, and lights up when its owner works */
  owner?: string
}

const desk = (col: number, row: number, seat: string): Placed[] => [
  { type: 'DESK', col, row },
  { type: 'PC', col: col + 1, row, owner: seat },
  { type: 'BENCH', col: col + 1, row: row + 2 },
]

export const FURNITURE: Placed[] = [
  // boss office
  { type: 'DOUBLE_BOOKSHELF', col: 1, row: 0 },
  { type: 'CLOCK', col: 6, row: 0 },
  { type: 'HANGING_PLANT', col: 8, row: 0 },
  ...desk(3, 2, 'orchestrator'),
  { type: 'LARGE_PLANT', col: 8, row: 2 },
  { type: 'PLANT', col: 1, row: 4 },
  // coding room: one big table, two coders on each side
  { type: 'WHITEBOARD', col: 4, row: 6 },
  { type: 'TABLE', col: 4, row: 9 },
  { type: 'CHAIR_SIDE', col: 3, row: 9 },
  { type: 'CHAIR_SIDE', col: 3, row: 11 },
  { type: 'CHAIR_SIDE', col: 7, row: 9, mirror: true },
  { type: 'CHAIR_SIDE', col: 7, row: 11, mirror: true },
  { type: 'PC_SIDE', col: 4, row: 9 },
  { type: 'PC_SIDE', col: 4, row: 11 },
  { type: 'PC_SIDE', col: 6, row: 9, mirror: true },
  { type: 'PC_SIDE', col: 6, row: 11, mirror: true },
  { type: 'PLANT_2', col: 1, row: 8 },
  { type: 'BIN', col: 1, row: 13 },
  // main room
  { type: 'WHITEBOARD', col: 13, row: 0 },
  { type: 'LARGE_PAINTING', col: 17, row: 0 },
  { type: 'SMALL_PAINTING', col: 21, row: 0 },
  { type: 'HANGING_PLANT', col: 23, row: 0 },
  ...desk(11, 2, 'explorer'),
  ...desk(15, 2, 'architect'),
  ...desk(19, 2, 'docs'),
  ...desk(11, 6, 'reviewer'),
  ...desk(15, 6, 'security'),
  ...desk(19, 6, 'tester'),
  { type: 'PLANT', col: 23, row: 2 },
  // lounge
  { type: 'SOFA_FRONT', col: 17, row: 10 },
  { type: 'SOFA_SIDE', col: 16, row: 11 },
  { type: 'SOFA_SIDE', col: 19, row: 11, mirror: true },
  { type: 'COFFEE_TABLE', col: 17, row: 11 },
  { type: 'SOFA_BACK', col: 17, row: 13 },
  { type: 'SMALL_TABLE', col: 21, row: 12 },
  { type: 'COFFEE', col: 21, row: 12 },
  { type: 'COFFEE', col: 18, row: 11 },
  { type: 'LARGE_PLANT', col: 11, row: 11 },
  { type: 'CACTUS', col: 14, row: 11 },
]

export type Dir = 'down' | 'up' | 'right' | 'left'
export interface Spot {
  x: number
  y: number
  dir?: Dir
}

/** where each role sits, and which way it faces there */
export const SEATS: Record<string, Spot[]> = {
  orchestrator: [{ x: 4, y: 4, dir: 'up' }],
  explorer: [{ x: 12, y: 4, dir: 'up' }],
  architect: [{ x: 16, y: 4, dir: 'up' }],
  docs: [{ x: 20, y: 4, dir: 'up' }],
  reviewer: [{ x: 12, y: 8, dir: 'up' }],
  security: [{ x: 16, y: 8, dir: 'up' }],
  tester: [{ x: 20, y: 8, dir: 'up' }],
  // a desk that is free: the two of them write and check at different times
  checker: [{ x: 20, y: 4, dir: 'up' }, { x: 20, y: 8, dir: 'up' }],
  researcher: [
    { x: 7, y: 12, dir: 'left' },
    { x: 3, y: 12, dir: 'right' },
    { x: 7, y: 10, dir: 'left' },
    { x: 3, y: 10, dir: 'right' },
  ],
  coder: [
    { x: 3, y: 10, dir: 'right' },
    { x: 7, y: 10, dir: 'left' },
    { x: 3, y: 12, dir: 'right' },
    { x: 7, y: 12, dir: 'left' },
  ],
}

/** seat key -> owner role for the PC glow (first seat of each role) */
export const DOOR: Spot = { x: 24, y: 11, dir: 'left' }

/** where finished agents relax */
export const LOUNGE: Spot[] = [
  { x: 17, y: 10, dir: 'down' },
  { x: 18, y: 10, dir: 'down' },
  { x: 16, y: 12, dir: 'right' },
  { x: 19, y: 12, dir: 'left' },
  { x: 17, y: 13, dir: 'up' },
  { x: 18, y: 13, dir: 'up' },
  { x: 16, y: 11, dir: 'right' },
  { x: 19, y: 11, dir: 'left' },
  { x: 22, y: 11, dir: 'down' },
  { x: 15, y: 13, dir: 'right' },
]

/** tiles people can't walk through: walls, void, and furniture footprints below their background rows */
const blocked = new Set<number>()
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (TILES[r][c] === VOID || TILES[r][c] === WALL) blocked.add(r * COLS + c)
// the last floor row is hidden behind the front wall
for (let c = 0; c < COLS; c++) blocked.add((ROWS - 2) * COLS + c)
for (const f of FURNITURE) {
  const d = DEFS[f.type]
  if (d.kind !== 'block') continue
  for (let dr = d.bg; dr < d.fh; dr++) for (let dc = 0; dc < d.fw; dc++) blocked.add((f.row + dr) * COLS + f.col + dc)
}

export function walkable(x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false
  return !blocked.has(y * COLS + x)
}

/** shortest path on the grid (BFS, 4 directions). returns tiles after the start */
export function findPath(from: Spot, to: Spot): Spot[] {
  const key = (p: Spot) => p.y * COLS + p.x
  const prev = new Map<number, number>()
  const start = key(from)
  const goal = key(to)
  const queue = [start]
  prev.set(start, -1)
  while (queue.length) {
    const cur = queue.shift()!
    if (cur === goal) break
    const cx = cur % COLS
    const cy = Math.floor(cur / COLS)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx
      const ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue
      const k = ny * COLS + nx
      if (prev.has(k)) continue
      if (!walkable(nx, ny) && k !== goal) continue
      prev.set(k, cur)
      queue.push(k)
    }
  }
  if (!prev.has(goal)) return [{ x: to.x, y: to.y }]
  const path: Spot[] = []
  for (let k = goal; k !== start && k !== -1; k = prev.get(k)!) path.push({ x: k % COLS, y: Math.floor(k / COLS) })
  return path.reverse()
}

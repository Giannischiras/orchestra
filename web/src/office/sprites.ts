/**
 * Loads the office art and builds coloured versions of it.
 * Art: pixel-agents by Pablo De Lucca (MIT). Floors, walls, hair and clothes are drawn in gray
 * and coloured here, the same way pixel-agents does it (Photoshop style "colorize").
 */
import { DEFS, type Hsbc } from './map'

const BASE = '/office/'
const images = new Map<string, HTMLImageElement>()

function load(path: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      images.set(path, img)
      resolve()
    }
    img.onerror = () => resolve() // a missing file just isn't drawn
    img.src = BASE + path
  })
}

export const CHAR_PARTS = [
  'body', 'eyes_whites', 'eyes_iris', 'pants_jeans', 'pants_shorts', 'top_tshirt', 'top_long_sleeved_shirt', 'top_turtleneck',
  'full_business_suit', 'full_suit_and_tie', 'tie_suit_and_tie', 'jacket_blazer', 'jacket_vest', 'shoes_sneakers', 'shoes_boots',
  'shades_glasses', 'hat_plain_cap', 'lanyard_lanyard', 'hair_short', 'hair_spiky', 'hair_parted', 'hair_mop', 'hair_bob',
  'hair_slicked_back', 'hair_side_swept', 'hair_long', 'hair_high_ponytail', 'hair_bowl_cut',
]

let skinSwaps: Record<string, Record<string, string>> = {}

export const ready: Promise<void> = (async () => {
  const files = new Set<string>()
  for (let i = 0; i < 9; i++) files.add(`floor_${i}.png`)
  files.add('wall_0.png')
  for (const d of Object.values(DEFS)) {
    files.add(`furniture/${d.file}.png`)
    for (const f of d.frames ?? []) files.add(`furniture/${f}.png`)
  }
  for (const p of CHAR_PARTS) files.add(`char/${p}.png`)
  await Promise.all([...files].map(load))
  try {
    skinSwaps = await (await fetch(BASE + 'char/skin.json')).json()
  } catch {
    skinSwaps = {}
  }
})()

export function img(path: string): HTMLImageElement | undefined {
  return images.get(path)
}

// ---- colour helpers -----------------------------------------------------------

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = h / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let [r, g, b] = [0, 0, 0]
  if (hp < 1) [r, g, b] = [c, x, 0]
  else if (hp < 2) [r, g, b] = [x, c, 0]
  else if (hp < 3) [r, g, b] = [0, c, x]
  else if (hp < 4) [r, g, b] = [0, x, c]
  else if (hp < 5) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const m = l - c / 2
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

function hexToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h *= 60
  return [h, s, l]
}

const lum = (r: number, g: number, b: number) => (0.299 * r + 0.587 * g + 0.114 * b) / 255

function pixels(image: HTMLImageElement): ImageData {
  const c = document.createElement('canvas')
  c.width = image.width
  c.height = image.height
  const g = c.getContext('2d')!
  g.drawImage(image, 0, 0)
  return g.getImageData(0, 0, c.width, c.height)
}

function toCanvas(data: ImageData): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = data.width
  c.height = data.height
  c.getContext('2d')!.putImageData(data, 0, 0)
  return c
}

/** colorize gray art with hue/saturation/brightness/contrast (floors and walls) */
function colorizeHsbc(data: ImageData, { h, s, b, c }: Hsbc): ImageData {
  const out = new ImageData(new Uint8ClampedArray(data.data), data.width, data.height)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue
    let l = lum(d[i], d[i + 1], d[i + 2])
    if (c) l = 0.5 + (l - 0.5) * ((100 + c) / 100)
    if (b) l += b / 200
    l = Math.max(0, Math.min(1, l))
    const [r, g, bl] = hslToRgb(h, s / 100, l)
    d[i] = r
    d[i + 1] = g
    d[i + 2] = bl
  }
  return out
}

/** colorize gray art so its middle tone lands on a target colour (hair and clothes) */
function colorizeHex(data: ImageData, hex: string): ImageData {
  const [h, s, tl] = hexToHsl(hex)
  // the mean tone of the piece, so the target colour is what you see on average
  let sum = 0
  let n = 0
  const src = data.data
  for (let i = 0; i < src.length; i += 4) {
    if (!src[i + 3]) continue
    sum += lum(src[i], src[i + 1], src[i + 2])
    n++
  }
  const mean = n ? sum / n : 0.5
  const out = new ImageData(new Uint8ClampedArray(src), data.width, data.height)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue
    const l = Math.max(0, Math.min(1, lum(d[i], d[i + 1], d[i + 2]) - mean + tl))
    const [r, g, b] = hslToRgb(h, s, l)
    d[i] = r
    d[i + 1] = g
    d[i + 2] = b
  }
  return out
}

/** swap exact colours (skin tones) */
function swapColors(data: ImageData, map: Record<string, string>): ImageData {
  const out = new ImageData(new Uint8ClampedArray(data.data), data.width, data.height)
  const d = out.data
  const m = new Map(Object.entries(map).map(([a, b]) => [a.toLowerCase(), b]))
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue
    const hex = '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')
    const to = m.get(hex)
    if (to) {
      d[i] = parseInt(to.slice(1, 3), 16)
      d[i + 1] = parseInt(to.slice(3, 5), 16)
      d[i + 2] = parseInt(to.slice(5, 7), 16)
    }
  }
  return out
}

const tileCache = new Map<string, HTMLCanvasElement>()

/** a floor pattern (1..9) coloured */
export function floorTile(pattern: number, color: Hsbc): HTMLCanvasElement | undefined {
  const key = `f${pattern}-${color.h}-${color.s}-${color.b}-${color.c}`
  let c = tileCache.get(key)
  if (!c) {
    const image = img(`floor_${pattern - 1}.png`)
    if (!image) return undefined
    c = toCanvas(colorizeHsbc(pixels(image), color))
    tileCache.set(key, c)
  }
  return c
}

/** one of the 16 wall pieces (by N=1 E=2 S=4 W=8 neighbour mask), coloured. 16x32 */
export function wallPiece(mask: number, color: Hsbc): HTMLCanvasElement | undefined {
  const key = `w${mask}-${color.h}-${color.s}-${color.b}-${color.c}`
  let c = tileCache.get(key)
  if (!c) {
    const image = img('wall_0.png')
    if (!image) return undefined
    const all = pixels(image) // 64 x 128: 4 columns x 4 rows of 16x32 pieces
    const piece = document.createElement('canvas').getContext('2d')!.createImageData(16, 32)
    const sx = (mask % 4) * 16
    const sy = Math.floor(mask / 4) * 32
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 16; x++) {
        const si = ((sy + y) * all.width + sx + x) * 4
        const di = (y * 16 + x) * 4
        for (let k = 0; k < 4; k++) piece.data[di + k] = all.data[si + k]
      }
    c = toCanvas(colorizeHsbc(piece, color))
    tileCache.set(key, c)
  }
  return c
}

// ---- characters ---------------------------------------------------------------

export interface Look {
  skin: '' | 'Pale' | 'Tan' | 'Dark'
  hair: string
  hairColor: string
  top?: string
  topColor?: string
  full?: string
  fullColor?: string
  tieColor?: string
  jacket?: string
  jacketColor?: string
  pants: string
  pantsColor: string
  shoes: string
  shoesColor: string
  glasses?: boolean
  cap?: string // cap colour
  lanyard?: string
  eyes: string
}

const sheetCache = new Map<string, HTMLCanvasElement>()

/**
 * A full character sheet: 128 x 96 = 8 frames (walk 1-3, type 1-2, read 1-2, seated) by
 * 3 directions (down, up, right), each 16 x 32. Left is right mirrored.
 */
export function characterSheet(look: Look): HTMLCanvasElement | undefined {
  const key = JSON.stringify(look)
  const hit = sheetCache.get(key)
  if (hit) return hit
  const base = img('char/body.png')
  if (!base) return undefined
  const out = document.createElement('canvas')
  out.width = base.width
  out.height = base.height
  const g = out.getContext('2d')!
  const layer = (part: string, fn?: (d: ImageData) => ImageData) => {
    const image = img(`char/${part}.png`)
    if (!image) return
    g.drawImage(fn ? toCanvas(fn(pixels(image))) : image, 0, 0)
  }
  layer('body', look.skin && skinSwaps[look.skin] ? (d) => swapColors(d, skinSwaps[look.skin]) : undefined)
  layer('eyes_whites')
  layer('eyes_iris', (d) => colorizeHex(d, look.eyes))
  layer(`pants_${look.pants}`, (d) => colorizeHex(d, look.pantsColor))
  if (look.top) layer(`top_${look.top}`, (d) => colorizeHex(d, look.topColor ?? '#ffffff'))
  if (look.full) {
    layer(`full_${look.full}`, (d) => colorizeHex(d, look.fullColor ?? '#333333'))
    if (look.tieColor) layer(`tie_${look.full}`, (d) => colorizeHex(d, look.tieColor!))
  }
  if (look.jacket) layer(`jacket_${look.jacket}`, (d) => colorizeHex(d, look.jacketColor ?? '#333333'))
  if (look.lanyard) layer('lanyard_lanyard', (d) => colorizeHex(d, look.lanyard!))
  layer(`shoes_${look.shoes}`, (d) => colorizeHex(d, look.shoesColor))
  layer(`hair_${look.hair}`, (d) => colorizeHex(d, look.hairColor))
  if (look.glasses) layer('shades_glasses', (d) => colorizeHex(d, '#2a2a33'))
  if (look.cap) layer('hat_plain_cap', (d) => colorizeHex(d, look.cap!))
  sheetCache.set(key, out)
  return out
}

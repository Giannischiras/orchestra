/** Speech bubbles above people's heads, drawn in screen pixels so the text stays crisp. */

type Ctx = CanvasRenderingContext2D

/** a speech bubble above someone's head. drawn in screen pixels, not art pixels */
export function drawBubble(
  g: Ctx,
  sx: number,
  sy: number,
  text: string,
  kind: 'normal' | 'blocked' | 'done' | 'alert',
  canvasW: number,
  canvasH: number,
  maxW = 200,
  taken: { x: number; y: number; w: number; h: number }[] = [],
  rows = 2,
) {
  g.font = '600 11px "JetBrains Mono", ui-monospace, Menlo, monospace'
  // a word longer than the bubble is cut, so it can't stick out
  const words = text.split(' ').map((w) => {
    if (g.measureText(w).width <= maxW - 16) return w
    while (w && g.measureText(w + '…').width > maxW - 16) w = w.slice(0, -1)
    return w + '…'
  })
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w
    if (g.measureText(next).width > maxW - 16 && cur) {
      lines.push(cur)
      cur = w
    } else cur = next
    if (lines.length === rows) break
  }
  if (lines.length < rows && cur) lines.push(cur)
  if (lines.length === rows && words.join(' ').length > lines.join(' ').length + 1) lines[rows - 1] = lines[rows - 1].replace(/.{0,2}$/, '…')
  if (rows === 1 && g.measureText(text).width > maxW - 16) {
    let n = text.length
    while (n && g.measureText(`${text.slice(0, n)}…`).width > maxW - 16) n--
    lines[0] = `${text.slice(0, n).trimEnd()}…`
  }
  const w = Math.min(maxW, Math.max(...lines.map((l) => g.measureText(l).width)) + 16)
  const h = lines.length * 14 + 10
  // keep the bubble inside the canvas
  const x = Math.round(Math.max(2, Math.min(canvasW - w - 4, sx - w / 2)))
  const home = Math.round(Math.max(2, sy - h - 8))
  // next to bubbles already drawn, never over them: higher up, else a little lower. No room: not now
  const hits = (yy: number) => taken.some((r) => x < r.x + r.w + 4 && x + w + 4 > r.x && yy < r.y + r.h + 4 && yy + h + 4 > r.y)
  let y = home
  while (y >= 2 && hits(y)) y -= 4
  if (y < 2) {
    y = home
    while (hits(y) && y - home < 60) y += 4
    if (hits(y) || y + h > canvasH) return
  }
  taken.push({ x, y, w, h })
  const bg = kind === 'blocked' ? '#c8372d' : kind === 'done' ? '#2f7d4f' : kind === 'alert' ? '#f2c14e' : '#ffffff'
  const fg = kind === 'normal' || kind === 'alert' ? '#171717' : '#ffffff'
  g.fillStyle = bg
  g.fillRect(x, y, w, h)
  // the tail only when it points at the head
  if (y <= home) {
    g.fillRect(Math.round(sx) - 3, y + h, 6, 3)
    g.fillRect(Math.round(sx) - 1, y + h + 3, 2, 2)
  }
  g.fillStyle = fg
  lines.forEach((l, i) => g.fillText(l, x + 8, y + 16 + i * 14))
}

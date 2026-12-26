import { useEffect, useRef, useState } from 'react'
import { COLS, TILE, VIEW_H } from './office/map'
import type { Character, Office } from './office/engine'

/** the pixel office, scaled to fit its box. hover a person to see who they are, click to tag them in the chat */
export function OfficeView({ office, onPick }: { office: Office; onPick: (role: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [scale, setScale] = useState(2)
  const [hover, setHover] = useState<{ c: Character; x: number; y: number } | null>(null)
  const dpr = window.devicePixelRatio || 1

  useEffect(() => {
    const ro = new ResizeObserver(() => {
      const b = box.current
      if (!b) return
      const s = Math.min(b.clientWidth / (COLS * TILE), b.clientHeight / VIEW_H)
      setScale(Math.max(0.5, Math.floor(s * 4) / 4)) // quarter steps keep the art sharp
    })
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const loop = (t: number) => {
      office.step(Math.min(50, t - last))
      last = t
      if (canvas.current) office.render(canvas.current, scale, dpr)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [office, scale, dpr])

  return (
    <div ref={box} className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <canvas
        ref={canvas}
        role="img"
        aria-label="The team in their office"
        className={`pixel ${hover ? 'cursor-pointer' : ''}`}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const c = office.hit(e.clientX - r.left, e.clientY - r.top, scale)
          if (c) onPick(c.role)
        }}
        style={{ width: COLS * TILE * scale, height: VIEW_H * scale }}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const c = office.hit(e.clientX - r.left, e.clientY - r.top, scale)
          const b = box.current!.getBoundingClientRect()
          setHover(c ? { c, x: e.clientX - b.left, y: e.clientY - b.top } : null)
        }}
        onMouseLeave={() => setHover(null)}
      />
      {hover && (
        <div
          className="pointer-events-none absolute z-10 rounded border border-line bg-bg px-2 py-1 text-[13px] capitalize"
          style={{ left: hover.x, top: hover.y - 12, transform: 'translate(-50%, -100%)' }}
        >
          {hover.c.label}
        </div>
      )}
    </div>
  )
}

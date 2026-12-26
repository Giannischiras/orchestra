import { useEffect, useRef, useState } from 'react'
import type { Design, DesignSet } from './types'
import { btn, btnPrimary, link } from './ui'

const SIZES = { Computer: 1280, Phone: 390 }
type Size = keyof typeof SIZES

/** a page drawn at its real width and made smaller to fit */
function Shot({ d, size }: { d: Design; size: Size }) {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setAt({ w: e.contentRect.width, h: e.contentRect.height }))
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])
  const width = size === 'Computer' ? Math.max(SIZES.Computer, at.w) : SIZES.Phone
  const scale = Math.min(1, at.w / width)
  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden border border-line bg-white">
      {at.w > 0 && (
        <iframe
          src={d.url}
          title={d.title}
          // only a drawing: it runs apart from everything and leads nowhere
          sandbox="allow-scripts"
          className="absolute top-0 origin-top-left"
          style={{ width, height: at.h / scale, transform: `scale(${scale})`, left: Math.max(0, (at.w - width * scale) / 2) }}
        />
      )}
    </div>
  )
}

/** designs next to each other, to choose one */
export function DesignsView({ set, onClose, onPick }: { set: DesignSet; onClose: () => void; onPick: (d: Design) => void }) {
  const [size, setSize] = useState<Size>('Computer')
  const [one, setOne] = useState<string>()
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && (one ? setOne(undefined) : onClose())
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [one, onClose])
  const shown = one ? set.designs.filter((d) => d.id === one) : set.designs
  return (
    <div role="dialog" aria-modal="true" aria-label="Designs to choose from" className="fixed inset-0 z-50 flex flex-col bg-bg">
      <div className="flex h-14 shrink-0 items-center gap-5 border-b border-line px-5">
        <h2 className="min-w-0 flex-1 truncate font-semibold first-letter:uppercase">{set.topic.replace(/[-_]/g, ' ')}</h2>
        {one && <button className={link} onClick={() => setOne(undefined)}>All designs</button>}
        <div className="flex gap-1" role="group" aria-label="Screen">
          {(Object.keys(SIZES) as Size[]).map((s) => (
            <button key={s} aria-pressed={size === s} onClick={() => setSize(s)} className={`rounded-full px-3 py-1 text-[13px] ${size === s ? 'bg-panel2' : 'text-muted hover:text-ink'}`}>{s}</button>
          ))}
        </div>
        <button autoFocus className={link} onClick={onClose}>Close</button>
      </div>
      <div className="flex min-h-0 flex-1 gap-5 overflow-auto p-5 max-md:flex-col">
        {shown.map((d) => (
          <section key={d.id} aria-label={d.title} className="flex min-w-0 flex-1 flex-col max-md:min-h-[70vh] max-md:flex-none">
            <Shot d={d} size={size} />
            <div className="flex items-start gap-3 pt-3">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">{d.title}</h3>
                {d.about && <p className="text-[13px] text-muted">{d.about}</p>}
              </div>
              {!one && <button className={btn} onClick={() => setOne(d.id)}>Larger</button>}
              <button className={btnPrimary} onClick={() => onPick(d)}>Choose</button>
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

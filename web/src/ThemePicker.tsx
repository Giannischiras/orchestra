import { useEffect, useState } from 'react'
import { setTheme, THEMES, useTheme } from './theme'

/** a small picture of a palette: its map, two people, and the line between them */
const Swatch = ({ id }: { id: string }) => (
  <span data-theme={id} aria-hidden className="swatch"><i /><b /><i /></span>
)

export function ThemePicker({ className }: { className: string }) {
  const [open, setOpen] = useState(false)
  const now = useTheme()
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  return (
    <div className="relative shrink-0">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className={className}>Theme</button>
      {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />}
      {open && (
        <div data-menu role="radiogroup" aria-label="Theme" className="absolute top-full right-0 z-20 mt-2 w-60 rounded-xl border border-line bg-bg p-1.5 shadow-(--shade)">
          {THEMES.map((t) => (
            <button key={t.id} role="radio" aria-checked={t.id === now} onClick={() => setTheme(t.id)} className={`flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-panel2 ${t.id === now ? 'bg-panel2' : ''}`}>
              <Swatch id={t.id} />
              <span className="flex-1">
                <span className="block leading-tight font-medium">{t.name}</span>
                <span className="block text-[12px] text-muted">{t.about}</span>
              </span>
              {t.id === now && <span className="pr-1 text-[12px] text-link">On</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Avatar } from './Avatar'
import { Answer } from './Chat'
import type { Office } from './office/engine'
import { capital } from './team'
import type { Presentation, Report } from './types'
import { btn, link } from './ui'

/** everything that was found for one question */
export interface Findings {
  key: string
  title: string
  ts: number
  /** in the order they were written */
  reports: Report[]
  show?: Presentation
}

/** reports and presentations of a project, together per chat, newest first */
export function findingsOf(reports: Report[], shows: Presentation[], titleOf: (runId: string) => string | undefined): Findings[] {
  const all = new Map<string, Findings>()
  const at = (id: string): Findings => {
    const f = all.get(id) ?? { key: id, title: titleOf(id) ?? 'Research', ts: 0, reports: [] }
    all.set(id, f)
    return f
  }
  for (const r of reports) {
    const f = at(r.id.split('/')[0].slice('2026-01-01-'.length))
    f.reports.push(r)
    f.ts = Math.max(f.ts, r.ts)
  }
  for (const p of shows) {
    const f = at(p.id.split('-').at(-1)!)
    if (!f.show || f.show.endedAt < p.endedAt) f.show = p
    f.title = f.show.title
    f.ts = Math.max(f.ts, p.endedAt)
  }
  for (const f of all.values()) f.reports.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
  return [...all.values()].sort((a, b) => b.ts - a.ts)
}

/** the first paragraph says what was found, the rest is how they know */
const parts = (text: string) => {
  const cut = text.search(/\n\s*\n/)
  return cut < 0 ? [text, ''] : [text.slice(0, cut), text.slice(cut).trim()]
}

/** reports in full width, one beside the list of the others */
export function ReportView({ findings: f, start, office, onClose, onPresent, onAsk }: {
  findings: Findings
  /** the report to begin with */
  start?: string
  office: Office
  onClose: () => void
  onPresent?: (p: Presentation) => void
  onAsk?: (r: Report) => void
}) {
  const [at, setAt] = useState(() => Math.max(0, f.reports.findIndex((r) => r.id === start)))
  const [copied, setCopied] = useState(false)
  const page = useRef<HTMLElement>(null)
  const r = f.reports[at]
  const last = f.reports.length - 1
  useEffect(() => {
    setCopied(false)
    page.current?.scrollTo(0, 0)
    page.current?.focus()
  }, [at])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') setAt((n) => Math.min(last, n + 1))
      if (e.key === 'ArrowLeft') setAt((n) => Math.max(0, n - 1))
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [last, onClose])
  const [lead, rest] = parts(r.text)
  return (
    <div role="dialog" aria-modal="true" aria-label={f.title} className="fixed inset-0 z-50 flex flex-col bg-bg">
      <div className="flex h-14 shrink-0 items-center gap-5 border-b border-line px-5">
        <h2 className="min-w-0 flex-1 truncate font-semibold" title={f.title}>{f.title}</h2>
        {f.show && onPresent && <button className={btn} onClick={() => onPresent(f.show!)}>Presentation</button>}
        <button className={link} onClick={onClose}>Close</button>
      </div>
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <nav aria-label="Reports" className="shrink-0 overflow-auto border-line bg-side p-2 max-md:max-h-44 max-md:border-b md:w-80 md:border-r">
          <ol>
            {f.reports.map((x, i) => (
              <li key={x.id}>
                <button onClick={() => setAt(i)} aria-current={i === at ? 'page' : undefined} className={`flex w-full gap-3 rounded-lg px-3 py-2 text-left hover:bg-panel2 ${i === at ? 'bg-panel2' : ''}`}>
                  <Avatar office={office} role={x.role} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] text-muted">{capital(x.role)}</span>
                    <span className="line-clamp-2 text-[13px] leading-snug">{parts(x.text)[0].replace(/[*`#]/g, '')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <article ref={page} tabIndex={-1} className="min-w-0 flex-1 overflow-auto px-6 py-10 outline-none">
          <div className="mx-auto max-w-[70ch]">
            <div className="flex items-center gap-3 text-[13px] text-muted">
              <span>{capital(r.role)}, {new Date(r.ts).toLocaleString([], { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</span>
              <button className={`ml-auto ${link}`} onClick={() => navigator.clipboard.writeText(r.text).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy'}</button>
              {onAsk && <button className={link} onClick={() => onAsk(r)}>Ask about this</button>}
            </div>
            <div className="mt-5 text-[19px] leading-relaxed"><Answer text={lead} /></div>
            {rest && <div className="mt-8 border-t border-line pt-8 text-[15px] leading-relaxed"><Answer text={rest} /></div>}
          </div>
        </article>
      </div>
    </div>
  )
}

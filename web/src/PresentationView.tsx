import { useEffect, useRef, useState } from 'react'
import { Avatar } from './Avatar'
import type { Office } from './office/engine'
import { capital, TEAM } from './team'
import type { Presentation, PresentationItem } from './types'

interface Slide {
  title: string
  who: string
  body: React.ReactNode
}

const role = (by: string | undefined, fallback: string) => TEAM.find((t) => by?.startsWith(t.role))?.role ?? fallback
const PER_SLIDE = 3

const EN = { built: 'What we made', discoveries: 'What we discovered', decisions: 'What we decided', tryIt: 'Try it', open: 'Still open', ideas: 'How to make it better', ways: 'Ways to do it', advice: 'What we recommend', steps: 'How to do it', doIt: "Let's do this", later: 'Save for later', saved: 'On the to-do list', likely: 'Likely, not certain', unsure: 'Not certain' }
const EL: typeof EN = { built: 'Τι φτιάξαμε', discoveries: 'Τι ανακαλύψαμε', decisions: 'Τι αποφασίσαμε', tryIt: 'Δοκίμασέ το', open: 'Τι έμεινε ανοιχτό', ideas: 'Πώς γίνεται καλύτερο', ways: 'Τρόποι να γίνει', advice: 'Τι προτείνουμε', steps: 'Πώς το κάνουμε', doIt: 'Πάμε να το κάνουμε', later: 'Κράτα το για μετά', saved: 'Μπήκε στη λίστα', likely: 'Πιθανό, όχι σίγουρο', unsure: 'Δεν είναι σίγουρο' }

function Later({ onSave, label, saved }: { onSave: () => Promise<unknown>; label: string; saved: string }) {
  const [is, setIs] = useState(false)
  return <button disabled={is} onClick={() => void onSave().then(() => setIs(true), () => {})} className="mt-2 ml-2 rounded-full border border-line px-3 py-1 text-[13px] enabled:hover:border-ink disabled:text-muted">{is ? saved : label}</button>
}

function slidesOf(p: Presentation, office: Office, onIdea?: (text: string) => void, onLater?: (text: string) => Promise<unknown>): Slide[] {
  const out: Slide[] = []
  const t = /[α-ω]/i.test(p.title + p.summary) ? EL : EN
  const minutes = Math.max(1, Math.round((p.endedAt - p.startedAt) / 60_000))
  const time = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`
  out.push({
    title: p.title,
    who: 'orchestrator',
    body: (
      <>
        {p.summary && <p className="max-w-[60ch] text-[20px] leading-relaxed">{p.summary}</p>}
        <p className="mt-8 text-muted">
          {time} of work, {p.steps} {p.steps === 1 ? 'step' : 'steps'}, {new Date(p.endedAt).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        {p.notes !== undefined && (
          <>
            <p className="mt-8">The team ran out of time or usage before it could make the slides. These are its notes:</p>
            <pre className="mt-3 max-h-[40vh] overflow-auto rounded-xl bg-panel2 p-4 text-[13px] whitespace-pre-wrap">{p.notes || 'No notes.'}</pre>
          </>
        )}
      </>
    ),
  })
  const items = (title: string, list: PresentationItem[], who: string, ideas = false) => {
    // 4 items are 2 + 2, not 3 + 1
    const size = Math.ceil(list.length / Math.ceil(list.length / PER_SLIDE))
    for (let i = 0; i < list.length; i += size)
      out.push({
        title,
        who: role(list[i].by, who),
        body: (
          <ul className="space-y-8">
            {list.slice(i, i + size).map((x, n) => (
              <li key={n} className="flex gap-4">
                <Avatar office={office} role={role(x.by, who)} size={40} />
                <div className="min-w-0 max-w-[62ch]">
                  <h3 className="text-[19px] leading-snug font-semibold">{x.title}</h3>
                  <p className="mt-1 text-[16px] leading-relaxed">{x.text}</p>
                  {x.link && <a href={x.link} target="_blank" rel="noreferrer" className="text-[13px] text-muted underline underline-offset-4 hover:text-ink">{new URL(x.link).hostname}</a>}
                  {x.sure && x.sure !== 'sure' && <span className="ml-3 text-[13px] text-muted">{t[x.sure]}</span>}
                  {ideas && onIdea && <button onClick={() => onIdea(`${x.title}. ${x.text}`)} className="mt-2 rounded-full border border-line px-3 py-1 text-[13px] hover:border-ink">{t.doIt}</button>}
                  {ideas && onLater && <Later onSave={() => onLater(`${x.title}. ${x.text}`)} label={t.later} saved={t.saved} />}
                </div>
              </li>
            ))}
          </ul>
        ),
      })
  }
  const lines = (title: string, list: string[], who: string, numbered = false) => {
    if (!list.length) return
    out.push({
      title,
      who,
      body: (
        <ol className="max-w-[64ch] space-y-4 text-[17px] leading-relaxed">
          {list.map((x, n) => (
            <li key={n} className="flex gap-4">
              {numbered && <span className="w-5 shrink-0 text-muted tabular-nums">{n + 1}</span>}
              <span className="min-w-0 break-words">{x}</span>
            </li>
          ))}
        </ol>
      ),
    })
  }
  if (p.mode === 'research') {
    items(t.discoveries, p.discoveries, 'explorer')
    items(t.ways, p.ideas, 'architect', true)
    items(t.advice, p.decisions, 'orchestrator', true)
    lines(t.steps, p.tryIt, 'architect', true)
    lines(t.open, p.open, 'reviewer')
    return out
  }
  items(t.built, p.built, 'coder')
  items(t.discoveries, p.discoveries, 'explorer')
  items(t.decisions, p.decisions, 'orchestrator')
  lines(t.tryIt, p.tryIt, 'tester', true)
  lines(t.open, p.open, 'reviewer')
  items(t.ideas, p.ideas, 'architect', true)
  return out
}

/** the team shows what it did, one slide at a time */
export function PresentationView({ presentation, office, onClose, onIdea, onLater }: { presentation: Presentation; office: Office; onClose: () => void; onIdea?: (text: string) => void; onLater?: (text: string) => Promise<unknown> }) {
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const slides = slidesOf(presentation, office, onIdea, onLater)
  const go = (n: number) => setAt((i) => Math.max(0, Math.min(slides.length - 1, i + n)))
  useEffect(() => {
    box.current?.focus()
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [slides.length])
  const s = slides[at]
  const round = 'grid h-10 w-10 place-items-center rounded-full border border-line hover:border-ink disabled:opacity-30 disabled:hover:border-line'
  return (
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={presentation.title} className="fixed inset-0 z-50 flex flex-col bg-bg outline-none">
      <div className="flex shrink-0 gap-1 px-6 pt-4" aria-hidden>
        {slides.map((_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i <= at ? 'bg-mine' : 'bg-line'}`} />)}
      </div>
      <div className="flex min-h-0 flex-1 overflow-auto px-6">
        <section key={at} className="m-auto flex w-full max-w-5xl flex-col gap-8 py-8 md:flex-row md:gap-14" aria-live="polite">
          <div className="shrink-0 md:w-40">
            <Avatar office={office} role={s.who} size={132} />
            <p className="mt-2 text-muted md:w-[132px] md:text-center">{capital(s.who)}</p>
          </div>
          <div className="min-w-0 flex-1">
            <h2 className={`mb-8 leading-tight font-semibold text-balance ${at === 0 ? 'text-[40px]' : 'text-[30px]'}`}>{s.title}</h2>
            {s.body}
          </div>
        </section>
      </div>
      <div className="flex shrink-0 items-center gap-3 px-6 pb-5">
        <button onClick={onClose} className="text-muted hover:text-ink">Close</button>
        <span className="ml-auto text-[13px] text-muted tabular-nums">{at + 1} / {slides.length}</span>
        <button aria-label="Back" disabled={at === 0} onClick={() => go(-1)} className={round}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10 3 5 8l5 5" /></svg>
        </button>
        <button aria-label="Next" disabled={at === slides.length - 1} onClick={() => go(1)} className={round}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 3 5 5-5 5" /></svg>
        </button>
      </div>
    </div>
  )
}

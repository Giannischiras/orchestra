import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { api } from './api'
import type { Block, FlowNode, Presentation } from './types'
import { errorText } from './ui'

const EN = { research: 'Research', build: 'What we made', page: 'Contents', save: 'Save as PDF', ok: 'OK', gone: 'It disappears when you press OK. Save it if you want to keep it.', close: 'Close', notes: 'The team could not finish the presentation. These are its notes:', none: 'No notes.', picture: 'This picture is not there any more.', figure: 'Figure' }
const EL: typeof EN = { research: 'Έρευνα', build: 'Τι φτιάξαμε', page: 'Περιεχόμενα', save: 'Αποθήκευση σε PDF', ok: 'OK', gone: 'Φεύγει μόλις πατήσεις OK. Αποθήκευσέ το αν θέλεις να το κρατήσεις.', close: 'Κλείσιμο', notes: 'Η ομάδα δεν πρόλαβε να τελειώσει την παρουσίαση. Αυτές είναι οι σημειώσεις της:', none: 'Δεν υπάρχουν σημειώσεις.', picture: 'Αυτή η εικόνα δεν υπάρχει πια.', figure: 'Εικόνα' }
type Words = typeof EN

/** text with **bold** and links */
function Rich({ children, inline }: { children: string; inline?: boolean }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      allowedElements={inline ? ['strong', 'em', 'a', 'code', 'del'] : ['p', 'strong', 'em', 'a', 'code', 'del', 'ul', 'ol', 'li', 'br']}
      unwrapDisallowed
      components={{ a: ({ href, children: c }) => <a href={href} target="_blank" rel="noreferrer">{c}</a> }}
    >
      {children}
    </Markdown>
  )
}

function Bars({ b }: { b: Extract<Block, { type: 'bars' }> }) {
  const top = Math.max(...b.items.map((x) => x.value), 1)
  return (
    <figure className="doc-bars">
      {b.title && <h3>{b.title}</h3>}
      <ul>
        {b.items.map((x, i) => (
          <li key={i}>
            <span className="doc-bar-label">{x.label}</span>
            <span className="doc-bar-track"><i style={{ width: `${(x.value / top) * 100}%` }} /></span>
            <b>{x.value.toLocaleString()}{b.unit && (/^[%°]/.test(b.unit) ? b.unit : ` ${b.unit}`)}</b>
          </li>
        ))}
      </ul>
    </figure>
  )
}

const TURN = ['blue', 'green', 'orange', 'purple'] as const

function Flow({ columns }: { columns: FlowNode[][] }) {
  return (
    <div className="doc-flow">
      {columns.map((nodes, i) => (
        <div key={i} className="doc-flow-step">
          {i > 0 && <svg className="doc-arrow" width="26" height="10" viewBox="0 0 26 10" aria-hidden><path d="M0 5h18" stroke="currentColor" strokeWidth="1.5" /><path d="M17 .8 25 5l-8 4.2z" fill="currentColor" /></svg>}
          <div className="doc-nodes">
            {nodes.map((n, k) => (
              <div key={k} className={`doc-node c-${n.color ?? TURN[i % TURN.length]}`}>
                <b>{n.title}</b>
                {n.text && <span>{n.text}</span>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function Picture({ path, file, alt, t }: { path: string; file: string; alt: string; t: Words }) {
  const [src, setSrc] = useState('')
  const [bad, setBad] = useState(false)
  useEffect(() => {
    let stop = false
    api.picture(path, file).then((f) => !stop && setSrc(`data:${f.type};base64,${f.data}`), () => !stop && setBad(true))
    return () => {
      stop = true
    }
  }, [path, file])
  if (bad) return <p className="doc-small">{t.picture}</p>
  return src ? <img src={src} alt={alt} /> : null
}

function Show({ b, path, figure, t }: { b: Block; path: string; figure: number; t: Words }): ReactNode {
  const caption = (text: string | undefined) => <figcaption>{t.figure} {figure}{text && `: ${text}`}</figcaption>
  switch (b.type) {
    case 'text':
      return <div className="doc-text"><Rich>{b.text}</Rich></div>
    case 'list': {
      const items = b.items.map((x, i) => <li key={i}><Rich inline>{x}</Rich></li>)
      return b.numbered ? <ol className="doc-list">{items}</ol> : <ul className="doc-list">{items}</ul>
    }
    case 'stats':
      return <dl className="doc-stats">{b.items.map((x, i) => <div key={i}><dt>{x.value}</dt><dd>{x.label}</dd></div>)}</dl>
    case 'table':
      return (
        <div className="doc-table">
          <table>
            <thead><tr>{b.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}><Rich inline>{c}</Rich></td>)}</tr>)}</tbody>
          </table>
        </div>
      )
    case 'bars':
      return <Bars b={b} />
    case 'flow':
      return <figure><Flow columns={b.columns} />{caption(b.caption)}</figure>
    case 'image':
      return <figure><Picture path={path} file={b.file} alt={b.caption ?? ''} t={t} />{caption(b.caption)}</figure>
    case 'note':
      return <aside className={`doc-note t-${b.tone}`}>{b.title && <h3>{b.title}</h3>}<Rich>{b.text}</Rich></aside>
  }
}

/** short notes that follow each other stand side by side, like in a printed guide */
function pairs(blocks: Block[]): Block[][] {
  const out: Block[][] = []
  const small = (b: Block) => b.type === 'note' && b.text.length < 320
  for (const b of blocks) {
    const last = out.at(-1)
    if (small(b) && last?.length === 1 && small(last[0])) last.push(b)
    else out.push([b])
  }
  return out
}

/** what the team did or found, as an illustrated document. `onOk` makes it go away for good */
export function PresentationView({ presentation: p, path, onClose, onOk }: { presentation: Presentation; path: string; onClose: () => void; onOk?: () => Promise<unknown> }) {
  const box = useRef<HTMLDivElement>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const greek = /[α-ω]/i.test(p.title + p.summary)
  const t = greek ? EL : EN
  useEffect(() => {
    box.current?.focus()
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  // the title of the page is the name the browser gives the PDF
  const save = () => {
    const was = document.title
    document.title = p.title.replace(/[/\\:]+/g, ' ')
    window.print()
    document.title = was
  }
  const ok = () => {
    if (!onOk) return onClose()
    setBusy(true)
    onOk().then(onClose, (e) => {
      setErr(errorText(e))
      setBusy(false)
    })
  }
  const day = new Date(p.endedAt).toLocaleDateString(greek ? 'el' : 'en', { day: 'numeric', month: 'long', year: 'numeric' })
  let figure = 0
  const colors = ['green', 'orange', 'teal', 'blue', 'purple', 'red']
  // beside the app, so that printing can leave the app out
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={p.title} className="doc-screen fixed inset-0 z-50 flex flex-col">
      <div ref={box} tabIndex={-1} className="doc-scroll min-h-0 flex-1 overflow-auto outline-none">
        <article className="doc" lang={greek ? 'el' : 'en'}>
          <header className="doc-cover">
            <p className="doc-kind">{p.mode === 'research' ? t.research : t.build}</p>
            <h1>{p.title}</h1>
            <p className="doc-summary">{p.summary}</p>
            {p.tags.length > 0 && <ul className="doc-tags">{p.tags.map((x, i) => <li key={i} className={`k-${colors[i % colors.length]}`}>{x}</li>)}</ul>}
            <p className="doc-date">{day}</p>
          </header>
          {p.sections.length > 3 && (
            <nav className="doc-page doc-contents">
              <h2>{t.page}</h2>
              <ol>{p.sections.map((s, i) => <li key={i}><a href={`#part-${i + 1}`} onClick={(e) => {
                e.preventDefault()
                document.getElementById(`part-${i + 1}`)?.scrollIntoView()
              }}>{s.title}</a></li>)}</ol>
            </nav>
          )}
          {p.sections.map((s, i) => (
            <section key={i} id={`part-${i + 1}`} className="doc-page">
              <h2><span>{i + 1}</span>{s.title}</h2>
              {pairs(s.blocks).map((row, k) => (
                <div key={k} className={row.length > 1 ? 'doc-two' : 'doc-one'}>
                  {row.map((b, n) => {
                    if (b.type === 'flow' || b.type === 'image') figure++
                    return <Show key={n} b={b} path={path} figure={figure} t={t} />
                  })}
                </div>
              ))}
            </section>
          ))}
          {p.notes !== undefined && (
            <section className="doc-page">
              <p>{t.notes}</p>
              <pre>{p.notes || t.none}</pre>
            </section>
          )}
        </article>
      </div>
      <div className="doc-bar flex shrink-0 flex-wrap items-center gap-3 border-t border-line bg-bg px-5 py-3">
        <p className="min-w-0 flex-1 basis-60 text-[13px] text-muted">{err ? <span className="text-bad">{err}</span> : onOk && t.gone}</p>
        <button onClick={save} className="rounded-full border border-line px-4 py-2 hover:border-ink">{t.save}</button>
        <button onClick={ok} disabled={busy} className="min-w-24 rounded-full bg-mine px-5 py-2 font-medium text-white">{onOk ? t.ok : t.close}</button>
      </div>
    </div>,
    document.body,
  )
}

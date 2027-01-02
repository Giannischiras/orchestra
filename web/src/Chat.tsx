import { useCallback, useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { api } from './api'
import { Attachment, splitFiles } from './Attachment'
import { Avatar } from './Avatar'
import type { Office } from './office/engine'
import { capital, namesOf, TAG, typingNow } from './team'
import type { Ask, RunEvent } from './types'
import { btn, btnPrimary, errorText, field } from './ui'
import { Undo } from './Undo'

/** tags in bold, but not inside code */
const boldTags = (text: string) =>
  text.replace(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)|([^`]+)/g, (_, code?: string, plain?: string) => code ?? plain!.replace(TAG, (_m, before: string, role: string) => `${before}**@${capital(role)}**`))

/** Claude's text as formatted text. Raw HTML in it is never rendered. */
export function Answer({ text }: { text: string }) {
  return (
    <div className="answer">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
          table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
        }}
      >
        {boldTags(text)}
      </Markdown>
    </div>
  )
}

const OTHER = '\u0000other'

function Questions({ ask, busy, onAnswer }: { ask: Ask; busy: boolean; onAnswer: (answers: Record<string, string>) => void }) {
  const questions = ask.input.questions ?? []
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, string>>({})
  const value = (q: string) => (picked[q] ?? []).map((l) => (l === OTHER ? (other[q] ?? '').trim() : l)).filter(Boolean).join(', ')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onAnswer(Object.fromEntries(questions.map((q) => [q.question, value(q.question)])))
      }}
    >
      {questions.map((q) => {
        const mine = picked[q.question] ?? []
        const toggle = (l: string) =>
          setPicked({ ...picked, [q.question]: q.multiSelect ? (mine.includes(l) ? mine.filter((x) => x !== l) : [...mine, l]) : [l] })
        return (
          <fieldset key={q.question} className="mb-4">
            <legend className="font-medium">{q.question}</legend>
            {[...(q.options ?? []), { label: OTHER, description: '' }].map((o) => (
              <label key={o.label} className="mt-2 flex cursor-pointer items-baseline gap-2">
                <input type={q.multiSelect ? 'checkbox' : 'radio'} name={ask.id + q.question} checked={mine.includes(o.label)} onChange={() => toggle(o.label)} className="accent-ink" />
                {o.label === OTHER ? (
                  <span className="flex-1">
                    Something else
                    {mine.includes(OTHER) && (
                      <input autoFocus aria-label="Your answer" value={other[q.question] ?? ''} onChange={(e) => setOther({ ...other, [q.question]: e.target.value })} className={`mt-1 ${field}`} />
                    )}
                  </span>
                ) : (
                  <span>
                    {o.label}
                    {o.description && <span className="block text-[13px] text-muted">{o.description}</span>}
                  </span>
                )}
              </label>
            ))}
          </fieldset>
        )
      })}
      <button type="submit" className={btnPrimary} disabled={busy || questions.some((q) => !value(q.question))}>Answer</button>
    </form>
  )
}

const ruleText = (r: Ask['rules'][number]) => r.ruleContent ?? `every ${r.toolName}`

function AskCard({ ask }: { ask: Ask }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const answer = async (a: { allow: boolean; always?: boolean; answers?: Record<string, string> }) => {
    setBusy(true)
    setErr('')
    try {
      await api.answer(ask.runId, { id: ask.id, ...a })
    } catch (e) {
      setErr(errorText(e))
      setBusy(false)
    }
  }
  const { command, description, plan, path } = ask.input as { command?: string; description?: string; plan?: string; path?: string }
  if (ask.tool === 'TrustProject')
    return (
      <div className="rounded-[18px] border border-line bg-bg p-4">
        <p>First time in this project. Do you trust its files? They can run code on your Mac. I'll only ask once.</p>
        <p className="mt-1 text-[13px] break-all text-muted">{path}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className={btnPrimary} disabled={busy} onClick={() => answer({ allow: true })}>Yes, I trust it</button>
          <button className={btn} disabled={busy} onClick={() => answer({ allow: false })}>No, stop</button>
        </div>
        {err && <p className="mt-2 text-[13px] text-bad">{err}</p>}
      </div>
    )
  const plainRules = ask.rules.every((r) => r.ruleContent && command?.includes(r.ruleContent))
  return (
    <div className="rounded-[18px] border border-line bg-bg p-4">
      {ask.tool === 'AskUserQuestion' ? (
        <Questions ask={ask} busy={busy} onAnswer={(answers) => answer({ allow: true, answers })} />
      ) : (
        <>
          <p>
            {plan ? 'Do you approve this plan?' : command ? (description ?? 'May I run this?') : 'May I do this?'}
          </p>
          {plan ? <div className="mt-2"><Answer text={plan} /></div> : <pre className="mt-2 overflow-auto rounded bg-panel2 px-3 py-2 font-mono text-[12.5px] break-all whitespace-pre-wrap">{command ?? ask.text}</pre>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btnPrimary} disabled={busy} onClick={() => answer({ allow: true })}>Allow</button>
            <button className={btn} disabled={busy} onClick={() => answer({ allow: false })}>Deny</button>
          </div>
          {ask.rules.length > 0 && (
            <button className="mt-3 text-left text-[13px] text-muted underline underline-offset-4 hover:text-ink" disabled={busy} onClick={() => answer({ allow: true, always: true })}>
              Allow, and don't ask again in this task{plainRules ? '' : <> for: <span className="font-mono break-all">{ask.rules.map(ruleText).join(', ')}</span></>}
            </button>
          )}
        </>
      )}
      {err && <p className="mt-2 text-[13px] text-bad">{err}</p>}
    </div>
  )
}

/** long reports start folded, so the conversation stays readable */
function Folded({ children, shown }: { children: React.ReactNode; shown: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(shown)
  useEffect(() => {
    if (box.current) setLong(box.current.scrollHeight > 300)
  }, [])
  return (
    <>
      <div ref={box} className={long && !open ? 'max-h-52 overflow-hidden [mask-image:linear-gradient(#000_70%,transparent)]' : ''}>{children}</div>
      {long && <button onClick={() => setOpen(!open)} className="mt-2 text-[13px] underline underline-offset-4">{open ? 'Show less' : 'Show all'}</button>}
    </>
  )
}

/** the full report, for when the chat message is not enough */
function Details({ text, shown }: { text: string; shown: boolean }) {
  const [open, setOpen] = useState(shown)
  return (
    <>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-1 text-[13px] text-muted underline underline-offset-4 hover:text-ink">{open ? 'Hide details' : 'Details'}</button>
      {open && <div className="mt-2 border-t border-line pt-2"><Answer text={text} /></div>}
    </>
  )
}

const GREETING = "Hi! What are we working on?\n\nWe work directly in your project folder, like Claude Code."

interface Msg {
  key: string | number
  ts?: number
  /** a grey line in the middle instead of a message */
  line?: boolean
  mine?: boolean
  bad?: boolean
  fold?: boolean
  more?: string
  /** how many permissions in a row this line stands for */
  allowed?: number
  /** the event that knows how the files were before this */
  back?: number
  /** the presentation this message opens */
  show?: string
  id: string
  role: string
  name: string
  body: string
}

/** the presentation that waits in this chat, until you press OK */
export const NOW = 'now'

/** the run's events as a conversation */
function conversation(events: RunEvent[]): Msg[] {
  const names = namesOf(events)
  const out: Msg[] = [{ key: 'hi', id: 'main', role: 'orchestrator', name: 'Orchestrator', body: GREETING, ts: events[0]?.ts }]
  for (const e of events) {
    const name = e.agentId === 'main' ? 'Orchestrator' : (names.get(e.agentId) ?? capital(e.agentType))
    const base = { key: e.seq, ts: e.ts, id: e.agentId, role: e.agentType, name }
    const line = (body: string, bad = false) => out.push({ ...base, line: true, body, bad })
    switch (e.kind) {
      case 'run_start':
      case 'message':
      case 'prompt':
      case 'answer':
        if (e.body) out.push({ ...base, mine: true, body: e.body, back: e.tree ? e.seq : undefined })
        break
      case 'agent_stop':
        // Claude Code's internal helpers stop without ever starting
        if (!names.has(e.agentId)) break
        if (e.body) out.push({ ...base, body: e.body, more: e.more, fold: true })
        else if (e.text !== 'interrupted') line(`${name} finished`)
        break
      case 'tool':
        // blocked calls are in the log; the agent says so itself when it matters
        if (!e.blocked && e.to && e.body) out.push({ ...base, body: `@${e.to} ${e.body}` })
        break
      case 'auto':
        if (e.text) line(e.text)
        break
      case 'undone':
        out.push({ ...base, line: true, body: e.text ?? '', back: e.seq })
        break
      case 'presentation':
        out.push({ ...base, body: e.text ?? '', show: e.body ?? NOW })
        break
      case 'question':
        if (e.body) out.push({ ...base, body: e.body })
        break
      case 'allowed':
        if (e.tool === 'TrustProject') line('You trust this project')
        else {
          // several in a row become one line; the commands are in the log
          const prev = out.at(-1)
          if (prev?.allowed && prev.id === e.agentId) {
            prev.allowed++
            prev.body = `You allowed ${name} ${prev.allowed} times`
          } else out.push({ ...base, line: true, allowed: 1, body: `You allowed ${name}: ${e.body ?? e.text}` })
        }
        break
      case 'denied':
        line(e.tool === 'TrustProject' ? 'You did not trust this project' : `You said no to ${name}: ${e.body ?? e.text}`)
        break
      case 'turn_end':
        // 'X is on it' while X works in the background: the chat already shows the brief
        if (e.agentId === 'main' && e.body && !(e.text === 'background' && e.body.length < 200)) out.push({ ...base, body: e.body, more: e.more, bad: e.blocked })
        break
    }
  }
  return out
}

function when(ts: number) {
  const d = new Date(ts)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  const day = d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day} ${time}`
}

const PAUSE = 10 * 60_000

/** left side of the chat: the face at the bottom of a group, or room for it */
function Row({ office, face, children }: { office: Office; face?: { role: string; id: string }; children: React.ReactNode }) {
  return (
    <div className="flex items-end gap-2">
      <div className="w-8 shrink-0">{face && <Avatar office={office} role={face.role} id={face.id} />}</div>
      <div className="min-w-0 max-w-[82%]">{children}</div>
    </div>
  )
}

const Name = ({ children }: { children: string }) => <div className="mt-3 mb-1 ml-13 text-[12px] text-muted">{children}</div>

/** three dots while someone works. click them to see at what */
function Typing({ office, id, role, name, doing }: { office: Office; id: string; role: string; name: string; doing: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <Name>{name}</Name>
      <Row office={office} face={{ role, id }}>
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${name} is working. Show at what`} className="max-w-full rounded-[18px] bg-panel2 px-3.5 py-2 text-left">
          <span className="dots" aria-hidden><i /><i /><i /></span>
          {open && <span className="block text-[13px] break-words text-muted">{doing}</span>}
        </button>
      </Row>
    </div>
  )
}

/** your message, with its pictures and the way back to before it */
function Mine({ project, body, title, first, onUndo }: { project: string; body: string; title?: string; first: boolean; onUndo?: () => void }) {
  const { text, files } = splitFiles(body)
  return (
    <div className={`group flex flex-col items-end gap-1 ${first ? 'mt-3' : 'mt-0.5'}`}>
      {files.length > 0 && <div className="flex max-w-[82%] flex-wrap justify-end gap-1">{files.map((f) => <Attachment key={f} project={project} file={f} />)}</div>}
      <div className="flex w-full items-center justify-end gap-3">
        {onUndo && <button onClick={onUndo} className="shrink-0 text-[12px] text-muted opacity-0 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100">Undo from here</button>}
        {text && (
          <div title={title} className="w-fit max-w-[82%] rounded-[18px] bg-mine px-3.5 py-2 break-words whitespace-pre-wrap text-white">
            {text.split(new RegExp(TAG.source, 'gi')).map((part, n) => (n % 3 === 2 ? <b key={n}>@{capital(part)}</b> : part))}
          </div>
        )}
      </div>
    </div>
  )
}

/** the group chat: you, the orchestrator and every agent under its own name */
export function Chat({ project, events, asks, office, working, started, stuck, onTerminal, onPresent, presents, jump }: {
  events: RunEvent[]
  asks: Ask[]
  office: Office
  working: boolean
  /** false until the first message is sent */
  started: boolean
  /** only the terminal can answer what Claude Code is asking */
  stuck: boolean
  onTerminal: () => void
  onPresent: (id: string) => void
  /** its presentation is still there */
  presents: boolean
  jump: { seq: number; inDetails: boolean } | null
  /** the project's folder */
  project: string
}) {
  const [undo, setUndo] = useState<{ seq: number; again: boolean } | null>(null)
  const [slow, setSlow] = useState(false)
  const closeUndo = useCallback(() => setUndo(null), [])
  const list = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const lastTop = useRef(0)

  const names = namesOf(events)
  const msgs = conversation(events)
  const typing = working ? typingNow(events, asks) : []
  const ready = !started || asks.length > 0 || events.some((e) => e.kind !== 'run_start' && e.kind !== 'auto')

  // new messages scroll into view, unless you scrolled up to read
  const last = msgs.at(-1)
  useEffect(() => {
    const el = list.current
    if (!el || !last?.mine) return
    atEnd.current = true
    el.scrollTop = el.scrollHeight
  }, [last?.key])
  // also when many write at once, or a message changes size after it is shown
  useEffect(() => {
    const el = list.current!
    const o = new ResizeObserver(() => {
      if (atEnd.current) el.scrollTop = el.scrollHeight
    })
    o.observe(el)
    o.observe(el.firstElementChild!)
    return () => o.disconnect()
  }, [])

  // the message you found with the search
  useEffect(() => {
    const el = jump && list.current!.querySelector<HTMLElement>(`[data-seq="${jump.seq}"]`)
    if (!el) return
    atEnd.current = false
    el.scrollIntoView({ block: el.offsetHeight > list.current!.clientHeight * 0.8 ? 'start' : 'center' })
    list.current!.querySelector('.found')?.classList.remove('found')
    void el.offsetWidth // start the animation again
    el.classList.add('found')
  }, [jump])

  // no sign of life usually means Claude Code asks if you trust the folder, before any hook runs
  useEffect(() => {
    if (ready) return setSlow(false)
    const t = setTimeout(() => setSlow(true), 10_000)
    return () => clearTimeout(t)
  }, [ready])

  return (
    <div
      ref={list}
      className="h-full overflow-auto"
      onScroll={(e) => {
        const el = e.currentTarget
        // only scrolling up by hand lets go of the end, not new messages below
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) atEnd.current = true
        else if (el.scrollTop < lastTop.current) atEnd.current = false
        lastTop.current = el.scrollTop
      }}
    >
      <div className="mx-auto flex min-h-full max-w-[780px] flex-col justify-end px-3 py-4" aria-live="polite">
        {msgs.map((m, i) => {
          const prev = msgs[i - 1]
          const next = msgs[i + 1]
          const pause = m.ts && (!prev?.ts || m.ts - prev.ts > PAUSE)
          const same = (o?: Msg) => !!o && !o.line && !!o.mine === !!m.mine && (m.mine || o.id === m.id) && Math.abs((o.ts ?? 0) - (m.ts ?? 0)) <= PAUSE
          const first = !same(prev)
          const time = pause && <div className="mt-4 mb-1 text-center text-[12px] text-muted">{when(m.ts!)}</div>
          const title = m.ts ? when(m.ts) : undefined
          if (m.line)
            return (
              <div key={m.key}>
                {time}
                <p title={title} className={`mx-auto mt-3 line-clamp-2 max-w-[85%] text-center text-[12px] break-words ${m.bad ? 'text-bad' : 'text-muted'}`}>
                  {m.body}
                  {m.back !== undefined && !working && <button onClick={() => setUndo({ seq: m.back!, again: true })} className="ml-2 underline underline-offset-4 hover:text-ink">Undo this</button>}
                </p>
              </div>
            )
          if (m.mine)
            return (
              <div key={m.key} data-seq={m.key}>
                {time}
                <Mine project={project} body={m.body} title={title} first={first} onUndo={m.back !== undefined && !working ? () => setUndo({ seq: m.back!, again: false }) : undefined} />
              </div>
            )
          return (
            <div key={m.key} data-seq={m.key}>
              {time}
              {first && <Name>{m.name}</Name>}
              <Row office={office} face={same(next) ? undefined : m}>
                <div title={title} className={`w-fit max-w-full rounded-[18px] bg-panel2 px-3.5 py-2 ${first ? '' : 'mt-0.5'} ${m.bad ? 'text-bad' : ''}`}>
                  {m.show && <p className="text-[13px] text-muted">{m.show === NOW && !presents ? 'You closed this presentation.' : 'We are ready to show you what we did.'}</p>}
                  {m.fold ? <Folded key={jump?.seq === m.key ? 'found' : 'fold'} shown={jump?.seq === m.key}><Answer text={m.body} /></Folded> : <Answer text={m.body} />}
                  {m.show && (m.show !== NOW || presents) && <button onClick={() => onPresent(m.show!)} className="mt-2 mb-1 rounded-full bg-mine px-4 py-1.5 font-medium text-white">Open the presentation</button>}
                  {m.more && <Details key={jump?.seq === m.key && jump.inDetails ? 'found' : 'more'} text={m.more} shown={jump?.seq === m.key && jump.inDetails} />}
                </div>
              </Row>
            </div>
          )
        })}

        {asks.map((a) => (
          <div key={a.id}>
            <Name>{a.agentId === 'main' ? 'Orchestrator' : (names.get(a.agentId) ?? capital(a.agentType))}</Name>
            <Row office={office} face={{ role: a.agentType, id: a.agentId }}><AskCard ask={a} /></Row>
          </div>
        ))}

        {stuck || slow ? (
          <p className="mt-4 text-center text-[13px]">
            Claude Code is asking something only the terminal can answer.{' '}
            <button onClick={onTerminal} className="underline underline-offset-4">Open the terminal</button>
          </p>
        ) : (
          typing.map((t) => <Typing key={t.id} office={office} {...t} />)
        )}
      </div>
      {undo && <Undo key={undo.seq} runId={events[0].runId} {...undo} onClose={closeUndo} />}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { api, type Socket } from './api'
import { Avatar } from './Avatar'
import type { Office } from './office/engine'
import { busyOf, capital, namesOf } from './team'
import { TerminalView } from './Terminals'
import type { Rect } from './mapLayout'
import type { AgentLine, Ask, RunEvent } from './types'

const STYLE: Record<AgentLine['kind'], string> = {
  brief: 'border-l-2 border-line pl-3 text-muted',
  text: 'text-ink',
  call: 'font-bold text-ink',
  out: 'pl-4 text-muted',
  error: 'pl-4 text-bad',
  add: 'pl-4 text-ok',
  del: 'pl-4 text-bad',
}

/** what a sub-agent did, line by line. read-only: it works inside the orchestrator's session */
function AgentTerminal({ runId, agentId, live, last }: { runId: string; agentId: string; live: boolean; last: number }) {
  const [lines, setLines] = useState<AgentLine[] | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  useEffect(() => {
    let stop = false
    const load = () => api.agent(runId, agentId).then((r) => !stop && setLines(r.lines), () => {})
    load()
    // the transcript is written a moment after the events, so look again when it finishes too
    const late = setTimeout(load, 1500)
    const t = live ? setInterval(load, 1500) : undefined
    return () => {
      stop = true
      clearTimeout(late)
      if (t) clearInterval(t)
    }
  }, [runId, agentId, live, last])
  useEffect(() => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines])
  return (
    <div
      ref={box}
      className="h-full overflow-auto p-4 font-mono text-[12.5px] leading-relaxed"
      onScroll={(e) => {
        const el = e.currentTarget
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      {!lines?.length && <p className="text-muted">{lines && !live ? 'Nothing was written down for this agent.' : 'Waiting for the first lines…'}</p>}
      {lines?.map((l, i) => (
        <pre key={i} className={`font-mono break-words whitespace-pre-wrap ${STYLE[l.kind]} ${l.kind === 'call' || l.kind === 'text' || l.kind === 'brief' ? 'mt-3 first:mt-0' : ''}`}>
          {l.kind === 'add' || l.kind === 'del' ? l.text.split('\n').map((x) => `${l.kind === 'add' ? '+' : '-'} ${x}`).join('\n') : l.text}
        </pre>
      ))}
      {live && <span className="mt-3 inline-block text-muted">working…</span>}
    </div>
  )
}

/** the prompt under an agent's terminal. agents live inside the orchestrator's session, so it passes the message on */
function SayLine({ name, disabled, onSay }: { name: string; disabled: boolean; onSay: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('')
  const [state, setState] = useState<'sending' | 'sent' | ''>('')
  const send = async () => {
    const t = text.trim()
    if (!t || state === 'sending') return
    setState('sending')
    const ok = await onSay(t)
    setState(ok ? 'sent' : '')
    if (ok) setText('')
  }
  return (
    <form
      className="shrink-0 border-t border-line bg-term px-4 py-3 font-mono text-[12.5px]"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <label className="flex items-start gap-2">
        <span aria-hidden className="text-link">❯</span>
        <textarea
          autoFocus
          aria-label={`Write to ${name}`}
          rows={1}
          value={text}
          disabled={disabled}
          placeholder={disabled ? 'Answer the open question in the chat first' : `Write to ${name}`}
          onChange={(e) => {
            setText(e.target.value)
            setState('')
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            void send()
          }}
          className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent outline-none placeholder:text-muted"
        />
      </label>
      <p className="mt-1 pl-5 text-[11px] text-muted">{state === 'sent' ? 'Sent. The orchestrator passes it on.' : 'Goes through the orchestrator. Enter sends, Shift+Enter makes a new line.'}</p>
    </form>
  )
}

/** one big terminal on top of the map: the real one of the orchestrator, or what an agent did */
export function TeamTerminal({ runId, picked, onPick, events, asks, office, socket, demo, onSay, onClose, at }: {
  /** nothing when the chat has not started */
  runId?: string
  /** whose it is: an agent's id, or role:designer for somebody who has not worked yet */
  picked: string
  onPick: (id: string) => void
  events: RunEvent[]
  asks: Ask[]
  office: Office
  socket: Socket
  demo: boolean
  /** a message for one of them. false when it could not be sent */
  onSay: (text: string) => Promise<boolean>
  onClose: () => void
  at: Rect
}) {
  const names = namesOf(events)
  const busy = busyOf(events)
  const typeOf = (id: string) => events.find((e) => e.agentId === id)?.agentType ?? 'agent'
  const seen = new Map<string, number>()
  const all = [{ id: 'main', name: 'Orchestrator', role: 'orchestrator' }, ...[...names].map(([id, name]) => ({ id, name, role: typeOf(id) }))].map((t) => {
    // the same role called twice: Explorer, Explorer (2)
    const n = (seen.get(t.name) ?? 0) + 1
    seen.set(t.name, n)
    return { ...t, label: n > 1 ? `${t.name} (${n})` : t.name }
  })
  if (picked.startsWith('role:')) {
    const role = picked.slice(5)
    all.push({ id: picked, name: capital(role), role, label: capital(role) })
  }
  const i = Math.max(0, all.findIndex((t) => t.id === picked))
  const now = all[i]
  const needs = asks.some((a) => a.agentId === now.id)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // an open menu closes first
      if (document.querySelector('[data-menu]')) return
      // Escape alone belongs to Claude Code when you type in its terminal
      if ((e.target as HTMLElement).closest('.xterm') && !e.metaKey && !e.ctrlKey) return
      if ((e.target as HTMLElement).closest('[role=dialog]:not(.screen), textarea:not(.xterm-helper-textarea), input') && !(e.target as HTMLElement).closest('.screen')) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])
  const small = 'shrink-0 rounded px-2 py-1 text-[13px] text-muted hover:text-ink disabled:opacity-30'
  return (
    <section role="dialog" aria-label={`Terminal of ${now.label}`} className="screen absolute z-10 flex flex-col overflow-hidden" style={{ left: at.x, top: at.y, width: at.w, height: at.h }}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-panel2 px-3">
        <Avatar key={now.id} office={office} role={now.role} id={now.id} size={24} />
        <select aria-label="Whose terminal" value={now.id} onChange={(e) => onPick(e.target.value)} className="min-w-0 max-w-52 truncate rounded bg-panel2 py-1 font-semibold">
          {all.map((t) => <option key={t.id} value={t.id}>{t.label}{busy.has(t.id) ? ', working' : ''}</option>)}
        </select>
        <span className={`flex-1 truncate text-[12px] ${needs ? 'text-amber' : 'text-link'}`}>{needs ? 'Needs you' : busy.has(now.id) ? 'Working' : ''}</span>
        <button className={small} disabled={i === 0} onClick={() => onPick(all[i - 1].id)}>Previous</button>
        <button className={small} disabled={i === all.length - 1} onClick={() => onPick(all[i + 1].id)}>Next</button>
        <button className={small} onClick={onClose} title={now.id === 'main' ? '⌘ Esc' : 'Esc'}>Close</button>
      </header>
      <div className="min-h-0 flex-1">
        {demo ? (
          <p className="p-4 text-[13px] text-muted">No terminals in the demo.</p>
        ) : now.id === 'main' ? (
          runId && <TerminalView runId={runId} socket={socket} />
        ) : runId && !now.id.startsWith('role:') ? (
          <AgentTerminal key={now.id} runId={runId} agentId={now.id} live={busy.has(now.id)} last={events.filter((e) => e.agentId === now.id).length} />
        ) : (
          <p className="p-4 font-mono text-[12.5px] text-muted">{now.label} has not worked in this chat yet. Write what you want from them.</p>
        )}
      </div>
      {!demo && now.id !== 'main' && <SayLine key={now.id} name={now.label} disabled={asks.length > 0} onSay={(text) => onSay(`@${now.role} ${text}`)} />}
    </section>
  )
}

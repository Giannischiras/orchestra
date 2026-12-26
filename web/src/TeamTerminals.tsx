import { useEffect, useRef, useState } from 'react'
import { api, type Socket } from './api'
import { Avatar } from './Avatar'
import type { Office } from './office/engine'
import { busyOf, namesOf } from './team'
import { TerminalView } from './Terminals'
import type { AgentLine, RunEvent } from './types'

const STYLE: Record<AgentLine['kind'], string> = {
  brief: 'border-l-2 border-[#555] pl-3 text-[#a0a0a0]',
  text: 'text-[#ededed]',
  call: 'font-bold text-white',
  out: 'pl-4 text-[#a0a0a0]',
  error: 'pl-4 text-[#ff7b70]',
  add: 'pl-4 text-[#62c48b]',
  del: 'pl-4 text-[#ff7b70]',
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
      className="h-full overflow-auto p-4 font-mono text-[12.5px] leading-relaxed [color-scheme:dark]"
      onScroll={(e) => {
        const el = e.currentTarget
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      {!lines?.length && <p className="text-[#a0a0a0]">{lines && !live ? 'Nothing was written down for this agent.' : 'Waiting for the first lines…'}</p>}
      {lines?.map((l, i) => (
        <pre key={i} className={`font-mono break-words whitespace-pre-wrap ${STYLE[l.kind]} ${l.kind === 'call' || l.kind === 'text' || l.kind === 'brief' ? 'mt-3 first:mt-0' : ''}`}>
          {l.kind === 'add' || l.kind === 'del' ? l.text.split('\n').map((x) => `${l.kind === 'add' ? '+' : '-'} ${x}`).join('\n') : l.text}
        </pre>
      ))}
      {live && <span className="mt-3 inline-block text-[#a0a0a0]">working…</span>}
    </div>
  )
}

/** the real terminal of the orchestrator, and a view per sub-agent, picked from a row of faces */
export function TeamTerminals({ runId, events, office, socket, demo }: { runId: string; events: RunEvent[]; office: Office; socket: Socket; demo: boolean }) {
  const [picked, setPicked] = useState('main')
  const names = namesOf(events)
  const busy = busyOf(events)
  const typeOf = (id: string) => events.find((e) => e.agentId === id)?.agentType ?? 'agent'
  const tabs = [{ id: 'main', name: 'Orchestrator', role: 'orchestrator' }, ...[...names].map(([id, name]) => ({ id, name, role: typeOf(id) }))]
  const seen = new Map<string, number>()
  return (
    <div className="flex h-full flex-col">
      {names.size > 0 && (
        <div role="tablist" aria-label="Whose terminal" className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#303030] p-2 [color-scheme:dark]">
          {tabs.map((t) => {
            // the same role called twice: Explorer, Explorer (2)
            const n = (seen.get(t.name) ?? 0) + 1
            seen.set(t.name, n)
            const on = picked === t.id
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                onClick={() => setPicked(t.id)}
                className={`flex shrink-0 items-center gap-2 rounded py-1 pr-3 pl-1 text-[13px] ${on ? 'bg-[#333] text-white' : 'text-[#a0a0a0] hover:text-white'}`}
              >
                <Avatar office={office} role={t.role} id={t.id} size={24} />
                {t.name}
                {n > 1 && ` (${n})`}
                {busy.has(t.id) && <span className="text-[12px] text-[#62c48b]">working</span>}
              </button>
            )
          })}
        </div>
      )}
      <div role="tabpanel" className="min-h-0 flex-1">
        {demo ? (
          <p className="p-4 text-[13px] text-[#a0a0a0]">No terminals in the demo.</p>
        ) : picked === 'main' ? (
          <TerminalView runId={runId} socket={socket} />
        ) : (
          <AgentTerminal key={picked} runId={runId} agentId={picked} live={busy.has(picked)} last={events.filter((e) => e.agentId === picked).length} />
        )}
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { capital } from './team'
import type { Project, Report, RunEvent, RunInfo } from './types'

/** without accents and capitals, so that 'ελεγχος' finds 'Έλεγχος' */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

interface Hit {
  key: string
  title: string
  sub: React.ReactNode
  go: () => void
}

/** what stands around the words you look for, with those words marked */
function around(text: string, q: string): React.ReactNode {
  const flat = text.replace(/[*`#]/g, '').replace(/\s+/g, ' ')
  const at = plain(flat).indexOf(q)
  if (at < 0) return
  const from = Math.max(0, at - 30)
  return <>{from ? '…' : ''}{flat.slice(from, at)}<b className="font-semibold text-ink">{flat.slice(at, at + q.length)}</b>{flat.slice(at + q.length, at + 110)}</>
}

/** what somebody wrote, as you see it in the chat */
const SAID = new Set(['run_start', 'message', 'prompt', 'answer', 'agent_stop', 'tool', 'question', 'turn_end'])
const PER_CHAT = 3

export interface FoundReport {
  project: Project
  id: string
}

/** cmd+K: jump to a project, a chat, a message in it, or a report */
export function Search({ projects, runs, events, onProject, onChat, onReport, onClose }: {
  projects: Project[]
  runs: RunInfo[]
  events: Record<string, RunEvent[]>
  onProject: (p: Project) => void
  /** with the message to show, if you looked for one */
  onChat: (r: RunInfo, seq?: number, inDetails?: boolean) => void
  onReport: (r: FoundReport) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [at, setAt] = useState(0)
  const [reports, setReports] = useState<{ project: Project; list: Report[] }[]>([])
  const list = useRef<HTMLUListElement>(null)
  const q = plain(text.trim().replace(/\s+/g, ' '))
  useEffect(() => {
    let stop = false
    for (const project of projects) api.reports(project.path).then((l) => !stop && l.length && setReports((all) => [...all.filter((x) => x.project.path !== project.path), { project, list: l }]), () => {})
    return () => {
      stop = true
    }
  }, [projects])
  const hits: Hit[] = projects.filter((p) => plain(p.name).includes(q)).map((p) => ({ key: p.path, title: p.name, sub: 'Project', go: () => onProject(p) }))
  // a single letter is in every message
  const deep = q.length > 1
  for (const r of [...runs].reverse()) {
    if (plain(r.prompt).includes(q)) hits.push({ key: r.id, title: r.prompt, sub: r.repoName, go: () => onChat(r) })
    if (!deep) continue
    const said = (events[r.id] ?? []).flatMap((e) => {
      if (!SAID.has(e.kind) || e.blocked || e.kind === 'run_start') return []
      const body = around(e.body ?? '', q)
      const sub = body ?? around(e.more ?? '', q)
      return sub ? [{ key: `${r.id}:${e.seq}`, title: r.prompt, sub: <>{['message', 'prompt', 'answer'].includes(e.kind) ? 'You' : capital(e.agentType)}: {sub}</>, go: () => onChat(r, e.seq, !body) }] : []
    })
    hits.push(...said.slice(-PER_CHAT).reverse())
  }
  if (deep)
    for (const { project, list: all } of reports)
      for (const r of all) {
        const sub = around(r.text, q)
        // what an agent said in a chat is found there already
        if (sub && !hits.some((h) => h.key.startsWith(`${r.id.split('/')[0].slice(11)}:`))) hits.push({ key: `${project.path}/${r.id}`, title: `Report of the ${r.role}, ${project.name}`, sub, go: () => onReport({ project, id: r.id }) })
      }
  const shown = hits.slice(0, 40)
  const now = Math.min(at, shown.length - 1)
  useEffect(() => {
    // no short form: newer browsers return a promise here, which React would take for a cleanup
    list.current?.children[now]?.scrollIntoView({ block: 'nearest' })
  }, [now])
  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/40 p-4 pt-[14vh]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Search" onClick={(e) => e.stopPropagation()} className="flex h-fit max-h-[60vh] w-full max-w-[560px] flex-col rounded-xl border border-line bg-bg">
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="hits"
          aria-label="Search projects and chats"
          aria-activedescendant={now >= 0 ? `hit-${now}` : undefined}
          placeholder="Find a project, a chat or something that was said"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setAt(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (shown.length) setAt((now + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length)
            }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) shown[now]?.go()
          }}
          className="shrink-0 border-b border-line bg-transparent px-5 py-3.5 text-[15px] outline-none placeholder:text-muted"
        />
        <ul ref={list} id="hits" role="listbox" className="min-h-0 overflow-auto p-2">
          {shown.map((h, i) => (
            <li key={h.key} id={`hit-${i}`} role="option" aria-selected={i === now} onMouseMove={() => setAt(i)} onClick={h.go} className={`cursor-pointer rounded-lg px-3 py-1.5 ${i === now ? 'bg-panel2' : ''}`}>
              <span className="block truncate">{h.title}</span>
              <span className="block truncate text-[12px] text-muted">{h.sub}</span>
            </li>
          ))}
          {!shown.length && <li className="px-3 py-2 text-muted">Nothing found.</li>}
        </ul>
      </div>
    </div>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from './api'
import type { RunEvent } from './types'

export function timeAgo(ms: number) {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`
  return new Date(ms).toLocaleDateString()
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export const btn = 'rounded border border-line px-3 py-1.5 text-[13px] hover:border-ink disabled:opacity-40 disabled:hover:border-line'
export const btnPrimary = 'rounded border border-ink bg-ink px-3 py-1.5 text-[13px] text-bg hover:opacity-85 disabled:opacity-30'
export const link = 'text-[13px] text-muted hover:text-ink'
export const field = 'w-full rounded border border-line bg-bg px-3 py-2 text-[14px] outline-none focus:border-ink'

export function Modal({ title, sub, onClose, children, width = 460 }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90vh] max-w-full overflow-auto rounded-md border border-line bg-bg p-6"
        style={{ width }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-[16px] font-semibold">{title}</h2>
          <button onClick={onClose} className={link}>Close</button>
        </div>
        {sub && <div className="mt-1 text-[13px] text-muted">{sub}</div>}
        {children}
      </div>
    </div>
  )
}

/** everything the team did, oldest first */
export function Log({ events }: { events: RunEvent[] }) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [events.length])
  const started = new Set(events.filter((e) => e.kind === 'agent_start').map((e) => e.agentId))
  const shown = events.filter(
    (e) =>
      ['tool', 'agent_start', 'agent_stop', 'notification', 'ask', 'run_start'].includes(e.kind) &&
      (e.kind !== 'agent_stop' || started.has(e.agentId)),
  )
  return (
    <div className="h-full overflow-auto px-4 py-3 text-[13px]">
      {shown.length === 0 && <div className="text-muted">Nothing yet.</div>}
      {shown.map((e) => (
        <div key={e.seq} className="flex gap-3 py-0.5">
          <span className="w-16 shrink-0 tabular-nums text-muted">{new Date(e.ts).toLocaleTimeString([], { hour12: false })}</span>
          <span className="w-24 shrink-0 truncate">{e.agentType}</span>
          <span className={`min-w-0 flex-1 break-words ${e.blocked ? 'text-bad' : 'text-muted'}`}>
            {e.blocked && 'Blocked: '}
            {e.kind === 'ask' && 'asked you: '}
            {e.kind === 'agent_start' ? 'started' : e.kind === 'agent_stop' ? `finished. ${e.text ?? ''}` : e.text}
          </span>
        </div>
      ))}
      <div ref={end} />
    </div>
  )
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export function NewProject({ onClose, onCreated }: { onClose: () => void; onCreated: (path: string) => void }) {
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [locs, setLocs] = useState<{ label: string; path: string }[]>([])
  const [loc, setLoc] = useState('')
  const [custom, setCustom] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.locations().then((r) => {
      setLocs(r.locations)
      setLoc(r.default)
    }, (e) => setErr(e.message))
  }, [])
  const where = loc === '__custom' ? custom.trim() : loc
  const ok = NAME.test(name) && !!where
  const create = async () => {
    if (!ok || busy) return
    setBusy(true)
    setErr('')
    try {
      const r = await api.createProject(name, where, about)
      onCreated(r.path)
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="New project" sub="Creates an empty folder with git." onClose={onClose}>
      <label className="mt-5 block text-[13px]">
        Name
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} placeholder="my-app" className={`mt-1 ${field}`} />
      </label>
      {name && !NAME.test(name) && <div className="mt-1 text-[13px] text-bad">Use letters, numbers, dots, - and _ only.</div>}
      <label className="mt-4 block text-[13px]">
        What is it? <span className="text-muted">(optional)</span>
        <input value={about} onChange={(e) => setAbout(e.target.value)} placeholder="a booking site for a dance school" className={`mt-1 ${field}`} />
      </label>
      <label className="mt-4 block text-[13px]">
        Folder
        <select value={loc} onChange={(e) => setLoc(e.target.value)} className={`mt-1 ${field}`}>
          {locs.map((l) => (
            <option key={l.path} value={l.path}>{l.label}</option>
          ))}
          <option value="__custom">Other folder…</option>
        </select>
      </label>
      {loc === '__custom' && <input aria-label="Folder path" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="~/some/folder" className={`mt-2 ${field}`} />}
      {err && <div className="mt-3 text-[13px] text-bad">{err}</div>}
      <div className="mt-6 flex justify-end gap-2">
        <button onClick={onClose} className={btn}>Cancel</button>
        <button onClick={create} disabled={!ok || busy} className={btnPrimary}>{busy ? 'Creating…' : 'Create'}</button>
      </div>
    </Modal>
  )
}

/** what the team remembers, to read and correct */
export function Memory({ path }: { path: string }) {
  const [text, setText] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    api.memory(path).then((r) => setText(r.text), (e) => setErr(e.message))
  }, [path])
  const save = async () => {
    setErr('')
    try {
      await api.saveMemory(path, text ?? '')
      setSaved(true)
      setDirty(false)
      setTimeout(() => setSaved(false), 1500)
    } catch (e) {
      setErr(errorText(e))
    }
  }
  return (
    <div className="flex h-full min-h-64 flex-col p-5">
      <p className="text-[13px] text-muted">What the team remembers about this project. They read it in every new chat and keep it up to date.</p>
      {text === null ? (
        !err && <div className="mt-4 text-muted">Loading…</div>
      ) : (
        <textarea
          aria-label="Project memory"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setDirty(true)
          }}
          placeholder="Empty. It fills in after the first chat."
          className={`mt-3 min-h-0 flex-1 resize-none text-[13px] ${field}`}
        />
      )}
      {err && <div className="mt-3 text-[13px] text-bad">{err}</div>}
      {(dirty || saved) && <button onClick={save} className={`mt-3 self-end ${btnPrimary}`}>{saved ? 'Saved' : 'Save'}</button>}
    </div>
  )
}

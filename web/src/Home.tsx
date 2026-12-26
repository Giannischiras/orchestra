import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import type { Office } from './office/engine'
import { OfficeView } from './OfficeView'
import { lastAnswer } from './seen'
import { capital, statusOf, typingNow } from './team'
import type { Ask, Project, RunEvent, RunInfo } from './types'
import { btn, btnPrimary, errorText, Modal, timeAgo } from './ui'

const danger = 'rounded border border-bad bg-bad px-3 py-1.5 text-[13px] text-bg hover:opacity-85 disabled:opacity-40'

/** asks twice, because it takes the whole folder */
function DeleteProject({ project: p, chats, onClose, onDeleted }: { project: Project; chats: number; onClose: () => void; onDeleted: () => void }) {
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const remove = async () => {
    setBusy(true)
    setErr('')
    try {
      await api.deleteProject(p.path, p.name)
      onDeleted()
    } catch (e) {
      setErr(errorText(e))
      setBusy(false)
    }
  }
  return (
    <Modal title={sure ? 'Are you sure?' : `Delete ${p.name}?`} onClose={onClose}>
      {sure ? (
        <p className="mt-3">The whole <strong>{p.name}</strong> folder goes to the Trash now.</p>
      ) : (
        <>
          <p className="mt-3">This removes the whole project, with all its files{p.hasMemory && ' and what the team remembers about it'}.</p>
          <p className="mt-2 text-[13px] break-all text-muted">{p.path}</p>
          <ul className="mt-3 space-y-1 text-[13px] text-muted">
            <li>The folder goes to the Trash. You can put it back until you empty it.</li>
            {chats > 0 && <li>{chats === 1 ? 'Its chat is' : `Its ${chats} chats are`} deleted and cannot be brought back.</li>}
            {p.github && <li>The copy on GitHub stays there.</li>}
          </ul>
        </>
      )}
      {err && <p className="mt-3 text-[13px] text-bad">{err}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button autoFocus key={String(sure)} className={btn} onClick={onClose} disabled={busy}>Cancel</button>
        {sure ? (
          <button className={danger} disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Yes, delete it'}</button>
        ) : (
          <button className={btn} onClick={() => setSure(true)}>Continue</button>
        )}
      </div>
    </Modal>
  )
}

function Row({ p, state, onOpen, onDelete }: { p: Project; state?: { text: string; bad?: boolean }; onOpen: () => void; onDelete: () => void }) {
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (!menu) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [menu])
  return (
    <li className="relative flex items-center border-t border-line hover:bg-panel2">
      <button onClick={onOpen} className="flex min-h-16 min-w-0 flex-1 items-center gap-4 py-3 pr-2 pl-6 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{p.name}</span>
          {p.note && <span className="mt-0.5 block truncate text-[13px] text-muted" title={p.note}>{p.note}</span>}
        </span>
        <span className="shrink-0 text-right text-[13px]">
          {state ? <span className={state.bad ? 'text-bad' : 'text-ok'}>{state.text}</span> : <span className="text-muted">{timeAgo(p.lastChange)}</span>}
        </span>
      </button>
      {p.fixed ? (
        <span className="mr-4 w-9 shrink-0" />
      ) : (
        <button aria-label={`Options for ${p.name}`} aria-expanded={menu} onClick={() => setMenu(!menu)} className="mr-4 grid h-9 w-9 shrink-0 place-items-center rounded-full text-[18px] text-muted hover:bg-line hover:text-ink">
          <span aria-hidden>⋯</span>
        </button>
      )}
      {menu && <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />}
      {menu && (
        <div className="absolute top-13 right-4 z-20 rounded-xl border border-line bg-bg py-1.5">
          <button
            autoFocus
            onClick={() => {
              setMenu(false)
              onDelete()
            }}
            className="w-full px-4 py-1.5 text-left text-bad hover:bg-panel2"
          >
            Delete project
          </button>
        </div>
      )}
    </li>
  )
}

/** one line per chat where something is going on, the ones that wait for you first */
function Now({ runs, events, asks, isNew, onChat }: { runs: RunInfo[]; events: Record<string, RunEvent[]>; asks: Ask[]; isNew: (id: string) => boolean; onChat: (r: RunInfo) => void }) {
  const rows = runs
    .map((r) => {
      const evs = events[r.id] ?? []
      const open = asks.filter((a) => a.runId === r.id)
      const s = statusOf(r, evs, open)
      const answer = lastAnswer(evs)
      const who = typingNow(evs, open)
      if (s.needs) return { r, order: 0, look: 'font-medium text-bad', state: 'Needs you', line: open[0] ? `${capital(open[0].agentType)}: ${open[0].text}` : s.text }
      if (isNew(r.id) && !s.working) return { r, order: 1, look: 'font-medium text-link', state: 'New', line: answer?.body || answer?.text || '' }
      if (s.working) return { r, order: 2, look: 'text-ok', state: 'Working', line: who.length === 1 ? `${who[0].name}: ${who[0].doing}` : who.map((w) => w.name).join(', ') }
    })
    .filter((x) => !!x)
    .sort((a, b) => a.order - b.order || b.r.createdAt - a.r.createdAt)
  if (!rows.length) return null
  return (
    <>
      <h1 className="px-6 pt-8 pb-4 text-[22px] font-semibold">Now</h1>
      <ul className="border-b border-line">
        {rows.map(({ r, look, state, line }) => (
          <li key={r.id} className="border-t border-line">
            <button onClick={() => onChat(r)} className="flex w-full items-baseline gap-4 px-6 py-3 text-left hover:bg-panel2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.prompt}</span>
                <span className="mt-0.5 block truncate text-[13px] text-muted">{line.replace(/[*`#]/g, '').replace(/\s+/g, ' ')}</span>
              </span>
              <span className="shrink-0 text-right text-[13px]">
                <span className={`block ${look}`}>{state}</span>
                <span className="mt-0.5 block text-muted">{r.repoName}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

export function Home({ projects, runs, events, asks, office, isNew, onChat, onOpen, onNew, onChanged }: {
  projects: Project[]
  runs: RunInfo[]
  events: Record<string, RunEvent[]>
  asks: Ask[]
  office: Office
  /** there is an answer you have not seen */
  isNew: (id: string) => boolean
  onChat: (r: RunInfo) => void
  onOpen: (p: Project) => void
  onNew: () => void
  onChanged: () => void
}) {
  const [deleting, setDeleting] = useState<Project | null>(null)
  const close = useCallback(() => setDeleting(null), [])
  const chatsOf = (p: Project) => runs.filter((r) => r.repo === p.path)
  /** only what matters from here: they need you, or they are at work */
  const stateOf = (p: Project) => {
    const all = chatsOf(p).map((r) => statusOf(r, events[r.id] ?? [], asks.filter((a) => a.runId === r.id)))
    if (all.some((s) => s.needs)) return { text: 'Needs you', bad: true }
    if (all.some((s) => s.working)) return { text: 'Working' }
  }
  const list = (group: Project['group']) => (
    <ul className="border-b border-line">
      {projects
        .filter((p) => p.group === group)
        .sort((a, b) => b.lastChange - a.lastChange)
        .map((p) => (
          <Row key={p.path} p={p} state={stateOf(p)} onOpen={() => onOpen(p)} onDelete={() => setDeleting(p)} />
        ))}
    </ul>
  )
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <section className="h-[48%] min-h-60 w-full shrink-0 bg-wall">
        <OfficeView office={office} onPick={() => {}} />
      </section>
      <section className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-[780px] pb-12">
          <Now runs={runs} events={events} asks={asks} isNew={isNew} onChat={onChat} />
          <div className="flex items-center justify-between px-6 pt-8 pb-5">
            <h1 className="text-[22px] font-semibold">Projects</h1>
            <button onClick={onNew} className={btnPrimary}>New project</button>
          </div>
          {projects.some((p) => p.group === 'projects') ? list('projects') : <p className="px-6 pb-6 text-muted">No projects yet. Make one with New project.</p>}
          {projects.some((p) => p.group === 'other') && (
            <>
              <h2 className="px-6 pt-10 pb-3 font-semibold">Elsewhere on this computer</h2>
              {list('other')}
            </>
          )}
        </div>
      </section>
      {deleting && (
        <DeleteProject
          key={deleting.path}
          project={deleting}
          chats={chatsOf(deleting).length}
          onClose={close}
          onDeleted={() => {
            close()
            onChanged()
          }}
        />
      )}
    </main>
  )
}

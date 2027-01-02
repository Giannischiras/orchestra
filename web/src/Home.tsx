import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { BAR } from './mapLayout'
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

type State = { look: 'needs' | 'new' | 'working'; text: string; line: string; chat: RunInfo }

const LOOK = { needs: 'font-medium text-amber', new: 'font-medium text-link', working: 'text-link' }

function Tile({ p, state, chats, onOpen, onDelete }: { p: Project; state?: State; chats: number; onOpen: () => void; onDelete: () => void }) {
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (!menu) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [menu])
  return (
    <li className={`tile ${state?.look ?? ''}`}>
      <button onClick={onOpen} title={p.path} className="flex h-36 w-full flex-col rounded-[10px] p-5 text-left">
        <span className="block w-full truncate pr-8 text-[16px] font-semibold">{p.name}</span>
        <span className="mt-1 line-clamp-2 text-[13px] break-words text-muted">{state?.line || p.note}</span>
        <span className="mt-auto flex w-full justify-between gap-3 pt-2 text-[12px] text-muted">
          <span>{chats === 0 ? 'No chats yet' : chats === 1 ? '1 chat' : `${chats} chats`}</span>
          {state ? <span className={LOOK[state.look]}>{state.text}</span> : <span>{timeAgo(p.lastChange)}</span>}
        </span>
      </button>
      {!p.fixed && (
        <button aria-label={`Options for ${p.name}`} aria-expanded={menu} onClick={() => setMenu(!menu)} className="absolute top-3.5 right-3 grid h-8 w-8 place-items-center rounded-full text-[18px] text-muted hover:bg-line hover:text-ink">
          <span aria-hidden>⋯</span>
        </button>
      )}
      {menu && <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />}
      {menu && (
        <div className="absolute top-12 right-3 z-20 rounded-xl border border-line bg-bg py-1.5">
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

/** the first page: choose the project you want to work on */
export function Home({ projects, runs, events, asks, isNew, onChat, onOpen, onNew, onChanged }: {
  projects: Project[]
  runs: RunInfo[]
  events: Record<string, RunEvent[]>
  asks: Ask[]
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
  /** the chat that matters most from here: it needs you, it has news, or it is at work */
  const stateOf = (p: Project): State | undefined => {
    const all = chatsOf(p).reverse().map((r): State | undefined => {
      const evs = events[r.id] ?? []
      const open = asks.filter((a) => a.runId === r.id)
      const s = statusOf(r, evs, open)
      const plain = (t: string) => t.replace(/[*`#]/g, '').replace(/\s+/g, ' ')
      if (s.needs) return { look: 'needs', text: 'Needs you', line: open[0] ? plain(`${capital(open[0].agentType)}: ${open[0].text}`) : s.text, chat: r }
      if (s.working) {
        const who = typingNow(evs, open)
        return { look: 'working', text: 'Working', line: who.length === 1 ? plain(`${who[0].name}: ${who[0].doing}`) : who.map((w) => w.name).join(', '), chat: r }
      }
      const answer = lastAnswer(evs)
      if (isNew(r.id)) return { look: 'new', text: 'New answer', line: plain(answer?.body || answer?.text || ''), chat: r }
    })
    return (['needs', 'new', 'working'] as const).map((l) => all.find((s) => s?.look === l)).find((s) => !!s)
  }
  const list = (group: Project['group']) => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
      {projects
        .filter((p) => p.group === group)
        .sort((a, b) => b.lastChange - a.lastChange)
        .map((p) => {
          const state = stateOf(p)
          return <Tile key={p.path} p={p} state={state} chats={chatsOf(p).length} onOpen={() => (state ? onChat(state.chat) : onOpen(p))} onDelete={() => setDeleting(p)} />
        })}
    </ul>
  )
  return (
    <main className="absolute inset-0 overflow-auto bg-map" style={{ top: BAR }}>
      <div className="mx-auto max-w-[1080px] px-6 pt-12 pb-20">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-[24px] font-semibold">Choose a project</h1>
          <button onClick={onNew} className={btnPrimary}>New project</button>
        </div>
        {projects.some((p) => p.group === 'projects') ? list('projects') : <p className="text-muted">No projects yet. Make one with New project.</p>}
        {projects.some((p) => p.group === 'other') && (
          <>
            <h2 className="mt-12 mb-4 font-semibold">Elsewhere on this computer</h2>
            {list('other')}
          </>
        )}
      </div>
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

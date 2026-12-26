import { statusOf } from './team'
import type { Notices } from './notify'
import type { Ask, Project, RunEvent, RunInfo } from './types'

export const NEW = 'new'

const row = 'flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-panel2'

/** every project and its chats, with the ones that need you easy to spot */
export function Sidebar({ projects, runs, events, asks, isNew, project, chat, onHome, onProject, onChat, onNewProject, onTeam, onSearch, notices, onNotices }: {
  projects: Project[]
  runs: RunInfo[]
  events: Record<string, RunEvent[]>
  asks: Ask[]
  /** there is an answer you have not seen */
  isNew: (id: string) => boolean
  project?: Project
  /** the open chat, or NEW */
  chat: string
  onHome: () => void
  onProject: (p: Project) => void
  onChat: (r: RunInfo) => void
  onNewProject: () => void
  onTeam: () => void
  onSearch: () => void
  notices: Notices
  onNotices: () => void
}) {
  const state = (r: RunInfo) => statusOf(r, events[r.id] ?? [], asks.filter((a) => a.runId === r.id))
  const chatsOf = (p: Project) => runs.filter((r) => r.repo === p.path).reverse()
  const order = [...projects].sort((a, b) => Number(b.group === 'projects') - Number(a.group === 'projects') || b.lastChange - a.lastChange)
  return (
    <nav aria-label="Projects and chats" className="flex h-full w-full flex-col bg-side">
      <div className="flex h-14 shrink-0 items-center px-5">
        <button onClick={onHome} className="text-[16px] font-semibold">Orchestra</button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-4">
        <button onClick={onSearch} className={`${row} mb-4 text-muted hover:text-ink`}>
          <span className="flex-1">Search</span>
          <span className="text-[12px]">⌘K</span>
        </button>
        <div className="flex items-center justify-between px-3 pb-1 text-[12px] text-muted">
          Projects
          <button onClick={onNewProject} className="hover:text-ink">New project</button>
        </div>
        <ul>
          {order.map((p) => {
            const here = p.path === project?.path
            // elsewhere only the chats that are going on
            const chats = chatsOf(p).filter((r) => here || state(r).working || state(r).needs || isNew(r.id))
            return (
              <li key={p.path} className={here ? 'my-1.5' : ''}>
                <button onClick={() => onProject(p)} title={p.path} aria-current={here || undefined} className={`${row} ${here ? 'font-semibold' : ''}`}>
                  <span className="truncate">{p.name}</span>
                </button>
                {(here || chats.length > 0) && (
                  <ul className="ml-3 border-l border-line pl-1.5">
                    {here && (
                      <li>
                        <button onClick={() => onProject(p)} className={`${row} text-[13px] ${chat === NEW ? 'bg-panel2' : 'text-muted'}`}>New chat</button>
                      </li>
                    )}
                    {chats.map((r) => {
                      const s = state(r)
                      return (
                        <li key={r.id}>
                          <button onClick={() => onChat(r)} title={r.prompt} aria-current={here && r.id === chat ? 'page' : undefined} className={`${row} text-[13px] ${here && r.id === chat ? 'bg-panel2' : ''}`}>
                            <span className="min-w-0 flex-1 truncate">{r.prompt}</span>
                            {s.needs ? <span className="shrink-0 text-[12px] font-medium text-bad">Needs you</span> : s.working ? <span className="shrink-0 text-[12px] text-ok">Working</span> : isNew(r.id) && <span className="shrink-0 text-[12px] font-medium text-link">New</span>}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      <div className="shrink-0 border-t border-line p-2">
        <button onClick={onTeam} className={`${row} text-muted hover:text-ink`}>Team and skills</button>
        <button
          onClick={onNotices}
          disabled={notices === 'blocked'}
          aria-pressed={notices === 'on'}
          title={notices === 'blocked' ? "Your browser blocks them. Allow notifications in the site settings, next to the address." : 'Tells you when the team answers or needs you while you look at something else'}
          className={`${row} text-muted enabled:hover:text-ink`}
        >
          <span className="flex-1">Notifications</span>
          <span className="text-[12px]">{notices === 'on' ? 'On' : notices === 'off' ? 'Off' : 'Blocked'}</span>
        </button>
      </div>
    </nav>
  )
}

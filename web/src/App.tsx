import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, getSession, Socket, type Session } from './api'
import { splitFiles } from './Attachment'
import { playDemo } from './demo'
import { GithubDialog } from './GithubDialog'
import { Home } from './Home'
import { autoNews, useNotices } from './notify'
import { Office } from './office/engine'
import { ProjectView, type DockSize } from './ProjectView'
import type { Tab } from './Panel'
import { TopBar } from './TopBar'
import { resetTerminal, writeToTerminal } from './Terminals'
import { statusOf } from './team'
import type { Ask, Project, RunEvent, RunInfo } from './types'
import { working } from './WorkAlone'
import { useSeen } from './seen'
import { Search, type FoundReport } from './Search'
import { findingsOf, ReportView, type Findings } from './ReportView'
import { Fleet } from './Fleet'
import { BAR, NEW, treeOf, type Insets } from './mapLayout'
import { OfficeView } from './OfficeView'
import { TeamView } from './TeamView'
import { errorText, NewProject } from './ui'

const offices = new Map<string, Office>()
function officeFor(runId: string) {
  let o = offices.get(runId)
  if (!o) offices.set(runId, (o = new Office()))
  return o
}
const idle = new Office()
const NOTHING: RunEvent[] = []
/** every chat as the server last described it */
const known = new Map<string, RunInfo>()
/** a killed session still reports its exit after its run was removed */
const removed = new Set<string>()
/** teams that work alone: no notification for every step */
const alone = new Set<string>()

/** #/p/<path> opens a project, so a refresh stays where you were */
const routePath = () => (location.hash.startsWith('#/p/') ? decodeURIComponent(location.hash.slice(4)) : null)

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [error, setError] = useState('')
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [route, setRoute] = useState(routePath)
  const [runs, setRuns] = useState<RunInfo[]>([])
  const [events, setEvents] = useState<Record<string, RunEvent[]>>({})
  const [asks, setAsks] = useState<Ask[]>([])
  /** the chat you last looked at in each project */
  const [chats, setChats] = useState<Record<string, string>>({})
  const [view, setView] = useState<'projects' | 'office'>('projects')
  const [dock, setDock] = useState<DockSize>('bar')
  const [tab, setTab] = useState<Tab | null>(null)
  const [width, setWidth] = useState(() => Number(localStorage.getItem('panelWidth')) || 440)
  useEffect(() => localStorage.setItem('panelWidth', String(width)), [width])
  /** whose terminal is open, and in which chat */
  const [terminal, setTerminal] = useState<{ run: string; id: string } | null>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const h = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', h)
    return () => window.removeEventListener('resize', h)
  }, [])
  const [dialog, setDialog] = useState<'team' | 'new' | 'github' | 'search' | null>(null)
  const close = useCallback(() => setDialog(null), [])
  /** the message you came for from the search */
  const [jump, setJump] = useState<{ run: string; seq: number; inDetails: boolean } | null>(null)
  const [report, setReport] = useState<{ findings: Findings; id: string } | null>(null)
  const closeReport = useCallback(() => setReport(null), [])
  const read = ({ project: p, id }: FoundReport) =>
    api.reports(p.path).then((list) => {
      const findings = findingsOf(list, [], (run) => runs.find((r) => r.id === run)?.prompt).find((f) => f.reports.some((r) => r.id === id))
      if (findings) setReport({ findings, id })
    }, (e) => setError(e.message))
  const socket = useMemo(() => new Socket(), [])

  const openChat = useRef((_runId: string) => {})
  const { state: notices, tell, toggle } = useNotices(asks, useCallback((id: string) => openChat.current(id), []))

  const refresh = useCallback(() => api.projects().then(setProjects, (e) => setError(e.message)), [])

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'k' || !(e.metaKey || e.ctrlKey)) return
      e.preventDefault()
      setDialog('search')
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  useEffect(() => {
    const h = () => setRoute(routePath())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])

  useEffect(() => {
    getSession()
      .then(async (s) => {
        setSession(s)
        await refresh()
        socket.connect()
      })
      .catch((e) => setError(e.message))
    const notify = (runId: string, title: string, body = '') => {
      const at = known.get(runId)?.repoName
      tell(runId, at ? `${at}: ${title}` : title, body)
    }
    const off = socket.on((m) => {
      if (m.t === 'pty') writeToTerminal(m.runId, m.data)
      if (m.t === 'replay') {
        resetTerminal(m.runId, m.data)
        const o = officeFor(m.runId)
        m.events.forEach((e) => o.apply(e))
        m.asks?.forEach((a) => o.ask(a))
        setEvents((all) => ({ ...all, [m.runId]: m.events }))
        setAsks((all) => [...all.filter((a) => a.runId !== m.runId), ...(m.asks ?? [])])
      }
      if (m.t === 'ask') {
        setAsks((all) => [...all.filter((a) => a.id !== m.ask.id), m.ask])
        officeFor(m.ask.runId).ask(m.ask)
        notify(m.ask.runId, `the ${m.ask.agentType} needs your answer`, m.ask.text)
      }
      if (m.t === 'ask_done') {
        officeFor(m.runId).answered(m.id)
        setAsks((all) => all.filter((a) => a.id !== m.id))
      }
      if (m.t === 'event') {
        if (m.event.kind === 'turn_end' && m.event.agentId === 'main' && m.event.text !== 'background' && m.event.body && !alone.has(m.event.runId)) notify(m.event.runId, 'the team answered', m.event.body)
        if (m.event.kind === 'presentation') notify(m.event.runId, 'the presentation is ready', m.event.text)
        if (m.event.kind === 'notification') notify(m.event.runId, 'Claude Code needs an answer in the terminal', m.event.text)
        officeFor(m.event.runId).apply(m.event)
        setEvents((all) => ({ ...all, [m.event.runId]: [...(all[m.event.runId] ?? []), m.event] }))
      }
      if (m.t === 'run' && !removed.has(m.run.id)) {
        const news = autoNews(known.get(m.run.id), m.run)
        known.set(m.run.id, m.run)
        if (news) notify(m.run.id, m.run.auto?.paused ? 'paused' : 'stopped', news)
        if (working(m.run)) alone.add(m.run.id)
        else alone.delete(m.run.id)
        setRuns((rs) => {
          return [...rs.filter((r) => r.id !== m.run.id), { ...m.run, prompt: m.run.prompt && (splitFiles(m.run.prompt).text || 'Picture') }].sort((a, b) => a.createdAt - b.createdAt)
        })
      }
      if (m.t === 'removed') {
        removed.add(m.runId)
        setRuns((rs) => rs.filter((r) => r.id !== m.runId))
      }
    })
    return () => {
      off()
      socket.close()
    }
  }, [socket, refresh, tell])

  // ?demo plays a made-up run so you can see the office without starting Claude Code
  const [demoEvents, setDemoEvents] = useState<RunEvent[]>([])
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('demo')) return
    return playDemo(idle, (e) => setDemoEvents((all) => [...all, e]))
  }, [])

  const project = route ? projects?.find((p) => p.path === route) : undefined
  const stage = demoEvents.length ? (project ?? projects?.[0]) : undefined
  const allRuns: RunInfo[] = stage ? [...runs, { id: 'demo', repo: stage.path, repoName: stage.name, prompt: 'Add rate limiting to login', status: 'running', createdAt: 0 }] : runs
  const allEvents = useMemo(() => (demoEvents.length ? { ...events, demo: demoEvents } : events), [events, demoEvents])
  const mine = allRuns.filter((r) => r.repo === project?.path)
  // the chat you picked, else the newest one
  const picked = project && chats[project.path]
  const chat = picked === NEW ? NEW : (mine.find((r) => r.id === picked) ?? mine.at(-1))?.id ?? NEW

  const isNew = useSeen(chat === NEW || chat === 'demo' ? undefined : chat, events)

  /** the start page shows the team that is at work, if there is one */
  const atWork = runs.findLast((r) => statusOf(r, events[r.id] ?? [], asks.filter((a) => a.runId === r.id)).working)

  const open = (p: string | null, chat?: string) => {
    location.hash = p ? `#/p/${encodeURIComponent(p)}` : ''
    setRoute(p)
    if (p && chat) setChats((all) => ({ ...all, [p]: chat }))
  }

  openChat.current = (id) => {
    const r = allRuns.find((x) => x.id === id)
    if (!r) return
    setDialog(null)
    setDock((d) => (d === 'bar' ? 'open' : d))
    open(r.repo, id)
  }

  const now = mine.find((r) => r.id === chat)
  const nowEvents = (now && allEvents[now.id]) ?? NOTHING
  const tree = useMemo(() => treeOf(now, nowEvents, asks.filter((a) => a.runId === now?.id)), [now, nowEvents, asks])
  const focus = terminal && terminal.run === chat ? terminal.id : undefined
  const setFocus = useCallback((id?: string) => setTerminal(id ? { run: chat, id } : null), [chat])
  /** the chat as it was before a terminal took its place. the terminal is the conversation then, so it gets the room */
  const before = useRef<DockSize | null>(null)
  useEffect(() => {
    if (focus) {
      setDock((d) => {
        before.current ??= d
        return 'bar'
      })
    } else if (before.current) {
      setDock(before.current)
      before.current = null
    }
  }, [!focus])
  const starting = useRef(false)
  /** the orchestrator of a chat that has not started: a real Claude Code that waits for you to type */
  const startEmpty = async (path: string) => {
    if (starting.current) return
    starting.current = true
    try {
      const r = await api.start({ repo: path, prompt: '', open: true, permissionMode: 'acceptEdits', cols: 110, rows: 32 })
      setChats((all) => ({ ...all, [path]: r.id }))
      setTerminal({ run: r.id, id: 'main' })
    } catch (e) {
      setError(errorText(e))
    } finally {
      starting.current = false
    }
  }
  const insets = useMemo<Insets>(() => {
    // on a small window they lie on top of the map instead
    const beside = size.w > 1000
    return { left: project && tab && beside ? width + 12 : 0, right: project && dock !== 'bar' && beside ? (dock === 'wide' ? 772 : 412) : 0 }
  }, [project, tab, width, dock, size.w])
  const usage = runs.findLast((r) => r.usage)?.usage

  /** the other chats where something goes on, as bars next to the open one */
  const others = allRuns
    .filter((r) => project && r.id !== chat)
    .flatMap((r) => {
      const s = statusOf(r, allEvents[r.id] ?? [], asks.filter((a) => a.runId === r.id))
      return s.needs ? [{ r, order: 0, state: 'Needs you', look: 'text-amber' }] : isNew(r.id) && !s.working ? [{ r, order: 1, state: 'New', look: 'text-link' }] : s.working ? [{ r, order: 2, state: 'Working', look: 'text-muted' }] : []
    })
    .sort((a, b) => a.order - b.order)
    .slice(0, size.w > 1000 ? 3 : 1)

  return (
    <div className="relative h-full overflow-hidden bg-map">
      {project ? (
        <Fleet
          key={project.path}
          tree={tree}
          run={now?.id}
          events={nowEvents}
          office={now && now.id !== 'demo' ? officeFor(now.id) : idle}
          focus={focus}
          insets={insets}
          onNode={(n) => {
            if (now || n.key !== 'main') setFocus(n.id ?? `role:${n.role}`)
            else void startEmpty(project.path)
          }}
        />
      ) : projects && !route && (view === 'office' ? (
        <main className="absolute inset-0 bg-wall" style={{ top: BAR }}><OfficeView office={atWork ? officeFor(atWork.id) : idle} onPick={() => {}} /></main>
      ) : (
        <Home projects={projects} runs={allRuns} isNew={isNew} onChat={(r) => open(r.repo, r.id)} onOpen={(p) => open(p.path)} onNew={() => setDialog('new')} events={allEvents} asks={asks} onChanged={refresh} />
      ))}

      <TopBar
        view={project ? undefined : view}
        onView={(v) => {
          open(null)
          setTerminal(null)
          setView(v)
        }}
        usage={usage}
        notices={notices}
        onNotices={toggle}
        onSearch={() => setDialog('search')}
        onNew={() => setDialog('new')}
        onTeam={() => setDialog('team')}
      />
      {error && <p role="alert" className="absolute top-14 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-bad bg-bg px-4 py-2 text-[13px] text-bad">{error}</p>}
      {!projects && !error && <p className="absolute inset-0 grid place-items-center text-muted">Loading…</p>}

      {project ? (
        <ProjectView
          key={project.path}
          project={project}
          runs={mine}
          events={events}
          asks={asks}
          chat={chat}
          isNew={isNew}
          onChat={(id) => {
            setTerminal(null)
            setChats((all) => ({ ...all, [project.path]: id }))
          }}
          officeFor={officeFor}
          idle={idle}
          jump={jump}
          focus={focus}
          onFocus={setFocus}
          dock={dock}
          onDock={setDock}
          tab={tab}
          onTab={setTab}
          width={width}
          onWidth={setWidth}
          insets={insets}
          size={size}
          demoEvents={demoEvents}
          socket={socket}
          onChanged={refresh}
          onHome={() => {
            setTerminal(null)
            setView('projects')
            open(null)
          }}
          onGithub={() => setDialog('github')}
        />
      ) : route && projects ? (
        <main className="absolute top-20 left-6">
          <p>This project is not in the list any more.</p>
          <button onClick={() => open(null)} className="mt-2 underline">All projects</button>
        </main>
      ) : null}

      {others.length > 0 && (
        <ul aria-label="Other chats" className="absolute bottom-0 z-10 flex gap-2" style={{ right: 12 + (project ? (dock === 'bar' ? 328 : insets.right) : 0) }}>
          {others.map(({ r, state, look }) => (
            <li key={r.id}>
              <button onClick={() => openChat.current(r.id)} title={r.prompt} className="flex h-10 w-56 items-center gap-2 rounded-t-xl border border-b-0 border-line bg-panel2 px-4 text-left text-[13px] hover:border-muted">
                <span className="min-w-0 flex-1 truncate font-medium">{r.repoName}</span>
                <span className={`shrink-0 text-[12px] ${look}`}>{state}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {report && <ReportView findings={report.findings} start={report.id} office={idle} onClose={closeReport} />}
      {dialog === 'search' && (
        <Search
          projects={projects ?? []}
          runs={runs}
          events={events}
          onClose={close}
          onProject={(p) => {
            close()
            open(p.path)
          }}
          onChat={(r, seq, inDetails = false) => {
            close()
            open(r.repo, r.id)
            setDock((d) => (d === 'bar' ? 'open' : d))
            setJump(seq === undefined ? null : { run: r.id, seq, inDetails })
          }}
          onReport={(r) => {
            close()
            open(r.project.path)
            void read(r)
          }}
        />
      )}
      {dialog === 'team' && session && <TeamView roles={session.roles} office={idle} onRoles={(roles) => setSession({ ...session, roles })} onClose={close} />}
      {dialog === 'github' && project && <GithubDialog project={project} onClose={close} onChange={refresh} />}
      {dialog === 'new' && (
        <NewProject
          onClose={close}
          onCreated={async (p) => {
            close()
            await refresh()
            open(p)
          }}
        />
      )}
    </div>
  )
}

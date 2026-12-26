import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { Avatar } from './Avatar'
import { Answer } from './Chat'
import { Diff } from './Diff'
import type { Office } from './office/engine'
import { COLS, TILE, VIEW_H } from './office/map'
import { OfficeView } from './OfficeView'
import { PreviewTab } from './PreviewTab'
import { findingsOf, ReportView } from './ReportView'
import { TodoTab } from './TodoTab'
import { capital, jobsOf, TEAM, type Job } from './team'
import type { Ask, Changes, DesignSet, Page, Presentation, Report, RunEvent, RunInfo } from './types'
import { Memory, timeAgo } from './ui'

const TABS = ['Team', 'Research', 'Changes', 'Preview', 'To do', 'Memory'] as const
type Tab = (typeof TABS)[number]

const took = (ms: number) => {
  const s = Math.max(1, Math.round(ms / 1000))
  return s < 60 ? `${s} s` : `${Math.round(s / 60)} min`
}

const ENDED = { doubts: 'Has doubts', needs: 'Needs more', stuck: 'Stuck' }

function JobRow({ job, office, waiting }: { job: Job; office: Office; waiting: boolean }) {
  const [open, setOpen] = useState(false)
  const live = job.state === 'working'
  const text = [job.result, job.more].filter(Boolean).join('\n\n')
  return (
    <li className="border-b border-line py-3">
      <button onClick={() => setOpen(!open)} aria-expanded={open} disabled={!text} className="flex w-full items-start gap-3 text-left">
        <Avatar office={office} role={job.role} id={job.id} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="font-medium">{job.name}</span>
            <span className={`ml-auto shrink-0 text-[12px] ${waiting ? 'font-medium text-bad' : live ? 'text-ok' : job.ended ? 'text-ink' : 'text-muted'}`}>
              {waiting ? 'Needs you' : live ? 'Working' : job.state === 'stopped' ? 'Stopped' : job.ended ? ENDED[job.ended] : took((job.endedAt ?? job.startedAt) - job.startedAt)}
            </span>
          </span>
          {job.task && <span className="line-clamp-2 text-[13px] break-words">{job.task}</span>}
          <span className="block truncate text-[12px] text-muted">{live ? job.doing : (job.result ?? '').replace(/[*`#]/g, '')}</span>
        </span>
      </button>
      {open && text && <div className="mt-2 ml-11 text-[13px]"><Answer text={text} /></div>}
    </li>
  )
}

function TeamTab({ run, events, asks, office, onTag }: { run?: RunInfo; events: RunEvent[]; asks: Ask[]; office: Office; onTag: (role: string) => void }) {
  const jobs = jobsOf(events, run?.status === 'running').reverse()
  if (!jobs.length)
    return (
      <ul className="px-3 py-2">
        {TEAM.map((t) => (
          <li key={t.role}>
            <button onClick={() => onTag(t.role)} title={`Write to ${capital(t.role)}`} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-panel2">
              <Avatar office={office} role={t.role} />
              <span className="min-w-0">
                <span className="block leading-tight">{capital(t.role)}</span>
                <span className="block truncate text-[12px] text-muted">{t.does}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    )
  const now = jobs.filter((j) => j.state === 'working')
  const done = jobs.filter((j) => j.state !== 'working')
  const list = (title: string, all: Job[]) =>
    all.length > 0 && (
      <>
        <h3 className="pt-4 text-[12px] text-muted">{title}</h3>
        <ul>{all.map((j) => <JobRow key={j.key} job={j} office={office} waiting={asks.some((a) => a.agentId === j.id)} />)}</ul>
      </>
    )
  return <div className="px-5 pb-6">{list('Now', now)}{list('Finished', done)}</div>
}

const site = (url: string) => {
  const u = new URL(url)
  return { host: u.hostname.replace(/^www\./, ''), path: decodeURI(u.pathname + u.search).replace(/\/$/, '') }
}

function ResearchTab({ path, runs, runId, stamp, office, onPresent, onNote }: {
  path: string
  runs: RunInfo[]
  runId?: string
  stamp: number
  office: Office
  onPresent: (p: Presentation) => void
  onNote: (note: string) => void
}) {
  const [reports, setReports] = useState<Report[] | null>(null)
  const [pages, setPages] = useState<Page[]>([])
  const [shows, setShows] = useState<Presentation[]>([])
  const [reading, setReading] = useState<string>()
  const close = useCallback(() => setReading(undefined), [])
  useEffect(() => {
    let stop = false
    const set = <T,>(f: (v: T) => void) => (v: T) => void (!stop && f(v))
    api.reports(path).then(set(setReports), () => !stop && setReports([]))
    api.presentations(path).then(set(setShows), () => {})
    if (runId) api.sources(runId).then(set(setPages), () => {})
    else setPages([])
    return () => {
      stop = true
    }
  }, [path, runId, stamp])
  if (!reports) return <p className="p-5 text-muted">Loading…</p>
  const all = findingsOf(reports, shows, (id) => runs.find((r) => r.id === id)?.prompt)
  if (!all.length && !pages.length)
    return <p className="p-5 text-[13px] text-muted">Nothing here yet. Choose Research under the message box, and what the team finds is kept here with its sources.</p>
  const open = all.find((f) => f.key === reading)
  const hosts = new Map<string, Page[]>()
  for (const p of pages) hosts.set(site(p.url).host, [...(hosts.get(site(p.url).host) ?? []), p])
  return (
    <div className="px-5 pb-6">
      <ul>
        {all.map((f) => (
          <li key={f.key} className="border-b border-line">
            <button onClick={() => (f.reports.length ? setReading(f.key) : onPresent(f.show!))} className="group w-full py-3 text-left">
              <span className="line-clamp-2 font-medium group-hover:underline">{f.title}</span>
              <span className="mt-0.5 block text-[12px] text-muted">{f.reports.length ? `${f.reports.length} ${f.reports.length === 1 ? 'report' : 'reports'}` : 'Presentation'}, {timeAgo(f.ts)}</span>
            </button>
          </li>
        ))}
      </ul>
      {pages.length > 0 && (
        <>
          <h3 className="pt-5 pb-1 text-[12px] text-muted">{pages.length} {pages.length === 1 ? 'page' : 'pages'} read in this chat</h3>
          {[...hosts].sort((a, b) => b[1].length - a[1].length).map(([host, list]) =>
            list.length === 1 ? (
              <a key={host} href={list[0].url} target="_blank" rel="noreferrer" title={list[0].url} className="flex gap-2 border-b border-line py-2 text-[13px] hover:underline">
                <span className="shrink-0">{host}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{site(list[0].url).path}</span>
              </a>
            ) : (
              <details key={host} className="border-b border-line py-2 text-[13px]">
                <summary className="flex list-none gap-2 hover:underline">
                  <span className="min-w-0 flex-1 truncate">{host}</span>
                  <span className="shrink-0 text-muted">{list.length} pages</span>
                </summary>
                {list.map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer" title={p.url} className="block truncate py-1 text-muted hover:underline">{site(p.url).path || '/'}</a>)}
              </details>
            ),
          )}
        </>
      )}
      {open && (
        <ReportView
          findings={open}
          office={office}
          onClose={close}
          onPresent={(p) => {
            close()
            onPresent(p)
          }}
          onAsk={(r) => {
            close()
            onNote(`@${r.role} about your report .orchestra/research/${r.id}: `)
          }}
        />
      )}
    </div>
  )
}

/** beside the chat: the office, and under it what the team does, finds, changes and remembers */
export function Panel({ path, runs, run, demo, events, asks, office, changes, onTag, onNote, onPresent, designs, onCompare }: {
  path: string
  /** all chats of this project */
  runs: RunInfo[]
  designs: DesignSet[]
  onCompare: (s: DesignSet) => void
  run?: RunInfo
  demo: boolean
  events: RunEvent[]
  asks: Ask[]
  office: Office
  changes: Changes | null
  onTag: (role: string) => void
  /** a comment on a line, for the message box */
  onNote: (note: string) => void
  onPresent: (p: Presentation) => void
}) {
  const [tab, setTab] = useState<Tab>('Team')
  const files = changes?.files ?? 0
  const stamp = events.filter((e) => e.kind === 'agent_stop' || e.kind === 'presentation' || e.url).length
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="max-h-[62%] w-full shrink-0 bg-wall" style={{ aspectRatio: `${COLS * TILE} / ${VIEW_H}` }}>
        <OfficeView office={office} onPick={onTag} />
      </div>
      <div role="tablist" className="flex h-11 shrink-0 gap-5 border-b border-line px-5">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px border-b-2 text-[13px] ${tab === t ? 'border-ink font-medium' : 'border-transparent text-muted hover:text-ink'}`}>
            {t}{t === 'Changes' && files > 0 && ` ${files}`}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-auto">
        {tab === 'Team' && <TeamTab run={run} events={events} asks={asks} office={office} onTag={onTag} />}
        {tab === 'Research' && <ResearchTab path={path} runs={runs} runId={demo ? undefined : run?.id} stamp={stamp} office={office} onPresent={onPresent} onNote={onNote} />}
        {tab === 'Changes' && (run && !demo ? <Diff runId={run.id} changes={changes} onNote={onNote} /> : <p className="p-5 text-[13px] text-muted">Open a chat to see what changed in the project.</p>)}
        {tab === 'Preview' && <PreviewTab key={path} path={path} stamp={stamp} onNote={onNote} designs={designs} onCompare={onCompare} />}
        {tab === 'To do' && <TodoTab key={path} path={path} onNote={onNote} />}
        {tab === 'Memory' && <Memory key={path + stamp} path={path} />}
      </div>
    </div>
  )
}

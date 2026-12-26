import { useEffect, useRef, useState } from 'react'
import { api, type Socket } from './api'
import { attach } from './Attachment'
import { Chat } from './Chat'
import { ChatHeader, type Option } from './ChatHeader'
import { Composer } from './Composer'
import type { Office } from './office/engine'
import { askOnce } from './notify'
import { Panel } from './Panel'
import { NEW } from './Sidebar'
import { statusOf, typingNow } from './team'
import { TeamTerminals } from './TeamTerminals'
import { PresentationView } from './PresentationView'
import { DesignsView } from './DesignsView'
import type { Ask, Changes, DesignSet, Mode, Presentation, Project, RunEvent, RunInfo } from './types'
import { AloneStatus, Ways, working } from './WorkAlone'
import { btn, btnPrimary, errorText, Log, Modal } from './ui'

const IDEAS = [
  ['Compare designs', 'Show me 3 different designs to choose from for '],
  ['Find bugs', '@reviewer look for real bugs in this project'],
  ['Write tests', '@tester add tests for the most important parts that have none'],
  ['Check security', '@security check this project for security holes'],
]

type View = 'Chat' | 'Log' | 'Terminal'

/** what is different in the project since its last commit */
function useChanges(run: RunInfo | undefined): Changes | null {
  const [changes, setChanges] = useState<Changes | null>(null)
  const id = run && run.id !== 'demo' ? run.id : undefined
  const live = run?.status === 'running'
  useEffect(() => {
    setChanges(null)
    if (!id) return
    let stop = false
    const tick = () => api.changes(id).then((c) => !stop && setChanges(c), () => {})
    tick()
    const t = live ? setInterval(tick, 4000) : undefined
    return () => {
      stop = true
      if (t) clearInterval(t)
    }
  }, [id, live])
  return changes
}

const MIN = 400
const savedWidth = () => Number(localStorage.getItem('panelWidth')) || 500

/** the line between the chat and the office. drag it, or use the arrow keys */
function Divider({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const set = (w: number) => onChange(Math.round(Math.max(MIN, Math.min(window.innerWidth * 0.6, w))))
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Office width"
      aria-valuenow={width}
      tabIndex={0}
      className="relative hidden w-px shrink-0 cursor-col-resize touch-none bg-line after:absolute after:inset-y-0 after:-inset-x-1.5 hover:bg-ink xl:block"
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(window.innerWidth - e.clientX)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') set(width + 24)
        if (e.key === 'ArrowRight') set(width - 24)
      }}
    />
  )
}

function DeleteChat({ run, onClose, onDone }: { run: RunInfo; onClose: () => void; onDone: () => void }) {
  const [err, setErr] = useState('')
  return (
    <Modal title="Delete this chat?" onClose={onClose}>
      <p className="mt-3">The conversation is gone for good. Your files stay as they are.</p>
      {err && <p className="mt-3 text-[13px] text-bad">{err}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button autoFocus className={btn} onClick={onClose}>Cancel</button>
        <button className={btnPrimary} onClick={() => api.remove(run.id).then(onDone, (e) => setErr(errorText(e)))}>Delete chat</button>
      </div>
    </Modal>
  )
}

export function ProjectView({ project, runs, events, asks, chat, onChat, officeFor, idle, jump, demoEvents, socket, onChanged, onMenu, onGithub }: {
  project: Project
  /** the chats of this project */
  runs: RunInfo[]
  events: Record<string, RunEvent[]>
  asks: Ask[]
  /** the open chat, or NEW */
  chat: string
  onChat: (id: string) => void
  officeFor: (id: string) => Office
  idle: Office
  /** a message to show, found with the search */
  jump: { run: string; seq: number; inDetails: boolean } | null
  demoEvents: RunEvent[]
  socket: Socket
  onChanged: () => void
  onMenu: () => void
  onGithub: () => void
}) {
  const [view, setView] = useState<View>('Chat')
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [over, setOver] = useState(false)
  const [autoEdit, setAutoEdit] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hours, setHours] = useState(0)
  const [mode, setMode] = useState<Mode>('build')
  const [shown, setShown] = useState<Presentation | null>(null)
  const [sets, setSets] = useState<DesignSet[]>([])
  const [compare, setCompare] = useState<DesignSet | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [peek, setPeek] = useState(false)
  const [width, setWidth] = useState(savedWidth)
  const sending = useRef(false)
  useEffect(() => localStorage.setItem('panelWidth', String(width)), [width])
  useEffect(() => {
    setView('Chat')
    setError('')
  }, [chat])

  useEffect(() => {
    if (jump) setView('Chat')
  }, [jump])

  const run = runs.find((r) => r.id === chat)
  const demo = run?.id === 'demo'
  const office = !run || demo ? idle : officeFor(run.id)
  const evs = !run ? [] : demo ? demoEvents : (events[run.id] ?? [])
  const open = asks.filter((a) => a.runId === run?.id)
  const status = run && statusOf(run, evs, open)
  const changes = useChanges(run)
  const alone = working(run)
  const fail = (e: unknown) => setError(errorText(e))

  const present = (id: string) =>
    api.presentations(project.path).then((all) => {
      const p = all.find((x) => x.id === id)
      if (p) setShown(p)
      else setError('This presentation is not in the project any more.')
    }, fail)

  const add = async (list: File[]) => {
    setError('')
    for (const f of list) {
      try {
        if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} is too big (max 10 MB)`)
        const data = await new Promise<string>((ok, no) => {
          const r = new FileReader()
          r.onload = () => ok(String(r.result).split(',')[1] ?? '')
          r.onerror = () => no(new Error(`could not read ${f.name}`))
          r.readAsDataURL(f)
        })
        const { file } = await api.addFile(project.path, f.name, data)
        setFiles((all) => [...all, file])
      } catch (e) {
        fail(e)
      }
    }
  }

  const send = async () => {
    const text = attach(draft.trim(), files)
    if (!text || sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    askOnce()
    try {
      if (run) await api.message(run.id, text)
      else {
        const r = await api.start({ repo: project.path, prompt: text, permissionMode: autoEdit ? 'acceptEdits' : 'default', hours: hours || undefined, mode, cols: 110, rows: 32 })
        setHours(0)
        onChat(r.id)
      }
      setDraft('')
      setFiles([])
    } catch (e) {
      fail(e)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  // somebody finished a piece of work: there may be designs now
  const done = evs.findLast((e) => e.kind === 'agent_stop' || e.kind === 'turn_end')?.seq
  useEffect(() => {
    let stop = false
    api.designs(project.path).then((d) => !stop && setSets(d), () => {})
    return () => {
      stop = true
    }
  }, [project.path, done])
  /** designs made since you last wrote something, so it is your turn to choose */
  const asked = evs.findLast((e) => e.kind === 'message')?.ts ?? run?.createdAt
  const fresh = run && !demo && !status?.working && sets[0] && asked && sets[0].ts > asked ? sets[0] : undefined

  const tag = (role: string) => {
    setView('Chat')
    setPeek(false)
    setDraft((d) => (new RegExp(`@${role}\\b`, 'i').test(d) ? d : `${d}${d && !/\s$/.test(d) ? ' ' : ''}@${role} `))
  }

  const note = (text: string) => {
    setView('Chat')
    setPeek(false)
    setDraft((d) => `${d.trim() ? `${d.trimEnd()}\n` : ''}${text}`)
  }

  const options: Option[] = [
    ...(view !== 'Chat' ? [{ label: 'Back to the chat', onClick: () => setView('Chat') }] : []),
    ...(run && view !== 'Log' ? [{ label: 'Show the log', onClick: () => setView('Log') }] : []),
    ...(run && view !== 'Terminal' ? [{ label: 'Show the terminals', onClick: () => setView('Terminal') }] : []),
    project.isGit ? { label: 'GitHub', onClick: onGithub } : { label: 'Set up git', onClick: () => void api.enableGit(project.path).then(onChanged, fail) },
    ...(run && !demo ? [{ label: 'Delete chat', onClick: () => setDeleting(true), bad: true }] : []),
  ]

  return (
    <main className="flex min-w-0 flex-1">
      <section
        className="relative flex min-w-0 flex-1 flex-col"
        onDragOver={(e) => {
          if (demo || !e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (!demo) void add([...e.dataTransfer.files])
        }}
      >
        {over && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-bg/85 font-medium">Drop pictures or PDFs here</div>}
        <ChatHeader
          project={project.name}
          title={run?.prompt ?? 'New chat'}
          typing={status?.working ? typingNow(evs, open).map((t) => t.name) : []}
          waiting={open.length > 0}
          options={options}
          onMenu={onMenu}
          onPanel={() => setPeek(true)}
        >
          {view !== 'Chat' && <button onClick={() => setView('Chat')} className={btn}>Back to the chat</button>}
          {run && !demo && run.status === 'running' && (status?.working || open.length > 0) && <button onClick={() => void api.stop(run.id).catch(fail)} className={btn}>Stop</button>}
        </ChatHeader>

        <div className={`min-h-0 flex-1 ${view === 'Terminal' ? 'bg-term' : ''}`}>
          {view === 'Chat' && (
            <Chat
              key={run?.id ?? NEW}
              project={project.path}
              events={evs}
              asks={open}
              office={office}
              working={!!status?.working}
              started={!!run && !demo}
              stuck={status?.needs === 'Terminal'}
              onTerminal={() => setView('Terminal')}
              onPresent={present}
              jump={jump?.run === run?.id ? jump : null}
            />
          )}
          {run && view === 'Log' && <Log events={evs} />}
          {run && view === 'Terminal' && <TeamTerminals key={run.id} runId={run.id} events={evs} office={office} socket={socket} demo={demo} />}
        </div>
        {error && <p className="mx-auto w-full max-w-[780px] shrink-0 px-5 py-2 text-[13px] text-bad">{error}</p>}
        {view === 'Chat' && !demo && (
          <Composer
            office={office}
            value={draft}
            onChange={setDraft}
            onSend={send}
            busy={busy}
            files={files}
            project={project.path}
            onFiles={add}
            onRemoveFile={(f) => setFiles((all) => all.filter((x) => x !== f))}
            disabled={open.length > 0}
            placeholder={open.length ? 'Answer above first' : hours && mode === 'research' ? 'What should they look into?' : 'Message the team, @ to pick someone'}
            footer={
              !alone && (
                <>
                  <Ways
                    key={run?.id ?? NEW}
                    started={!!run}
                    hours={run ? 0 : hours}
                    mode={mode}
                    onHours={(h, m) => {
                      if (run) return void (h && api.auto(run.id, h, m).catch(fail))
                      setHours(h)
                      setMode(m)
                    }}
                  />
                  {!run && !hours && (
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted" title="In your project folder. They still ask before they run commands.">
                      <input type="checkbox" checked={autoEdit} onChange={(e) => setAutoEdit(e.target.checked)} className="accent-mine" />
                      Edit files without asking
                    </label>
                  )}
                </>
              )
            }
          >
            {fresh && (
              <div className="mb-3 flex items-center gap-4 text-[14px]">
                <span className="min-w-0 flex-1">{fresh.designs.length} designs are ready to compare.</span>
                <button type="button" className={btnPrimary} onClick={() => setCompare(fresh)}>Compare</button>
              </div>
            )}
            {alone && <AloneStatus run={run!} onFinish={() => void api.auto(run!.id, 0).catch(fail)} />}
            {!run && !draft && !hours && (
              <div className="mb-3 flex flex-wrap gap-2">
                {IDEAS.map(([label, text]) => (
                  <button key={label} type="button" onClick={() => setDraft(text)} className="rounded-full border border-line px-3 py-1 text-[13px] hover:border-ink">{label}</button>
                ))}
              </div>
            )}
          </Composer>
        )}
      </section>

      <Divider width={width} onChange={setWidth} />
      {peek && <div className="fixed inset-0 z-30 bg-black/40 xl:hidden" onClick={() => setPeek(false)} />}
      <aside
        aria-label="The team"
        className={`w-(--panel) shrink-0 bg-bg max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:max-w-[92vw] ${peek ? '' : 'max-xl:hidden'}`}
        style={{ '--panel': `${width}px` } as React.CSSProperties}
      >
        <Panel key={project.path} path={project.path} runs={runs} run={run} demo={demo} events={evs} asks={open} office={office} changes={changes} onTag={tag} onNote={note} onPresent={setShown} designs={sets} onCompare={setCompare} />
      </aside>

      {deleting && run && (
        <DeleteChat
          run={run}
          onClose={() => setDeleting(false)}
          onDone={() => {
            setDeleting(false)
            onChat(NEW)
            onChanged()
          }}
        />
      )}
      {compare && (
        <DesignsView
          set={compare}
          onClose={() => setCompare(null)}
          onPick={(d) => {
            setCompare(null)
            note(`I choose "${d.title}" (${d.file}). Build it in the project.`)
          }}
        />
      )}
      {shown && (
        <PresentationView
          presentation={shown}
          office={office}
          onClose={() => setShown(null)}
          onLater={(text) => api.changeTodo(project.path, 'add', text)}
          onIdea={(text) => {
            setShown(null)
            setView('Chat')
            setDraft(text)
          }}
        />
      )}
    </main>
  )
}

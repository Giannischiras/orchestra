import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Socket } from './api'
import { attach } from './Attachment'
import { Chat, NOW } from './Chat'
import { ChatHeader, type Option } from './ChatHeader'
import { Composer } from './Composer'
import type { Office } from './office/engine'
import { askOnce } from './notify'
import { NEW, windowFor, type Insets } from './mapLayout'
import { Panel, TABS, type Tab } from './Panel'
import { statusOf, typingNow } from './team'
import { TeamTerminal } from './TeamTerminals'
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

type View = 'Chat' | 'Log'
/** the chat in the corner: a bar, a window, or a wide window to read in */
export type DockSize = 'bar' | 'open' | 'wide'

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

const MIN = 340

/** the right edge of the panel. drag it, or use the arrow keys */
function Divider({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const set = (w: number) => onChange(Math.round(Math.max(MIN, Math.min(window.innerWidth * 0.6, w))))
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Panel width"
      aria-valuenow={width}
      tabIndex={0}
      className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none hover:bg-line"
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e.clientX)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') set(width + 24)
        if (e.key === 'ArrowLeft') set(width - 24)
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

/** everything about the open project, on top of the map: its tools on the left, a terminal in the middle, the chat in the corner */
export function ProjectView({ project, runs, events, asks, chat, isNew, onChat, officeFor, idle, jump, focus, onFocus, dock, onDock, tab, onTab, width, onWidth, insets, size, demoEvents, socket, onChanged, onHome, onGithub }: {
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
  onHome: () => void
  isNew: (id: string) => boolean
  /** whose terminal is open */
  focus?: string
  onFocus: (id?: string) => void
  dock: DockSize
  onDock: (d: DockSize) => void
  tab: Tab | null
  onTab: (t: Tab | null) => void
  width: number
  onWidth: (w: number) => void
  insets: Insets
  /** of the window */
  size: { w: number; h: number }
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
  const [shown, setShown] = useState<{ p: Presentation; of?: string } | null>(null)
  const [sets, setSets] = useState<DesignSet[]>([])
  const [compare, setCompare] = useState<DesignSet | null>(null)
  const [deleting, setDeleting] = useState(false)
  const sending = useRef(false)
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

  // an older version kept them in the project, under an id
  const present = (id: string) =>
    id === NOW
      ? api.presentation(chat).then((p) => setShown({ p, of: chat }), fail)
      : api.presentations(project.path).then((all) => {
          const p = all.find((x) => x.id === id)
          if (p) setShown({ p })
          else setError('This presentation is not in the project any more.')
        }, fail)

  // it opens by itself once, when it is ready or when you come back to the chat
  const waits = run?.presents ? run.id : undefined
  useEffect(() => {
    if (!waits) return
    let stop = false
    api.presentation(waits).then((p) => !stop && setShown({ p, of: waits }), () => {})
    return () => {
      stop = true
    }
  }, [waits])
  const hide = useCallback(() => setShown(null), [])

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

  /** what is in the message box, or what you wrote to somebody in their terminal */
  const send = async (direct?: string): Promise<boolean> => {
    const text = direct ?? attach(draft.trim(), files)
    if (!text || sending.current) return false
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
      if (!direct) {
        setDraft('')
        setFiles([])
      }
      return true
    } catch (e) {
      fail(e)
      if (direct) onDock('open') // that is where the reason stands
      return false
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
    onDock(dock === 'wide' ? 'wide' : 'open')
    setDraft((d) => (new RegExp(`@${role}\\b`, 'i').test(d) ? d : `${d}${d && !/\s$/.test(d) ? ' ' : ''}@${role} `))
  }

  const note = (text: string) => {
    setView('Chat')
    onDock(dock === 'wide' ? 'wide' : 'open')
    setDraft((d) => `${d.trim() ? `${d.trimEnd()}\n` : ''}${text}`)
  }

  const options: Option[] = [
    ...(view !== 'Chat' ? [{ label: 'Back to the chat', onClick: () => setView('Chat') }] : []),
    ...(run && view !== 'Log' ? [{ label: 'Show the log', onClick: () => setView('Log') }] : []),
    ...(run ? [{ label: 'Show the terminal', onClick: () => onFocus('main') }] : []),
    project.isGit ? { label: 'GitHub', onClick: onGithub } : { label: 'Set up git', onClick: () => void api.enableGit(project.path).then(onChanged, fail) },
    ...(run && !demo ? [{ label: 'Delete chat', onClick: () => setDeleting(true), bad: true }] : []),
  ]

  const changed = changes?.files ?? 0
  const closeTerminal = useCallback(() => onFocus(undefined), [onFocus])

  return (
    <>
      <div className="absolute left-3 z-20 flex items-center gap-4 rounded-lg border border-line bg-side px-3" style={{ top: 60, maxWidth: `calc(100vw - 24px)` }}>
        <button onClick={onHome} className="shrink-0 py-2 text-[13px] text-muted hover:text-ink">All projects</button>
        <h1 className="truncate font-semibold" title={project.path}>{project.name}</h1>
        <div role="tablist" aria-label="About the project" className="flex gap-4 overflow-x-auto">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => onTab(tab === t ? null : t)} className={`shrink-0 border-b-2 py-2 text-[13px] ${tab === t ? 'border-link font-medium' : 'border-transparent text-muted hover:text-ink'}`}>
              {t}{t === 'Changes' && changed > 0 && ` ${changed}`}
            </button>
          ))}
        </div>
      </div>

      {tab && (
        <aside aria-label={tab} className="absolute bottom-3 left-3 z-10 max-w-[calc(100vw-24px)] overflow-hidden rounded-lg border border-line bg-bg" style={{ top: 108, width }}>
          <Panel key={project.path} tab={tab} path={project.path} runs={runs} run={run} demo={demo} events={evs} asks={open} office={office} changes={changes} onTag={tag} onNote={note} onPresent={(p) => setShown({ p })} designs={sets} onCompare={setCompare} />
          <Divider width={width} onChange={onWidth} />
        </aside>
      )}

      {focus && (run || focus !== 'main') && <TeamTerminal runId={run?.id} picked={focus} onPick={onFocus} events={evs} asks={open} office={office} socket={socket} demo={demo} onSay={send} onClose={closeTerminal} at={windowFor(size.w, size.h, insets)} />}

      <section
        aria-label="Chat"
        className={`absolute right-3 z-20 flex max-w-[calc(100vw-24px)] flex-col overflow-hidden border border-line bg-bg shadow-(--shade) ${dock === 'bar' ? 'bottom-0 w-80 rounded-t-2xl border-b-0' : dock === 'wide' ? 'top-15 bottom-3 w-[760px] rounded-xl' : 'bottom-3 h-[min(640px,calc(100%-72px))] w-[400px] rounded-xl'}`}
        onDragOver={(e) => {
          if (demo || dock === 'bar' || !e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as HTMLElement) && setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (!demo && dock !== 'bar') void add([...e.dataTransfer.files])
        }}
      >
        {over && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-bg/85 font-medium">Drop pictures or PDFs here</div>}
        <ChatHeader
          office={office}
          title={run?.prompt || (run ? 'Ready when you are' : 'Write to start a chat')}
          typing={status?.working ? typingNow(evs, open) : []}
          waiting={open.length > 0 || status?.needs === 'Terminal'}
          options={options}
          chats={[...runs].reverse().map((r) => {
            const s = statusOf(r, r.id === 'demo' ? demoEvents : (events[r.id] ?? []), asks.filter((a) => a.runId === r.id))
            return { id: r.id, title: r.prompt || 'New chat', on: r.id === run?.id, state: s.needs ? 'Needs you' : s.working ? 'Working' : isNew(r.id) ? 'New' : '' }
          })}
          onChat={onChat}
          size={dock}
          onSize={onDock}
        />
        <div className={dock === 'bar' ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
        {(view !== 'Chat' || (run && !demo && run.status === 'running' && (status?.working || open.length > 0))) && (
          <div className="flex shrink-0 gap-2 border-b border-line px-3 py-2">
            {view !== 'Chat' && <button onClick={() => setView('Chat')} className={btn}>Back to the chat</button>}
            {run && !demo && run.status === 'running' && (status?.working || open.length > 0) && <button onClick={() => void api.stop(run.id).catch(fail)} className={btn}>Stop the team</button>}
          </div>
        )}

        <div className="min-h-0 flex-1">
          {view === 'Chat' && (
            <Chat
              key={run?.id ?? NEW}
              project={project.path}
              events={evs}
              asks={open}
              office={office}
              working={!!status?.working}
              started={!!run?.prompt && !demo}
              stuck={status?.needs === 'Terminal'}
              onTerminal={() => onFocus('main')}
              onPresent={present}
              presents={!!run?.presents}
              jump={jump?.run === run?.id ? jump : null}
            />
          )}
          {run && view === 'Log' && <Log events={evs} />}
        </div>
        {error && <p className="mx-auto w-full max-w-[780px] shrink-0 px-5 py-2 text-[13px] text-bad">{error}</p>}
        {view === 'Chat' && !demo && (
          <Composer
            office={office}
            value={draft}
            onChange={setDraft}
            onSend={() => void send()}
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
        </div>
      </section>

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
          presentation={shown.p}
          path={project.path}
          onClose={hide}
          onOk={shown.of ? () => api.dropPresentation(shown.of!) : undefined}
        />
      )}
    </>
  )
}

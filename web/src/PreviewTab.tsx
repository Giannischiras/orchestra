import { useEffect, useState } from 'react'
import { api } from './api'
import type { DesignSet, Preview, PreviewWay } from './types'
import { btn, btnPrimary, errorText } from './ui'

/** the program the team is building, running beside the chat */
export function PreviewTab({ path, stamp, onNote, designs, onCompare }: {
  path: string
  /** changes when somebody finished something */
  stamp: number
  onNote: (note: string) => void
  designs: DesignSet[]
  onCompare: (s: DesignSet) => void
}) {
  const [ways, setWays] = useState<PreviewWay[] | null>(null)
  const [now, setNow] = useState<Preview | null>(null)
  const [err, setErr] = useState('')
  const [big, setBig] = useState(false)
  const [again, setAgain] = useState(0)
  const show = (r: { ways: PreviewWay[]; now: Preview | null }) => {
    setWays(r.ways)
    setNow(r.now)
  }
  const fail = (e: unknown) => setErr(errorText(e))
  const state = now?.state
  useEffect(() => {
    let stop = false
    const look = () => api.preview(path).then((r) => !stop && show(r), (e) => !stop && fail(e))
    look()
    const t = setInterval(look, state === 'starting' ? 700 : 4000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [path, stamp, state])
  useEffect(() => {
    if (!big) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [big])

  const start = (id: string) => {
    setErr('')
    api.startPreview(path, id).then(show, fail)
  }
  const stop = () => {
    setBig(false)
    api.stopPreview(path).then(show, fail)
  }

  if (!ways) return <p className="p-5 text-[13px] text-muted">{err || 'Loading…'}</p>
  if (!now)
    return (
      <div className="px-5 py-4 text-[13px]">
        {ways.length ? (
          <>
            <p className="text-muted">See what the team is building. It runs on this computer, like in your own terminal.</p>
            <ul className="mt-3">
              {ways.map((w) => (
                <li key={w.id} className="flex items-center gap-3 border-t border-line py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{w.label}</span>
                    {(w.problem || w.does) && <span className="block break-words text-muted">{w.problem ?? w.does}</span>}
                  </span>
                  <button className={btnPrimary} disabled={!!w.problem} onClick={() => start(w.id)}>{w.does ? 'Run' : 'Open'}</button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-muted">Nothing to show yet. A web page (index.html) or a dev or start script in package.json can be opened here.</p>
        )}
        {designs.length > 0 && (
          <>
            <h3 className="mt-6 text-muted">Designs the team made to choose from</h3>
            <ul className="mt-2">
              {designs.map((s) => (
                <li key={s.topic} className="flex items-center gap-3 border-t border-line py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium first-letter:uppercase">{s.topic.replace(/[-_]/g, ' ')}</span>
                    <span className="block truncate text-muted">{s.designs.map((d) => d.title).join(', ')}</span>
                  </span>
                  <button className={btn} onClick={() => onCompare(s)}>Compare</button>
                </li>
              ))}
            </ul>
          </>
        )}
        {err && <p className="mt-3 text-bad">{err}</p>}
      </div>
    )

  const log = now.log.trim().split('\n').slice(-40).join('\n')
  return (
    <div className={big ? 'fixed inset-0 z-50 flex flex-col bg-bg' : 'flex h-full flex-col'}>
      <div className="flex shrink-0 items-center gap-4 px-5 py-2 text-[13px]">
        <span className="min-w-0 flex-1 truncate text-muted" title={now.label}>{now.state === 'starting' ? 'Starting…' : now.state === 'failed' ? 'It stopped' : now.url?.replace(/^https?:\/\//, '')}</span>
        {now.url && (
          <>
            <button className="hover:underline" onClick={() => setAgain(again + 1)}>Reload</button>
            <button className="hover:underline" onClick={() => setBig(!big)}>{big ? 'Smaller' : 'Larger'}</button>
            <a className="hover:underline" href={now.url} target="_blank" rel="noreferrer">Browser</a>
          </>
        )}
        <button className="hover:underline" onClick={stop}>{now.state === 'failed' ? 'Close' : 'Stop'}</button>
      </div>
      {now.url ? (
        <iframe
          key={`${now.url}${again}${now.pages ? stamp : ''}`}
          src={now.url}
          title="Preview"
          // it has its own address, so it cannot reach this page
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
          className="min-h-0 w-full flex-1 border-t border-line bg-white"
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto border-t border-line px-5 py-3">
          <pre className="font-mono text-[12px] leading-relaxed break-words whitespace-pre-wrap">{log || now.label}</pre>
          {now.state === 'failed' && (
            <div className="mt-4 flex gap-2">
              <button className={btn} onClick={() => start(now.way)}>Try again</button>
              <button className={btnPrimary} onClick={() => onNote(`\`${now.label}\` stopped. Find out why and fix it:\n${log.slice(-1500)}`)}>Ask the team to fix it</button>
            </div>
          )}
        </div>
      )}
      {err && <p className="px-5 py-2 text-[13px] text-bad">{err}</p>}
    </div>
  )
}

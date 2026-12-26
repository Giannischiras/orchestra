import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { parsePatch, type FilePatch, type Line } from './patch'
import type { Changes } from './types'
import { btn, btnPrimary, errorText } from './ui'

const MAX_LINES = 1500
const LOOK = { same: '', added: 'bg-ok/10', removed: 'bg-bad/10' }

function Note({ onAdd, onClose }: { onAdd: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const add = () => text.trim() && onAdd(text.trim())
  return (
    <div className="sticky left-0 border-y border-line bg-bg px-5 py-3 font-sans text-[13px]">
      <textarea
        autoFocus
        rows={2}
        value={text}
        aria-label="Comment on this line"
        placeholder="What should change here?"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') onClose()
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            add()
          }
        }}
        className="field-sizing-content w-full resize-none rounded-md border border-line bg-transparent px-3 py-2 outline-none placeholder:text-muted focus:border-muted"
      />
      <div className="mt-2 flex justify-end gap-2">
        <button className={btn} onClick={onClose}>Cancel</button>
        <button className={btnPrimary} disabled={!text.trim()} onClick={add}>Add to message</button>
      </div>
    </div>
  )
}

function File({ f, first, onNote }: { f: FilePatch; first: boolean; onNote: (note: string) => void }) {
  const [open, setOpen] = useState(first)
  const [at, setAt] = useState<Line | null>(null)
  let left = MAX_LINES
  const slash = f.file.lastIndexOf('/') + 1
  return (
    <li className="border-b border-line">
      <button aria-expanded={open} onClick={() => setOpen(!open)} title={f.file} className="flex w-full items-baseline gap-3 px-5 py-2.5 text-left text-[13px] hover:bg-panel2">
        <span className="shrink-0 font-medium">{f.file.slice(slash)}</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{f.file.slice(0, slash).replace(/\/$/, '')}</span>
        {f.added > 0 && <span className="text-ok">+{f.added}</span>}
        {f.removed > 0 && <span className="text-bad">−{f.removed}</span>}
      </button>
      {open && !f.parts.length && <p className="px-5 pb-3 text-[13px] text-muted">{f.note ?? 'No lines to show.'}</p>}
      {open && f.parts.length > 0 && (
        <div className="overflow-x-auto pb-3 font-mono text-[12px] leading-[1.6]">
          <div className="w-max min-w-full">
            {f.parts.map((part, i) => {
              const lines = part.slice(0, Math.max(0, left))
              left -= lines.length
              return (
                <div key={i} className={i ? 'mt-2 border-t border-dashed border-line pt-2' : ''}>
                  {lines.map((l, j) => (
                    <div key={j}>
                      <button onClick={() => setAt(at === l ? null : l)} title="Comment on this line" className={`flex w-full text-left whitespace-pre hover:bg-panel2 ${LOOK[l.kind]}`}>
                        <span className="w-12 shrink-0 pr-3 text-right text-muted select-none">{l.n}</span>
                        <span className={`w-4 shrink-0 select-none ${l.kind === 'added' ? 'text-ok' : 'text-bad'}`}>{l.kind === 'added' ? '+' : l.kind === 'removed' ? '−' : ''}</span>
                        <span className="pr-5">{l.text || ' '}</span>
                      </button>
                      {at === l && (
                        <Note
                          onClose={() => setAt(null)}
                          onAdd={(text) => {
                            setAt(null)
                            const code = l.text.trim().replaceAll('`', "'").slice(0, 120)
                            onNote(`${f.file}, line ${l.n}${l.kind === 'removed' ? ' (removed)' : ''}${code ? `, \`${code}\`` : ''}: ${text}`)
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )
            })}
            {left <= 0 && <p className="px-5 pt-2 font-sans text-muted">The rest of this file is not shown.</p>}
          </div>
        </div>
      )}
    </li>
  )
}

/** what is different since the last commit. A click on a line writes a comment for the team */
export function Diff({ runId, changes, onNote }: { runId: string; changes: Changes | null; onNote: (note: string) => void }) {
  const [diff, setDiff] = useState<string>()
  const [err, setErr] = useState('')
  const stamp = JSON.stringify(changes)
  useEffect(() => {
    let stop = false
    api.diff(runId).then((r) => !stop && setDiff(r.diff), (e) => !stop && setErr(errorText(e)))
    return () => {
      stop = true
    }
  }, [runId, stamp])
  const files = useMemo(() => parsePatch(diff ?? ''), [diff])
  if (err) return <p className="p-5 text-[13px] text-bad">{err}</p>
  if (!changes || diff === undefined) return <p className="p-5 text-[13px] text-muted">Loading…</p>
  if (!files.length) return <p className="p-5 text-[13px] text-muted">Nothing has changed since the last commit.</p>
  return (
    <>
      <p className="px-5 pt-4 pb-2 text-[12px] text-muted">Since the last commit. Click a line to tell the team what to change.</p>
      <ul>{files.map((f) => <File key={f.file} f={f} first={files.length === 1} onNote={onNote} />)}</ul>
    </>
  )
}

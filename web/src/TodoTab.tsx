import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import type { Todo, TodoOp } from './types'
import { btn, btnPrimary, errorText } from './ui'

/** what is still to be done. You and the team write in the same list */
export function TodoTab({ path, onNote }: { path: string; onNote: (note: string) => void }) {
  const [list, setList] = useState<Todo[] | null>(null)
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const fail = useCallback((e: unknown) => setErr(errorText(e)), [])
  useEffect(() => {
    let stop = false
    const look = () => api.todo(path).then((l) => !stop && setList(l), (e) => !stop && fail(e))
    look()
    const t = setInterval(look, 4000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [path, fail])
  const change = (op: TodoOp, item: string) => {
    setErr('')
    return api.changeTodo(path, op, item).then(setList, fail)
  }
  if (!list) return <p className="p-5 text-[13px] text-muted">{err || 'Loading…'}</p>
  const open = list.filter((t) => !t.done)
  const done = list.filter((t) => t.done)
  return (
    <div className="px-5 py-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          void change('add', text)
          setText('')
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          aria-label="Something to do"
          placeholder="Something to do later"
          className="min-w-0 flex-1 rounded-lg border border-line bg-transparent px-3 py-1.5 outline-none placeholder:text-muted focus:border-muted"
        />
        <button className={btn} disabled={!text.trim()}>Add</button>
      </form>
      {err && <p className="mt-2 text-[13px] text-bad">{err}</p>}
      {!list.length && <p className="mt-4 text-[13px] text-muted">Write down what comes to mind. The team can take it from here one by one, and adds what you leave for later in the chat.</p>}
      <ul className="mt-3">
        {open.map((t, i) => (
          <li key={t.text} className="group flex items-start gap-3 border-b border-line py-2.5">
            <input type="checkbox" checked={false} onChange={() => void change('tick', t.text)} aria-label={`Done: ${t.text}`} className="mt-1 accent-mine" />
            <span className="min-w-0 flex-1 break-words">{t.text}</span>
            <span className="flex shrink-0 gap-3 pt-0.5 text-[13px]">
              <span className="flex gap-3 text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                <button className="hover:text-ink hover:underline" onClick={() => void change('remove', t.text)}>Remove</button>
                {i > 0 && <button className="hover:text-ink hover:underline" onClick={() => void change('first', t.text)}>To the top</button>}
              </span>
              <button className="hover:underline" onClick={() => onNote(`Do this from the to-do list: ${t.text}`)}>Do it</button>
            </span>
          </li>
        ))}
      </ul>
      {open.length > 1 && <button className={`mt-4 ${btnPrimary}`} onClick={() => onNote('Work through the to-do list, from the top.')}>Do them all</button>}
      {done.length > 0 && (
        <details className="mt-5 text-[13px] text-muted">
          <summary>{done.length} done</summary>
          <ul className="mt-1">
            {done.map((t) => (
              <li key={t.text} className="flex items-start gap-3 py-1.5">
                <input type="checkbox" checked onChange={() => void change('untick', t.text)} aria-label={`Not done: ${t.text}`} className="mt-0.5 accent-mine" />
                <span className="min-w-0 flex-1 break-words">{t.text}</span>
                <button className="hover:text-ink hover:underline" onClick={() => void change('remove', t.text)}>Remove</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

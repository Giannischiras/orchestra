import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Attachment } from './Attachment'
import { Avatar } from './Avatar'
import type { Office } from './office/engine'
import { capital, TEAM } from './team'

/** the message box. typing @ opens the list of people to tag */
export function Composer({ office, value, onChange, onSend, busy, disabled, placeholder, files, onFiles, project, onRemoveFile, children, footer }: {
  office: Office
  value: string
  onChange: (v: string) => void
  onSend: () => void
  busy: boolean
  disabled?: boolean
  placeholder: string
  /** pictures and PDFs that go with the message */
  files: string[]
  project: string
  onFiles: (f: File[]) => void
  onRemoveFile: (f: string) => void
  children?: React.ReactNode
  /** under the box: how the team works on it */
  footer?: React.ReactNode
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const moveTo = useRef<number | null>(null)
  const [caret, setCaret] = useState(0)
  const [at, setAt] = useState(0)
  const [closed, setClosed] = useState(false)

  const typed = closed ? null : value.slice(0, caret).match(/(^|\s)@(\w*)$/)
  const options = typed ? TEAM.filter((t) => t.role.startsWith(typed[2].toLowerCase())) : []
  const current = Math.min(at, options.length - 1)

  const choose = (role: string) => {
    const start = caret - (typed?.[2].length ?? 0)
    const next = `${value.slice(0, start)}${role} ${value.slice(caret).replace(/^ /, '')}`
    onChange(next)
    const pos = start + role.length + 1
    setCaret(pos)
    moveTo.current = pos
  }
  // before the next key arrives, or fast typing lands in the wrong place
  useLayoutEffect(() => {
    if (moveTo.current === null) return
    box.current?.focus()
    box.current?.setSelectionRange(moveTo.current, moveTo.current)
    moveTo.current = null
  }, [value])

  // a click on a person in the office adds a tag from outside: carry on writing after it
  useEffect(() => {
    if (document.activeElement !== box.current) box.current?.focus()
  }, [value])

  return (
    <form
      className="relative mx-auto w-full max-w-[780px] shrink-0 px-3 pt-1 pb-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSend()
      }}
    >
      {options.length > 0 && (
        <ul id="tags" role="listbox" aria-label="Tag someone" className="absolute right-4 bottom-full left-4 mb-1 max-h-80 overflow-auto rounded-xl border border-line bg-bg py-1">
          {options.map((t, i) => (
            <li
              key={t.role}
              id={`tag-${t.role}`}
              role="option"
              aria-selected={i === current}
              className={`flex cursor-pointer items-center gap-3 px-3 py-1.5 ${i === current ? 'bg-panel2' : ''}`}
              onMouseEnter={() => setAt(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                choose(t.role)
              }}
            >
              <Avatar office={office} role={t.role} size={24} />
              <span className="font-medium">{capital(t.role)}</span>
              <span className="truncate text-[13px] text-muted">{t.does}</span>
            </li>
          ))}
        </ul>
      )}
      {children}
      {files.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f} className="flex items-end gap-1.5">
              <Attachment project={project} file={f} small />
              <button type="button" onClick={() => onRemoveFile(f)} className="text-[12px] text-muted hover:text-ink">Remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2 rounded-[22px] border border-line p-1.5 pl-4 focus-within:border-muted">
        <textarea
          ref={box}
          aria-label="Message the team"
          aria-autocomplete="list"
          aria-controls="tags"
          aria-activedescendant={options[current] ? `tag-${options[current].role}` : undefined}
          value={value}
          rows={1}
          disabled={disabled}
          placeholder={placeholder}
          className="field-sizing-content max-h-48 min-w-0 flex-1 resize-none self-center bg-transparent outline-none placeholder:text-muted"
          onChange={(e) => {
            onChange(e.target.value)
            setCaret(e.target.selectionStart)
            setClosed(false)
            setAt(0)
          }}
          onPaste={(e) => {
            const pasted = [...e.clipboardData.files]
            if (!pasted.length) return
            e.preventDefault()
            onFiles(pasted)
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (options.length) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                return setAt((current + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                return choose(options[current].role)
              }
              if (e.key === 'Escape') return setClosed(true)
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              onSend()
            }
          }}
        />
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept="image/png,image/jpeg,image/gif,image/webp,application/pdf"
          onChange={(e) => {
            onFiles([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <button type="button" onClick={() => picker.current?.click()} disabled={disabled} className="h-8 shrink-0 px-2 text-[13px] text-muted hover:text-ink">Attach</button>
        <button type="submit" aria-label="Send" disabled={busy || disabled || (!value.trim() && !files.length)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-mine text-white disabled:bg-line">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" /></svg>
        </button>
      </div>
      {footer && <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">{footer}</div>}
    </form>
  )
}

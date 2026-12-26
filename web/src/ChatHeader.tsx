import { useEffect, useState } from 'react'

function typingText(names: string[]) {
  if (names.length === 1) return `${names[0]} is typing…`
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`
  return `${names.length} people are typing…`
}

export interface Option {
  label: string
  onClick: () => void
  bad?: boolean
}

/** which chat this is, who is typing, and the few things you can do with it */
export function ChatHeader({ project, title, typing, waiting, options, onMenu, onPanel, children }: {
  project: string
  title: string
  typing: string[]
  waiting: boolean
  options: Option[]
  /** narrow windows only: the project list and the office open on top */
  onMenu: () => void
  onPanel: () => void
  children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  const small = 'shrink-0 text-[13px] text-muted hover:text-ink'
  return (
    <header className="relative flex h-14 shrink-0 items-center gap-4 border-b border-line px-5">
      <button onClick={onMenu} className={`${small} lg:hidden`}>Projects</button>
      <div className="min-w-0 flex-1">
        <h1 className="truncate leading-tight font-semibold" title={title}>{title}</h1>
        <p className={`truncate text-[12px] ${waiting ? 'text-bad' : 'text-muted'}`}>{waiting ? 'Waiting for your answer' : typing.length ? typingText(typing) : project}</p>
      </div>
      {children}
      <button onClick={onPanel} className={`${small} xl:hidden`}>Office</button>
      {options.length > 0 && (
        <button onClick={() => setOpen(!open)} aria-label="Options" aria-expanded={open} className="-mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-panel2">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden><circle cx="3.5" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="14.5" cy="9" r="1.6" /></svg>
        </button>
      )}
      {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />}
      {open && (
        <ul className="absolute top-full right-3 z-20 -mt-1 rounded-xl border border-line bg-bg py-1.5">
          {options.map((o) => (
            <li key={o.label}>
              <button
                onClick={() => {
                  setOpen(false)
                  o.onClick()
                }}
                className={`w-full px-4 py-1.5 text-left hover:bg-panel2 ${o.bad ? 'text-bad' : ''}`}
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </header>
  )
}

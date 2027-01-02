import { useEffect, useState } from 'react'
import { Avatar } from './Avatar'
import type { Office } from './office/engine'
import { NEW } from './mapLayout'
import type { DockSize } from './ProjectView'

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

const USUAL = ['orchestrator', 'designer', 'coder', 'reviewer'].map((role) => ({ id: '', role }))

const round = 'grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-line hover:text-ink'
const Icon = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>

/** the top of the chat: which one it is, the others of this project, and how large it is */
export function ChatHeader({ office, title, typing, waiting, options, chats, onChat, size, onSize }: {
  office: Office
  title: string
  typing: { id: string; role: string; name: string }[]
  waiting: boolean
  options: Option[]
  chats: { id: string; title: string; on: boolean; state: string }[]
  onChat: (id: string) => void
  size: DockSize
  onSize: (s: DockSize) => void
}) {
  const [open, setOpen] = useState<'chats' | 'options' | null>(null)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  const bar = size === 'bar'
  const names = typing.map((t) => t.name)
  // whoever works now looks out first, and the others fill the row
  const faces = [...typing, ...USUAL.filter((u) => !typing.some((t) => t.role === u.role))].slice(0, bar ? 4 : 3)
  const does = (f: () => void) => () => {
    setOpen(null)
    f()
  }
  const menu = 'absolute top-full z-20 -mt-1 max-h-96 overflow-auto rounded-xl border border-line bg-bg py-1.5 text-ink shadow-(--shade)'
  return (
    <header className={`dock-head relative flex shrink-0 items-center gap-1 pr-2 pl-3 ${bar ? 'h-15' : 'h-14 border-b border-line'} ${waiting ? 'needs' : typing.length ? 'working' : ''}`}>
      <button onClick={() => (bar ? onSize('open') : setOpen(open === 'chats' ? null : 'chats'))} aria-expanded={bar ? undefined : open === 'chats'} title={bar ? 'Open the chat with the team' : 'Other chats of this project'} className="flex h-full min-w-0 flex-1 items-center gap-3 text-left">
        <span className="faces" aria-hidden>{faces.map((f) => <Avatar key={f.role + f.id} office={office} role={f.role} id={f.id} size={bar ? 34 : 28} />)}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[15px] leading-tight font-semibold">Agents Team</span>
            {!bar && <span className="shrink-0 text-muted"><Icon d="M5 6.5 8 9.5l3-3" /></span>}
          </span>
          <span className={`block truncate text-[12px] leading-snug ${waiting ? 'font-medium text-amber' : typing.length ? 'text-link' : 'text-muted'}`}>{waiting ? 'Waiting for your answer' : names.length ? typingText(names) : title}</span>
        </span>
      </button>
      {!bar && options.length > 0 && (
        <button onClick={() => setOpen(open === 'options' ? null : 'options')} aria-label="Options" aria-expanded={open === 'options'} className={round}>
          <svg width="16" height="16" viewBox="0 0 18 18" fill="currentColor" aria-hidden><circle cx="3.5" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="14.5" cy="9" r="1.6" /></svg>
        </button>
      )}
      {!bar && <button onClick={() => onSize(size === 'wide' ? 'open' : 'wide')} aria-label={size === 'wide' ? 'Smaller chat' : 'Larger chat'} title={size === 'wide' ? 'Smaller' : 'Larger'} className={round}><Icon d={size === 'wide' ? 'M13 3 9 7m0-3.5V7h3.5M3 13l4-4m0 3.5V9H3.5' : 'M9 7l4-4m-3.5 0H13v3.5M7 9l-4 4m3.5 0H3V9.5'} /></button>}
      <button onClick={() => onSize(bar ? 'open' : 'bar')} aria-label={bar ? 'Open the chat' : 'Minimise the chat'} title={bar ? 'Open' : 'Minimise'} className={round}><Icon d={bar ? 'M4 10l4-4 4 4' : 'M3.5 8h9'} /></button>

      {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(null)} />}
      {open === 'chats' && (
        <ul className={`${menu} right-2 left-2`}>
          <li><button onClick={does(() => onChat(NEW))} className="w-full px-4 py-1.5 text-left font-medium hover:bg-panel2">New chat</button></li>
          {chats.map((c) => (
            <li key={c.id}>
              <button onClick={does(() => onChat(c.id))} aria-current={c.on || undefined} title={c.title} className={`flex w-full items-baseline gap-3 px-4 py-1.5 text-left hover:bg-panel2 ${c.on ? 'bg-panel2' : ''}`}>
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className={`shrink-0 text-[12px] ${c.state === 'Needs you' ? 'text-amber' : 'text-link'}`}>{c.state}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open === 'options' && (
        <ul className={`${menu} right-3`}>
          {options.map((o) => (
            <li key={o.label}>
              <button onClick={does(o.onClick)} className={`w-full px-4 py-1.5 text-left hover:bg-panel2 ${o.bad ? 'text-bad' : ''}`}>{o.label}</button>
            </li>
          ))}
        </ul>
      )}
    </header>
  )
}

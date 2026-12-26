import { useEffect, useState } from 'react'
import type { RunEvent } from './types'

type Seen = Record<string, number>
const load = (): Seen => {
  try {
    return JSON.parse(localStorage.getItem('seen') ?? '{}') as Seen
  } catch {
    return {}
  }
}

/** the last thing the team told you in a chat */
export const lastAnswer = (events: RunEvent[]) =>
  events.findLast((e) => e.kind === 'presentation' || (e.kind === 'turn_end' && e.agentId === 'main' && e.text !== 'background' && !!e.body))

/** which chats have an answer you have not looked at. This browser remembers it */
export function useSeen(open: string | undefined, events: Record<string, RunEvent[]>): (id: string) => boolean {
  const [seen, setSeen] = useState(load)
  const [here, setHere] = useState(() => !document.hidden)
  useEffect(() => {
    const look = () => setHere(!document.hidden)
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])
  const last = open ? events[open]?.at(-1)?.seq : undefined
  useEffect(() => {
    if (!open || !here || last === undefined) return
    // read again, another window may have written it
    const next = { ...load(), [open]: last }
    localStorage.setItem('seen', JSON.stringify(next))
    setSeen(next)
  }, [open, here, last])
  // a chat that was never opened here is not news
  return (id) => id !== open && id in seen && (lastAnswer(events[id] ?? [])?.seq ?? -1) > seen[id]
}

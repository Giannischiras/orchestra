import { useCallback, useEffect, useState } from 'react'
import type { Ask, RunInfo } from './types'

export type Notices = 'on' | 'off' | 'blocked'

const can = 'Notification' in window
const stateNow = (): Notices => {
  if (!can || Notification.permission === 'denied') return 'blocked'
  return Notification.permission === 'granted' && localStorage.getItem('notices') !== 'off' ? 'on' : 'off'
}

/** the browser asks only the first time, and only after a click of yours */
export const askOnce = () => {
  if (can && Notification.permission === 'default') void Notification.requestPermission()
}

/**
 * Tells you about a chat while you look at something else. One notice per chat: a newer one takes
 * the place of the older. The tab counts the chats that wait for you.
 */
export function useNotices(asks: Ask[], onOpen: (runId: string) => void) {
  const [state, setState] = useState(stateNow)
  /** chats with news since you left the page */
  const [news, setNews] = useState<string[]>([])

  useEffect(() => {
    const back = () => {
      setNews([])
      setState(stateNow())
    }
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [])

  const count = new Set([...asks.map((a) => a.runId), ...news]).size
  useEffect(() => {
    document.title = count ? `(${count}) Orchestra` : 'Orchestra'
  }, [count])

  const tell = useCallback((runId: string, title: string, body: string) => {
    if (document.hasFocus()) return
    setNews((all) => (all.includes(runId) ? all : [...all, runId]))
    if (stateNow() !== 'on') return
    const text = body.replace(/[*`#]/g, '').replace(/\s+/g, ' ').trim()
    const n = new Notification(title, { body: text.length > 140 ? `${text.slice(0, 139)}…` : text, tag: runId, renotify: true } as NotificationOptions)
    n.onclick = () => {
      window.focus()
      onOpen(runId)
      n.close()
    }
  }, [onOpen])

  const toggle = useCallback(async () => {
    localStorage.setItem('notices', stateNow() === 'on' ? 'off' : 'on')
    if (can && Notification.permission === 'default') await Notification.requestPermission()
    setState(stateNow())
  }, [])

  return { state, tell, toggle }
}

/** what changed about a team that works alone and is worth telling, if anything */
export function autoNews(before: RunInfo | undefined, now: RunInfo): string | undefined {
  if (!before?.auto || !now.auto) return
  if (now.auto.paused && !before.auto.paused) return 'Your Claude limit is reached. The team goes on by itself when it resets.'
  const on = (r: RunInfo) => r.auto!.state === 'working' || r.auto!.state === 'wrapping'
  if (on(before) && on(now) && before.status === 'running' && now.status === 'exited') return 'The team stopped before it was done.'
}

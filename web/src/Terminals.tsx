import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef } from 'react'
import type { Socket } from './api'

interface Entry {
  term: Terminal
  fit: FitAddon
  el: HTMLDivElement
}

/** one xterm per run, kept alive while you switch tabs */
const terms = new Map<string, Entry>()

export function writeToTerminal(runId: string, data: string) {
  const e = terms.get(runId)
  if (e) e.term.write(data)
  else pending.set(runId, (pending.get(runId) ?? '') + data) // not opened yet
}

export function resetTerminal(runId: string, data: string) {
  const e = terms.get(runId)
  if (!e) {
    pending.set(runId, data)
    return
  }
  e.term.reset()
  e.term.write(data)
}

const pending = new Map<string, string>()

export function TerminalView({ runId, socket }: { runId: string; socket: Socket }) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let e = terms.get(runId)
    if (!e) {
      const el = document.createElement('div')
      el.style.height = '100%'
      const term = new Terminal({
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12.5,
        cursorBlink: true,
        scrollback: 5000,
        allowProposedApi: false,
        theme: { background: '#161616', foreground: '#ededed', cursor: '#ededed', selectionBackground: '#444444' },
      })
      const fit = new FitAddon()
      term.loadAddon(fit)
      term.open(el)
      // keystrokes go to the Claude Code session of this run
      term.onData((data) => socket.send({ t: 'input', runId, data }))
      term.onResize(({ cols, rows }) => socket.send({ t: 'resize', runId, cols, rows }))
      e = { term, fit, el }
      terms.set(runId, e)
    }
    const entry = e
    host.current?.appendChild(entry.el)
    const doFit = () => {
      try {
        entry.fit.fit()
      } catch {
        /* not visible yet */
      }
    }
    // the size has to be right before the saved output is written, or its lines wrap in the wrong place
    doFit()
    const p = pending.get(runId)
    if (p) {
      entry.term.write(p)
      pending.delete(runId)
    }
    const ro = new ResizeObserver(doFit)
    if (host.current) ro.observe(host.current)
    entry.term.focus()
    return () => {
      ro.disconnect()
      entry.el.remove()
    }
  }, [runId, socket])

  return <div ref={host} className="h-full w-full overflow-hidden bg-term p-3" />
}

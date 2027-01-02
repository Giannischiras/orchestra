import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'
import { api, type Socket } from './api'
import { onTheme, terminalColors } from './theme'
import { errorText } from './ui'

interface Entry {
  term: Terminal
  fit: FitAddon
  el: HTMLDivElement
}

/** the open terminals change colour with the page */
onTheme(() => terms.forEach((e) => (e.term.options.theme = terminalColors())))

/** one xterm per run, kept alive while you switch tabs */
const terms = new Map<string, Entry>()
/** the ones where something was written */
const used = new Set<string>()

export function writeToTerminal(runId: string, data: string) {
  if (data) used.add(runId)
  const e = terms.get(runId)
  if (e) e.term.write(data)
  else pending.set(runId, (pending.get(runId) ?? '') + data) // not opened yet
}

export function resetTerminal(runId: string, data: string) {
  if (data) used.add(runId)
  else used.delete(runId)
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
  const [empty, setEmpty] = useState(!used.has(runId))
  const [err, setErr] = useState('')
  useEffect(() => {
    const t = setInterval(() => setEmpty(!used.has(runId)), 200)
    return () => clearInterval(t)
  }, [runId])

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
        theme: terminalColors(),
        // Claude Code picks its colours for a light or a dark background, so unreadable ones are corrected
        minimumContrastRatio: 4.5,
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
    // Claude Code sleeps until somebody needs it. it starts with the size it is shown in
    api.open(runId, entry.term.cols, entry.term.rows).catch((x) => setErr(errorText(x)))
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

  return (
    <div className="relative h-full">
      <div ref={host} className="h-full w-full overflow-hidden bg-term p-3" />
      {empty && <p className="absolute inset-0 bg-term p-4 text-[13px] text-muted">{err || 'Starting Claude Code…'}</p>}
    </div>
  )
}

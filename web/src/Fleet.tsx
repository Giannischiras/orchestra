import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Avatar } from './Avatar'
import { BAR, FOOT, wayTo, windowFor, type Insets, type Node, type Rect, type Tree } from './mapLayout'
import type { Office } from './office/engine'
import type { RunEvent } from './types'

interface Pulse {
  id: string
  /** whose line it travels on */
  on: string
  /** towards the one above */
  up: boolean
  text: string
}

const LIFE = 4200
const MINE = new Set(['run_start', 'message', 'prompt', 'answer'])

function Since({ ts }: { ts: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((now - ts) / 1000))
  return <>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</>
}

const SAYS = { idle: '', done: 'done', working: 'working', needs: 'needs you' }

function Card({ node: n, office, onClick }: { node: Node; office: Office; onClick: () => void }) {
  const root = n.key === 'main'
  const big = root || n.state !== 'idle'
  return (
    <button
      onClick={onClick}
      title={root ? 'Open Claude Code here' : n.id ? `Open the terminal of ${n.name}` : `Write to ${n.name}`}
      className={`node ${n.state} ${root ? 'root' : ''} ${big ? '' : 'tiny'}`}
      style={{ left: n.x, top: n.y, width: n.w, height: n.h }}
    >
      <span className="node-bar">
        <Avatar office={office} role={n.role} id={n.id} size={18} />
        <span className="node-name">{n.name}</span>
        {big && n.state !== 'idle' && <span className="node-state">{SAYS[n.state]}{n.state === 'working' && n.since && <> <Since ts={n.since} /></>}</span>}
      </span>
      {big ? (
        <>
          <span className="node-body">{n.lines.length ? n.lines.slice(root ? -6 : n.state === 'done' ? -3 : -5).map((l, i) => <span key={i}>{l}</span>) : <span>{n.state === 'working' ? 'getting started' : root ? 'Waiting for your first message' : n.task}</span>}</span>
          {n.id && n.task && <span className="node-foot">{n.task}</span>}
        </>
      ) : (
        <span className="node-does">{n.task}</span>
      )}
    </button>
  )
}

/** the open project as a diagram: who works for whom. scroll to zoom, drag to move */
export function Fleet({ tree, run, events, office, focus, insets, onNode }: {
  tree: Tree
  /** the open chat */
  run?: string
  events: RunEvent[]
  office: Office
  /** whose terminal is open */
  focus?: string
  insets: Insets
  onNode: (n: Node) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const ground = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const cam = useRef({ x: 0, y: 0, z: 0 })
  const raf = useRef(0)
  /** you moved the map yourself, so it stays where you put it */
  const moved = useRef(false)
  const dragged = useRef(false)

  const put = useCallback((c: { x: number; y: number; z: number }) => {
    cam.current = c
    const g = ground.current
    if (!g) return
    g.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.z})`
    g.style.setProperty('--z', String(c.z))
    // names and messages stay readable from far away
    g.style.setProperty('--k', String(Math.min(2.6, Math.max(1, 0.95 / c.z))))
  }, [])

  const fly = useCallback((to: { x: number; y: number; z: number }) => {
    cancelAnimationFrame(raf.current)
    const from = cam.current
    if (!from.z || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return put(to)
    const start = performance.now()
    const vw = window.innerWidth / 2
    const vh = window.innerHeight / 2
    // the point in the middle moves evenly while the zoom changes
    const mid = (c: typeof from) => ({ x: (vw - c.x) / c.z, y: (vh - c.y) / c.z })
    const a = mid(from)
    const b = mid(to)
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / 620)
      if (p === 1) return put(to)
      const e = 1 - (1 - p) ** 4
      const z = from.z * (to.z / from.z) ** e
      // a close look covers little ground, so the way there is made while it is far
      const k = Math.abs(to.z - from.z) < 0.01 ? e : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z)
      put({ x: vw - (a.x + (b.x - a.x) * k) * z, y: vh - (a.y + (b.y - a.y) * k) * z, z })
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }, [put])

  const fit = useCallback((r: Rect, into: Rect, max: number) => {
    const z = Math.min(max, into.w / r.w, into.h / r.h)
    fly({ x: into.x + into.w / 2 - (r.x + r.w / 2) * z, y: into.y + into.h / 2 - (r.y + r.h / 2) * z, z })
  }, [fly])

  const all = useCallback(() => {
    moved.current = false
    fit({ x: 0, y: 0, w: tree.w, h: tree.h }, { x: insets.left + 32, y: BAR + 60, w: size.w - insets.left - insets.right - 64, h: size.h - BAR - FOOT - 100 }, 1.35)
  }, [tree.w, tree.h, size, insets, fit])

  const look = useRef(() => {})
  look.current = () => (focus ? fit(tree.nodes.find((n) => n.id === focus || focus === `role:${n.role}`) ?? tree.nodes[0], windowFor(size.w, size.h, insets), 9) : all())
  // going somewhere else always moves the map. a team that grows only does when you left the map alone
  useLayoutEffect(() => {
    moved.current = false
    look.current()
  }, [run, focus])
  useLayoutEffect(() => {
    if (!moved.current) look.current()
  }, [tree.w, tree.h, size, insets.left, insets.right])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  const zoom = useCallback((by: number, x: number, y: number) => {
    cancelAnimationFrame(raf.current)
    moved.current = true
    const c = cam.current
    const z = Math.min(6, Math.max(0.12, c.z * by))
    put({ x: x - ((x - c.x) / c.z) * z, y: y - ((y - c.y) / c.z) * z, z })
  }, [put])

  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    // React listens passively, and then the page could not stop the browser from zooming itself
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const px = e.deltaMode ? e.deltaY * 16 : e.deltaY
      zoom(Math.exp(-Math.max(-60, Math.min(60, px)) * (e.ctrlKey ? 0.012 : 0.0035)), e.clientX, e.clientY - el.getBoundingClientRect().top)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [zoom])

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [role=dialog], .xterm')) return
      if (e.key.toLowerCase() === 'f') all()
      if (e.key === '+' || e.key === '=') zoom(1.25, size.w / 2, size.h / 2)
      if (e.key === '-') zoom(0.8, size.w / 2, size.h / 2)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [all, zoom, size])

  // what they say to each other, on its way from one to the other
  const [pulses, setPulses] = useState<Pulse[]>([])
  const upTo = useRef(-1)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const all = timers.current
    return () => all.forEach(clearTimeout)
  }, [])
  useEffect(() => {
    upTo.current = -1
    setPulses([])
  }, [run])
  useEffect(() => {
    const fresh: Pulse[] = []
    const before = upTo.current
    upTo.current = events.at(-1)?.seq ?? before
    for (let i = events.length - 1; i >= 0 && events[i].seq > before; i--) {
      const e = events[i]
      // what happened before you opened the page is old news
      if (Date.now() - e.ts > 6000) break
      const add = (on: string | undefined, up: boolean, text?: string) => {
        if (on && text) fresh.push({ id: `${run}:${e.seq}`, on, up, text: text.replace(/[*`#]/g, '').replace(/\s+/g, ' ').slice(0, 70) })
      }
      if (MINE.has(e.kind)) add('main', false, e.body)
      else if (e.kind === 'turn_end' && e.agentId === 'main' && e.text !== 'background') add('main', true, e.body)
      else if (e.kind === 'agent_stop') add(tree.nodes.find((n) => n.id === e.agentId)?.key, true, e.body ?? e.text)
      else if (e.kind === 'tool' && e.to && !e.blocked && e.agentId === 'main') {
        const role = e.to.replace(/-\d+$/, '')
        const there = tree.nodes.filter((n) => n.role === role)
        add((there.find((n) => n.state !== 'working') ?? there.at(-1))?.key, false, e.body ?? e.text)
      }
    }
    if (!fresh.length) return
    setPulses((all) => [...all, ...fresh].slice(-24))
    const ids = new Set(fresh.map((p) => p.id))
    const t = setTimeout(() => {
      timers.current.delete(t)
      setPulses((all) => all.filter((p) => !ids.has(p.id)))
    }, LIFE)
    timers.current.add(t)
  }, [events, tree, run])

  // the bright lines lie on top of the quiet ones they share a way with
  const order = { idle: 0, done: 1, needs: 2, working: 3 }
  const lines = [...tree.nodes].sort((a, b) => order[a.state] - order[b.state])

  return (
    <div
      ref={box}
      className="fleet absolute inset-0 touch-none overflow-hidden"
      onPointerDown={(e) => {
        if (e.button || !e.isPrimary) return
        const start = { x: e.clientX, y: e.clientY }
        const from = cam.current
        dragged.current = false
        const move = (m: PointerEvent) => {
          const dx = m.clientX - start.x
          const dy = m.clientY - start.y
          if (!dragged.current && Math.hypot(dx, dy) < 5) return
          cancelAnimationFrame(raf.current)
          dragged.current = true
          moved.current = true
          box.current?.classList.add('dragging')
          put({ x: from.x + dx, y: from.y + dy, z: from.z })
        }
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          box.current?.classList.remove('dragging')
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      }}
      onClickCapture={(e) => {
        // the end of a drag is not a click
        if (!dragged.current) return
        dragged.current = false
        e.stopPropagation()
        e.preventDefault()
      }}
    >
      <div ref={ground} className="ground" style={{ width: tree.w, height: tree.h }}>
        <svg width={tree.w} height={tree.h} className="absolute inset-0 overflow-visible" aria-hidden>
          {lines.map((n) => <path key={n.key} className={`edge ${n.state}`} d={wayTo(tree, n)} />)}
          {lines.filter((n) => n.state === 'working').map((n) => <path key={n.key} className="edge flow" d={wayTo(tree, n)} />)}
          {tree.nodes.slice(1).map((n) => <circle key={n.key} className={`joint ${n.state}`} cx={n.x} cy={n.y + Math.min(27, n.h / 2)} r="3.5" />)}
        </svg>
        <div className="you" style={{ left: tree.you.x, top: tree.you.y }}>You</div>
        {tree.columns.map((c) => <h2 key={c.title} className="column" style={{ left: c.x, top: c.y }}>{c.title}</h2>)}
        {tree.nodes.map((n) => <Card key={n.key} node={n} office={office} onClick={() => onNode(n)} />)}
        {pulses.map((p) => {
          const n = tree.nodes.find((x) => x.key === p.on)
          return n && (
            <div key={p.id} className={`pulse ${p.up ? 'up' : ''}`} aria-hidden style={{ offsetPath: `path("${wayTo(tree, n)}")`, animationDuration: `${LIFE}ms` }}>
              <span>{p.text}</span>
            </div>
          )
        })}
      </div>

      <div className="absolute bottom-0 flex h-9 items-center gap-3 rounded-tr-lg bg-map px-4 text-[12px] text-muted" style={{ left: insets.left }} onPointerDown={(e) => e.stopPropagation()}>
        <button aria-label="Zoom out" onClick={() => zoom(0.8, size.w / 2, size.h / 2)} className="px-1 text-[15px] hover:text-ink">−</button>
        <button aria-label="Zoom in" onClick={() => zoom(1.25, size.w / 2, size.h / 2)} className="px-1 text-[15px] hover:text-ink">+</button>
        <button onClick={all} className="hover:text-ink">Show everything</button>
        {size.w - insets.left - insets.right > 760 && <span>Scroll to zoom, drag to move, click someone to open their terminal</span>}
      </div>
    </div>
  )
}

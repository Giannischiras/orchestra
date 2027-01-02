import { useEffect, useState } from 'react'
import type { Mode, RunInfo } from './types'

export const working = (run?: RunInfo) => run?.status === 'running' && (run.auto?.state === 'working' || run.auto?.state === 'wrapping')

const HOURS = [0.25, 0.5, 1, 2, 3, 4, 5, 6]
const span = (h: number) => (h < 1 ? `${h * 60} min` : `${h} h`)
const until = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })

const two = (n: number) => String(n).padStart(2, '0')
function clock(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
}

/** above the message box while the team works alone: how long still, and a way to end it */
export function AloneStatus({ run, onFinish }: { run: RunInfo; onFinish: () => void }) {
  const [, setNow] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const a = run.auto!
  const rests = a.state === 'working' && (run.usage?.percent ?? 0) >= 90 && run.usage!.resetsAt < a.until
  const what = a.mode === 'research' ? 'Researching' : 'Building alone'
  return (
    <div className="mb-3 flex items-center gap-4 rounded-xl bg-panel2 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="font-medium tabular-nums">{a.state === 'wrapping' ? 'Preparing the presentation' : a.paused || rests ? `Paused until your Claude limit resets${run.usage ? `, ${until(run.usage.resetsAt)}` : ''}` : `${what}, ${clock(a.until - Date.now())} left`}</p>
        <p className="text-[12px] text-muted">
          Until {until(a.until)}, step {a.round}.{run.usage && ` ${Math.round(run.usage.percent)}% of your 5-hour limit is used${a.state === 'working' ? ', at 90% they wait for the next one' : ''}.`}
        </p>
      </div>
      {a.state === 'working' && <button type="button" onClick={onFinish} className="shrink-0 rounded-full border border-line px-3 py-1.5 text-[13px] hover:border-ink">Finish and present</button>}
    </div>
  )
}

type Way = 'together' | Mode
const WAYS: { way: Way; label: string }[] = [
  { way: 'together', label: 'Together' },
  { way: 'research', label: 'Research' },
  { way: 'build', label: 'Build alone' },
]

/** under the message box: work with you, only look into it, or build without you, and for how long */
export function Ways({ started, hours, mode, onHours }: {
  /** a chat that is already going: choosing a time starts right away */
  started: boolean
  /** chosen for a chat that has not started yet. 0 is together */
  hours: number
  mode: Mode
  onHours: (h: number, mode: Mode) => void
}) {
  const [open, setOpen] = useState<Mode | null>(null)
  const [pick, setPick] = useState(hours || 1)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  const now: Way = hours ? mode : 'together'
  return (
    <div className="relative">
      <div role="radiogroup" aria-label="How the team works" className="flex gap-1">
        {WAYS.map(({ way, label }) => {
          const on = way === (open ?? now)
          return (
            <button
              key={way}
              type="button"
              role="radio"
              aria-checked={way === now}
              onClick={() => {
                if (way !== 'together') return setOpen(open === way ? null : way)
                setOpen(null)
                onHours(0, 'build')
              }}
              className={`rounded-full px-3 py-1 text-[13px] ${on ? 'bg-panel2 font-medium' : 'text-muted hover:text-ink'}`}
            >
              {label}{hours > 0 && way === mode && ` ${span(hours)}`}
            </button>
          )
        })}
      </div>
      {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(null)} />}
      {open && (
        <div className="absolute bottom-full left-0 z-20 mb-2 w-88 max-w-[calc(100vw-2.5rem)] rounded-xl border border-line bg-bg p-4">
          <p className="font-semibold">{open === 'research' ? 'How long should they research?' : 'How long should they work?'}</p>
          <div role="radiogroup" aria-label="Time" className="mt-3 grid grid-cols-4 gap-1.5">
            {HOURS.map((h) => (
              <button key={h} type="button" role="radio" aria-checked={h === pick} onClick={() => setPick(h)} className={`h-9 rounded-full border text-[13px] tabular-nums ${h === pick ? 'border-mine bg-mine text-white' : 'border-line hover:border-ink'}`}>{span(h)}</button>
            ))}
          </div>
          <p className="mt-3 text-[13px] text-muted">
            {open === 'research'
              ? 'They only look into it, check their sources and tell you what they recommend. Nothing in your project changes.'
              : 'They decide and build without asking you, then present what they made.'}{' '}
            Done at {until(Date.now() + pick * 3_600_000)}, using your Claude limit as they go. At 90% of the 5-hour limit they wait for the next one, or finish early if that comes too late. Keep the Mac plugged in and open.
          </p>
          <button
            type="button"
            onClick={() => {
              setOpen(null)
              onHours(pick, open)
            }}
            className="mt-3 w-full rounded-full bg-mine py-2 font-medium text-white"
          >
            {started ? 'Start now' : 'Use for my message'}
          </button>
        </div>
      )}
    </div>
  )
}

import { useEffect, useState } from 'react'
import { api } from './api'
import type { UndoPlan } from './types'
import { btn, btnPrimary, errorText, Modal } from './ui'

const SAYS = { restore: 'goes back', 'bring back': 'comes back', remove: 'is removed' }

/** shows which files change before anything happens */
export function Undo({ runId, seq, again, onClose }: { runId: string; seq: number; again: boolean; onClose: () => void }) {
  const [plan, setPlan] = useState<UndoPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    api.undoPlan(runId, seq).then(setPlan, (e) => setErr(errorText(e)))
  }, [runId, seq])
  const go = async () => {
    setBusy(true)
    setErr('')
    try {
      await api.undo(runId, seq, plan!.now)
      onClose()
    } catch (e) {
      setErr(errorText(e))
      setBusy(false)
    }
  }
  const n = plan?.files.length ?? 0
  return (
    <Modal title={again ? 'Bring the changes back?' : 'Go back to before this message?'} onClose={onClose}>
      {plan && !n && <p className="mt-3">The files are already like that. There is nothing to undo.</p>}
      {n > 0 && (
        <>
          <p className="mt-3">Every change to these files since then is undone, also your own. The conversation stays, and you can undo this too.</p>
          <ul className="mt-3 max-h-[40vh] overflow-auto border-y border-line py-2 text-[13px]">
            {plan!.files.map((f) => (
              <li key={f.file} className="flex gap-4 py-0.5">
                <span className="min-w-0 flex-1 truncate" title={f.file}>{f.file}</span>
                <span className="shrink-0 text-muted">{SAYS[f.what]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!plan && !err && <p className="mt-3 text-muted">Looking at the files…</p>}
      {err && <p className="mt-3 text-[13px] text-bad">{err[0].toUpperCase() + err.slice(1)}.</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button autoFocus className={btn} onClick={onClose} disabled={busy}>{n ? 'Cancel' : 'Close'}</button>
        {n > 0 && <button className={btnPrimary} onClick={go} disabled={busy}>{again ? 'Bring back' : 'Undo changes'}</button>}
      </div>
    </Modal>
  )
}

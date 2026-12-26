import { useEffect, useState } from 'react'
import { api, ApiError } from './api'
import type { Finding, GithubStatus, Project } from './types'
import { btn, btnPrimary, field, Modal } from './ui'

function Findings({ list }: { list: Finding[] }) {
  return (
    <div className="mt-3 max-h-48 overflow-auto border border-bad/40 bg-bad/5 p-2 font-mono text-[11.5px]">
      {list.map((f, i) => (
        <div key={i} className="flex gap-2">
          <span className="truncate text-ink">{f.file}{f.line ? `:${f.line}` : ''}</span>
          <span className="ml-auto shrink-0 text-bad">{f.why}</span>
        </div>
      ))}
    </div>
  )
}

function Choice({ value, current, onPick, title, text }: { value: string; current: string; onPick: (v: string) => void; title: string; text: string }) {
  const on = value === current
  return (
    <button
      onClick={() => onPick(value)}
      className={`flex-1 border p-3 text-left transition ${on ? 'border-ink' : 'border-line hover:bg-panel2'}`}
    >
      <div className="flex items-center gap-2 text-[13px] font-semibold">
        <span className={`h-3 w-3 rounded-full border ${on ? 'border-ink bg-ink' : 'border-muted'}`} />
        {title}
      </div>
      <div className="mt-1 text-[11.5px] text-muted">{text}</div>
    </button>
  )
}

/** publish a project to your GitHub, push new commits, and switch public/private */
export function GithubDialog({ project, onClose, onChange }: { project: Project; onClose: () => void; onChange: () => void }) {
  const [st, setSt] = useState<GithubStatus | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(project.name)
  const [desc, setDesc] = useState('')
  const [vis, setVis] = useState('')
  const [findings, setFindings] = useState<Finding[] | null>(null)
  const [force, setForce] = useState(false)
  const [confirmVis, setConfirmVis] = useState<string | null>(null)

  const load = () => api.github(project.path).then(setSt, (e) => setErr(e.message))
  useEffect(() => {
    load()
  }, [project.path])

  const run = async (fn: () => Promise<GithubStatus>) => {
    setBusy(true)
    setErr('')
    try {
      const s = await fn()
      setSt({ ...s, uncommitted: st?.uncommitted })
      setFindings(null)
      setForce(false)
      onChange()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setFindings(e.data.findings)
      else setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const uncommittedNote = !!st?.uncommitted && (
    <div className="mt-3 bg-panel2 px-3 py-2 text-[12px] text-muted">
      {st.uncommitted} changed file{st.uncommitted > 1 ? 's are' : ' is'} not saved in git yet, so {st.uncommitted > 1 ? 'they' : 'it'} won't be uploaded. Ask the team to commit first.
    </div>
  )

  const warning = findings && (
    <>
      <div className="mt-4 text-[13px] font-semibold text-bad">Stopped: this may upload private things</div>
      <p className="mt-1 text-[12px] text-muted">Remove them from the project (or from git) and try again. Only continue if you are sure they are safe to share.</p>
      <Findings list={findings} />
      <label className="mt-2 flex items-center gap-2 text-[12px]">
        <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="accent-ink" />
        I checked every line above and it is safe to upload
      </label>
    </>
  )

  return (
    <Modal title="GitHub" sub={<>Uses your own <code>gh</code> login. Nothing is uploaded until you press the button.</>} onClose={onClose} width={520}>
      {!st && !err && <div className="mt-4 text-muted">checking…</div>}
      {err && <div className="mt-4 bg-bad/10 px-3 py-2 text-[12.5px] text-bad">{err}</div>}

      {st && !st.published && (
        <>
          <label className="mt-4 block text-[12px] text-muted">Repository name{st.user ? ` (github.com/${st.user}/…)` : ''}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className={`mt-1 font-mono ${field}`} />
          <label className="mt-3 block text-[12px] text-muted">Description (optional)</label>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="one line about the project" className={`mt-1 ${field}`} />
          <div className="mt-3 text-[12px] text-muted">Who can see it?</div>
          <div className="mt-1.5 flex gap-2">
            <Choice value="private" current={vis} onPick={setVis} title="Private" text="Only you (and people you invite)." />
            <Choice value="public" current={vis} onPick={setVis} title="Public" text="Anyone on the internet can see the code." />
          </div>
          <div className="mt-2 text-[11.5px] text-muted">You can change this later.</div>
          {uncommittedNote}
          {warning}
          <div className="mt-5 flex justify-end gap-2">
            <button onClick={onClose} className={btn}>Cancel</button>
            <button
              disabled={busy || !vis || !name || (!!findings && !force)}
              onClick={() => run(() => api.publish(project.path, name, vis, desc, force))}
              className={btnPrimary}
            >
              {busy ? 'Checking & uploading…' : findings ? 'Upload anyway' : 'Check & upload'}
            </button>
          </div>
        </>
      )}

      {st?.published && (
        <>
          <a href={st.url} target="_blank" rel="noreferrer" className="mt-4 flex items-center gap-2 border border-line bg-bg px-3 py-2.5 font-mono text-[12.5px] hover:border-ink">
            <span className="truncate">{st.url?.replace('https://', '')}</span>
          </a>

          <div className="mt-4 text-[12px] text-muted">Who can see it?</div>
          <div className="mt-1.5 flex gap-2">
            <Choice value="private" current={confirmVis ?? st.visibility ?? ''} onPick={(v) => setConfirmVis(v === st.visibility ? null : v)} title="Private" text="Only you and people you invite." />
            <Choice value="public" current={confirmVis ?? st.visibility ?? ''} onPick={(v) => setConfirmVis(v === st.visibility ? null : v)} title="Public" text="Anyone can see the code." />
          </div>
          {confirmVis && (
            <div className="mt-2 flex items-center gap-2 bg-panel2 px-3 py-2 text-[12px]">
              <span className="flex-1">
                {confirmVis === 'public'
                  ? 'Make it public? Everyone will see all the code and its history.'
                  : 'Make it private? Stars and watchers from other people are lost.'}
              </span>
              <button className={btn} onClick={() => setConfirmVis(null)}>No</button>
              <button
                className={btnPrimary}
                disabled={busy}
                onClick={() => run(() => api.setVisibility(project.path, confirmVis)).then(() => setConfirmVis(null))}
              >
                {busy ? '…' : `Yes, make ${confirmVis}`}
              </button>
            </div>
          )}

          <div className="mt-5 flex items-center gap-3 border border-line p-3">
            <div className="flex-1 text-[12.5px]">
              {st.ahead === undefined
                ? 'Upload the latest saved work.'
                : st.ahead === 0
                  ? 'GitHub has everything saved here.'
                  : `${st.ahead} new commit${st.ahead > 1 ? 's' : ''} not on GitHub yet.`}
            </div>
            <button disabled={busy || st.ahead === 0 || (!!findings && !force)} onClick={() => run(() => api.push(project.path, force))} className={btnPrimary}>
              {busy ? 'Uploading…' : findings ? 'Push anyway' : 'Push'}
            </button>
          </div>
          {uncommittedNote}
          {warning}
        </>
      )}
    </Modal>
  )
}

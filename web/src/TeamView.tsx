import { useEffect, useState } from 'react'
import { api } from './api'
import { Avatar } from './Avatar'
import type { Office } from './office/engine'
import { TEAM } from './team'
import type { Options, RoleInfo, SkillStatus } from './types'
import { btn, btnPrimary, errorText, field, link } from './ui'

const MODELS = [
  { id: 'opus', name: 'Opus', about: 'thinks deepest, uses the most of your limit' },
  { id: 'sonnet', name: 'Sonnet', about: 'good at nearly everything, uses less' },
  { id: 'haiku', name: 'Haiku', about: 'fast and light, for simple work' },
]
const MAY: Record<string, string> = { designer: 'Makes designs, changes no code', coder: 'Changes files', tester: 'Changes only tests', docs: 'Changes only documentation' }
const LEARN: Record<string, string> = {
  orchestrator: 'For example: keep everything as simple as possible, and ask me before adding a package.',
  designer: 'For example: I like warm colours and big type, and I do not want blue.',
  coder: 'For example: write comments in Greek and prefer plain CSS.',
  researcher: 'For example: prefer sources from this year and look for prices in Greece.',
}

function Member({ r, office, about, onSaved }: { r: RoleInfo; office: Office; about: Map<string, { about: string; installed: boolean }>; onSaved: (all: RoleInfo[]) => void }) {
  const [model, setModel] = useState(r.model)
  const [note, setNote] = useState(r.note ?? '')
  const [state, setState] = useState<'saving' | 'saved'>()
  const [err, setErr] = useState('')
  const changed = model !== r.model || note.trim() !== (r.note ?? '')
  const save = () => {
    setState('saving')
    setErr('')
    api.saveMember(r.role, model === r.usual ? undefined : model, note).then(
      (all) => {
        onSaved(all)
        setState('saved')
      },
      (e) => {
        setErr(errorText(e))
        setState(undefined)
      },
    )
  }
  const skills = (title: string, names: string[]) =>
    names.length > 0 && (
      <>
        <h4 className="mt-5 text-[13px] text-muted">{title}</h4>
        <ul className="mt-1">
          {names.map((n) => (
            <li key={n} className="flex items-baseline gap-4 border-b border-line py-2 text-[14px]">
              <span className="min-w-0 flex-1">{about.get(n)?.about ?? n}</span>
              <span className="shrink-0 text-[12px] text-muted">{about.get(n)?.installed === false ? 'not installed' : n}</span>
            </li>
          ))}
        </ul>
      </>
    )
  const edit = () => state === 'saved' && setState(undefined)
  return (
    <div className="mx-auto max-w-[640px]">
      <div className="flex items-center gap-5">
        <Avatar office={office} role={r.role} size={88} />
        <div>
          <h3 className="text-[24px] font-semibold">{r.title}</h3>
          <p className="text-muted first-letter:uppercase">{TEAM.find((t) => t.role === r.role)?.does}. {MAY[r.role] ?? 'Never changes your files'}.</p>
        </div>
      </div>

      <fieldset className="mt-9">
        <legend className="font-semibold">Model</legend>
        {MODELS.map((m) => (
          <label key={m.id} className="mt-2 flex cursor-pointer items-baseline gap-2.5">
            <input
              type="radio"
              name="model"
              checked={model === m.id}
              onChange={() => {
                setModel(m.id)
                edit()
              }}
              className="accent-mine"
            />
            <span>{m.name}<span className="text-muted">, {m.about}{m.id === r.usual && ' (usual)'}</span></span>
          </label>
        ))}
      </fieldset>

      <label className="mt-8 block">
        <span className="font-semibold">What should it keep in mind?</span>
        <textarea
          value={note}
          maxLength={2000}
          rows={3}
          placeholder={LEARN[r.role] ?? 'Write it as you would tell a colleague.'}
          onChange={(e) => {
            setNote(e.target.value)
            edit()
          }}
          className="mt-2 field-sizing-content min-h-24 w-full resize-none rounded-lg border border-line bg-transparent px-3 py-2 outline-none placeholder:text-muted focus:border-muted"
        />
      </label>
      <div className="mt-2 flex min-h-9 items-center gap-3 text-[13px]">
        <span className="flex-1 text-muted">{err ? <span className="text-bad">{err}</span> : state === 'saved' ? 'Saved. New chats start with it.' : 'For all projects, from the next chat on.'}</span>
        {changed && (
          <>
            <button
              className={btn}
              onClick={() => {
                setModel(r.model)
                setNote(r.note ?? '')
              }}
            >
              Cancel
            </button>
            <button className={btnPrimary} disabled={state === 'saving'} onClick={save}>Save</button>
          </>
        )}
      </div>

      <h4 className="mt-8 font-semibold">Skills</h4>
      {r.skills.length + r.extra.length === 0 && <p className="mt-1 text-muted">It needs none for its work.</p>}
      {skills('Always at hand', r.skills)}
      {skills('Opens when the work needs it', r.extra)}
    </div>
  )
}

function Skills({ st, onChange }: { st: SkillStatus; onChange: (s: SkillStatus) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const missing = st.total - st.installed
  const install = () => {
    setBusy(true)
    setErr('')
    api.installSkills().then(onChange, (e) => setErr(errorText(e))).finally(() => setBusy(false))
  }
  return (
    <div className="mx-auto max-w-[640px]">
      <h3 className="text-[24px] font-semibold">Skills</h3>
      <p className="mt-2">Know-how from open-source projects. Each was read before it was added, and stays at that version. They are used only inside Orchestra.</p>
      <div className="mt-6 flex items-center gap-4 border-y border-line py-4">
        <span className="flex-1">{missing ? `${missing} of ${st.total} are not installed yet` : `All ${st.total} are installed`}</span>
        {missing > 0 && <button onClick={install} disabled={busy} className={btnPrimary}>{busy ? 'Installing…' : 'Install'}</button>}
      </div>
      {err && <p className="mt-2 text-[13px] text-bad">{err}</p>}
      <ul className="mt-6">
        {st.sources.filter((s) => s.skills.length).map((s) => (
          <li key={s.id} className="flex items-baseline gap-4 border-b border-line py-2.5 text-[14px]">
            <a href={s.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">{s.name}</a>
            <span className="text-[12px] text-muted">{s.license}</span>
            <span className="w-16 text-right text-[12px] text-muted">{s.skills.length} {s.skills.length === 1 ? 'skill' : 'skills'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** how often the team stops to ask you, and what it may read */
function Permissions() {
  const [o, setO] = useState<Options>()
  const [folders, setFolders] = useState('')
  const [saved, setSaved] = useState(false)
  const [err, setErr] = useState('')
  const take = (next: Options) => {
    setO(next)
    setFolders(next.folders.join('\n'))
  }
  useEffect(() => {
    api.options().then(take, (e) => setErr(errorText(e)))
  }, [])
  const save = (change: Partial<Options>) => {
    setErr('')
    setSaved(false)
    api.saveOptions(change).then((next) => {
      if (change.folders) take(next)
      else setO(next)
      setSaved(true)
    }, (e) => setErr(errorText(e)))
  }
  const choice = (key: 'likeClaude' | 'freeCommands' | 'freeReading', legend: string, ways: { on: boolean; name: string; about: string }[]) => (
    <fieldset className="mt-8">
      <legend className="font-semibold">{legend}</legend>
      {ways.map((w) => (
        <label key={w.name} className="mt-3 flex cursor-pointer items-baseline gap-2.5">
          <input type="radio" name={key} disabled={!o} checked={o?.[key] === w.on} onChange={() => save({ [key]: w.on })} className="accent-mine" />
          <span>{w.name}<span className="block text-muted">{w.about}</span></span>
        </label>
      ))}
    </fieldset>
  )
  const typed = folders.split('\n').map((x) => x.trim()).filter(Boolean)
  const changed = !!o && typed.join('\n') !== o.folders.join('\n')
  return (
    <div className="mx-auto max-w-[640px]">
      <h3 className="text-[24px] font-semibold">Permissions</h3>
      <p className="mt-2 text-muted">For all projects. A chat takes them when it starts or wakes up.</p>
      {choice('likeClaude', 'How free the team is', [
        { on: false, name: 'Careful', about: 'They stay in the project and ask about the rest. You choose below what they may do without asking.' },
        { on: true, name: 'Like my own Claude Code', about: 'Every agent works in Claude Code\'s auto mode. They know the notes Claude Code keeps about you, read your files outside the project, use your Chrome, and run commands without the sandbox. Auto mode checks what they do and stops for risky things.' },
      ])}
      {o?.likeClaude ? (
        <p className="mt-6">Keys, passwords and .env files stay closed, and reviewers and researchers still change nothing. While you are away, what auto mode would ask you about is left for you. They act with your files and your logged-in browser, so a harmful web page could do more damage than in Careful.</p>
      ) : (
        <>
      {choice('freeReading', 'When the team wants to read a web page', [
        { on: false, name: 'Ask me about every new site', about: 'You see each address before it opens.' },
        { on: true, name: 'Read public pages without asking', about: 'Searches and pages just open. Very long addresses and pages on your own network still ask.' },
      ])}
      <div className="mt-8">
        <label htmlFor="folders" className="font-semibold">Folders the team may read</label>
        <p className="mt-1 text-muted">Outside the project, such as the one with your CV. One per line. They can read what is in them, never change it.</p>
        <textarea id="folders" rows={4} spellCheck={false} value={folders} disabled={!o} onChange={(e) => setFolders(e.target.value)} placeholder="~/Documents/CV" className={`${field} mt-3 font-mono text-[13px]`} />
        {changed && <button className={`${btnPrimary} mt-2`} onClick={() => save({ folders: typed })}>Save folders</button>}
        <p className="mt-3 text-muted">With both of these on, a web page with hidden instructions could try to make an agent put something from these folders into an address. The team is told not to, but add only folders you need.</p>
      </div>
      {choice('freeCommands', 'When the team wants to run a command', [
        { on: false, name: 'Ask me about every command', about: 'You see each one before it runs.' },
        { on: true, name: 'Run commands in the sandbox without asking', about: 'Tests, builds and the like just run. They can write only in the project and reach only package registries.' },
      ])}
      <p className="mt-4">You are always asked before a command that deletes or moves files, changes git, looks outside the project and these folders, or leaves the sandbox. But a script the team runs can also change or delete files in the project.</p>
        </>
      )}
      <p role="status" className="mt-4 text-[13px] text-muted">{err ? <span className="text-bad">{err}</span> : saved && 'Saved.'}</p>
    </div>
  )
}

/** who is in the team, what each one knows, and what you want from them */
export function TeamView({ roles, office, onRoles, onClose }: { roles: RoleInfo[]; office: Office; onRoles: (r: RoleInfo[]) => void; onClose: () => void }) {
  const [at, setAt] = useState('orchestrator')
  const [st, setSt] = useState<SkillStatus | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    api.skills().then(setSt, (e) => setErr(errorText(e)))
  }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target instanceof HTMLTextAreaElement) && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const about = new Map(st?.sources.flatMap((s) => s.skills.map((k) => [k.name, k] as const)))
  const r = roles.find((x) => x.role === at)
  const row = (on: boolean) => `flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left hover:bg-panel2 ${on ? 'bg-panel2' : ''}`
  return (
    <div role="dialog" aria-modal="true" aria-label="Team and skills" className="fixed inset-0 z-50 flex flex-col bg-bg">
      <div className="flex h-14 shrink-0 items-center border-b border-line px-5">
        <h2 className="flex-1 font-semibold">Team and skills</h2>
        <button autoFocus onClick={onClose} className={link}>Close</button>
      </div>
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <nav aria-label="The team" className="shrink-0 overflow-auto border-line bg-side p-2 max-md:max-h-52 max-md:border-b md:w-64 md:border-r">
          <ul>
            {roles.map((x) => (
              <li key={x.role}>
                <button onClick={() => setAt(x.role)} aria-current={at === x.role ? 'page' : undefined} className={row(at === x.role)}>
                  <Avatar office={office} role={x.role} size={32} />
                  <span className="flex-1">{x.title}</span>
                  {(x.note || x.model !== x.usual) && <span className="text-[12px] text-muted">changed</span>}
                </button>
              </li>
            ))}
            <li className="mt-2 border-t border-line pt-2">
              <button onClick={() => setAt('skills')} aria-current={at === 'skills' ? 'page' : undefined} className={`${row(at === 'skills')} min-h-11`}>
                <span className="flex-1">Skills</span>
                {st && st.installed < st.total && <span className="text-[12px] text-link">{st.total - st.installed} to install</span>}
              </button>
              <button onClick={() => setAt('permissions')} aria-current={at === 'permissions' ? 'page' : undefined} className={`${row(at === 'permissions')} min-h-11`}>Permissions</button>
            </li>
          </ul>
        </nav>
        <div className="min-w-0 flex-1 overflow-auto px-6 py-10">
          {err && <p className="mb-6 text-[13px] text-bad">{err}</p>}
          {r ? <Member key={r.role} r={r} office={office} about={about} onSaved={onRoles} /> : at === 'permissions' ? <Permissions /> : st && <Skills st={st} onChange={setSt} />}
        </div>
      </div>
    </div>
  )
}

import { ThemePicker } from './ThemePicker'
import type { Notices } from './notify'
import type { RunInfo } from './types'

const item = 'shrink-0 rounded-md px-2.5 py-1 text-[13px] text-muted enabled:hover:text-ink'

/** always on top: where you are, the search, and what belongs to no project */
export function TopBar({ view, onView, usage, notices, onNotices, onSearch, onNew, onTeam }: {
  /** nothing while a project is open */
  view?: 'projects' | 'office'
  onView: (v: 'projects' | 'office') => void
  usage?: RunInfo['usage']
  notices: Notices
  onNotices: () => void
  onSearch: () => void
  onNew: () => void
  onTeam: () => void
}) {
  return (
    <nav aria-label="Orchestra" className="absolute inset-x-0 top-0 z-30 flex h-13 items-center gap-2 border-b border-line bg-side px-4">
      <button onClick={() => onView('projects')} className="mr-2 text-[16px] font-semibold">Orchestra</button>
      <div role="group" aria-label="View" className="flex rounded-lg border border-line p-0.5">
        {(['projects', 'office'] as const).map((v) => (
          <button key={v} aria-pressed={view === v} onClick={() => onView(v)} className={`rounded-md px-3 py-0.5 text-[13px] ${view === v ? 'bg-panel2 font-medium' : 'text-muted hover:text-ink'}`}>{v === 'projects' ? 'Projects' : 'Office'}</button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 justify-center">
        <button onClick={onSearch} className="flex h-8 w-full max-w-80 min-w-0 items-center gap-3 rounded-lg border border-line px-3 text-[13px] text-muted hover:border-muted">
          <span className="flex-1 truncate text-left">Search projects and chats</span>
          <span className="shrink-0 text-[12px]">⌘K</span>
        </button>
      </div>
      {usage && (
        <span className="shrink-0 px-2 text-[12px] text-muted tabular-nums max-lg:hidden" title="How much of your Claude limit is used">
          5 h <b className={`font-medium ${usage.percent >= 80 ? 'text-amber' : 'text-ok'}`}>{Math.round(usage.percent)}%</b>
          {usage.week !== undefined && <> · week <b className={`font-medium ${usage.week >= 80 ? 'text-amber' : 'text-ok'}`}>{Math.round(usage.week)}%</b></>}
        </span>
      )}
      <button onClick={onNew} className={item}>New project</button>
      <ThemePicker className={item} />
      <button onClick={onTeam} className={`${item} max-md:hidden`}>Team and skills</button>
      <button
        onClick={onNotices}
        disabled={notices === 'blocked'}
        aria-pressed={notices === 'on'}
        title={notices === 'blocked' ? 'Your browser blocks them. Allow notifications in the site settings, next to the address.' : 'Tells you when the team answers or needs you while you look at something else'}
        className={`${item} max-md:hidden`}
      >
        Notifications {notices === 'on' ? 'on' : notices === 'off' ? 'off' : 'blocked'}
      </button>
    </nav>
  )
}

/**
 * How much of the user's 5-hour Claude limit is used. Claude Code tells only its status line, so
 * each session gets one that writes what it is told to a file in the run's own folder. The
 * sandbox does not let agents write there.
 */
import fs from 'node:fs'
import path from 'node:path'

export interface Usage {
  /** 0 to 100 */
  percent: number
  /** the same for the 7-day limit */
  week?: number
  resetsAt: number
}

/** from here on a team that works alone stops and presents */
export const WRAP_AT = Number(process.env.ORCHESTRA_WRAP_AT) || 90

export const usageFile = (runDir: string) => path.join(runDir, 'status.json')

export function statusLine(runDir: string) {
  const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  const file = usageFile(runDir)
  // written next to it and moved, so it is never read half done
  return { type: 'command', command: `cat > ${quote(`${file}.tmp`)} && mv -f ${quote(`${file}.tmp`)} ${quote(file)}`, refreshInterval: 10 }
}

/** missing before the first answer, on an API key, and once the 5 hours are over */
export function parseUsage(raw: string, now = Date.now()): Usage | undefined {
  try {
    const limits = JSON.parse(raw)?.rate_limits
    const w = limits?.five_hour
    const resetsAt = Number(w?.resets_at) * 1000
    if (typeof w?.used_percentage !== 'number' || !(resetsAt > now)) return undefined
    return { percent: Math.min(100, Math.max(0, w.used_percentage)), resetsAt, ...(typeof limits.seven_day?.used_percentage === 'number' ? { week: limits.seven_day.used_percentage } : {}) }
  } catch {
    return undefined
  }
}

/** the limit is shared by all sessions, and one that sleeps knows an older number: the highest is right */
export function readUsage(runDirs: string[], now = Date.now()): Usage | undefined {
  let top: Usage | undefined
  for (const dir of runDirs) {
    try {
      const u = parseUsage(fs.readFileSync(usageFile(dir), 'utf8'), now)
      if (u && (!top || u.percent > top.percent)) top = u
    } catch {
      /* nothing written yet */
    }
  }
  return top
}

/**
 * What an agent has to have done before its word counts. Prompts ask for this too, but these
 * checks look at what really happened (the hook events), so nobody can skip them by forgetting.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Run, RunEvent } from './runs.js'

// ---- pages ------------------------------------------------------------------

export interface Page {
  url: string
  /** the agents that opened it */
  by: string[]
  ts: number
}

/** the same page, however the link is written */
export function pageKey(url: string): string {
  try {
    const u = new URL(url)
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|ref$|fbclid|gclid)/.test(k)) u.searchParams.delete(k)
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase()
  } catch {
    return url
  }
}

/** pages that were really opened, not only seen in a list of search results */
export function openedPages(events: RunEvent[]): Page[] {
  const pages = new Map<string, Page>()
  for (const e of events) {
    if (e.kind !== 'tool_done' || !e.url) continue
    const k = pageKey(e.url)
    const p = pages.get(k) ?? { url: e.url, by: [], ts: e.ts }
    if (!p.by.includes(e.agentType)) p.by.push(e.agentType)
    pages.set(k, p)
  }
  return [...pages.values()]
}

/** links in a presentation that nobody opened */
export function unopenedLinks(presentation: string, events: RunEvent[]): string[] {
  const opened = new Set(openedPages(events).map((p) => pageKey(p.url)))
  const links = [...presentation.matchAll(/["(](https?:\/\/[^"\\\s)]+)(?=["\\)])/g)].map((m) => m[1])
  return [...new Set(links)].filter((l) => !opened.has(pageKey(l)) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(l))
}

// ---- what they really read --------------------------------------------------

/** only letters and digits, so that markup, accents and line breaks make no difference */
const bare = (s: string) => ` ${s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\]\([^)\s]*[^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

const MAX_READ = 6_000_000
/** per run, in memory only: the text their tools returned, and the pages it came from */
const read = new Map<string, { text: string; pages: Set<string> }>()

export function keepRead(runId: string, text: string, url?: string) {
  const r = read.get(runId) ?? { text: '', pages: new Set<string>() }
  if (r.text.length < MAX_READ) r.text += bare(text.slice(0, 500_000))
  if (url) r.pages.add(pageKey(url))
  read.set(runId, r)
}

export const forgetRead = (runId: string) => read.delete(runId)

/** "exact words" in a report that nobody on the team has read anywhere */
export function unreadQuotes(report: string, events: RunEvent[]): string[] {
  const r = read.get(events[0]?.runId ?? '')
  // after a restart, or in a very long chat, we no longer know everything they read
  if (!r || r.text.length >= MAX_READ || openedPages(events).some((p) => !r.pages.has(pageKey(p.url)))) return []
  const known = r.text + bare(events.map((e) => `${e.body ?? ''} ${e.more ?? ''}`).join('\n'))
  // next to a link it is said to be the page's own words; elsewhere it may be a suggestion or somebody's claim
  const lines = report.split('\n').filter((l) => /https?:\/\//.test(l)).join('\n')
  const quotes = [...lines.matchAll(/(?<![^\s([|*_>:])"(?=\S)([^"\n|]{20,600})(?<=\S)"(?![\p{L}\p{N}])|“([^”\n]{20,600})”|«([^»\n]{20,600})»/gu)].map((m) => (m[1] ?? m[2] ?? m[3]).trim())
  return [...new Set(quotes)].filter((q) =>
    q
      .split(/\s*(?:\[?(?:\.{3}|…)\]?|\[[^\]]*\])\s*/)
      .map(bare)
      .some((part) => part.trim().split(' ').length >= 5 && !known.includes(part)),
  )
}

/** links in a report that nobody opened */
export function unopenedInReport(report: string, events: RunEvent[]): string[] {
  const opened = new Set(openedPages(events).map((p) => pageKey(p.url)))
  const links = [...report.matchAll(/(?<!`)https?:\/\/[^\s<>"'`|\])}»”]+/g)].map((m) => m[0].replace(/[.,;:!?*_]+$/, ''))
  return [...new Set(links)].filter((l) => !opened.has(pageKey(l)) && !l.includes('{') && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(l))
}

export interface Unproven {
  links: string[]
  quotes: string[]
}

export function unprovenIn(report: string, events: RunEvent[], role = 'researcher'): Unproven | undefined {
  // the checker also puts in quotation marks how a claim should be worded
  const u = { links: unopenedInReport(report, events), quotes: role === 'researcher' ? unreadQuotes(report, events) : [] }
  return u.links.length || u.quotes.length ? u : undefined
}

const few = (all: string[]) => all.slice(0, 8).map((s) => `- ${s.slice(0, 220)}`).join('\n') + (all.length > 8 ? `\n- and ${all.length - 8} more` : '')

/** what to fix in a report before it counts */
export function askForProof({ links, quotes }: Unproven): string {
  return [
    links.length && `Your report links pages nobody opened:\n${few(links)}\nOpen each one and check that it says what you wrote. If it does not, or it does not load, take the link out, or say in the same line that you did not open it.`,
    quotes.length && `These stand in quotation marks, but the words are in nothing you read:\n${few(quotes)}\nQuote the page word for word in its own language, or drop the quotation marks and say it in your own words. Your own translation is not a quote.`,
    'Then write your whole final message again.',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** the same, for whoever reads the report later */
export function proofNote({ links, quotes }: Unproven): string {
  return [links.length && `Links nobody opened:\n${few(links)}`, quotes.length && `Quotes not found in what was read:\n${few(quotes)}`].filter(Boolean).join('\n\n')
}

// ---- finishing --------------------------------------------------------------

const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
const PROSE = /\.(md|mdx|rst|txt)$/i
const MIN_PAGES = 3

/** why this agent may not finish yet, or nothing. It is asked only once */
export function notDoneYet(events: RunEvent[], agentId: string, agentType: string): string | undefined {
  // only since it was last started or continued
  const mine = events.filter((e) => e.agentId === agentId)
  const since = mine.slice(mine.findLastIndex((e) => e.kind === 'agent_start' || e.kind === 'agent_stop') + 1)
  const did = since.filter((e) => e.kind === 'tool' && !e.blocked)
  if (agentType === 'coder') {
    const lastEdit = did.findLastIndex((e) => EDITS.has(e.tool ?? '') && !PROSE.test(e.text ?? ''))
    if (lastEdit >= 0 && !did.slice(lastEdit + 1).some((e) => e.tool === 'Bash'))
      return 'You changed code and ran nothing afterwards. Run the narrowest check that proves it works (the related tests, a type check, or the program itself) and fix what it shows. If it cannot be run, or the user asked you not to, say so plainly. Then write your whole final message again, with the command and its result under [details].'
  }
  if (agentType === 'designer') {
    const lastPage = did.findLastIndex((e) => EDITS.has(e.tool ?? '') && !PROSE.test(e.text ?? ''))
    if (lastPage >= 0 && !did.slice(lastPage + 1).some((e) => /browser_take_screenshot$/.test(e.tool ?? '')))
      return 'You changed a design and did not look at it afterwards. Open it in the browser tools, take screenshots at 390 and 1280px, compare them with the apps you learned from and fix what is weak. If there is no browser, say so plainly. Then write your whole final message again.'
  }
  if (agentType === 'researcher' && did.some((e) => e.tool === 'WebSearch')) {
    const pages = openedPages(since).length
    if (pages < MIN_PAGES)
      return `You opened only ${pages} ${pages === 1 ? 'page' : 'pages'}. Search results are not evidence: open the best primary sources for your main claims, and look for one that disagrees. If there is really nothing more, say what you tried. Then write your whole final message again.`
  }
  return undefined
}

/** what is missing in a brief for a researcher, who sees nothing but that brief */
export function thinBrief(role: string, prompt: string): string | undefined {
  if (role !== 'researcher' || prompt.trim().length >= 400) return undefined
  return 'this brief is too thin, and vague briefs make agents do the same work twice. Give the researcher: the ONE question, why the user asks and what they already know, what is in and out of scope (and who covers the rest), what kind of sources to prefer, and what to bring back.'
}

// ---- reports ----------------------------------------------------------------

export const reportsDir = (repo: string) => path.join(repo, '.orchestra', 'research')

export interface Report {
  /** the folder of one chat, and the file in it */
  id: string
  role: string
  ts: number
  text: string
}

/** saved reports of a project, newest first */
export function listReports(repo: string, max = 40): Report[] {
  const root = reportsDir(repo)
  try {
    return fs
      .readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith('.md'))
      .map((f) => {
        const file = path.join(f.parentPath, f.name)
        return { file, id: path.relative(root, file), role: f.name.replace(/^\d+-|\.md$/g, ''), ts: fs.statSync(file).mtimeMs }
      })
      .sort((a, b) => b.ts - a.ts)
      .slice(0, max)
      .map(({ file, ...r }) => ({ ...r, text: fs.readFileSync(file, 'utf8').slice(0, 60_000) }))
  } catch {
    return []
  }
}

/** keep every research report as a file, so nothing gets lost when the conversation gets long */
export function saveReport(run: Pick<Run, 'id' | 'repo'>, role: string, text: string, now = new Date()): string | undefined {
  if (!text.trim()) return
  const dir = path.join(reportsDir(run.repo), `${now.toISOString().slice(0, 10)}-${run.id}`)
  try {
    fs.mkdirSync(dir, { recursive: true })
    const n = fs.readdirSync(dir).length + 1
    const name = `${String(n).padStart(2, '0')}-${role.replace(/[^a-z-]/g, '')}.md`
    fs.writeFileSync(path.join(dir, name), `${text.trim()}\n`)
    return path.join('.orchestra', 'research', path.basename(dir), name)
  } catch {
    return
  }
}

/**
 * "Work alone": the user gives the team 1-6 hours and leaves. Orchestra keeps the time. Whenever
 * the team has nothing running it asks the orchestrator for the next step, and near the end it
 * asks for a presentation. This file decides WHAT to do next; index.ts does it.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Ask } from './runs.js'
import { WRAP_AT, type Usage } from './usage.js'

/** shorter in tests */
export const HOUR = Number(process.env.ORCHESTRA_HOUR_MS) || 3_600_000
const MIN = 60_000

/** build: they change the project. research: they only find out what is possible and how */
export type Mode = 'build' | 'research'

export interface Auto {
  /** missing in older chats: build */
  mode?: Mode
  hours: number
  startedAt: number
  until: number
  round: number
  state: 'working' | 'wrapping' | 'done' | 'stopped'
  /** the usage limit was reached; Claude Code carries on by itself when it resets */
  paused?: boolean
  /** rounds in a row in which nobody did anything */
  empty: number
  /** errors in a row */
  failures: number
  /** how many times the presentation was asked for */
  asked: number
  /** it ends early because this much of the 5-hour limit was used */
  usedUp?: number
}

export function newAuto(hours: number, now = Date.now(), mode: Mode = 'build'): Auto {
  return { mode, hours, startedAt: now, until: now + hours * HOUR, round: 1, state: 'working', empty: 0, failures: 0, asked: 0 }
}

export const isOn = (a?: Auto): a is Auto => a?.state === 'working' || a?.state === 'wrapping'

/** time kept free at the end for the presentation */
const wrapTime = (a: Auto) => Math.min(10 * MIN, (a.until - a.startedAt) * (a.hours < 1 ? 0.2 : 0.1))

export interface Now {
  now: number
  /** since when nothing has been running */
  idleSince?: number
  /** the last sign of life */
  lastSign: number
  /** a valid presentation is on disk */
  presented: boolean
  /** of the 5-hour limit, when known */
  usage?: Usage
}

/** little of the 5-hour limit is left: present now, while there is still enough for it */
export const runsLow = (u?: Usage): u is Usage => !!u && u.percent >= WRAP_AT

export type Step = 'round' | 'wrap' | 'nudge' | 'finish' | null

const SILENCE = 20 * MIN

export function nextStep(a: Auto, s: Now): Step {
  if (!isOn(a)) return null
  const idle = s.idleSince !== undefined && s.now - s.idleSince > Math.min(2000 * 2 ** a.failures, 10 * MIN)
  if (a.state === 'working') {
    if (a.paused) return s.now >= a.until ? 'finish' : null
    if (a.failures > 7) return 'finish'
    if (s.now >= a.until - wrapTime(a) || runsLow(s.usage)) return 'wrap'
    // a round counts as empty from its start, so look only after it had its chance
    if (idle) return a.empty >= (a.mode === 'research' ? 2 : 4) ? 'wrap' : 'round'
    return s.now - s.lastSign > SILENCE ? 'nudge' : null
  }
  if (idle) return s.presented || a.asked >= 3 || a.failures > 3 ? 'finish' : 'wrap'
  // a last task may still be running, but not forever
  return s.now > a.until + 20 * MIN ? 'finish' : null
}

/** what to answer when Claude Code asks for permission and nobody is there */
export function decideAlone(ask: Ask): Record<string, unknown> {
  const no = (message: string) => ({ behavior: 'deny', message })
  if (ask.tool === 'AskUserQuestion') return no('The user is away. Decide yourself, pick what fits their goal best, and write the choice and the reason in .orchestra/journal.md.')
  const why = awayRule(ask.tool, ask.input)
  if (why) return no(why)
  return ask.tool === 'ExitPlanMode' ? { behavior: 'allow', updatedInput: ask.input } : { behavior: 'allow' }
}

const ALONE = new Set([
  'Bash', 'BashOutput', 'KillShell', 'KillBash', 'Read', 'Grep', 'Glob', 'LSP', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'WebSearch', 'WebFetch',
  'Agent', 'Task', 'SendMessage', 'Skill', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TaskOutput', 'TaskStop', 'ExitPlanMode', 'EnterPlanMode', 'ToolSearch', 'SubagentHandback', 'Monitor',
])

/** looking at what was built, in Playwright's own browser: no scripts, no uploads, only local pages */
const LOOK = /^mcp__\w*playwright\w*__browser_(navigate|take_screenshot|snapshot|resize|click|type|press_key|hover|emulate_media|console_messages|wait_for|select_option|fill_form|navigate_back|close)$/
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/

/** git commands that can lose work you have not committed; nobody is there to be asked */
const GIT_LOSES = /\bgit(\s+-[cC]\s+\S+|\s+--?[\w-]+(=\S+)?)*\s+(stash|restore|checkout|switch|reset|rebase|clean|rm|branch\s+-\S*[dDmM])\b/

/** stricter rules while the user is away. Returns why not, or nothing when it is fine */
export function awayRule(tool: string, input: Record<string, unknown>): string | undefined {
  if (tool === 'AskUserQuestion') return undefined // answered in decideAlone
  if (LOOK.test(tool)) return tool.endsWith('__browser_navigate') && !LOCAL.test(String(input.url ?? '')) ? 'while the user is away the browser opens only pages served on localhost. Use WebFetch for the web.' : undefined
  if (!ALONE.has(tool)) return `${tool} is off while the user is away. Work with the project files and the web.`
  if (tool === 'Bash' && GIT_LOSES.test(String(input.command ?? ''))) return 'this git command could lose work of the user that is not committed. While they are away, undo your own changes with Edit.'
  if (input.dangerouslyDisableSandbox) return 'commands must stay in the sandbox while the user is away. Find another way, or list it under "open" for the user.'
  return undefined
}

function left(a: Auto, now: number): string {
  const m = Math.max(0, Math.round((a.until - now) / MIN))
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

const RESEARCH = `This is RESEARCH ONLY: find out what is possible and how it could be done. Nothing in the project changes and nothing is built or installed (a hook enforces it); only researcher, checker, explorer, architect, reviewer and security work.`

function researchKickoff(a: Auto, now: number): string {
  return `[Orchestra timer] The user gives you ${left(a, now)} for research and is away until then, so never ask or wait for them. ${RESEARCH}
Work like a good research lead. First write down what decision the user has to make and the 3-6 questions that would settle it: what exists already, which ways there are, what each costs in work, money and risk, what speaks against each, and what fits this project. Let explorer read the project where it matters, and start 2-4 researchers in parallel, each with its own question and a full brief.
Keep .orchestra/journal.md yourself with Write/Edit: the decision, a table of the questions with what is answered, by which links and how sure, options with pros and cons, dead ends, contradictions. Each report is saved by itself in .orchestra/research/, so note the file instead of copying it. If it has notes of an earlier session, keep only what still matters. The final presentation is made from it.
Then start now.`
}

export function kickoff(a: Auto, now = Date.now()): string {
  if (a.mode === 'research') return researchKickoff(a, now)
  return `[Orchestra timer] The user is leaving you to work alone for ${left(a, now)}. They will not answer until the time is up, so never ask or wait for them: you decide, design and features included.
Start with a short plan toward the user's goal (their message, this conversation and the project memory). Let explorer and architect research on the web how good products solve this, and let two agents argue about the important choices with SendMessage before you decide.
Keep .orchestra/journal.md yourself with Write/Edit: goal, plan, done, discoveries (with source links), decisions (with the reason), ideas. Update it after every step: it is your memory when the conversation gets long, and what the final presentation is made from. If it has notes of an earlier session, keep only what still matters.
You work on the user's real files and they are away: keep the project working after every step.
Then start the first step now.`
}

/** what research needs most at this point. `checked`: a checker has worked in this session */
export function researchPhase(a: Auto, now: number, checked: boolean): string {
  const gone = (now - a.startedAt) / Math.max(1, a.until - a.startedAt)
  if (gone < 0.35) return 'WIDE: is any question still without an answer, or an obvious option nobody looked at? Send researchers there. Do not go deep yet.'
  if (gone < 0.6) return 'DEEP AND AGAINST: take the 2-3 best options. Have one researcher look for what goes wrong with them in practice (limits, hidden costs, people who gave up on them), one settle the contradictions in the journal at the primary source, and architect work out how the favourite would fit this project.'
  if (!checked) return 'CHECK: give checker the claims your recommendation rests on, with their links, and every number you want to show. Correct the journal with the result. Nothing goes in the presentation that did not hold.'
  return 'CLOSE THE GAPS: fix what checker found, answer the open question that could still change the recommendation, and write down what would change your mind. If nothing is left that matters, say so and stop searching.'
}

export function roundPrompt(a: Auto, now = Date.now(), usage?: Usage, checked = false): string {
  const fresh = a.empty >= 2
    ? '\nThe last rounds did nothing. Look from a new angle: use it as its users would, compare it with the best similar products, or study a related topic that could make it better. Then act on it.'
    : ''
  const used = usage ? ` ${Math.round(usage.percent)}% of the user's 5-hour Claude limit is used; at ${WRAP_AT}% you will be asked to stop and present, so choose a step that fits.` : ''
  if (a.mode === 'research')
    return `[Orchestra timer] ${left(a, now)} left, step ${a.round}.${used} The user is still away: do not ask, decide. ${RESEARCH}
Read .orchestra/journal.md, then do the next step, in parallel where possible. What it needs now:\n${researchPhase(a, now, checked)}\nStay on the subject and do not repeat finished searches. Then update the journal.${fresh}`
  return `[Orchestra timer] ${left(a, now)} left, step ${a.round}.${used} The user is still away: do not ask, decide.
Read .orchestra/journal.md (if a browser tool is available, serve what was built on localhost and look at it now and then), then start the ONE next step that helps the user's goal most, with whoever fits (in parallel when independent). In this order: fix what is broken, run and check what was built, build the next thing in the plan, take an open line of .orchestra/todo.md that belongs to the goal, research what you are unsure about, improve design and ease of use, explore closely related ideas.
Stay on the user's subject. Do not redo finished work, change things back and forth, or add what the user would not want. Let agents question each other's work. Then update the journal.${fresh}`
}

export const NUDGE = '[Orchestra timer] Nothing has happened for a while. If an agent or command hangs, stop it and go on with the next step.'

export function wrapPrompt(a: Auto): string {
  const again = a.asked > 0 ? 'The presentation file is missing or is not valid JSON. Write it again.\n' : ''
  const why = a.usedUp
    ? `${a.usedUp}% of the user's 5-hour Claude limit is used, so finish now, before it runs out. ${again}Start nothing new and stop the agents that still run. Write the presentation first, from the journal and what you already know, with unfinished work under "open". Only after that, if the project is left broken, have one agent repair it. Write`
    : `Time to finish. ${again}Start nothing new, stop what still runs, and make sure the project is not left broken. Then write`
  const research = a.mode === 'research'
  return `[Orchestra timer] ${why} the presentation for the user to .orchestra/presentation.json yourself with Write. It is shown as slides, so write like a person presenting to a friend: plain, short, concrete, in the user's language, and honest about what does not work or was not tested. At most 6 items per list, each text at most 2 short sentences. "by" is the role that did it.
{
  "title": "what this session was about, max 8 words",
  "summary": "2-3 sentences: where the project is now",
${research
    ? `  "discoveries": [{"title": "", "text": "", "by": "explorer", "link": "https://the page that shows it", "sure": "sure | likely | unsure"}],
  "ideas": [{"title": "a way to do it, the best one first", "text": "what it gives, and its price in work, money or risk", "by": "architect"}],
  "decisions": [{"title": "what you recommend", "text": "why, why not the others, and what would change your mind", "by": "orchestrator"}],
  "tryIt": ["how to do the recommended way, one step per line"],
  "open": ["what you could not find out, or the user has to choose"]`
    : `  "built": [{"title": "", "text": "", "by": "coder"}],
  "discoveries": [{"title": "", "text": "", "by": "explorer", "link": "https://source, or leave out"}],
  "decisions": [{"title": "what you chose", "text": "why, and what you turned down", "by": "orchestrator"}],
  "ideas": [{"title": "how to make it even better", "text": "", "by": "architect"}],
  "tryIt": ["one step per line to see the result"],
  "open": ["what is unfinished, untested or needs the user"]`}
}
Update .orchestra/memory.md too${research ? ', with the findings, your recommendation and the most useful links' : ''}. Then reply with one short sentence for the chat.`
}

// ---- presentation --------------------------------------------------------------

export interface Item {
  title: string
  text: string
  by?: string
  link?: string
  /** how certain a finding is */
  sure?: 'sure' | 'likely' | 'unsure'
}

export interface Presentation {
  id: string
  mode?: Mode
  title: string
  summary: string
  built: Item[]
  discoveries: Item[]
  decisions: Item[]
  ideas: Item[]
  tryIt: string[]
  open: string[]
  /** the team's notes, when it could not make the presentation itself */
  notes?: string
  startedAt: number
  endedAt: number
  hours: number
  steps: number
}

export const journalFile = (dir: string) => path.join(dir, '.orchestra', 'journal.md')
export const presentationFile = (dir: string) => path.join(dir, '.orchestra', 'presentation.json')
const presentationsDir = (repo: string) => path.join(repo, '.orchestra', 'presentations')

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 12) : [])

/** the team writes this file, so take only the fields we know, as plain text */
export function parsePresentation(raw: string): Pick<Presentation, 'title' | 'summary' | 'built' | 'discoveries' | 'decisions' | 'ideas' | 'tryIt' | 'open'> | null {
  let j: any
  try {
    j = JSON.parse(raw)
  } catch {
    return null
  }
  const items = (v: unknown): Item[] =>
    list(v)
      .map((x: any) => ({ title: str(x?.title, 200), text: str(x?.text, 1000), by: str(x?.by, 40).toLowerCase() || undefined, link: /^https?:\/\//.test(x?.link) ? str(x.link, 500) : undefined, sure: ['sure', 'likely', 'unsure'].includes(x?.sure) ? x.sure : undefined }))
      .filter((x) => x.title || x.text)
  const lines = (v: unknown) => list(v).map((x) => str(x, 500)).filter(Boolean)
  const p = {
    title: str(j?.title, 200), summary: str(j?.summary, 2000),
    built: items(j?.built), discoveries: items(j?.discoveries), decisions: items(j?.decisions), ideas: items(j?.ideas),
    tryIt: lines(j?.tryIt), open: lines(j?.open),
  }
  return p.title && p.summary ? p : null
}

const read = (f: string) => {
  try {
    return fs.readFileSync(f, 'utf8')
  } catch {
    return ''
  }
}

/** written in this session, not left over from the one before */
export function readPresentation(dir: string, a: Auto) {
  const f = presentationFile(dir)
  try {
    if (fs.statSync(f).mtimeMs < a.startedAt) return null
  } catch {
    return null
  }
  return parsePresentation(read(f))
}

/** save it in the project, where it stays when the chat is deleted */
export function savePresentation(run: { id: string; repo: string; prompt: string }, a: Auto, now = Date.now()): Presentation {
  const made = readPresentation(run.repo, a)
  const p: Presentation = {
    ...(made ?? {
      title: run.prompt.replace(/\s+/g, ' ').slice(0, 80), summary: '',
      built: [], discoveries: [], decisions: [], ideas: [], tryIt: [], open: [],
      notes: read(journalFile(run.repo)).slice(0, 50_000),
    }),
    id: `${new Date(a.startedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${run.id}`,
    mode: a.mode, startedAt: a.startedAt, endedAt: now, hours: a.hours, steps: a.round,
  }
  fs.mkdirSync(presentationsDir(run.repo), { recursive: true })
  fs.writeFileSync(path.join(presentationsDir(run.repo), `${p.id}.json`), JSON.stringify(p, null, 2))
  return p
}

export function listPresentations(repo: string): Presentation[] {
  let names: string[] = []
  try {
    names = fs.readdirSync(presentationsDir(repo)).filter((n) => n.endsWith('.json'))
  } catch {
    /* none yet */
  }
  return names
    .sort()
    .reverse()
    .slice(0, 30)
    .flatMap((n) => {
      try {
        return [JSON.parse(read(path.join(presentationsDir(repo), n))) as Presentation]
      } catch {
        return []
      }
    })
}

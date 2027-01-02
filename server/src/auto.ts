/**
 * "Work alone": the user gives the team 1-6 hours and leaves. Orchestra keeps the time. Whenever
 * the team has nothing running it asks the orchestrator for the next step, and near the end it
 * asks for a presentation. This file decides WHAT to do next; index.ts does it.
 */
import { presentationGuide } from './presentation.js'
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

/** little of the 5-hour limit is left */
export const runsLow = (u?: Usage): u is Usage => !!u && u.percent >= WRAP_AT

/** the limit is new again well before the time is up, so the team waits for it instead of finishing */
export const canRest = (a: Auto, u: Usage) => u.resetsAt + 20 * MIN < a.until - wrapTime(a) && (u.week ?? 0) < WRAP_AT

export type Step = 'round' | 'wrap' | 'nudge' | 'finish' | null

const SILENCE = 20 * MIN

export function nextStep(a: Auto, s: Now): Step {
  if (!isOn(a)) return null
  const idle = s.idleSince !== undefined && s.now - s.idleSince > Math.min(2000 * 2 ** Math.max(a.failures, a.empty), 10 * MIN)
  if (a.state === 'working') {
    if (a.paused) return s.now >= a.until ? 'finish' : null
    if (a.failures > 7) return 'finish'
    if (s.now >= a.until - wrapTime(a) ) return 'wrap'
    // whoever still works may finish; the next step waits for the new limit
    if (runsLow(s.usage)) return canRest(a, s.usage) ? null : 'wrap'
    // they work until the time or the limit is up. Rounds that bring nothing only make the breaks longer
    if (idle) return 'round'
    return s.now - s.lastSign > SILENCE ? 'nudge' : null
  }
  if (idle) return s.presented || a.asked >= 3 || a.failures > 3 ? 'finish' : 'wrap'
  // a last task may still be running, but not forever
  return s.now > a.until + 20 * MIN ? 'finish' : null
}

/** what to answer when Claude Code asks for permission and nobody is there */
export function decideAlone(ask: Ask, like = false): Record<string, unknown> {
  const no = (message: string) => ({ behavior: 'deny', message })
  if (ask.tool === 'AskUserQuestion') return no('The user is away. Decide yourself, pick what fits their goal best, and write the choice and the reason in .orchestra/journal.md.')
  const why = awayRule(ask.tool, ask.input, like)
  if (why) return no(why)
  // auto mode lets normal work through by itself. What it wants to ask you about has to wait for you
  if (like && ask.tool !== 'ExitPlanMode') return no('This needs the user, who is away. Do not look for a way around it: go on with something else, and say in the presentation what is waiting for them.')
  return ask.tool === 'ExitPlanMode' ? { behavior: 'allow', updatedInput: ask.input } : { behavior: 'allow' }
}

const ALONE = new Set([
  'Bash', 'BashOutput', 'KillShell', 'KillBash', 'Read', 'Grep', 'Glob', 'LSP', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'WebSearch', 'WebFetch',
  'Agent', 'Task', 'SendMessage', 'Skill', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TaskOutput', 'TaskStop', 'ExitPlanMode', 'EnterPlanMode', 'ToolSearch', 'SubagentHandback', 'Monitor',
])

/** looking at what was built, in Playwright's own browser: no scripts, no uploads, only local pages */
const LOOK = /^mcp__\w*playwright\w*__browser_(navigate|take_screenshot|snapshot|resize|click|type|press_key|hover|emulate_media|console_messages|wait_for|select_option|fill_form|navigate_back|close)$/
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/

/** your own browser, when the team is as free as Claude Code */
const CHROME = /^mcp__claude-in-chrome__(?!file_upload$|upload_image$)\w+$/

/** git commands that can lose work you have not committed; nobody is there to be asked */
const GIT_LOSES = /\bgit(\s+-[cC]\s+\S+|\s+--?[\w-]+(=\S+)?)*\s+(stash|restore|checkout|switch|reset|rebase|clean|rm|branch\s+-\S*[dDmM])\b/

/** stricter rules while the user is away. Returns why not, or nothing when it is fine */
export function awayRule(tool: string, input: Record<string, unknown>, like = false): string | undefined {
  if (like && CHROME.test(tool)) return undefined
  if (tool === 'AskUserQuestion') return undefined // answered in decideAlone
  if (LOOK.test(tool)) return tool.endsWith('__browser_navigate') && !LOCAL.test(String(input.url ?? '')) ? 'while the user is away the browser opens only pages served on localhost. Use WebFetch for the web.' : undefined
  if (!ALONE.has(tool)) return `${tool} is off while the user is away. Work with the project files and the web.`
  if (tool === 'Bash' && GIT_LOSES.test(String(input.command ?? ''))) return 'this git command could lose work of the user that is not committed. While they are away, undo your own changes with Edit.'
  if (input.dangerouslyDisableSandbox && !like) return 'commands must stay in the sandbox while the user is away. Find another way, or list it under "open" for the user.'
  return undefined
}

function left(a: Auto, now: number): string {
  const m = Math.max(0, Math.round((a.until - now) / MIN))
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

const RESEARCH = `This is RESEARCH ONLY: find out what is possible and how it could be done. Nothing in the project changes and nothing is built or installed (a hook enforces it); only researcher, checker, explorer, architect, reviewer and security work.`

function researchKickoff(a: Auto, now: number): string {
  return `[Orchestra timer] The user gives you ${left(a, now)} for research and is away until then, so never ask or wait for them. ${RESEARCH}
First read what the user has already told you: the project memory, and the folders they opened for you if there are any.
Then decide which kind of work this is and write it at the top of .orchestra/journal.md:
COLLECT, when they want things found (jobs, products, places, companies, papers). They want as many as really fit, so the number of good finds is the result. Write down their conditions word for word, and which are musts and which only wishes. A wish that is not met goes in a column, it does not throw the item out. List the sources worth going through (sites, boards, official lists, public APIs, one per country or kind). Start 3-4 researchers in parallel, each with its own sources, and tell each to read whole result lists page by page rather than one search per item, and to bring back EVERY item that meets the musts as table rows: name, where, date, the facts asked for, link. No essays, no background about each item.
DECIDE, when they want an answer or a choice. Write down the decision, the 3-6 questions that would settle it, which ways there are, what each costs, and what speaks against each. Let explorer read the project where it matters, and start 2-4 researchers in parallel, each with its own question and a full brief.
Keep .orchestra/journal.md yourself with Write/Edit. COLLECT: one table with every find, and a table of the sources with what was read and what is left. DECIDE: the questions with what is answered, by which links and how sure, options, dead ends, contradictions. Each report is saved by itself in .orchestra/research/, so note the file instead of copying it. If the journal has notes of an earlier session, keep only what still matters. The final presentation is made from it.
Then start now.`
}

/** what counts as useful work when nobody is there to say so */
const PURPOSE = `Every step serves ONE of two things: a feature the user would use, or a better looking and easier app. Before you hand something out, finish this sentence in the journal: "After this the user can ..." or "After this the user sees ...". If you cannot, choose something else.
You are free to decide which features go in, how much to research, how many agents work and when an idea is dropped. Do not add technology, refactoring, documents or extra tests for their own sake: they are fine when the plan of the user names them or a feature needs them.
Finish one thing before you open the next: built, run, looked at. What cannot be run here (a missing program, a blocked download) goes on the list for the user, and nothing more is built on top of it.
Do not remove what the user has, change their data, spend money or open accounts.`

export function kickoff(a: Auto, now = Date.now()): string {
  if (a.mode === 'research') return researchKickoff(a, now)
  return `[Orchestra timer] The user is leaving you to work alone for ${left(a, now)}. They will not answer until the time is up, so never ask or wait for them: you decide, design and features included. You do not stop before the time is up.
Start with the user's goal (their message, this conversation and the project memory). In the first message start explorer on the project and 2-4 researchers on similar apps and GitHub projects: which features they have, what their users love or miss, how the good ones look. Let two agents argue about the important choices with SendMessage before you decide.
From that make a list in .orchestra/journal.md under "Next", best first: features and improvements of the looks, each with what the user gets from it. This list never runs empty: when it gets short, send researchers for more.
${PURPOSE}
Keep everybody busy. As soon as one agent reports, give out the next job in the same turn, also while others still work: what follows from the report, or the top of the list. Several jobs run side by side when they do not touch the same files.
Keep .orchestra/journal.md yourself with Write/Edit: goal, the list, done, discoveries (with source links), decisions (with the reason). Update it after every step: it is your memory when the conversation gets long, and what the final presentation is made from. If it has notes of an earlier session, keep only what still matters.
You work on the user's real files and they are away: keep the project working after every step.
Then start the first step now.`
}

/** what research needs most at this point. `checked`: a checker has worked in this session */
export function researchPhase(a: Auto, now: number, checked: boolean): string {
  const gone = (now - a.startedAt) / Math.max(1, a.until - a.startedAt)
  const collect = gone < 0.75
    ? 'COLLECT: keep adding finds. Take the sources that are still unread or only half read, then new ones: other countries or cities, other names for the same thing, smaller and local sites, the pages of the companies themselves. When those are used up, loosen the wishes one at a time and mark what you loosened. Do not study single finds or side subjects yet.'
    : 'COLLECT: have checker open the finds in bulk and mark the ones that are gone or miss a must. Then rank all of them against what the user asked for, with the reason in a few words, and fill the gaps in the table.'
  const decide =
    gone < 0.35 ? 'DECIDE, WIDE: is any question still without an answer, or an obvious option nobody looked at? Send researchers there. Do not go deep yet.'
    : gone < 0.6 ? 'DECIDE, DEEP AND AGAINST: take the 2-3 best options. Have one researcher look for what goes wrong with them in practice (limits, hidden costs, people who gave up on them), one settle the contradictions in the journal at the primary source, and architect work out how the favourite would fit this project.'
    : !checked ? 'DECIDE, CHECK: give checker the claims your recommendation rests on, with their links, and every number you want to show. Correct the journal with the result. Nothing goes in the presentation that did not hold.'
    : 'DECIDE, CLOSE THE GAPS: fix what checker found, answer the open question that could still change the recommendation, and write down what would change your mind.'
  return `If this is a COLLECT task:\n${collect}\nIf it is a DECIDE task:\n${decide}`
}

export function roundPrompt(a: Auto, now = Date.now(), usage?: Usage, checked = false): string {
  const fresh = a.empty >= 2
    ? '\nThe last rounds did nothing, but the user gave you this time to use it: do not answer that you are finished. Start agents on something new that serves the goal: use the app as its users would and note what annoys, compare it screen by screen with the best similar apps, or look for a feature their users love. Then act on it.'
    : ''
  const used = usage ? ` ${Math.round(usage.percent)}% of the user's 5-hour Claude limit is used; at ${WRAP_AT}% the next step waits for a new limit, or you present if the time is nearly up.` : ''
  if (a.mode === 'research')
    return `[Orchestra timer] ${left(a, now)} left, step ${a.round}.${used} The user is still away: do not ask, decide. ${RESEARCH}
Read .orchestra/journal.md, then do the next step, in parallel where possible. What it needs now:\n${researchPhase(a, now, checked)}\nStay on the subject and do not repeat finished searches. Then update the journal.${fresh}`
  return `[Orchestra timer] ${left(a, now)} left, step ${a.round}.${used} The user is still away: do not ask, decide.
Read .orchestra/journal.md, then hand out the next work, to as many agents as can work side by side. Fix first what is broken for the user. Then take the best of the list: a feature, or a better look. When the last few steps were all features, let the designer look at the whole app in the browser and improve the weakest screen; when they were all looks, build a feature. When the list is short, send researchers to similar apps and GitHub projects for more, and take open lines of .orchestra/todo.md that belong to the goal.
${PURPOSE}
As soon as one agent reports, give out the next job, also while others still work. Stay on the user's subject. Do not redo finished work or change things back and forth. Let agents question each other's work. Then update the journal.${fresh}`
}

export const NUDGE = '[Orchestra timer] Nothing has happened for a while. If an agent or command hangs, stop it and go on with the next step.'

export function wrapPrompt(a: Auto): string {
  const again = a.asked > 0 ? 'The presentation file is missing or is not valid JSON. Write it again.\n' : ''
  const why = a.usedUp
    ? `${a.usedUp}% of the user's 5-hour Claude limit is used, so finish now, before it runs out. ${again}Start nothing new and stop the agents that still run. Write the presentation first, from the journal and what you already know, with unfinished work in the last section. Only after that, if the project is left broken, have one agent repair it. Write`
    : `Time to finish. ${again}Start nothing new, stop what still runs, and make sure the project is not left broken. Then write`
  return `[Orchestra timer] ${why} the presentation for the user to .orchestra/presentation.json yourself with Write, as valid JSON.
${presentationGuide(a.mode)}
Update .orchestra/memory.md too${a.mode === 'research' ? ', with the findings, your recommendation and the most useful links' : ''}. Then reply with one short sentence for the chat.`
}

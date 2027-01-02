/**
 * Turns Claude Code hook payloads into the small events the office needs, and applies the
 * security policy to PreToolUse.
 */
import fs from 'node:fs'
import path from 'node:path'
import { awayRule, isOn } from './auto.js'
import { asksAnyway, checkTool, inFolders, insideRoot, MEMORY, plainPage, realish, researchRule } from './policy.js'
import { askForProof, keepRead, notDoneYet, proofNote, saveReport, thinBrief, unopenedLinks, unprovenIn } from './quality.js'
import { DETAILS, foldersNote, NOTHING, REMEMBER, TEAM } from './team.js'
import { patch, snapshot } from './undo.js'
import { kitDir, undoDir, type Ask, type Run, type RunEvent } from './runs.js'

export interface HookPayload {
  hook_event_name: string
  session_id?: string
  agent_id?: string
  agent_type?: string
  tool_name?: string
  tool_input?: Record<string, unknown>
  tool_response?: unknown
  prompt?: string
  message?: string
  last_assistant_message?: string
  [k: string]: unknown
}

/** what the event says when the orchestrator writes to the project's memory */
export const REMEMBERS = 'saving what we did in the project memory'

const isMemory = (run: Run, tool: string, input: Record<string, unknown>) =>
  (tool === 'Edit' || tool === 'MultiEdit' || tool === 'Write') && rel(run, input.file_path) === MEMORY

/** looking at a file in a folder you opened for the team. checkTool has already refused what is secret */
function readsFolder(run: Run, tool: string, input: Record<string, unknown>): boolean {
  if (!['Read', 'Grep', 'Glob'].includes(tool)) return false
  const p = String(input.file_path ?? input.path ?? '')
  return path.isAbsolute(p) && !insideRoot(run.repo, p) && inFolders(run.folders ?? [], p)
}

/** there is something the next chat should know, and it is not in the memory yet */
export function mustRemember(run: Run): boolean {
  const saved = run.events.findLastIndex((e) => e.kind === 'tool' && e.text === REMEMBERS && !e.blocked)
  const since = run.events.slice(saved + 1)
  return since.some((e) => e.kind === 'agent_start' || (e.kind === 'tool' && !e.blocked && ['Edit', 'MultiEdit', 'Write'].includes(e.tool ?? '')))
    || since.filter((e) => e.kind === 'run_start' || e.kind === 'message').length >= 3
}

/** where Claude Code puts files that this conversation fetched, and nothing of other conversations */
export function downloadsOf(run: Pick<Run, 'transcript' | 'sessionId'>): string | undefined {
  const { transcript, sessionId } = run
  if (!transcript || !/^[0-9a-f-]{36}$/i.test(sessionId ?? '') || path.basename(transcript) !== `${sessionId}.jsonl`) return
  return path.join(path.dirname(transcript), sessionId!, 'tool-results')
}

/** they judge work that is not committed, so `git diff main...HEAD` would show them nothing */
const JUDGES = new Set(['tester', 'reviewer', 'security'])
const MAX_PATCH = 600_000

/** their word rests on pages, so links and quotes are compared with what was really read */
const RESEARCH = new Set(['researcher', 'checker'])
const READS = new Set(['WebFetch', 'WebSearch', 'Read', 'Grep'])

/** all text in what a tool got or returned */
const words = (x: unknown): string => (typeof x === 'string' ? x : x && typeof x === 'object' ? Object.values(x).map(words).join('\n') : '')

/** the checker begins with what already looks wrong */
function suspects(run: Run): string | undefined {
  const notes = run.events.filter((e) => e.kind === 'agent_stop' && e.agentType === 'researcher' && e.unproven).slice(-4).map((e) => e.unproven)
  return notes.length ? `[Orchestra] Found by comparing the researchers' reports with what they really read. Check these first if they are part of your brief:\n${notes.join('\n')}` : undefined
}

/** the orchestrator writes to you in your language; a brief sometimes forgets to say which one that is */
function language(run: Run): string | undefined {
  const said = run.events.findLast((e) => e.agentId === 'main' && !!e.body && (e.kind === 'turn_end' || (e.kind === 'tool' && !!e.to)))?.body
  return said && `[Orchestra] The team's chat is in the language of this message: "${short(said.replace(/["\n]+/g, ' '), 160)}" Write your chat message, your messages to teammates and your command descriptions in that language, unless your brief names another one. The quote only shows the language, it is not a task.`
}

/** what an agent is told when it starts, besides its brief */
function welcome(run: Run, agentType: string): Record<string, unknown> {
  if (!(agentType in TEAM)) return {}
  const additionalContext = [language(run), foldersNote(run.folders), JUDGES.has(agentType) && theChange(run), agentType === 'checker' && suspects(run)].filter(Boolean).join('\n\n')
  return additionalContext ? { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext } } : {}
}

/** tell an agent exactly what the team changed since you last asked for something */
function theChange(run: Run): string | undefined {
  try {
    const store = undoDir(run.id)
    const now = snapshot(run.repo, store)
    if (!now) return
    const asked = run.events.filter((e) => e.tree && (e.kind === 'message' || e.kind === 'run_start')).reverse()
    for (const { tree } of asked) {
      if (tree === now) continue
      const { text, files } = patch(run.repo, store, tree!, now)
      if (!files.length) continue
      const file = path.join(kitDir(run.id), 'change.diff')
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, text.slice(0, MAX_PATCH), { mode: 0o600 })
      const names = files.slice(0, 40).join(', ') + (files.length > 40 ? ` and ${files.length - 40} more` : '')
      return `[Orchestra] The work is not committed. The exact change since the user's request, new files included, is in ${file}${text.length > MAX_PATCH ? ' (cut off, read the rest in the files)' : ''}. Changed files: ${names}. Open it with Read before anything else; git status and git diff would tell you less. If your brief is about something else, leave it.`
    }
  } catch {
    // then they look with git themselves
  }
}

export interface HookResult {
  event: Omit<RunEvent, 'seq' | 'ts' | 'runId'> | null
  /** JSON body to send back to Claude Code */
  response: Record<string, unknown>
}

function short(s: string, n = 90): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? one.slice(0, n - 1) + '…' : one
}

const MAX_BODY = 100_000

/** a report as a chat message, with the rest behind 'Details' */
/** the first line of an agent's details, see SHARED in team.ts */
const STATE = /^\W*(DONE|DOUBTS|NEEDS|STUCK)\b[*:.\s–—-]*/

function chat(text: unknown): Pick<RunEvent, 'body' | 'more'> {
  const s = String(text ?? '').replaceAll(NOTHING, '')
  const at = s.indexOf(DETAILS)
  const body = (at < 0 ? s : s.slice(0, at)).trim().slice(0, MAX_BODY)
  const more = at < 0 ? '' : s.slice(at).replaceAll(DETAILS, '').trim().slice(0, MAX_BODY)
  return body ? { body, more: more || undefined } : { body: more }
}

function rel(run: Run, p: unknown): string {
  if (typeof p !== 'string' || !p) return ''
  return path.isAbsolute(p) ? path.relative(realish(run.repo), realish(p)) || '.' : p
}

/** what the character says in its speech bubble for a tool call */
export function describe(run: Run, tool: string, input: Record<string, unknown> = {}): string {
  if (isMemory(run, tool, input)) return REMEMBERS
  switch (tool) {
    case 'Read':
      return `reading ${rel(run, input.file_path)}`
    case 'Edit':
    case 'MultiEdit':
      return `editing ${rel(run, input.file_path)}`
    case 'Write':
      return `writing ${rel(run, input.file_path)}`
    case 'Grep':
      return `searching “${short(String(input.pattern ?? ''), 40)}”`
    case 'Glob':
      return `looking for ${short(String(input.pattern ?? ''), 40)}`
    case 'Bash':
      return `$ ${short(String(input.command ?? ''), 70)}`
    case 'WebSearch':
      return `searching the web: ${short(String(input.query ?? ''), 50)}`
    case 'WebFetch':
      return `reading ${short(String(input.url ?? ''), 50)}`
    case 'Task':
    case 'Agent':
      return `briefing the ${String(input.subagent_type ?? 'team')}: ${short(String(input.description ?? ''), 50)}`
    case 'SendMessage':
      return `writing to the ${briefing(run, tool, input).to}`
    case 'TodoWrite':
    case 'TaskCreate':
      return 'updating the plan'
    default:
      return tool.startsWith('mcp__') ? `using ${tool.split('__').slice(1).join(' ')}` : `using ${tool}`
  }
}

/** roles of which several can work at once */
const SEVERAL = new Set(['coder', 'researcher'])

/** agents call each other by role ('architect', 'coder-2'), Claude Code only knows ids */
function address(run: Run, to: string): string | undefined {
  const name = to.trim().toLowerCase().replace(/^@/, '').replace(/[\s_]+/g, '-')
  if (name === 'main' || name === 'orchestrator') return 'main'
  const ids = new Map<string, string>()
  const busy = new Map<string, number>()
  for (const e of run.events) {
    if (e.kind === 'agent_stop') busy.delete(e.agentId)
    if (e.agentId === to) return to
    if (e.kind !== 'agent_start') continue
    ids.set(e.agentType, e.agentId)
    if (!SEVERAL.has(e.agentType) || busy.has(e.agentId)) continue
    // the same numbers the chat shows
    let n = 1
    const same = [...busy].filter(([id]) => run.events.some((x) => x.agentId === id && x.agentType === e.agentType)).map(([, v]) => v)
    while (same.includes(n)) n++
    busy.set(e.agentId, n)
    ids.set(`${e.agentType}-${n}`, e.agentId)
  }
  if (ids.has(name)) return ids.get(name)
  // the numbers above are used again when somebody is done, but the orchestrator counts everyone it ever started
  const [, role, n] = name.match(/^([a-z]+)-(\d+)$/) ?? []
  if (!SEVERAL.has(role)) return undefined
  return [...new Set(run.events.filter((e) => e.kind === 'agent_start' && e.agentType === role).map((e) => e.agentId))][Number(n) - 1]
}

const ROLE_NAME = new RegExp(`^@?(${Object.keys(TEAM).join('|')})([\\s_-]*\\d+)?$`, 'i')

/** when one agent talks to another: who it is for, and what the group chat shows */
function briefing(run: Run, tool: string, input: Record<string, unknown>): Pick<RunEvent, 'to' | 'body'> {
  if (tool === 'Agent' || tool === 'Task') return { to: String(input.subagent_type ?? 'agent'), body: short(String(input.description ?? '').replace(/^@?[a-z]+([ -]?\d+)?:\s+/i, ''), 300) }
  if (tool !== 'SendMessage') return {}
  const id = address(run, String(input.to ?? '')) ?? String(input.to ?? '')
  const known = run.events.find((e) => e.agentId === id && e.kind === 'agent_start')
  const text = typeof input.message === 'string' ? input.message : input.summary
  // shown as said, unless it is long
  const said = String(text ?? '').trim()
  return { to: id === 'main' ? 'orchestrator' : (known?.agentType ?? id), body: said.length > 0 && said.length <= 600 ? said : short(String(input.summary ?? said), 300) }
}

/** a presentation may only link to pages that somebody opened. Asked twice, then it goes through */
function unproven(run: Run, tool: string, input: Record<string, unknown>): string | undefined {
  if (!['Write', 'Edit', 'MultiEdit'].includes(tool) || rel(run, input.file_path) !== '.orchestra/presentation.json') return
  // an edit may hold only part of a line, so look for links in all of what it writes
  const links = unopenedLinks(JSON.stringify([input.content, input.new_string, input.edits]).replaceAll('\\"', '"'), run.events)
  if (!links.length || run.events.filter((e) => e.blocked && e.text?.startsWith(NOT_OPENED)).length >= 2) return
  return `${NOT_OPENED}: ${links.slice(0, 8).join(' , ')}. Open each one with WebFetch and check that it says what you write, use the page that was really read, or leave the link out. Then write the file again.`
}
const NOT_OPENED = 'nobody opened these links'

export function handleHook(run: Run, p: HookPayload): HookResult {
  const agentId = p.agent_id ?? 'main'
  const agentType = p.agent_type ?? (p.agent_id ? 'agent' : 'orchestrator')
  const base = { agentId, agentType }
  const none = { response: {} }

  switch (p.hook_event_name) {
    case 'SessionStart':
      return { event: { ...base, kind: 'session_start' }, ...none }
    case 'UserPromptSubmit': {
      const text = String(p.prompt ?? '').trim()
      // the page already shows what was sent from it; Claude Code's own notices start with a tag
      const i = run.sent.findIndex((s) => s.trim() === text)
      if (i >= 0) run.sent.splice(i, 1)
      const body = i >= 0 || text.startsWith('<') ? undefined : text.slice(0, MAX_BODY)
      return { event: { ...base, kind: 'prompt', text: short(text, 140), body }, ...none }
    }
    case 'SubagentStart':
      return {
        event: { ...base, kind: 'agent_start' },
        response: welcome(run, agentType),
      }
    case 'SubagentStop': {
      // a helper of Claude Code itself, such as the one that guesses what you will write next
      if (!p.agent_type) return { event: null, ...none }
      const missing = p.stop_hook_active === true ? undefined : notDoneYet(run.events, agentId, agentType)
      if (missing) return { event: null, response: { decision: 'block', reason: `[Orchestra] ${missing}` } }
      const proof = RESEARCH.has(agentType) ? unprovenIn(String(p.last_assistant_message ?? ''), run.events, agentType) : undefined
      if (proof && p.stop_hook_active !== true) return { event: null, response: { decision: 'block', reason: `[Orchestra] ${askForProof(proof)}` } }
      const said = chat(p.last_assistant_message)
      const word = said.more?.match(STATE)
      if (word) said.more = said.more!.slice(word[0].length).trim() || undefined
      const ended = word && word[1] !== 'DONE' ? (word[1].toLowerCase() as RunEvent['ended']) : undefined
      if (agentType === 'researcher' || agentType === 'checker' || (isOn(run.auto) && run.auto.mode === 'research' && agentType in TEAM))
        saveReport(run, agentType, [said.body, said.more, proof && `---\n\n**Not confirmed.** ${proofNote(proof)}`].filter(Boolean).join('\n\n'))
      return { event: { ...base, kind: 'agent_stop', text: short((said.body || 'done').replace(/[*`#]/g, ''), 160), ...said, ended, unproven: proof && proofNote(proof) }, ...none }
    }
    case 'PreToolUse': {
      const tool = p.tool_name ?? '?'
      const input = p.tool_input ?? {}
      const away = isOn(run.auto)
        ? (awayRule(tool, input, run.like) ?? (run.auto.mode === 'research' ? researchRule({ tool, input, agentType: p.agent_type }, run.repo) : undefined))
        : undefined
      const weak = tool === 'Agent' || tool === 'Task' ? thinBrief(String(input.subagent_type ?? ''), String(input.prompt ?? '')) : unproven(run, tool, input)
      const d = away || weak ? { allow: false, reason: away ?? weak } : checkTool({ tool, input, agentType: p.agent_type }, run.repo, kitDir(run.id), downloadsOf(run), run.folders, run.like)
      if (!d.allow) {
        return {
          event: { ...base, kind: 'tool', tool, text: d.reason?.replace(/^blocked: /, ''), blocked: true },
          response: {
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              permissionDecision: 'deny',
              permissionDecisionReason: `${weak && !away ? 'Orchestra' : 'Orchestra security policy'}: ${d.reason}`,
            },
          },
        }
      }
      const event = { ...base, kind: 'tool', tool, text: describe(run, tool, input), ...briefing(run, tool, input) }
      // its own notebook, so you are not asked every time
      if (!p.agent_type && isMemory(run, tool, input)) return { event, response: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } } }
      // you said the team may read the web, or this folder
      if (!run.like && ((run.reads && (tool === 'WebSearch' || (tool === 'WebFetch' && plainPage(String(input.url ?? ''))))) || readsFolder(run, tool, input)))
        return { event, response: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } } }
      const careful = tool === 'Bash' && run.free && !run.like && !isOn(run.auto) ? asksAnyway(String(input.command ?? ''), run.repo, kitDir(run.id), ...(run.folders ?? [])) : undefined
      if (careful)
        return { event, response: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `Orchestra asks about this one because ${careful}.` } } }
      if (tool === 'SendMessage') {
        const id = address(run, String(input.to ?? ''))
        if (id && id !== input.to)
          return { event, response: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: { ...input, to: id } } } }
        if (!id && ROLE_NAME.test(String(input.to ?? '')))
          return {
            event: { ...event, blocked: true },
            response: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `${input.to} has not been started yet. Put it in your report, or let the orchestrator bring them in.` } },
          }
      }
      return { event, ...none }
    }
    case 'PostToolUse': {
      const page = p.tool_name === 'WebFetch' ? String(p.tool_input?.url ?? '') : ''
      // what a report may quote later
      if (READS.has(p.tool_name ?? '')) keepRead(run.id, `${words(p.tool_input)}\n${words(p.tool_response)}`, page || undefined)
      const code = Number((p.tool_response as { code?: number } | undefined)?.code ?? 200)
      return { event: { ...base, kind: 'tool_done', tool: p.tool_name, url: page && code < 400 ? page : undefined }, ...none }
    }
    case 'PostToolUseFailure':
      return { event: { ...base, kind: 'tool_failed', tool: p.tool_name }, ...none }
    case 'Notification':
      // only the ones that need you: 'idle' just says the turn is over
      if (p.notification_type !== undefined && p.notification_type !== 'permission_prompt') return { event: null, ...none }
      return { event: { ...base, kind: 'notification', text: short(String(p.message ?? ''), 120) }, ...none }
    case 'Stop': {
      // only helpers wake the orchestrator up again: a server left running does not
      const busy = Array.isArray(p.background_tasks) && (p.background_tasks as { type?: string }[]).some((t) => t.type === 'subagent')
      // the answer is already in the chat; the memory is written right after it
      const remember = !busy && p.stop_hook_active !== true && !p.agent_id && mustRemember(run)
      return {
        event: {
          ...base,
          kind: 'turn_end',
          ...chat(p.last_assistant_message),
          // helpers still running in the background will wake the orchestrator up again
          text: busy ? 'background' : remember ? 'memory' : undefined,
        },
        response: remember ? { decision: 'block', reason: REMEMBER } : {},
      }
    }
    case 'StopFailure':
      return {
        event: { ...base, kind: 'turn_end', blocked: true, body: String(p.last_assistant_message ?? p.error ?? 'Claude Code stopped with an error.').slice(0, MAX_BODY) },
        ...none,
      }
    case 'SessionEnd':
      return { event: { ...base, kind: 'session_end' }, ...none }
    default:
      return { event: null, ...none }
  }
}

/** what a PermissionRequest hook is asking, for the page to show */
export function askFrom(run: Run, id: string, p: HookPayload): Ask {
  const tool = p.tool_name ?? '?'
  const input = p.tool_input ?? {}
  const suggested = Array.isArray(p.permission_suggestions) ? (p.permission_suggestions as Record<string, any>[]) : []
  return {
    id,
    runId: run.id,
    agentId: p.agent_id ?? 'main',
    agentType: p.agent_type ?? (p.agent_id ? 'agent' : 'orchestrator'),
    tool,
    text: describe(run, tool, input),
    input,
    rules: suggested
      .filter((s) => s.type === 'addRules' && s.behavior === 'allow' && Array.isArray(s.rules))
      .flatMap((s) => s.rules)
      .filter((r) => typeof r?.toolName === 'string'),
  }
}

/** the page's answer, in the shape Claude Code expects */
export function decisionFor(ask: Ask, a: { allow: boolean; always?: boolean; answers?: Record<string, string> }): Record<string, unknown> {
  if (!a.allow) return { behavior: 'deny', message: 'The user said no.' }
  if (ask.tool === 'AskUserQuestion') return { behavior: 'allow', updatedInput: { ...ask.input, answers: a.answers ?? {} } }
  if (ask.tool === 'ExitPlanMode') return { behavior: 'allow', updatedInput: ask.input }
  if (a.always && ask.rules.length)
    return { behavior: 'allow', updatedPermissions: [{ type: 'addRules', rules: ask.rules, behavior: 'allow', destination: 'session' }] }
  return { behavior: 'allow' }
}

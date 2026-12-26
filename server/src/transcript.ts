/**
 * What a sub-agent did, for its terminal view. Sub-agents run inside the orchestrator's session
 * and have no terminal of their own, but Claude Code writes a transcript for each of them:
 * <session>.jsonl for the session, <session>/subagents/agent-<id>.jsonl for its agents.
 */
import fs from 'node:fs'
import { describe } from './hooks.js'
import type { Run } from './runs.js'

export interface LogLine {
  kind: 'brief' | 'text' | 'call' | 'out' | 'error' | 'add' | 'del'
  text: string
}

const MAX_FILE = 4 * 1024 * 1024
const MAX_OUT = 4000
const MAX_LINES = 500

const cut = (s: string) => (s.length > MAX_OUT ? `${s.slice(0, MAX_OUT)}\n… ${s.length - MAX_OUT} more characters` : s)

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((c) => (typeof c?.text === 'string' ? c.text : `[${c?.type ?? 'data'}]`)).join('\n')
}

/** turn transcript lines into terminal lines */
export function parseTranscript(run: Run, jsonl: string): LogLine[] {
  // a group per call, so the results of parallel calls end up under the right one
  const groups: LogLine[][] = []
  const calls = new Map<string, { name: string; group: LogLine[] }>()
  const add = (kind: LogLine['kind'], text: unknown, group?: LogLine[]) => {
    const t = String(text ?? '').replace(/\s+$/, '')
    if (!t) return
    if (group) group.push({ kind, text: cut(t) })
    else groups.push([{ kind, text: cut(t) }])
  }
  for (const line of jsonl.split('\n')) {
    let d: any
    try {
      d = JSON.parse(line)
    } catch {
      continue // cut off at the start, or still being written
    }
    if ((d.type !== 'user' && d.type !== 'assistant') || d.isMeta) continue
    const content = d.message?.content
    if (typeof content === 'string') {
      add(d.type === 'user' ? 'brief' : 'text', content)
      continue
    }
    if (!Array.isArray(content)) continue
    for (const c of content) {
      if (c.type === 'text') add(d.type === 'user' ? 'brief' : 'text', c.text)
      if (c.type === 'tool_use') {
        const input = c.input ?? {}
        const group: LogLine[] = []
        groups.push(group)
        calls.set(c.id, { name: c.name, group })
        add('call', c.name === 'Bash' ? `$ ${input.command}` : describe(run, c.name, input), group)
        for (const e of c.name === 'Edit' ? [input] : c.name === 'MultiEdit' && Array.isArray(input.edits) ? input.edits : []) {
          add('del', e.old_string, group)
          add('add', e.new_string, group)
        }
        if (c.name === 'Write') add('add', input.content, group)
      }
      if (c.type === 'tool_result') {
        const text = resultText(c.content)
        const { name: tool, group } = calls.get(c.tool_use_id) ?? {}
        if (c.is_error) add('error', text, group)
        else if (tool === 'Read') add('out', `${text.split('\n').length} lines`, group)
        else if (tool !== 'Edit' && tool !== 'MultiEdit' && tool !== 'Write') add('out', text, group)
      }
    }
  }
  return groups.flat().slice(-MAX_LINES)
}

export function agentLog(run: Run, agentId: string): LogLine[] {
  // only agents of this run, so the id can never point at another file
  if (!/^[\w-]+$/.test(agentId) || !run.events.some((e) => e.agentId === agentId)) return []
  if (!run.transcript?.endsWith('.jsonl')) return []
  let fd: number | undefined
  try {
    fd = fs.openSync(`${run.transcript.slice(0, -'.jsonl'.length)}/subagents/agent-${agentId}.jsonl`, 'r')
    const { size } = fs.fstatSync(fd)
    const buf = Buffer.alloc(Math.min(size, MAX_FILE))
    fs.readSync(fd, buf, 0, buf.length, size - buf.length)
    return parseTranscript(run, buf.toString('utf8'))
  } catch {
    return [] // not written yet
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

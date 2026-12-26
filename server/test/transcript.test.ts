import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import type { Run } from '../src/runs.js'
import { agentLog, parseTranscript } from '../src/transcript.js'

const run = { id: 'abc', repo: '/tmp/wt', events: [{ agentId: 'a1' }] } as unknown as Run
const line = (type: string, content: unknown) => JSON.stringify({ type, message: { content } })

it('turns a transcript into terminal lines', () => {
  const log = [
    line('user', 'fix add'),
    '{"broken',
    line('assistant', [{ type: 'tool_use', id: '1', name: 'Bash', input: { command: 'pytest -q' } }]),
    line('user', [{ type: 'tool_result', tool_use_id: '1', content: '1 failed', is_error: true }]),
    line('assistant', [{ type: 'tool_use', id: '2', name: 'Edit', input: { file_path: '/tmp/wt/calc.py', old_string: 'a - b', new_string: 'a + b' } }]),
    line('user', [{ type: 'tool_result', tool_use_id: '2', content: 'The file was updated' }]),
    line('assistant', [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: 'Fixed.' }]),
  ].join('\n')
  expect(parseTranscript(run, log)).toEqual([
    { kind: 'brief', text: 'fix add' },
    { kind: 'call', text: '$ pytest -q' },
    { kind: 'error', text: '1 failed' },
    { kind: 'call', text: 'editing calc.py' },
    { kind: 'del', text: 'a - b' },
    { kind: 'add', text: 'a + b' },
    { kind: 'text', text: 'Fixed.' },
  ])
})

it('reads only the files of agents in this run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-'))
  fs.mkdirSync(path.join(dir, 's/subagents'), { recursive: true })
  for (const id of ['a1', 'b2']) fs.writeFileSync(path.join(dir, `s/subagents/agent-${id}.jsonl`), line('assistant', 'hi'))
  const r = { ...run, transcript: path.join(dir, 's.jsonl') } as Run
  expect(agentLog(r, 'a1')).toEqual([{ kind: 'text', text: 'hi' }])
  expect(agentLog(r, 'b2')).toEqual([])
  expect(agentLog(r, '../a1')).toEqual([])
})

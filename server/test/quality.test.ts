import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { newAuto, nextStep, researchPhase } from '../src/auto.js'
import { keepRead, notDoneYet, openedPages, pageKey, saveReport, thinBrief, unopenedLinks, unprovenIn } from '../src/quality.js'
import { handleHook } from '../src/hooks.js'
import type { Run, RunEvent } from '../src/runs.js'

let seq = 0
const ev = (kind: string, x: Partial<RunEvent> = {}) =>
  ({ runId: 'r', seq: seq++, ts: seq, kind, agentId: 'a', agentType: 'coder', ...x }) as RunEvent
const page = (url: string) => ev('tool_done', { tool: 'WebFetch', url, agentType: 'researcher' })

describe('pages', () => {
  it('sees through different ways to write one link', () => {
    expect(pageKey('https://www.a.com/x/?utm_source=q')).toBe(pageKey('http://a.com/x'))
    expect(pageKey('https://a.com/x?id=1')).not.toBe(pageKey('https://a.com/x?id=2'))
  })
  it('counts a page once and finds links nobody opened', () => {
    const events = [page('https://a.com/x'), page('https://www.a.com/x/')]
    expect(openedPages(events)).toHaveLength(1)
    expect(unopenedLinks('{"link":"https://a.com/x"},{"link":"https://b.com"},{"l":"http://localhost:3000"}', events)).toEqual(['https://b.com'])
  })
})

describe('proof', () => {
  const at = (runId: string, url: string) => ({ ...page(url), runId })
  it('finds links nobody opened and quotes nobody read', () => {
    const events = [at('p1', 'https://a.com/x')]
    keepRead('p1', 'The **free plan** allows [five users](https://a.com/u "Users") per\nworkspace, and nothing else.', 'https://a.com/x')
    const good = 'Free for five | "The free plan allows five users per workspace" | https://www.a.com/x. | sure'
    expect(unprovenIn(good, events)).toBeUndefined()
    expect(unprovenIn('"The free plan allows … users per workspace, and nothing else"', events)).toBeUndefined()
    expect(unprovenIn('See [b](https://b.com/y) says "the free plan allows ten users per workspace"', events)).toEqual({
      links: ['https://b.com/y'],
      quotes: ['the free plan allows ten users per workspace'],
    })
  })
  it('leaves suggestions, examples and the wording of the checker alone', () => {
    const events = [at('p3', 'https://a.com/x')]
    keepRead('p3', 'nothing much', 'https://a.com/x')
    expect(unprovenIn('Better say "it is free for small teams only"\nCall `https://api.b.com/v1` or https://c.com/{id}', events)).toBeUndefined()
    expect(unprovenIn('too strong | "it is free for small teams only" | https://a.com/x', events, 'checker')).toBeUndefined()
  })
  it('says nothing about quotes when it does not know everything that was read', () => {
    expect(unprovenIn('https://a.com "words that stand on a page read before the restart"', [at('p2', 'https://a.com')])).toBeUndefined()
  })
})

describe('finishing', () => {
  const start = ev('agent_start')
  const edit = ev('tool', { tool: 'Edit', text: 'src/a.ts' })
  const bash = ev('tool', { tool: 'Bash', text: 'npm test' })
  it('wants a check after the last code change', () => {
    expect(notDoneYet([start, bash, edit], 'a', 'coder')).toMatch(/ran nothing/)
    expect(notDoneYet([start, edit, bash], 'a', 'coder')).toBeUndefined()
    expect(notDoneYet([start], 'a', 'coder')).toBeUndefined()
  })
  it('does not ask for a check after text only, or for old work', () => {
    expect(notDoneYet([start, ev('tool', { tool: 'Write', text: 'README.md' })], 'a', 'coder')).toBeUndefined()
    expect(notDoneYet([start, edit, ev('agent_stop')], 'a', 'coder')).toBeUndefined()
  })
  it('does not take search results for evidence', () => {
    const search = ev('tool', { tool: 'WebSearch' })
    expect(notDoneYet([start, search, page('https://a.com')], 'a', 'researcher')).toMatch(/only 1 page\./)
    expect(notDoneYet([start, search, page('https://a.com'), page('https://b.com'), page('https://c.com')], 'a', 'researcher')).toBeUndefined()
  })
  it('makes the designer look at the design', () => {
    const page = ev('tool', { tool: 'Write', text: 'writing .orchestra/designs/home/a.html' })
    const shot = ev('tool', { tool: 'mcp__plugin_playwright_playwright__browser_take_screenshot' })
    expect(notDoneYet([start, shot, page], 'a', 'designer')).toMatch(/did not look/)
    expect(notDoneYet([start, page, shot], 'a', 'designer')).toBeUndefined()
    expect(notDoneYet([start, ev('tool', { tool: 'Write', text: 'writing .orchestra/designs/home/guide.md' })], 'a', 'designer')).toBeUndefined()
  })
  it('sends thin briefs back, only for researchers', () => {
    expect(thinBrief('researcher', 'look up X')).toMatch(/too thin/)
    expect(thinBrief('researcher', 'x'.repeat(400))).toBeUndefined()
    expect(thinBrief('coder', 'fix it')).toBeUndefined()
  })
})

it('keeps each report as its own file', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-q-'))
  const one = saveReport({ id: 'r1', repo }, 'researcher', 'first')!
  const two = saveReport({ id: 'r1', repo }, 'checker', 'second')!
  expect(one).not.toBe(two)
  expect(fs.readFileSync(path.join(repo, two), 'utf8')).toBe('second\n')
  expect(saveReport({ id: 'r1', repo }, 'checker', '  ')).toBeUndefined()
  fs.rmSync(repo, { recursive: true })
})

it('research goes wide, deep, gets checked, then closes gaps', () => {
  const a = newAuto(1, 0, 'research')
  const at = (f: number) => a.startedAt + f * (a.until - a.startedAt)
  expect(researchPhase(a, at(0.1), false)).toContain('DECIDE, WIDE')
  expect(researchPhase(a, at(0.5), false)).toContain('DECIDE, DEEP')
  expect(researchPhase(a, at(0.8), false)).toContain('DECIDE, CHECK')
  expect(researchPhase(a, at(0.8), true)).toContain('DECIDE, CLOSE')
  // a list grows for most of the time, and is checked at the end
  expect(researchPhase(a, at(0.6), true)).toContain('keep adding finds')
  expect(researchPhase(a, at(0.8), true)).toContain('rank all of them')
})

it('research goes on until the time is up, also after rounds that found nothing', () => {
  const a = { ...newAuto(1, 0, 'research'), empty: 3 }
  expect(nextStep(a, { now: 60_000, idleSince: 0, lastSign: 0, presented: false })).toBe('round')
  expect(nextStep({ ...a, empty: 4 }, { now: 60_000, idleSince: 0, lastSign: 0, presented: false })).toBe('round')
})

it('a presentation cannot link to a page nobody opened, also not through an edit', () => {
  const run = { id: 'r', repo: '/tmp/p', events: [page('https://a.com/x')], asks: new Map() } as unknown as Run
  const ask = (tool: string, input: object) =>
    handleHook(run, { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { file_path: '/tmp/p/.orchestra/presentation.json', ...input } } as never).event
  expect(ask('Edit', { old_string: 'a', new_string: '"link": "https://b.com/y"' })?.text).toMatch(/nobody opened/)
  expect(ask('Write', { content: '{"link": "https://b.com/y"}' })?.text).toMatch(/nobody opened/)
  expect(ask('Write', { content: '{"rows": [["CERN", "[open](https://c.com/z)"]]}' })?.text ?? '').not.toBe('')
  expect(ask('Edit', { old_string: 'a', new_string: '"link": "https://a.com/x"' })?.text ?? '').not.toMatch(/nobody opened/)
})

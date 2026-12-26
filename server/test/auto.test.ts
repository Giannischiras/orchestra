import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import * as A from '../src/auto.js'
import type { Ask } from '../src/runs.js'

const H = A.HOUR
const at = (over: Partial<A.Now>): A.Now => ({ now: 0, lastSign: over.now ?? 0, presented: false, ...over })
const ask = (tool: string, input = {}) => A.decideAlone({ tool, input } as Ask)

describe('timer', () => {
  it('gives the next step only when nothing is running', () => {
    const a = A.newAuto(2, 0)
    expect(A.nextStep(a, at({ now: 60_000 }))).toBe(null)
    expect(A.nextStep(a, at({ now: 60_000, idleSince: 59_500 }))).toBe(null)
    expect(A.nextStep(a, at({ now: 60_000, idleSince: 50_000 }))).toBe('round')
  })

  it('wraps up near the end even in the middle of work, then finishes', () => {
    const a = A.newAuto(1, 0)
    expect(A.nextStep(a, at({ now: 0.95 * H }))).toBe('wrap')
    a.state = 'wrapping'
    a.asked = 1
    expect(A.nextStep(a, at({ now: H }))).toBe(null)
    expect(A.nextStep(a, at({ now: H, idleSince: 0.9 * H }))).toBe('wrap')
    expect(A.nextStep(a, at({ now: H, idleSince: 0.9 * H, presented: true }))).toBe('finish')
    expect(A.nextStep(a, at({ now: 2 * H }))).toBe('finish')
  })

  it('waits for the usage limit, but not longer than the timer', () => {
    const a = { ...A.newAuto(1, 0), paused: true }
    expect(A.nextStep(a, at({ now: 0.5 * H, idleSince: 0 }))).toBe(null)
    expect(A.nextStep(a, at({ now: H }))).toBe('finish')
  })

  it('presents early when little of the 5-hour limit is left', () => {
    const a = A.newAuto(4, 0)
    const usage = (percent: number) => ({ percent, resetsAt: 5 * H })
    expect(A.nextStep(a, at({ now: H / 10, usage: usage(89.9) }))).toBe(null)
    expect(A.nextStep(a, at({ now: H / 10, usage: usage(90) }))).toBe('wrap')
    // asked once, not again and again while they prepare it
    expect(A.nextStep({ ...a, state: 'wrapping', asked: 1 }, at({ now: H / 10, usage: usage(95) }))).toBe(null)
    expect(A.wrapPrompt({ ...a, usedUp: 91 })).toContain('91% of the user')
    expect(A.wrapPrompt(a)).toContain('Time to finish')
    expect(A.roundPrompt(a, 0, usage(62.4))).toContain('62% of the user')
    expect(A.roundPrompt(a, 0)).not.toContain('5-hour')
  })

  it('slows down on errors, gives up in the end, and stops when there is nothing left to do', () => {
    const a = { ...A.newAuto(6, 0), failures: 5 }
    expect(A.nextStep(a, at({ now: 30_000, idleSince: 0 }))).toBe(null)
    expect(A.nextStep(a, at({ now: 70_000, idleSince: 0 }))).toBe('round')
    expect(A.nextStep({ ...a, failures: 8 }, at({ now: 70_000 }))).toBe('finish')
    expect(A.nextStep({ ...a, failures: 0, empty: 6 }, at({ now: 70_000, idleSince: 0 }))).toBe('wrap')
    // it just started: give it its chance
    expect(A.nextStep({ ...a, failures: 0, empty: 6 }, at({ now: 70_000 }))).toBeNull()
  })

  it('pokes a team that went silent', () => expect(A.nextStep(A.newAuto(6, 0), at({ now: H, lastSign: 0 }))).toBe(H > 20 * 60_000 ? 'nudge' : null))
})

describe('while you are away', () => {
  it('allows work in the sandbox and research', () => {
    for (const t of ['Bash', 'Write', 'WebSearch', 'WebFetch', 'Agent', 'SendMessage']) expect(ask(t).behavior).toBe('allow')
  })
  it('may look at local pages in a browser, and nothing else there', () => {
    const b = (name: string, input = {}) => ask(`mcp__plugin_playwright_playwright__browser_${name}`, input).behavior
    expect(b('navigate', { url: 'http://localhost:8000/index.html' })).toBe('allow')
    expect(b('take_screenshot')).toBe('allow')
    for (const url of ['https://example.com', 'http://localhost.evil.com/', 'http://localhost@evil.com/', 'file:///etc/passwd']) expect(b('navigate', { url })).toBe('deny')
    expect(b('run_code_unsafe')).toBe('deny')
    expect(b('file_upload')).toBe('deny')
  })
  it('refuses leaving the sandbox, other connected services and questions', () => {
    expect(ask('Bash', { command: 'x', dangerouslyDisableSandbox: true }).behavior).toBe('deny')
    expect(ask('mcp__claude_ai_Gmail__send_message').behavior).toBe('deny')
    expect(ask('AskUserQuestion')).toMatchObject({ behavior: 'deny', message: expect.stringContaining('Decide yourself') })
  })
})

describe('presentation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-'))
  fs.mkdirSync(path.join(dir, '.orchestra'))
  const run = { id: 'ab12', repo: dir, prompt: 'build it' }

  it('takes only known fields and safe links', () => {
    const p = A.parsePresentation(JSON.stringify({ title: 'T', summary: 'S', built: [{ title: 'a', text: 'b', by: 'Coder', link: 'javascript:alert(1)' }, 'junk'], tryIt: ['x', 3], evil: 1 }))!
    expect(p.built).toEqual([{ title: 'a', text: 'b', by: 'coder', link: undefined }])
    expect(p.tryIt).toEqual(['x'])
    expect(p).not.toHaveProperty('evil')
    expect(A.parsePresentation('{nope')).toBe(null)
  })

  it('falls back to the journal, and ignores a file from an older session', () => {
    fs.writeFileSync(A.presentationFile(dir), JSON.stringify({ title: 'old', summary: 'old' }))
    fs.writeFileSync(A.journalFile(dir), 'found things')
    const later = A.newAuto(1, Date.now() + 5000)
    expect(A.readPresentation(dir, later)).toBe(null)
    expect(A.savePresentation(run, later)).toMatchObject({ title: 'build it', notes: 'found things' })
    expect(A.savePresentation(run, A.newAuto(1, Date.now() - 5000))).toMatchObject({ title: 'old' })
    expect(A.listPresentations(dir)).toHaveLength(2)
  })
})

describe('uncommitted work while the user is away', () => {
  it.each(['git stash', 'git checkout src/a.ts', 'git -C . restore a.txt', 'cd x && git reset HEAD~1', 'git branch -D x'])('refuses %s', (command) => expect(A.awayRule('Bash', { command })).toBeTruthy())
  it.each(['git diff', 'git status', 'git log -3', 'git commit -m "restore login"', 'npm test'])('allows %s', (command) => expect(A.awayRule('Bash', { command })).toBeUndefined())
})

describe('research', () => {
  const a = A.newAuto(0.5, 0, 'research')
  it('is told to change nothing, and recommends instead of showing what was built', () => {
    for (const p of [A.kickoff(a, 0), A.roundPrompt(a, 0)]) expect(p).toContain('RESEARCH ONLY')
    expect(A.wrapPrompt(a)).toContain('what you recommend')
    expect(A.wrapPrompt(a)).not.toContain('"built"')
    expect(A.wrapPrompt(A.newAuto(1, 0))).toContain('"built"')
  })
})

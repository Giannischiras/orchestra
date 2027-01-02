import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import * as A from '../src/auto.js'
import { readPicture } from '../src/files.js'
import * as P from '../src/presentation.js'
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

  it('slows down on errors, and gives up in the end', () => {
    const a = { ...A.newAuto(6, 0), failures: 5 }
    expect(A.nextStep(a, at({ now: 30_000, idleSince: 0 }))).toBe(null)
    expect(A.nextStep(a, at({ now: 70_000, idleSince: 0 }))).toBe('round')
    expect(A.nextStep({ ...a, failures: 8 }, at({ now: 70_000 }))).toBe('finish')
  })

  it('never stops before the time is up because nobody has an idea, it only waits longer before asking again', () => {
    const a = { ...A.newAuto(6, 0), empty: 6 }
    expect(A.nextStep(a, at({ now: 70_000, idleSince: 0 }))).toBe(null)
    expect(A.nextStep(a, at({ now: 130_000, idleSince: 0 }))).toBe('round')
    expect(A.nextStep({ ...a, empty: 50 }, at({ now: 11 * 60_000, idleSince: 0 }))).toBe('round')
  })

  it('works for a feature or a better look, not to fill the time', () => {
    const a = A.newAuto(3, 0)
    for (const p of [A.kickoff(a, 0), A.roundPrompt(a, 0)]) {
      expect(p).toContain('After this the user can')
      expect(p).toContain('also while others still work')
    }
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

describe('away, with the freedom of Claude Code', () => {
  const like = (tool: string, input = {}) => A.decideAlone({ tool, input } as Ask, true).behavior
  it('may use the browser, and what auto mode wants to ask waits for you', () => {
    expect(A.awayRule('mcp__claude-in-chrome__navigate', {}, true)).toBeUndefined()
    expect(A.awayRule('mcp__claude-in-chrome__navigate', {})).toBeTruthy()
    for (const t of ['mcp__claude_ai_Gmail__send_message', 'mcp__claude-in-chrome__file_upload']) expect(A.awayRule(t, {}, true)).toBeTruthy()
    expect(like('Bash', { command: 'x' })).toBe('deny')
    expect(like('ExitPlanMode')).toBe('allow')
  })
})

describe('presentation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-'))
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'pres-run-'))
  fs.mkdirSync(path.join(dir, '.orchestra'))
  const run = { id: 'ab12', repo: dir, prompt: 'build it' }
  const good = { title: 'T', summary: 'S', sections: [{ title: 'one', blocks: [{ type: 'text', text: 'hi' }] }] }

  it('takes only known blocks and fields, and leaves out empty ones', () => {
    const p = P.parsePresentation(JSON.stringify({
      ...good, evil: 1, tags: ['a', 3, ''],
      sections: [
        { title: 'x', blocks: [{ type: 'script', text: 'no' }, { type: 'table', columns: ['a', 'b'], rows: [['1'], 'junk', ['1', '2', '3']] }, { type: 'bars', items: [{ label: 'l', value: -1 }, { label: 'm', value: '4' }] }, { type: 'flow', columns: [['A'], [{ title: 'B', color: 'url(x)' }]] }, { type: 'note', tone: 'loud', text: 't' }, { type: 'list', items: [] }] },
        { title: 'empty', blocks: [{ type: 'stats', items: [] }] },
      ],
    }))!
    expect(p).not.toHaveProperty('evil')
    expect(p.tags).toEqual(['a', '3'])
    expect(p.sections).toEqual([{ title: 'x', blocks: [
      { type: 'table', columns: ['a', 'b'], rows: [['1', ''], ['1', '2']] },
      { type: 'bars', items: [{ label: 'm', value: 4 }] },
      { type: 'flow', columns: [[{ title: 'A' }], [{ title: 'B' }]] },
      { type: 'note', tone: 'info', text: 't' },
    ] }])
    for (const bad of ['{nope', '{}', JSON.stringify({ ...good, sections: [] })]) expect(P.parsePresentation(bad)).toBe(null)
  })

  it('keeps every row of a long list', () => {
    const rows = Array.from({ length: 120 }, (_, i) => [`job ${i}`])
    expect(P.parsePresentation(JSON.stringify({ ...good, sections: [{ title: 'jobs', blocks: [{ type: 'table', columns: ['job'], rows }] }] }))!.sections[0].blocks[0]).toMatchObject({ rows })
  })

  it('waits until you close it, then nothing of it is left', () => {
    fs.writeFileSync(P.presentationFile(dir), JSON.stringify(good))
    fs.writeFileSync(P.journalFile(dir), 'found things')
    const later = A.newAuto(1, Date.now() + 5000)
    expect(P.readPresentation(dir, later)).toBe(null) // from an older session
    expect(P.holdPresentation(run, later, own)).toMatchObject({ title: 'build it', notes: 'found things' })
    P.holdPresentation(run, A.newAuto(1, Date.now() - 5000), own)
    expect(P.heldPresentation(own)).toMatchObject({ title: 'T', sections: good.sections })
    expect(P.listPresentations(dir)).toEqual([])
    P.dropPresentation(own, dir)
    expect(P.isHeld(own)).toBe(false)
    expect(fs.existsSync(P.presentationFile(dir))).toBe(false)
    expect(fs.existsSync(P.journalFile(dir))).toBe(true)
  })

  it('still opens the ones an older version kept', () => {
    fs.mkdirSync(path.join(dir, '.orchestra', 'presentations'))
    fs.writeFileSync(path.join(dir, '.orchestra', 'presentations', 'a.json'), JSON.stringify({ id: 'a', title: 'T', summary: 'S', discoveries: [{ title: 'x', text: 'y', link: 'javascript:alert(1)' }, { title: 'z', text: 'w', link: 'https://a.com/b' }], open: ['q'] }))
    const [p] = P.listPresentations(dir)
    expect(p.sections.map((s) => s.title)).toEqual(['What we found', 'Still open'])
    expect(JSON.stringify(p)).not.toContain('javascript')
    expect(JSON.stringify(p)).toContain('[a.com](https://a.com/b)')
  })

  it('shows only real pictures from inside the project', () => {
    const png = Buffer.from('89504e470d0a1a0a', 'hex')
    fs.writeFileSync(path.join(dir, 'shot.png'), png)
    fs.writeFileSync(path.join(dir, 'notes.png'), 'text')
    fs.writeFileSync(path.join(own, 'out.png'), png)
    fs.symlinkSync(path.join(own, 'out.png'), path.join(dir, 'link.png'))
    expect(readPicture(dir, 'shot.png')?.type).toBe('image/png')
    for (const f of ['notes.png', 'link.png', path.join(own, 'out.png'), '../x.png', 'none.png']) expect(readPicture(dir, f), f).toBeUndefined()
  })
})

describe('the 5-hour limit', () => {
  const usage = (resetsAt: number, week?: number) => ({ percent: 92, resetsAt, week })
  it('waits for a new limit when there is time left after it, and presents when there is not', () => {
    const a = A.newAuto(6, 0, 'research')
    const idle = (u: ReturnType<typeof usage>) => A.nextStep(a, at({ now: 1.5 * H, idleSince: 1.4 * H, usage: u }))
    expect(idle(usage(3 * H))).toBe(null)
    expect(idle(usage(5.8 * H))).toBe('wrap')
    expect(idle(usage(3 * H, 95))).toBe('wrap') // nearly nothing left for the whole week
    expect(A.nextStep(a, at({ now: 3.1 * H, idleSince: 1.4 * H }))).toBe('round')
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
    expect(A.wrapPrompt(a)).toContain('What you recommend')
    expect(A.wrapPrompt(a)).not.toContain('What was made')
    expect(A.wrapPrompt(A.newAuto(1, 0))).toContain('What was made')
  })
})

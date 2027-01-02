import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { asksAnyway, checkTool, plainPage } from '../src/policy.js'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-opt-'))
  process.env.ORCHESTRA_HOME = dir
  vi.resetModules()
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

it('is off unless you clearly turned it on', async () => {
  const { readOptions, saveOptions } = await import('../src/options.js')
  expect(readOptions().freeCommands).toBe(false)
  expect(saveOptions({ freeCommands: 'yes' }).freeCommands).toBe(false)
  saveOptions({ freeCommands: true })
  expect(readOptions().freeCommands).toBe(true)
  fs.writeFileSync(path.join(dir, 'options.json'), 'broken')
  expect(readOptions().freeCommands).toBe(false)
})

it('still asks about what can lose work, change git or look elsewhere', () => {
  const root = '/Users/x/app'
  for (const c of ['npm test', 'npx vitest run src/a.test.ts', 'python3 -m pytest -q 2>&1 | tail -5', 'git diff && git status --short', 'cat /Users/x/app/a.ts', '/usr/bin/python3 a.py > /dev/null', 'curl -s http://127.0.0.1:3000/api', 'node -e "console.log(1/2)"'])
    expect(asksAnyway(c, root), c).toBeUndefined()
  for (const c of ['rm a.txt', 'npm test; mv a b', 'find . -name "*.log" -delete', 'find . | xargs rm', 'git commit -m x', 'git -C . stash', 'npm test && git add .', 'x=$(git reset HEAD~1)', 'cat ~/notes.txt', 'ls "$HOME"', 'cat ../other/a.ts', 'cd .. && ls', 'cat /Users/x/other/a.ts', 'cat /Users/x/app/../other', 'cat /etc/hosts', 'cp a /usr/../Users/x/b'])
    expect(asksAnyway(c, root), c).toBeTruthy()
})

it('opens folders for reading only, and never your whole home or places for keys', async () => {
  const { saveOptions, readOptions, checkFolder } = await import('../src/options.js')
  const cv = path.join(dir, '..', `${path.basename(dir)}-cv`)
  fs.mkdirSync(cv)
  const real = fs.realpathSync(cv)
  try {
    saveOptions({ freeCommands: true })
    expect(saveOptions({ folders: [cv, ''], freeReading: true })).toEqual({ likeClaude: false, freeCommands: true, freeReading: true, folders: [real] })
    for (const bad of ['/', '~', path.dirname(os.homedir()), '~/.ssh', '~/.claude', dir, path.join(dir, 'none')]) expect(checkFolder(bad), bad).toHaveProperty('problem')
    expect(() => saveOptions({ folders: ['/'] })).toThrow()
    expect(readOptions().folders).toEqual([real])

    const may = (tool: string, input: Record<string, unknown>, folders = [real]) => checkTool({ tool, input, agentType: 'coder' }, '/tmp/app', undefined, undefined, folders).allow
    expect(may('Read', { file_path: `${real}/CV.pdf` })).toBe(true)
    expect(may('Read', { file_path: `${real}/CV.pdf` }, [])).toBe(false)
    expect(may('Write', { file_path: `${real}/CV.pdf` })).toBe(false)
    expect(may('Read', { file_path: `${real}/../other.txt` })).toBe(false)
    expect(may('Read', { file_path: `${real}/.env` })).toBe(false)
    fs.writeFileSync(path.join(real, '.env'), 'x')
    fs.symlinkSync(path.join(real, '.env'), path.join(real, 'plain.txt'))
    expect(may('Read', { file_path: `${real}/plain.txt` })).toBe(false)
  } finally {
    fs.rmSync(cv, { recursive: true, force: true })
  }
})

it('reads public pages without asking, not local ones or addresses that could carry something out', () => {
  for (const u of ['https://api.smartrecruiters.com/v1/companies/CERN/postings', 'http://example.com/a?b=1']) expect(plainPage(u), u).toBe(true)
  for (const u of ['http://localhost:3000', 'http://127.0.0.1/', 'http://[::1]/', 'http://192.168.1.1/', 'https://nas.local/', 'https://a:b@x.com/', 'file:///etc/hosts', 'https://x.com:8443/', `https://x.com/?d=${'a'.repeat(700)}`, 'nope']) expect(plainPage(u), u).toBe(false)
})

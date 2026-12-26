import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { asksAnyway } from '../src/policy.js'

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

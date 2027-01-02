import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { listDesigns, stopDesigns } from '../src/designs.js'
import { checkTool } from '../src/policy.js'

let dir: string
const put = (f: string, s: string) => (fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), fs.writeFileSync(path.join(dir, f), s))
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-designs-'))
})
afterEach(async () => {
  await stopDesigns(dir)
  fs.rmSync(dir, { recursive: true, force: true })
})

it('puts the designs of one topic together, and serves nothing else', async () => {
  expect(await listDesigns(dir)).toEqual([])
  put('index.html', 'project')
  put('.orchestra/memory.md', 'private')
  put('.orchestra/designs/home/a.html', '<title>Calm &amp; quiet</title><meta name="description" content="Lots of space">A')
  expect(await listDesigns(dir)).toEqual([]) // nothing to compare yet
  put('.orchestra/designs/home/b.html', 'B')
  fs.symlinkSync(path.join(dir, 'index.html'), path.join(dir, '.orchestra/designs/home/c.html'))
  const [set, ...more] = await listDesigns(dir)
  expect(more).toEqual([])
  expect(set.topic).toBe('home')
  expect(set.designs.map((d) => [d.id, d.title, d.about, d.file])).toEqual([
    ['a', 'Calm & quiet', 'Lots of space', '.orchestra/designs/home/a.html'],
    ['b', 'B', '', '.orchestra/designs/home/b.html'],
  ])
  expect(await (await fetch(set.designs[1].url)).text()).toBe('B')
  const at = new URL(set.designs[0].url).origin
  for (const u of ['/home/c.html', '/%2e%2e/memory.md', '/..%2fmemory.md', '/']) expect((await fetch(at + u)).status, u).toBe(404)
  await stopDesigns(dir)
  await expect(fetch(set.designs[0].url)).rejects.toThrow()
})

it('lets a coder write a design, and nobody who only reads', () => {
  const call = (agentType?: string) => checkTool({ tool: 'Write', input: { file_path: path.join(dir, '.orchestra/designs/home/a.html') }, agentType } as Parameters<typeof checkTool>[0], dir)
  expect(call('coder').allow).toBe(true)
  for (const r of ['reviewer', 'researcher', undefined]) expect(call(r).allow).toBe(false)
})

it('lets the designer write designs and nothing else', () => {
  const write = (f: string) => checkTool({ tool: 'Write', input: { file_path: path.join(dir, f) }, agentType: 'designer' }, dir).allow
  expect(write('.orchestra/designs/home/a.html')).toBe(true)
  expect(write('.orchestra/designs/home/guide.md')).toBe(true)
  for (const f of ['src/App.tsx', '.orchestra/memory.md', '.orchestra/designs/../memory.md', '.orchestra/designs-old/a.html']) expect(write(f), f).toBe(false)
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.mkdirSync(path.join(dir, '.orchestra/designs'), { recursive: true })
  fs.symlinkSync(path.join(dir, 'src'), path.join(dir, '.orchestra/designs/out'))
  expect(write('.orchestra/designs/out/App.tsx')).toBe(false)
  const bash = (command: string) => checkTool({ tool: 'Bash', input: { command }, agentType: 'designer' }, dir).allow
  expect(bash('python3 -m http.server 8123 --bind 127.0.0.1')).toBe(true)
  expect(bash('echo x > src/App.tsx')).toBe(false)
})

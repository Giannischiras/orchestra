import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { addFile, readFile } from '../src/files.js'
import { changesBack, goBack, snapshot } from '../src/undo.js'

let dir: string, repo: string, store: string
const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' })
const put = (f: string, s: string) => (fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }), fs.writeFileSync(path.join(repo, f), s))
const get = (f: string) => fs.readFileSync(path.join(repo, f), 'utf8')
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-undo-'))
  repo = path.join(dir, 'p')
  store = path.join(dir, 'store')
  fs.mkdirSync(repo)
  git('init', '-q')
  put('a.txt', 'one\n')
  put('b.txt', 'keep\n')
  put('.gitignore', 'secret\n')
  git('add', '.')
  git('commit', '-qm', 'x')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

it('goes back to before a message, and forward again', () => {
  put('a.txt', 'mine, not committed\n')
  put('own.txt', 'untracked and mine\n')
  git('add', 'own.txt')
  const status = git('status', '--porcelain')
  const then = snapshot(repo, store)!
  put('a.txt', 'team\n')
  put('new/deep/ελληνικά όνομα.txt', 'team\n')
  put('secret', 'ignored\n')
  fs.unlinkSync(path.join(repo, 'b.txt'))
  const now = snapshot(repo, store)!
  expect(changesBack(repo, store, then, now)).toEqual([
    { file: 'a.txt', what: 'restore' },
    { file: 'b.txt', what: 'bring back' },
    { file: 'new/deep/ελληνικά όνομα.txt', what: 'remove' },
  ])
  goBack(repo, store, then, now)
  expect(get('a.txt')).toBe('mine, not committed\n')
  expect(get('b.txt')).toBe('keep\n')
  expect(get('own.txt')).toBe('untracked and mine\n')
  expect(get('secret')).toBe('ignored\n')
  expect(fs.existsSync(path.join(repo, 'new'))).toBe(false)
  expect(git('status', '--porcelain')).toBe(status) // your staged changes too
  goBack(repo, store, now, then)
  expect(get('a.txt')).toBe('team\n')
  expect(get('new/deep/ελληνικά όνομα.txt')).toBe('team\n')
  expect(fs.existsSync(path.join(repo, 'b.txt'))).toBe(false)
})

it('writes nothing in the .git of the project', () => {
  const count = () => git('count-objects').split(' ')[0]
  const before = count()
  put('c.txt', 'x')
  expect(snapshot(repo, store)).toBeTruthy()
  expect(count()).toBe(before)
})

it('stops when the files changed after you saw the list', () => {
  const then = snapshot(repo, store)!
  put('a.txt', 'team\n')
  const now = snapshot(repo, store)!
  put('a.txt', 'you, just now\n')
  expect(() => goBack(repo, store, then, now)).toThrow(/meantime/)
  expect(get('a.txt')).toBe('you, just now\n')
})

it('has nothing to offer without git', () => {
  const plain = path.join(dir, 'plain')
  fs.mkdirSync(plain)
  expect(snapshot(plain, store)).toBeUndefined()
})

it('takes pictures by what is in them, and reads back only those', () => {
  const png = Buffer.from('\x89PNG\r\n\x1a\nrest', 'latin1')
  const f = addFile(repo, '../../Στιγμιότυπο 1.exe', png)
  expect(f).toMatch(/^\.orchestra\/files\/[a-zA-Z0-9-]+\.png$/)
  expect(readFile(repo, f)).toEqual({ type: 'image/png', data: png.toString('base64') })
  expect(() => addFile(repo, 'x.png', Buffer.from('#!/bin/sh'))).toThrow(/only pictures/)
  expect(readFile(repo, '.orchestra/files/../memory.md')).toBeUndefined()
  expect(readFile(repo, 'a.txt')).toBeUndefined()
})

it('sees a change of the same size right after a commit', () => {
  for (const s of ['aaaa\n', 'bbbb\n', 'cccc\n']) {
    put('b.txt', s)
    git('add', '.')
    git('commit', '-qm', s)
    const then = snapshot(repo, store)!
    put('b.txt', 'team\n')
    expect(changesBack(repo, store, then, snapshot(repo, store)!)).toEqual([{ file: 'b.txt', what: 'restore' }])
  }
})

it('gives the reviewer the uncommitted change, with new files and without secrets', async () => {
  process.env.ORCHESTRA_HOME = path.join(dir, 'home')
  vi.resetModules()
  const { handleHook } = await import('../src/hooks.js')
  const { undoDir } = await import('../src/runs.js')
  put('a.txt', 'mine\n')
  const run = { id: 'abcd1234', repo, events: [], sent: [], asks: new Map() } as never as Parameters<typeof handleHook>[0]
  const start = (agent_type: string) => JSON.stringify(handleHook(run, { hook_event_name: 'SubagentStart', agent_id: 'x', agent_type }).response)
  run.events.push({ seq: 0, ts: 1, runId: run.id, kind: 'run_start', agentId: 'main', agentType: 'orchestrator', tree: snapshot(repo, undoDir(run.id)) })
  expect(start('reviewer')).toBe('{}')
  put('b.txt', 'team\n')
  put('src/new [1].ts', 'export const x = 1\n')
  put('.env', 'KEY=hunter2\n')
  put('.orchestra/memory.md', 'notes\n')
  // a later message that changed nothing does not hide the work
  run.events.push({ seq: 1, ts: 2, runId: run.id, kind: 'message', agentId: 'main', agentType: 'you', tree: snapshot(repo, undoDir(run.id)) })
  const said = start('reviewer')
  expect(said).toContain('Changed files: b.txt, src/new [1].ts.')
  const diff = fs.readFileSync(path.join(dir, 'home', 'runs', 'abcd1234', 'kit', 'change.diff'), 'utf8')
  expect(diff).toContain('+export const x = 1')
  expect(diff).toContain('-keep')
  expect(diff).not.toMatch(/hunter2|mine|notes/)
  expect(start('coder')).toBe('{}')
})

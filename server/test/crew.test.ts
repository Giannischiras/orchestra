import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-crew-'))
  process.env.ORCHESTRA_HOME = dir
  vi.resetModules()
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

it('gives an agent your model and your words, and only those', async () => {
  const { readCrew, saveWish } = await import('../src/crew.js')
  const { agentsJson, roles } = await import('../src/team.js')
  expect(readCrew()).toEqual({})
  saveWish('coder', { role: 'coder', model: 'opus', note: '  plain CSS  ', tools: ['Agent'] })
  saveWish('docs', { model: 'gpt', note: 'x'.repeat(5000) })
  expect(readCrew().coder).toEqual({ model: 'opus', note: 'plain CSS' })
  expect(readCrew().docs).toEqual({ note: 'x'.repeat(2000) })
  const usual = JSON.parse(agentsJson(() => true))
  const mine = JSON.parse(agentsJson(() => true, readCrew()))
  expect(mine.coder.model).toBe('opus')
  expect(mine.coder.prompt.startsWith(usual.coder.prompt)).toBe(true)
  expect(mine.coder.prompt).toContain('plain CSS')
  expect(mine.coder.tools).toEqual(usual.coder.tools)
  expect(mine.tester).toEqual(usual.tester)
  expect(roles(readCrew()).find((r) => r.role === 'coder')).toMatchObject({ model: 'opus', usual: 'sonnet', note: 'plain CSS' })
  saveWish('coder', { note: '' })
  expect(readCrew().coder).toBeUndefined()
  for (const r of ['boss', '__proto__', 'constructor', '']) expect(() => saveWish(r, {})).toThrow()
  fs.writeFileSync(path.join(dir, 'team.json'), 'broken')
  expect(readCrew()).toEqual({})
})

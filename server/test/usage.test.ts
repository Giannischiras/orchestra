import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { parseUsage, readUsage, statusLine } from '../src/usage.js'

const status = (five: number, resets = 2000, week = 99) =>
  JSON.stringify({ rate_limits: { five_hour: { used_percentage: five, resets_at: resets }, seven_day: { used_percentage: week, resets_at: 9999 } } })

it('reads the 5-hour limit, and keeps the weekly one apart', () => {
  expect(parseUsage(status(42), 1_000_000)).toEqual({ percent: 42, resetsAt: 2_000_000, week: 99 })
  expect(parseUsage(JSON.stringify({ rate_limits: { seven_day: { used_percentage: 99, resets_at: 9999 } } }), 0)).toBe(undefined)
})

it('knows nothing when the window is over or the file is odd', () => {
  expect(parseUsage(status(95), 2_000_000)).toBe(undefined)
  for (const raw of ['', '{', 'null', '{}']) expect(parseUsage(raw, 0)).toBe(undefined)
})

it('the status line command writes the file, also with odd folder names, and the highest number counts', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "it's $HOME "))
  const dirs = ['a', 'b', 'none'].map((n) => path.join(home, n))
  dirs.forEach((d, i) => {
    fs.mkdirSync(d)
    if (i < 2) execFileSync('/bin/sh', ['-c', statusLine(d).command], { input: status(i ? 70 : 30) })
  })
  expect(readUsage(dirs, 0)?.percent).toBe(70)
})

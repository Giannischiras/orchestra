import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { checkTool } from '../src/policy.js'
import { changeTodo, readTodo, TODO } from '../src/todo.js'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-todo-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

it('keeps the list, and everything else in the file', () => {
  expect(readTodo(dir)).toEqual([])
  changeTodo(dir, { op: 'add', text: '  Dark\n mode ' })
  changeTodo(dir, { op: 'add', text: 'Dark mode' }) // once is enough
  changeTodo(dir, { op: 'add', text: 'Search' })
  fs.appendFileSync(path.join(dir, TODO), '\nNotes of the team\n* [X] Login\n')
  expect(readTodo(dir)).toEqual([{ text: 'Dark mode', done: false }, { text: 'Search', done: false }, { text: 'Login', done: true }])
  changeTodo(dir, { op: 'tick', text: 'Dark mode' })
  expect(changeTodo(dir, { op: 'first', text: 'Search' })).toEqual([{ text: 'Search', done: false }, { text: 'Dark mode', done: true }, { text: 'Login', done: true }])
  changeTodo(dir, { op: 'untick', text: 'Login' })
  expect(changeTodo(dir, { op: 'remove', text: 'Dark mode' })).toEqual([{ text: 'Search', done: false }, { text: 'Login', done: false }])
  expect(fs.readFileSync(path.join(dir, TODO), 'utf8')).toContain('Notes of the team')
  expect(() => changeTodo(dir, { op: 'remove', text: 'Dark mode' })).toThrow(/any more/)
  expect(() => changeTodo(dir, { op: 'add', text: ' ' })).toThrow()
})

it('is written by the orchestrator, not by the reviewers', () => {
  const call = (agentType?: string) => checkTool({ tool: 'Edit', input: { file_path: path.join(dir, TODO) }, agentType } as Parameters<typeof checkTool>[0], dir).allow
  expect(call()).toBe(true)
  expect(call('reviewer')).toBe(false)
})

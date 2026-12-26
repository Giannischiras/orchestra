/** What is still to be done in a project. You and the team share the list, a plain markdown file. */
import fs from 'node:fs'
import path from 'node:path'

export const TODO = '.orchestra/todo.md'
const HEAD = '# To do\n\n'
const MAX = 200
const LINE = /^\s*[-*] \[([ xX])\] +(.+?)\s*$/

export interface Todo {
  text: string
  done: boolean
}
export type TodoChange = { op: 'add' | 'remove' | 'tick' | 'untick' | 'first'; text: string }

const fileOf = (repo: string) => path.join(repo, TODO)
const read = (repo: string) => {
  try {
    return fs.readFileSync(fileOf(repo), 'utf8')
  } catch {
    return ''
  }
}
const parse = (line: string): Todo | undefined => {
  const m = line.match(LINE)
  return m ? { text: m[2], done: m[1] !== ' ' } : undefined
}

export const readTodo = (repo: string): Todo[] => read(repo).split('\n').flatMap((l) => parse(l) ?? [])

/** changes one line of the file as it is now, so what the team wrote meanwhile stays */
export function changeTodo(repo: string, c: TodoChange): Todo[] {
  const text = String(c.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
  if (!text) throw new Error('write what is to be done')
  const lines = (read(repo) || HEAD).trimEnd().split('\n')
  const at = lines.findIndex((l) => parse(l)?.text === text)
  if (c.op === 'add') {
    if (at >= 0 && !parse(lines[at])!.done) return readTodo(repo)
    if (readTodo(repo).length >= MAX) throw new Error('the list is full, clear what is done first')
    if (lines.length < 2) lines.push('')
    lines.push(`- [ ] ${text}`)
  } else if (at < 0) throw new Error('this is not on the list any more')
  else if (c.op === 'remove') lines.splice(at, 1)
  else if (c.op === 'first') {
    const [line] = lines.splice(at, 1)
    const top = lines.findIndex((l) => parse(l))
    lines.splice(top < 0 ? lines.length : top, 0, line)
  } else if (c.op === 'tick' || c.op === 'untick') lines[at] = `- [${c.op === 'tick' ? 'x' : ' '}] ${text}`
  else throw new Error('unknown change')
  fs.mkdirSync(path.dirname(fileOf(repo)), { recursive: true })
  fs.writeFileSync(`${fileOf(repo)}.new`, `${lines.join('\n')}\n`)
  fs.renameSync(`${fileOf(repo)}.new`, fileOf(repo))
  return readTodo(repo)
}

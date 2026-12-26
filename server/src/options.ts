/** Your choices for the whole of Orchestra. */
import fs from 'node:fs'
import path from 'node:path'
import { HOME } from './paths.js'

export interface Options {
  /** commands that stay in the sandbox run without asking (see asksAnyway in policy.ts) */
  freeCommands: boolean
}

const file = () => path.join(HOME, 'options.json')

/** anything unclear counts as off */
export function readOptions(): Options {
  try {
    return { freeCommands: JSON.parse(fs.readFileSync(file(), 'utf8')).freeCommands === true }
  } catch {
    return { freeCommands: false }
  }
}

export function saveOptions(o: { freeCommands?: unknown }): Options {
  const next: Options = { freeCommands: o.freeCommands === true }
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 })
  fs.writeFileSync(`${file()}.new`, JSON.stringify(next, null, 2), { mode: 0o600 })
  fs.renameSync(`${file()}.new`, file())
  return next
}

/** Your choices for the whole of Orchestra. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HOME } from './paths.js'
import { isSecretPath } from './policy.js'

export interface Options {
  /** the team works like Claude Code in auto mode: your notes, your files, Chrome, and it asks only when auto mode does */
  likeClaude: boolean
  /** commands that stay in the sandbox run without asking (see asksAnyway in policy.ts) */
  freeCommands: boolean
  /** web searches and public pages open without asking (see plainPage in policy.ts) */
  freeReading: boolean
  /** folders outside the project that the team may read, never change */
  folders: string[]
}

const file = () => path.join(HOME, 'options.json')

/** the notes Claude Code keeps when you start it in your home folder */
export const notesDir = () => path.join(os.homedir(), '.claude', 'projects', os.homedir().replace(/[^a-zA-Z0-9]/g, '-'), 'memory')

/** the real folder, or why it cannot be used */
export function checkFolder(typed: string): { path: string } | { problem: string } {
  const p = path.resolve(typed.trim().replace(/^~(?=\/|$)/, os.homedir()))
  let real: string
  try {
    real = fs.realpathSync(p)
    if (!fs.statSync(real).isDirectory()) return { problem: `${typed} is not a folder` }
  } catch {
    return { problem: `${typed} does not exist` }
  }
  const home = fs.realpathSync(os.homedir())
  if (home === real || home.startsWith(real === '/' ? '/' : real + path.sep)) return { problem: `${typed} holds your whole home folder. Choose a folder inside it` }
  if (isSecretPath(`${real}/x.md`) || real === realHome() || real.startsWith(realHome() + path.sep)) return { problem: `${typed} is kept for keys and settings` }
  return { path: real }
}
const realHome = () => {
  try {
    return fs.realpathSync(HOME)
  } catch {
    return HOME
  }
}

/** anything unclear counts as off */
export function readOptions(): Options {
  try {
    const o = JSON.parse(fs.readFileSync(file(), 'utf8'))
    const folders = (Array.isArray(o.folders) ? o.folders : []).flatMap((f: unknown) => {
      const c = typeof f === 'string' ? checkFolder(f) : { problem: '' }
      return 'path' in c ? [c.path] : []
    })
    return { likeClaude: o.likeClaude === true, freeCommands: o.freeCommands === true, freeReading: o.freeReading === true, folders }
  } catch {
    return { likeClaude: false, freeCommands: false, freeReading: false, folders: [] }
  }
}

/** what is left out stays as it is */
export function saveOptions(o: { likeClaude?: unknown; freeCommands?: unknown; freeReading?: unknown; folders?: unknown }): Options {
  const next = readOptions()
  if (o.likeClaude !== undefined) next.likeClaude = o.likeClaude === true
  if (o.freeCommands !== undefined) next.freeCommands = o.freeCommands === true
  if (o.freeReading !== undefined) next.freeReading = o.freeReading === true
  if (Array.isArray(o.folders)) {
    next.folders = [...new Set(o.folders.map(String).filter((f) => f.trim()).slice(0, 20).map((f) => {
      const c = checkFolder(f)
      if ('problem' in c) throw new Error(c.problem)
      return c.path
    }))]
  }
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 })
  fs.writeFileSync(`${file()}.new`, JSON.stringify(next, null, 2), { mode: 0o600 })
  fs.renameSync(`${file()}.new`, file())
  return next
}

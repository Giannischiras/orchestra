/** What you changed about the team: another model for an agent, or something it should keep in mind. */
import fs from 'node:fs'
import path from 'node:path'
import { HOME } from './paths.js'
import { TEAM } from './team.js'

export const MODELS = ['opus', 'sonnet', 'haiku'] as const
export type Model = (typeof MODELS)[number]
export interface Wish {
  model?: Model
  note?: string
}
export type Crew = Record<string, Wish>

const MAX_NOTE = 2000
const file = () => path.join(HOME, 'team.json')
const isRole = (role: string) => role === 'orchestrator' || Object.hasOwn(TEAM, role)

function clean(w: unknown): Wish {
  const { model, note } = (w ?? {}) as { model?: unknown; note?: unknown }
  const text = typeof note === 'string' ? note.trim().slice(0, MAX_NOTE) : ''
  return { ...(MODELS.includes(model as Model) && { model: model as Model }), ...(text && { note: text }) }
}

export function readCrew(): Crew {
  try {
    const all = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, unknown>
    return Object.fromEntries(Object.entries(all).filter(([r]) => isRole(r)).map(([r, w]) => [r, clean(w)]))
  } catch {
    return {}
  }
}

export function saveWish(role: string, wish: unknown): void {
  if (!isRole(role)) throw new Error('there is no such agent')
  const crew = { ...readCrew(), [role]: clean(wish) }
  if (!Object.keys(crew[role]).length) delete crew[role]
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 })
  fs.writeFileSync(`${file()}.new`, JSON.stringify(crew, null, 2), { mode: 0o600 })
  fs.renameSync(`${file()}.new`, file())
}

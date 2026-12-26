import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Orchestra's own folder: conversations, run settings, skills, config */
export const HOME = process.env.ORCHESTRA_HOME ?? path.join(os.homedir(), '.orchestra')

export const KEY_FILE = path.join(HOME, 'key')

/**
 * The key that opens the page. Agents' commands can reach every port on this computer, so without
 * it one of them could open the page itself and answer its own permission requests. The sandbox
 * hides this file from them.
 */
export function pageKey(): string {
  try {
    const key = fs.readFileSync(KEY_FILE, 'utf8').trim()
    if (key.length >= 32) return key
  } catch {
    /* first start */
  }
  const key = crypto.randomBytes(24).toString('hex')
  fs.mkdirSync(HOME, { recursive: true })
  fs.writeFileSync(KEY_FILE, key, { mode: 0o600 })
  return key
}

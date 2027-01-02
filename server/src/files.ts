/** pictures and PDFs you give the team. They are kept in the project's .orchestra folder, which git ignores */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { insideRoot, isSecretPath } from './policy.js'

export const MAX_FILE = 10 * 1024 * 1024
const KINDS: { ext: string; type: string; is: (b: Buffer) => boolean }[] = [
  { ext: 'png', type: 'image/png', is: (b) => b.subarray(0, 4).toString('latin1') === '\x89PNG' },
  { ext: 'jpg', type: 'image/jpeg', is: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', type: 'image/gif', is: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  { ext: 'webp', type: 'image/webp', is: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { ext: 'pdf', type: 'application/pdf', is: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
]
const dirOf = (repo: string) => path.join(repo, '.orchestra', 'files')

/** saves it under a new name and returns that, relative to the project */
export function addFile(repo: string, name: string, data: Buffer): string {
  if (data.length > MAX_FILE) throw new Error('this file is too big (max 10 MB)')
  // by what is in it, not by what it is called
  const kind = KINDS.find((k) => k.is(data))
  if (!kind) throw new Error('only pictures (PNG, JPG, GIF, WebP) and PDFs')
  const base = path.parse(name).name.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'file'
  const file = `${base}-${crypto.randomBytes(3).toString('hex')}.${kind.ext}`
  fs.mkdirSync(dirOf(repo), { recursive: true })
  fs.writeFileSync(path.join(dirOf(repo), file), data, { flag: 'wx' })
  return `.orchestra/files/${file}`
}

export function readFile(repo: string, file: string): { type: string; data: string } | undefined {
  const m = file.match(/^\.orchestra\/files\/([a-zA-Z0-9-]+\.(png|jpg|gif|webp|pdf))$/)
  if (!m) return
  const full = path.join(dirOf(repo), m[1])
  if (!fs.lstatSync(full, { throwIfNoEntry: false })?.isFile()) return
  return { type: KINDS.find((k) => k.ext === m[2])!.type, data: fs.readFileSync(full).toString('base64') }
}

/** a picture the team made in the project, for its presentation */
export function readPicture(repo: string, file: string): { type: string; data: string } | undefined {
  if (path.isAbsolute(file) || !insideRoot(repo, file) || isSecretPath(file)) return
  const full = path.join(repo, file)
  const st = fs.lstatSync(full, { throwIfNoEntry: false })
  if (!st?.isFile() || st.size > MAX_FILE) return
  const data = fs.readFileSync(full)
  const kind = KINDS.find((k) => k.ext !== 'pdf' && k.is(data))
  return kind && { type: kind.type, data: data.toString('base64') }
}

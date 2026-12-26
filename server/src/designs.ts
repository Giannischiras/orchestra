/**
 * Different designs for one thing, to put side by side and choose from. The coders write each as a
 * page of its own in .orchestra/designs/<topic>/, so the project stays as it is until you choose.
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { pages } from './preview.js'

export interface Design {
  /** a, b, c */
  id: string
  title: string
  /** what makes it different */
  about: string
  file: string
  url: string
}
export interface DesignSet {
  topic: string
  ts: number
  designs: Design[]
}

const DIR = path.join('.orchestra', 'designs')
const servers = new Map<string, Promise<http.Server>>()

/** the pages get an address of their own, away from Orchestra's */
function serve(repo: string): Promise<http.Server> {
  let s = servers.get(repo)
  if (!s) {
    s = new Promise<http.Server>((ok, no) => {
      const server = pages(path.join(repo, DIR))
      server.once('error', no).listen(0, '127.0.0.1', () => ok(server))
    })
    s.catch(() => servers.delete(repo))
    servers.set(repo, s)
  }
  return s
}

export async function stopDesigns(repo: string): Promise<void> {
  const s = servers.get(repo)
  servers.delete(repo)
  const server = await s?.catch(() => undefined)
  server?.close()
  server?.closeAllConnections()
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }
const words = (s: string | undefined, max: number) => (s ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ENTITIES[e]).replace(/\s+/g, ' ').trim().slice(0, max)

/** newest first */
export async function listDesigns(repo: string): Promise<DesignSet[]> {
  const root = path.join(repo, DIR)
  let topics: string[]
  try {
    if (fs.lstatSync(root).isSymbolicLink()) return []
    topics = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,60}$/u.test(d.name)).map((d) => d.name)
  } catch {
    return []
  }
  const found: DesignSet[] = []
  for (const topic of topics) {
    const designs: Design[] = []
    let ts = 0
    for (const id of ['a', 'b', 'c', 'd']) {
      const file = path.join(root, topic, `${id}.html`)
      try {
        const st = fs.lstatSync(file)
        if (!st.isFile()) continue
        const fd = fs.openSync(file, 'r')
        const buf = Buffer.alloc(8000)
        const head = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0))
        fs.closeSync(fd)
        ts = Math.max(ts, st.mtimeMs)
        designs.push({
          id,
          title: words(head.match(/<title[^>]*>([^<]*)</i)?.[1], 80) || id.toUpperCase(),
          about: words(head.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1], 200),
          file: path.posix.join('.orchestra/designs', topic, `${id}.html`),
          url: `/${encodeURIComponent(topic)}/${id}.html?${Math.round(st.mtimeMs)}`,
        })
      } catch {
        // not made (yet)
      }
    }
    if (designs.length > 1) found.push({ topic, ts, designs })
  }
  if (!found.length) return []
  const { port } = (await serve(repo)).address() as { port: number }
  for (const s of found) for (const d of s.designs) d.url = `http://127.0.0.1:${port}${d.url}`
  return found.sort((a, b) => b.ts - a.ts)
}

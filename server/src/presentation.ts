/**
 * What the team shows you when it worked without you: a short illustrated document. It is not kept.
 * It waits in the chat's own folder until you press OK, and you can save it as a PDF before that.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Auto, Mode } from './auto.js'

export type Tone = 'info' | 'good' | 'warn' | 'bad'
export type Color = 'blue' | 'green' | 'orange' | 'purple' | 'red' | 'grey'
export interface Node {
  title: string
  text?: string
  color?: Color
}
export type Block =
  | { type: 'text'; text: string }
  | { type: 'list'; items: string[]; numbered?: boolean }
  | { type: 'stats'; items: { value: string; label: string }[] }
  | { type: 'table'; columns: string[]; rows: string[][] }
  | { type: 'bars'; title?: string; unit?: string; items: { label: string; value: number }[] }
  | { type: 'flow'; caption?: string; columns: Node[][] }
  | { type: 'note'; tone: Tone; title?: string; text: string }
  | { type: 'image'; file: string; caption?: string }
export interface Section {
  title: string
  blocks: Block[]
}

export interface Presentation {
  id: string
  mode?: Mode
  title: string
  summary: string
  tags: string[]
  sections: Section[]
  /** the team's notes, when it could not make the presentation itself */
  notes?: string
  startedAt: number
  endedAt: number
  hours: number
}

export const journalFile = (dir: string) => path.join(dir, '.orchestra', 'journal.md')
export const presentationFile = (dir: string) => path.join(dir, '.orchestra', 'presentation.json')
/** older versions kept every presentation here */
const presentationsDir = (repo: string) => path.join(repo, '.orchestra', 'presentations')

const str = (v: unknown, n: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, n) : '')
const list = (v: unknown, n: number): any[] => (Array.isArray(v) ? v.slice(0, n) : [])
const texts = (v: unknown, n: number, long: number) => list(v, n).map((x) => str(x, long)).filter(Boolean)
const COLORS = ['blue', 'green', 'orange', 'purple', 'red', 'grey']

/** the team writes this, so only known fields come through, as plain text. An empty block is left out */
function block(b: any): Block | undefined {
  switch (b?.type) {
    case 'text': {
      const text = str(b.text, 3000)
      return text ? { type: 'text', text } : undefined
    }
    case 'list': {
      const items = texts(b.items, 40, 800)
      return items.length ? { type: 'list', items, numbered: b.numbered === true } : undefined
    }
    case 'stats': {
      const items = list(b.items, 4).map((x) => ({ value: str(x?.value, 24), label: str(x?.label, 120) })).filter((x) => x.value)
      return items.length ? { type: 'stats', items } : undefined
    }
    case 'table': {
      const columns = list(b.columns, 7).map((x) => str(x, 80))
      const rows = list(b.rows, 300).filter(Array.isArray).map((r: unknown[]) => columns.map((_, i) => str(r[i], 600)))
      return columns.length && rows.length ? { type: 'table', columns, rows } : undefined
    }
    case 'bars': {
      const items = list(b.items, 20).map((x) => ({ label: str(x?.label, 80), value: Number(x?.value) })).filter((x) => x.label && Number.isFinite(x.value) && x.value >= 0)
      return items.length ? { type: 'bars', title: str(b.title, 160) || undefined, unit: str(b.unit, 12) || undefined, items } : undefined
    }
    case 'flow': {
      const node = (x: any): Node => ({ title: str(x?.title ?? x, 60), text: str(x?.text, 140) || undefined, color: COLORS.includes(x?.color) ? x.color : undefined })
      const columns = list(b.columns, 6).map((c) => list(Array.isArray(c) ? c : [c], 5).map(node).filter((x) => x.title)).filter((c) => c.length)
      return columns.length > 1 ? { type: 'flow', caption: str(b.caption, 200) || undefined, columns } : undefined
    }
    case 'note': {
      const text = str(b.text, 1500)
      return text ? { type: 'note', tone: ['good', 'warn', 'bad'].includes(b.tone) ? b.tone : 'info', title: str(b.title, 160) || undefined, text } : undefined
    }
    case 'image': {
      const file = str(b.file, 300)
      return file ? { type: 'image', file, caption: str(b.caption, 200) || undefined } : undefined
    }
  }
}

type Made = Pick<Presentation, 'title' | 'summary' | 'tags' | 'sections'>

export function parsePresentation(raw: string): Made | null {
  let j: any
  try {
    j = JSON.parse(raw)
  } catch {
    return null
  }
  const title = str(j?.title, 200)
  const summary = str(j?.summary, 2000)
  const sections = list(j?.sections, 20)
    .map((s) => ({ title: str(s?.title, 200), blocks: list(s?.blocks, 20).map(block).filter((b) => b !== undefined) }))
    .filter((s) => s.title && s.blocks.length)
  return title && summary && sections.length ? { title, summary, tags: texts(j?.tags, 10, 30), sections } : null
}

const read = (f: string) => {
  try {
    return fs.readFileSync(f, 'utf8')
  } catch {
    return ''
  }
}

/** written in this session, not left over from the one before */
export function readPresentation(dir: string, a: Auto): Made | null {
  const f = presentationFile(dir)
  try {
    if (fs.statSync(f).mtimeMs < a.startedAt) return null
  } catch {
    return null
  }
  return parsePresentation(read(f))
}

const waiting = (runDir: string) => path.join(runDir, 'presentation.json')

/** put it where it waits for you: in the chat's folder, so a restart does not lose it */
export function holdPresentation(run: { id: string; repo: string; prompt: string }, a: Auto, runDir: string, now = Date.now()): Presentation {
  const p: Presentation = {
    ...(readPresentation(run.repo, a) ?? { title: run.prompt.replace(/\s+/g, ' ').slice(0, 80), summary: '', tags: [], sections: [], notes: read(journalFile(run.repo)).slice(0, 50_000) }),
    id: run.id, mode: a.mode, startedAt: a.startedAt, endedAt: now, hours: a.hours,
  }
  fs.mkdirSync(runDir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(waiting(runDir), JSON.stringify(p), { mode: 0o600 })
  return p
}

export function heldPresentation(runDir: string): Presentation | undefined {
  try {
    return JSON.parse(fs.readFileSync(waiting(runDir), 'utf8')) as Presentation
  } catch {
    return undefined
  }
}

export const isHeld = (runDir: string) => fs.existsSync(waiting(runDir))

/** you pressed OK: it is gone, from the chat and from the project */
export function dropPresentation(runDir: string, repo: string) {
  fs.rmSync(waiting(runDir), { force: true })
  fs.rmSync(presentationFile(repo), { force: true })
}

/** one from an older version, in today's shape */
function fromOld(p: any): Presentation {
  const greek = /[α-ω]/i.test(`${p.title}${p.summary}`)
  const t = greek
    ? { built: 'Τι φτιάξαμε', discoveries: 'Τι βρήκαμε', decisions: 'Τι προτείνουμε', ideas: 'Ιδέες', tryIt: 'Τα επόμενα βήματα', open: 'Τι έμεινε ανοιχτό' }
    : { built: 'What we made', discoveries: 'What we found', decisions: 'What we recommend', ideas: 'Ideas', tryIt: 'Next steps', open: 'Still open' }
  const items = (v: unknown): Block[] => list(v, 12).map((x) => ({ type: 'note', tone: 'info', title: str(x?.title, 200), text: `${str(x?.text, 1000)}${/^https?:\/\/[^\s()]+$/.test(x?.link) ? ` [${new URL(x.link).hostname}](${x.link})` : ''}` }))
  const sections = [
    { title: t.built, blocks: items(p.built) },
    { title: t.discoveries, blocks: items(p.discoveries) },
    { title: t.decisions, blocks: items(p.decisions) },
    { title: t.ideas, blocks: items(p.ideas) },
    { title: t.tryIt, blocks: [{ type: 'list' as const, numbered: true, items: texts(p.tryIt, 12, 500) }].filter((b) => b.items.length) },
    { title: t.open, blocks: [{ type: 'list' as const, items: texts(p.open, 12, 500) }].filter((b) => b.items.length) },
  ].filter((s) => s.blocks.length)
  return { id: str(p.id, 80), mode: p.mode, title: str(p.title, 200), summary: str(p.summary, 2000), tags: [], sections, notes: typeof p.notes === 'string' ? p.notes : undefined, startedAt: Number(p.startedAt), endedAt: Number(p.endedAt), hours: Number(p.hours) }
}

export function listPresentations(repo: string): Presentation[] {
  let names: string[] = []
  try {
    names = fs.readdirSync(presentationsDir(repo)).filter((n) => n.endsWith('.json'))
  } catch {
    /* none */
  }
  return names.sort().reverse().slice(0, 30).flatMap((n) => {
    try {
      return [fromOld(JSON.parse(read(path.join(presentationsDir(repo), n))))]
    } catch {
      return []
    }
  })
}

const SHAPE = `{
  "title": "what this was about, max 8 words",
  "summary": "2-3 sentences for the cover: the result first",
  "tags": ["3-8 words or names that say what is inside"],
  "sections": [{"title": "", "blocks": [
    {"type": "text", "text": "one or two short paragraphs, **bold** for what matters"},
    {"type": "stats", "items": [{"value": "46%", "label": "what the number is"}]},
    {"type": "table", "columns": ["", ""], "rows": [["a cell", "[open](https://page)"]]},
    {"type": "bars", "title": "what is compared", "unit": "%", "items": [{"label": "", "value": 46}]},
    {"type": "flow", "caption": "", "columns": [[{"title": "Browser", "text": "React", "color": "blue"}], [{"title": "API"}, {"title": "Cache"}], [{"title": "Database"}]]},
    {"type": "image", "file": "a PNG or JPG inside the project", "caption": ""},
    {"type": "note", "tone": "info | good | warn | bad", "title": "", "text": ""},
    {"type": "list", "numbered": true, "items": [""]}
  ]}]
}`

/** how the presentation is written; the timer sends it at the end */
export function presentationGuide(mode: Mode | undefined): string {
  const inside = mode === 'research'
    ? `Sections, in this order, leaving out what does not apply:
1. The result. If the user asked you to collect things, this is a table with EVERY item that fits, best first, however many there are, each row with its link and the facts they asked for. If they asked a question, it is the answer and why.
2. What stands out: the numbers and comparisons that help them choose.
3. What you recommend and what would change your mind.
4. What to do now, as numbered steps.
5. What you could not find out or check, said plainly.`
    : `Sections, in this order, leaving out what does not apply:
1. What was made, with screenshots when the project has any.
2. How it works, as a flow.
3. What you chose and why, and what you turned down.
4. How to see it, as numbered steps.
5. What is unfinished or was not tested, said plainly.`
  return `It is shown to the user as an illustrated document with a cover, numbered sections and figures, and they can print it. Write it like a good guide for a friend: plain words, short sentences, their language, honest about what does not work. Show instead of telling: a table for things of the same kind, bars for amounts you really counted, a flow for how parts or steps connect (2-6 columns), an image for something that was built. At least two of the sections need a figure or a table, but never invent a number to fill one. Text cells may hold **bold** and [links](https://...). Every link is a page that was opened.
${inside}
The shape, with every kind of block you may use:
${SHAPE}`
}

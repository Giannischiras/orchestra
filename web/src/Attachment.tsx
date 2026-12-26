import { useEffect, useState } from 'react'
import { api } from './api'

/** how a message carries files: one line each, which the agents can read too */
const LINE = /^Attached: (\.orchestra\/files\/[a-zA-Z0-9-]+\.(?:png|jpg|gif|webp|pdf))$/
export const attach = (text: string, files: string[]) => [text, ...files.map((f) => `Attached: ${f}`)].filter(Boolean).join('\n')

export function splitFiles(body: string): { text: string; files: string[] } {
  const files: string[] = []
  const text = body.split('\n').filter((l) => {
    const m = l.match(LINE)
    if (m) files.push(m[1])
    return !m
  })
  return { text: text.join('\n').trim(), files }
}

/** a picture from the project's folder. PDFs show their name */
export function Attachment({ project, file, small }: { project: string; file: string; small?: boolean }) {
  const [src, setSrc] = useState('')
  const [gone, setGone] = useState(false)
  const pdf = file.endsWith('.pdf')
  useEffect(() => {
    if (pdf) return
    let stop = false
    api.file(project, file).then((f) => !stop && setSrc(`data:${f.type};base64,${f.data}`), () => !stop && setGone(true))
    return () => {
      stop = true
    }
  }, [project, file, pdf])
  const name = file.split('/').pop()!
  if (pdf || gone) return <span className="inline-block max-w-full truncate rounded-lg border border-line bg-bg px-3 py-2 text-[13px] text-ink">{name}{gone && ' (deleted)'}</span>
  return <img src={src || undefined} alt={name} className={`rounded-xl border border-line bg-panel2 object-contain ${small ? 'h-16 max-w-40' : 'max-h-72 min-h-16 max-w-full'}`} />
}

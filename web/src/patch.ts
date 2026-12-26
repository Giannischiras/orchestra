export interface Line {
  kind: 'same' | 'added' | 'removed'
  text: string
  /** the line in the file as it is now, or as it was when the line is gone */
  n: number
}
export interface FilePatch {
  file: string
  added: number
  removed: number
  parts: Line[][]
  /** no lines to show: a picture, a rename, an empty file */
  note?: string
}

const name = (s: string) => s.replace(/^"?[ab]\//, '').replace(/["\t]+$/, '')

/** read what `git diff` prints */
export function parsePatch(diff: string): FilePatch[] {
  const out: FilePatch[] = []
  let was = 0, now = 0, wasLeft = 0, nowLeft = 0
  for (const l of diff.split('\n')) {
    const f = out.at(-1)
    // inside a part everything is content, also lines that look like a header
    if (f && (wasLeft > 0 || nowLeft > 0)) {
      const part = f.parts.at(-1)!
      if (l[0] === '\\') continue
      if (l[0] === '+') {
        part.push({ kind: 'added', text: l.slice(1), n: now++ })
        nowLeft--
        f.added++
      } else if (l[0] === '-') {
        part.push({ kind: 'removed', text: l.slice(1), n: was++ })
        wasLeft--
        f.removed++
      } else {
        part.push({ kind: 'same', text: l.slice(1), n: now++ })
        was++
        wasLeft--
        nowLeft--
      }
      continue
    }
    if (l.startsWith('diff --git ')) {
      const half = l.slice(11)
      out.push({ file: name(half.slice(Math.ceil(half.length / 2))), added: 0, removed: 0, parts: [] })
      continue
    }
    if (!f) continue
    const at = l.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
    if (at) {
      was = Number(at[1])
      wasLeft = Number(at[2] ?? 1)
      now = Number(at[3])
      nowLeft = Number(at[4] ?? 1)
      f.parts.push([])
    } else if (/^(---|\+\+\+) /.test(l) && !l.endsWith('/dev/null')) f.file = name(l.slice(4))
    else if (l.startsWith('rename to ')) f.file = l.slice(10)
    else if (l.startsWith('Binary files')) f.note = 'Not a text file.'
  }
  return out
}

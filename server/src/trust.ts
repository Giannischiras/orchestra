/**
 * The first time Claude Code opens a project it asks if you trust it, before any hook runs. The
 * question only exists as text in the terminal, so it is read from there and shown in the chat.
 * Orchestra never answers it by itself: only your click does.
 */

/** the terminal output as plain text without spaces (the terminal moves the cursor instead of writing them) */
function plain(out: string): string {
  return out
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;?<>=]*[a-zA-Z]|\x1b[()][A-Z0-9]|[\x00-\x20\x7f]/g, '')
}

export function asksTrust(out: string): boolean {
  const text = plain(out)
  return /trust(this|thefilesinthis)(repository|folder|project|workspace|directory)\?/i.test(text) && /Yes,Itrust/i.test(text)
}

/** Claude Code is past its first questions and shows the line where you type */
export const atPrompt = (out: string) => /shift\+tabtocycle|\?forshortcuts/i.test(plain(out))

/** which answer the ❯ is on now */
export function selected(out: string): 'yes' | 'no' | null {
  const text = plain(out)
  const at = text.slice(text.lastIndexOf('❯') + 1).replace(/^\d\./, '')
  return !text.includes('❯') ? null : /^yes,/i.test(at) ? 'yes' : /^no,/i.test(at) ? 'no' : null
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** choose Yes. Enter is pressed only once the terminal shows that Yes is selected */
export async function chooseYes(output: () => string, write: (keys: string) => void): Promise<boolean> {
  if (selected(output()) === 'no') write('\x1b[B')
  for (let i = 0; i < 20; i++) {
    await wait(100)
    if (selected(output()) === 'yes') {
      write('\r')
      return true
    }
  }
  return false
}

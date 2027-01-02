import { describe, expect, it } from 'vitest'
import { asksTrust, atPrompt, chooseYes, selected } from '../src/trust.js'

// what Claude Code really writes
const dialog = (yes: boolean) =>
  '\x1b[33;1mTrust this repository?\x1b[m\r\r\n\r\n \x1b[1m/tmp/app\x1b[m\r\r\n Files here can run code without asking. \x1b]8;id=x;https://code.claude.com/docs\x07\x1b[90mLearn more\x1b]8;;\x07\x1b[m\r\r\n' +
  (yes ? '   No, exit\r\r\n \x1b[34m❯ \x1b[4GYes, I trust this repository\x1b[m' : ' \x1b[34m❯ \x1b[4GNo, exit\x1b[m\r\r\n   Yes, I trust this repository') +
  '\r\r\n\r\n \x1b[90menter to confirm · \x1b[21Gesc to cancel\x1b[m'

describe('trust question', () => {
  it('is recognised, and normal output is not', () => {
    expect(asksTrust(dialog(false))).toBe(true)
    expect(asksTrust('❯ can I trust this repository? it looks odd')).toBe(false)
    expect(selected(dialog(false))).toBe('no')
    expect(selected(dialog(true))).toBe('yes')
  })

  it('moves to Yes before it presses Enter', async () => {
    let out = dialog(false)
    const keys: string[] = []
    const ok = await chooseYes(() => out, (k) => {
      keys.push(k)
      if (k === '\x1b[B') out += dialog(true)
    })
    expect(ok).toBe(true)
    expect(keys).toEqual(['\x1b[B', '\r'])
  })

  it('never presses Enter while No is selected', async () => {
    const keys: string[] = []
    expect(await chooseYes(() => dialog(false), (k) => keys.push(k))).toBe(false)
    expect(keys).not.toContain('\r')
  })
})

describe('ready to type', () => {
  it('knows the line where you type from the first questions', () => {
    expect(atPrompt('\x1b[2m⏵⏵ accept edits on\x1b[0m (shift+tab\x1b[1Cto cycle)')).toBe(true)
    expect(atPrompt('? for shortcuts')).toBe(true)
    expect(atPrompt('Trust this folder? ❯ No, exit  Yes, I trust this folder  enter to confirm')).toBe(false)
  })
})

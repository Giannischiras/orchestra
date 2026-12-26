import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { addressIn, pageFile, previewOf, startPreview, stopPreview, stopPreviews, ways } from '../src/preview.js'

let dir: string
const put = (f: string, s: string) => (fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), fs.writeFileSync(path.join(dir, f), s))
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50))
  expect(ok()).toBe(true)
}
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-preview-'))
})
afterEach(() => {
  stopPreviews()
  fs.rmSync(dir, { recursive: true, force: true })
})

it('finds the address a dev server prints', () => {
  expect(addressIn('  Local: http://localhost:5173/\n', 4518)).toBe('http://localhost:5173/')
  expect(addressIn('on http://0.0.0.0:8000/app (ctrl-c)', 4518)).toBe('http://localhost:8000/app')
  expect(addressIn('proxy http://127.0.0.1:4518, see https://vite.dev:443/', 4518)).toBeUndefined()
})

it('shows plain pages, and nothing private or outside', async () => {
  put('index.html', '<h1>hi</h1>')
  put('.env', 'KEY=1')
  put('.git/config', 'x')
  put('secrets.json', '{}')
  fs.symlinkSync('/etc/hosts', path.join(dir, 'link.txt'))
  expect(ways(dir)).toEqual([{ id: 'pages:', label: 'index.html', does: undefined, problem: undefined }])
  for (const u of ['/.env', '/.git/config', '/secrets.json', '/link.txt', '/../../etc/hosts', '/%2e%2e/%2e%2e/etc/hosts', '/%00', '/none']) expect(pageFile(dir, u), u).toBeUndefined()
  const p = await startPreview(dir, 'pages:', 1)
  expect(await (await fetch(p.url!)).text()).toBe('<h1>hi</h1>')
  stopPreview(dir)
  expect(previewOf(dir)).toBeNull()
  await expect(fetch(p.url!)).rejects.toThrow()
})

it('runs the script of a project and stops everything it started', async () => {
  put('package.json', JSON.stringify({ scripts: { dev: 'node s.mjs' } }))
  put('s.mjs', "import http from 'node:http'; const s = http.createServer((q, r) => r.end(String(process.env.ORCHESTRA_SECRET))).listen(0, '127.0.0.1', () => console.log(`\\x1b[32mhttp://127.0.0.1:${s.address().port}/\\x1b[0m`))")
  expect(ways(dir)[0].problem).toMatch(/not installed/)
  await expect(startPreview(dir, 'script:', 1)).rejects.toThrow(/not installed/)
  put('node_modules/x/y', '')
  process.env.ORCHESTRA_SECRET = 'no'
  await startPreview(dir, 'script:', 1)
  await until(() => previewOf(dir)?.state === 'ready')
  const url = previewOf(dir)!.url!
  expect(await (await fetch(url)).text()).toBe('undefined')
  stopPreview(dir)
  let up = true
  for (let i = 0; i < 60 && up; i++) {
    await new Promise((r) => setTimeout(r, 50))
    up = await fetch(url).then(() => true, () => false)
  }
  expect(up).toBe(false)
})

it('says why it stopped', async () => {
  put('web/package.json', JSON.stringify({ scripts: { start: 'node -e "console.error(\'boom\'); process.exit(3)"' } }))
  put('web/node_modules/x', '')
  await startPreview(dir, 'script:web', 1)
  await until(() => previewOf(dir)?.state === 'failed')
  expect(previewOf(dir)!.log).toMatch(/boom[\s\S]*code 3/)
})

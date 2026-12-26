// node-pty ships a small "spawn-helper" binary that some npm versions unpack without the
// execute bit, which makes every terminal fail with "posix_spawnp failed". Put it back.
import fs from 'node:fs'
import path from 'node:path'

const root = path.join(process.cwd(), 'node_modules', 'node-pty', 'prebuilds')
if (fs.existsSync(root)) {
  for (const dir of fs.readdirSync(root)) {
    const helper = path.join(root, dir, 'spawn-helper')
    if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755)
  }
}

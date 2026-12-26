import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'orch-proj-')))
process.env.ORCHESTRA_HOME = path.join(tmp, '.orchestra')

const P = await import('../src/projects.js')
const R = await import('../src/runs.js')

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' }).trim()
const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']

function repo(name: string) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(dir)
  git(dir, 'init', '-q')
  git(dir, 'config', 'user.name', 't')
  git(dir, 'config', 'user.email', 't@example.com')
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n')
  git(dir, 'add', '.')
  git(dir, ...id, 'commit', '-qm', 'init')
  return dir
}

describe('new project checks', () => {
  it('rejects bad names', () => {
    for (const n of ['../x', '.hidden', 'a b', '', 'x/y']) expect(P.checkNewProject(n, os.homedir())).toBeTruthy()
  })
  it('rejects folders outside home', () => {
    expect(P.checkNewProject('ok', '/etc')).toMatch(/home/)
  })
  it('rejects hidden folders', () => {
    expect(P.checkNewProject('ok', path.join(os.homedir(), '.ssh'))).toBeTruthy()
  })
})

describe('createProject', () => {
  it('makes a git repo with memory that git never sees', () => {
    const dir = P.createProject('demo', tmp, 'a small demo')
    expect(git(dir, 'log', '--format=%s')).toBe('first commit')
    expect(P.readMemory(dir)).toContain('a small demo')
    expect(git(dir, 'ls-files')).not.toContain('.orchestra')
    expect(git(dir, 'status', '--porcelain')).toBe('')
  })
})

describe('deleting a project', () => {
  const info = (dir: string, more = {}) => ({ path: dir, name: path.basename(dir), group: 'projects' as const, isGit: true, lastChange: 0, hasMemory: false, ...more })

  it('needs the name, and never takes other projects or Orchestra along', () => {
    const p = info('/x/shop')
    expect(P.checkDelete(p, 'shop', [p])).toBe(null)
    expect(P.checkDelete(p, undefined, [p])).toBeTruthy()
    expect(P.checkDelete(p, 'other', [p])).toBeTruthy()
    expect(P.checkDelete(info('/x/shop', { fixed: true }), 'shop', [p])).toBeTruthy()
    expect(P.checkDelete(p, 'shop', [p, info('/x/shop/inner')])).toBeTruthy()
    expect(P.checkDelete(p, 'shop', [p, info('/x/shop2')])).toBe(null)
  })

  it('moves the folder away, and says so when it could not', async () => {
    const dir = repo('trash-me')
    await expect(P.deleteProject(info(dir), async () => {})).rejects.toThrow(/still there/)
    await P.deleteProject(info(dir), async (d) => fs.renameSync(d, path.join(tmp, 'bin')))
    expect(fs.existsSync(dir)).toBe(false)
    expect(fs.existsSync(path.join(tmp, 'bin', 'a.txt'))).toBe(true)
  })
})

describe('the line under a project', () => {
  it('says where you stopped, else what it is, else nothing', () => {
    expect(P.memoryNote('## About\nA shop.\n\n## Where we are\n- `cart` **works**\n\n## History\n')).toBe('cart works')
    expect(P.memoryNote('## About\nA shop.\n\n## Where we are\n(what works, what is half done, what comes next)\n')).toBe('A shop.')
    expect(P.memoryNote('## About\nshop: sells things\n', 'shop')).toBe('sells things')
    expect(P.memoryNote('## About\nshop\n', 'shop')).toBeUndefined()
    expect(P.memoryNote(P.memoryTemplate('x'))).toBeUndefined()
  })
})

describe('scanForPublish', () => {
  let dir: string
  beforeAll(() => {
    dir = repo('scan')
    fs.writeFileSync(path.join(dir, '.env'), 'X=1\n')
    fs.writeFileSync(path.join(dir, '.env.example'), 'X=\n')
    fs.writeFileSync(path.join(dir, 'app.py'), 'API_KEY = "sk-abcdefghijklmnopqrstuvwxyz"\nok = 1\n')
    fs.writeFileSync(path.join(dir, 'conf.js'), `const p = "${os.homedir()}/secret"\n`)
    git(dir, 'add', '-f', '.')
    git(dir, ...id, 'commit', '-qm', 'stuff\n\nCo-Authored-By: Claude <noreply@anthropic.com>')
  })
  it('finds secret files, keys, personal paths and Claude credits', () => {
    const f = P.scanForPublish(dir)
    const hit = (file: string) => f.some((x) => x.file === file)
    expect(hit('.env')).toBe(true)
    expect(hit('.env.example')).toBe(false)
    expect(f.find((x) => x.file === 'app.py')?.line).toBe(1)
    expect(hit('conf.js')).toBe(true)
    expect(hit('(commit messages)')).toBe(true)
  })
  it('is quiet on a clean repo', () => {
    expect(P.scanForPublish(repo('clean'))).toEqual([])
  })
})

const run = (dir: string, more = {}) => ({
  id: Math.random().toString(16).slice(2, 10).padEnd(8, '0'), repo: dir, prompt: 'add b file', status: 'exited' as const, createdAt: 0, hookToken: '', events: [],
  sent: [], asks: new Map(), scrollback: '', permissionMode: 'default' as const, lastSign: 0, ...more,
})

describe('working in the project folder', () => {
  it('shows new and changed files, and leaves the index alone', () => {
    const dir = repo('changes')
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\ntwo\n')
    fs.writeFileSync(path.join(dir, 'b.txt'), 'new\n')
    const before = git(dir, 'status', '--porcelain')
    expect(R.changeStats(run(dir)).list.map((f) => f.file)).toEqual(['a.txt', 'b.txt'])
    expect(R.diff(run(dir))).toContain('+new')
    expect(git(dir, 'status', '--porcelain')).toBe(before)
  })

  it('works without git', () => {
    const dir = path.join(tmp, 'plain')
    fs.mkdirSync(dir)
    expect(R.changeStats(run(dir)).files).toBe(0)
    expect(R.diff(run(dir))).toBe('')
  })

  it('deleting a chat keeps the files', () => {
    const dir = repo('delete')
    const r = run(dir)
    fs.writeFileSync(path.join(dir, 'b.txt'), 'new\n')
    R.saveRun(r)
    R.deleteRun(r)
    expect(fs.existsSync(R.runDir(r.id))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'b.txt'))).toBe(true)
  })
})

describe('older chats that worked on a copy', () => {
  function old(dir: string) {
    const id = Math.random().toString(16).slice(2, 10)
    const worktree = path.join(tmp, `wt-${id}`)
    const base = git(dir, 'rev-parse', 'HEAD')
    git(dir, 'worktree', 'add', '-q', '-b', `orchestra/${id}`, worktree, 'HEAD')
    const logs = path.join(tmp, `claude-${id}`)
    fs.mkdirSync(path.join(logs, 'old'), { recursive: true })
    fs.writeFileSync(path.join(logs, 'old', 's1.jsonl'), '{}\n')
    return { worktree, r: run(dir, { id, worktree, base, branch: `orchestra/${id}`, sessionId: 's1', transcript: path.join(logs, 'old', 's1.jsonl') }) as any }
  }

  it('moves the work and the conversation into the project', () => {
    const dir = repo('move')
    const { worktree, r } = old(dir)
    fs.writeFileSync(path.join(worktree, 'b.txt'), 'two\n')
    R.moveIntoProject(r)
    expect(fs.readFileSync(path.join(dir, 'b.txt'), 'utf8')).toBe('two\n')
    expect(git(dir, 'log', '--format=%s')).toBe('init')
    expect(fs.existsSync(worktree)).toBe(false)
    expect(git(dir, 'branch', '--list', 'orchestra/*')).toBe('')
    expect(fs.existsSync(r.transcript)).toBe(true)
    expect(path.basename(path.dirname(r.transcript))).toBe(dir.replace(/[^a-zA-Z0-9]/g, '-'))
    expect(r.worktree).toBeUndefined()
  })

  it('keeps the copy when the work does not fit any more', () => {
    const dir = repo('clash')
    const { worktree, r } = old(dir)
    fs.writeFileSync(path.join(worktree, 'a.txt'), 'theirs\n')
    fs.writeFileSync(path.join(dir, 'a.txt'), 'mine\n')
    R.moveIntoProject(r)
    expect(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8')).toBe('mine\n')
    expect(fs.readFileSync(path.join(worktree, 'a.txt'), 'utf8')).toBe('theirs\n')
    expect(r.events.at(-1).body).toContain(worktree)
  })
})

describe('skills', async () => {
  const S = await import('../src/skills.js')
  const T = await import('../src/team.js')

  it('every skill a role uses has a pinned source', () => {
    for (const r of T.roles()) for (const n of [...r.skills, ...r.extra]) expect(S.SKILLS[n], n).toBeTruthy()
  })

  it('leaves out skills that are not installed', () => {
    const none = JSON.parse(T.agentsJson(() => false))
    expect(none.coder.skills).toEqual([])
    expect(none.coder.tools).not.toContain('Skill')
    expect(none.coder.extra).toBeUndefined()
    const all = JSON.parse(T.agentsJson(() => true))
    expect(all.coder.skills).toContain('test-driven-development')
    expect(all.coder.tools).toContain('Skill')
    expect(all.coder.prompt).toContain('ui-ux-pro-max')
  })

  it('copies installed skills into a folder of the run', () => {
    const src = S.SOURCES.find((s) => s.id === S.SKILLS['find-bugs'][0])!
    const store = path.join(S.SKILL_STORE, 'find-bugs')
    fs.mkdirSync(store, { recursive: true })
    fs.writeFileSync(path.join(store, 'SKILL.md'), '---\nname: find-bugs\n---\n')
    fs.writeFileSync(path.join(store, '.orchestra-pin'), src.sha + '\n')
    const dir = path.join(tmp, 'kit')
    const names = S.provideSkills(dir)
    expect(names).toEqual(['find-bugs'])
    expect(fs.existsSync(path.join(dir, '.claude/skills/find-bugs/SKILL.md'))).toBe(true)
  })
})

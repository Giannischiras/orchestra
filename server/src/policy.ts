/**
 * Security policy. Every tool call of every agent (the orchestrator and all sub-agents) goes
 * through check() in a PreToolUse hook before Claude Code runs it.
 *
 * It is a deny-list on top of Claude Code's own permission prompts, not a replacement for them:
 * anything we do not deny still goes through the normal permission flow in the terminal.
 */
import fs from 'node:fs'
import path from 'node:path'

export interface ToolCall {
  tool: string
  input: Record<string, unknown>
  /** undefined for the main session (the orchestrator) */
  agentType?: string
}

export interface Decision {
  allow: boolean
  reason?: string
}

const ok: Decision = { allow: true }
const deny = (reason: string): Decision => ({ allow: false, reason })

// ---- secrets ----------------------------------------------------------------

const SECRET_FILE = [
  /(^|\/)\.env(\..*)?$/i, // .env, .env.local ... (but .env.example is fine, see below)
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /(^|\/)\.(npmrc|pypirc|netrc|git-credentials)$/i,
  /(^|\/)\.aws\/credentials$/i,
  /(^|\/)\.ssh(\/|$)/i,
  /(^|\/)\.gnupg(\/|$)/i,
  /(^|\/)\.docker\/config\.json$/i,
  /(^|\/)\.kube\/config$/i,
  /(^|\/)\.claude(\/|$)/i, // claude code's own settings and credentials
  /(^|\/)secrets?\.(json|ya?ml|toml)$/i,
]
const SECRET_OK = [/\.env\.(example|sample|template)$/i]
/** the team may read skills, but nothing else in a .claude folder */
const SKILLS_DIR = /(^|\/)\.claude\/skills\/(.+)$/

export function isSecretPath(p: string): boolean {
  // normalise first, so `.claude/skills/../settings.json` cannot sneak past the allow-list
  const norm = path.posix.normalize(p.replace(/\\/g, '/'))
  const skill = norm.match(SKILLS_DIR)
  if (skill) return isSecretPath(skill[2])
  if (SECRET_OK.some((r) => r.test(norm))) return false
  return SECRET_FILE.some((r) => r.test(norm))
}

// ---- bash -------------------------------------------------------------------

const BASH_DENY: [RegExp, string][] = [
  [/\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive|-r)\b/i, 'recursive delete'],
  [/\bsudo\b|\bsu\s+-?\w*/, 'sudo / su'],
  [/\b(curl|wget|fetch)\b[^|;&]*\|\s*(ba|z|fi|da)?sh\b/i, 'piping a download into a shell'],
  [/\b(ba|z)?sh\s+-c\s+["']?\$\(\s*(curl|wget)/i, 'running a downloaded script'],
  [/\bgit\s+push\b/, 'git push (the user pushes)'],
  [/\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--\s+\.)/, 'destructive git command'],
  [/\bgit\s+(config\s+--global|remote\s+(add|set-url))/, 'changing git config or remotes'],
  [/\b(npm|pnpm|yarn)\s+publish\b|\btwine\s+upload\b|\bcargo\s+publish\b/, 'publishing a package'],
  [/\b(ssh|scp|sftp|rsync|nc|ncat|netcat|telnet)\b/, 'remote connection tool'],
  [/\bchmod\s+(-R\s+)?([0-7]?777|a\+rwx|o\+w)\b|\bchown\b/, 'unsafe permission change'],
  [/\bmkfs|\bdd\s+if=|>\s*\/dev\/(sd|disk)/, 'disk-level command'],
  [/(^|[\n;&|`{]|(?<!\w)\(|\b(?:do|then|else|sudo|command|exec|time)\s)\s*((\/usr\/bin\/)?(printenv\b|env\s*($|[\n|;&>)`]))|set\s*($|[\n|;&>)`])|export\s+-p\b)/, 'dumping environment variables'],
  [/\bsecurity\s+(find|dump)-|\bkeychain\b/i, 'reading the keychain'],
  [/\bbase64\s+(-d|--decode)\b[^|]*\|\s*(ba|z)?sh\b/, 'decoding and running hidden code'],
  [/\beval\s+["'$`(]/, 'eval of dynamic code'],
  [/:\(\)\s*\{\s*:\|:&\s*\};:/, 'fork bomb'],
  [/\b(crontab|launchctl|systemctl)\b/, 'installing background services'],
  [/(^|[\s;&|])(\/|~)(\s|$)/, 'command on the filesystem root or home'],
]

/**
 * Leaving the .claude folder OUT of a search is fine, and agents are told to do it. Only two exact
 * forms count: grep's --exclude-dir=.claude, and a quoted -not -path "*\/.claude/*" in a plain find
 * (no groups or double negation, which could turn the exclusion around).
 */
function withoutExclusions(cmd: string): string {
  return cmd
    .replace(/(?<=\s)--exclude-dir=(["']?)\.claude\1(?=\s|$)/g, '')
    .replace(/(^|&&|[;|])(\s*find\s[^;|&()]*)(?=$|[;|&])/g, (_all, sep: string, find: string) =>
      sep + find.replace(/(?<!(?:-not|!)\s+)(?<=\s)(?:-not|!)\s+-path\s+(["'])(?:\*\/|\.\/)\.claude\/\*\1(?=\s|$)/g, ''),
    )
}

function bashSecrets(cmd: string): boolean {
  // any word in the command that looks like a secret file path
  return withoutExclusions(cmd).split(/[\s'"`=<>|;&()]+/).some((w) => w && isSecretPath(w))
}

export function checkBash(cmd: string): Decision {
  for (const [re, why] of BASH_DENY) if (re.test(cmd)) return deny(`blocked: ${why}`)
  if (bashSecrets(cmd)) return deny('blocked: touches a secrets file (.env, keys, credentials)')
  return ok
}

// ---- commands without asking --------------------------------------------------

const DELETES = /\b(rm|rmdir|unlink|shred|truncate|mv)\b|\s-delete\b|\s-exec/
/** system folders that programs are run from, and places for throwaway files */
const HARMLESS = /^\/(usr|bin|sbin|opt|dev\/(null|stdout|stderr)|tmp|private\/tmp|var\/folders|private\/var\/folders)(\/|$)/

/**
 * You let commands that stay in the sandbox run without asking. These still ask: what can lose your
 * work, what changes git, and what looks outside the project. A script can do more than its command
 * shows, so this is for clear cases; the sandbox is what holds.
 */
export function asksAnyway(cmd: string, root: string, ...ours: string[]): string | undefined {
  if (DELETES.test(cmd)) return 'it can delete or move files'
  if (/\bgit\b/.test(cmd) && !cmd.split(/&&|\|\||[;|&\n]/).filter((s) => /\bgit\b/.test(s)).every((s) => GIT_LOOKING.test(s.trim()))) return 'it can change git'
  if (/~|\$\{?HOME\b|(^|[\s'"=/])\.\.(\/|[\s'"]|$)/.test(cmd)) return 'it looks outside the project'
  const paths = cmd.split(/[\s'"`=<>|;&(){},]+/).flatMap((w) => w.match(/^(?:file:\/\/)?(\/[^:]*)/)?.[1] ?? [])
  if (paths.some((p) => /^\/[\w.]/.test(p) && !HARMLESS.test(path.posix.normalize(p)) && ![root, ...ours].some((r) => insideRoot(r, p)))) return 'it looks outside the project'
  return undefined
}

// ---- research only ------------------------------------------------------------

const LOOKING = new Set(['ls', 'cat', 'head', 'tail', 'grep', 'rg', 'find', 'wc', 'sort', 'cut', 'tr', 'echo', 'cd', 'pwd', 'stat', 'du', 'jq', 'diff', 'basename', 'dirname', 'true', 'git'])
const GIT_LOOKING = /^git\s+(?:--no-pager\s+)?(log|diff|show|status|blame|ls-files|grep|shortlog|rev-parse)\b/
/** options that make a reading command write or start something */
const NOT_LOOKING = /\s(-exec\w*|-ok\w*|-delete|-fprint\w*|-fls|--output\S*|--pre\S*|--hostname-bin\S*|--ext-diff|--textconv|-O\S*|--open-files\S*|--compress-program\S*)(?=[\s=]|$)/

/** only commands that look at things. Anything unclear is refused */
export function onlyLooks(cmd: string): boolean {
  const plain = cmd.replace(/\d?>\s*\/dev\/null|2>&1/g, ' ')
  // quoted text may hold ; or | (a search pattern), but never a command that runs
  if (/`|\$\(|<\(/.test(plain)) return false
  const bare = plain.replace(/'[^']*'|"[^"\\]*"/g, 'Q')
  if (/[><\\'"]/.test(bare) || [' ', ''].some((q) => NOT_LOOKING.test(plain.replace(/['"]/g, q)))) return false
  if (/\bsort\b/.test(bare) && /\s-\w*o/.test(plain.replace(/['"]/g, ''))) return false
  return bare.split(/&&|\|\||[;|&\n]/).map((s) => s.trim()).filter(Boolean).every((s) => {
    const name = s.split(/\s+/)[0]
    return LOOKING.has(name) && (name !== 'git' || GIT_LOOKING.test(s))
  })
}

const RESEARCHERS = new Set(['researcher', 'checker', 'explorer', 'architect', 'reviewer', 'security'])

/** the team was asked only to find things out. Returns why not, or nothing when it is fine */
export function researchRule(call: ToolCall, root: string): string | undefined {
  const { tool, input, agentType } = call
  if (tool === 'Bash' && !onlyLooks(String(input.command ?? ''))) return 'this is research only: commands may look at files, not run or change anything.'
  if ((tool === 'Agent' || tool === 'Task') && !RESEARCHERS.has(String(input.subagent_type ?? ''))) return 'this is research only: use researcher, checker, explorer, architect, reviewer or security.'
  if (WRITE_TOOLS.has(tool)) {
    const file = path.relative(realish(root), realish(path.resolve(root, String(input.file_path ?? input.notebook_path ?? ''))))
    if (agentType || !ORCHESTRATOR_FILES.has(file)) return 'this is research only: nothing in the project may change. Put it in your report.'
  }
  return undefined
}

// ---- paths ------------------------------------------------------------------

/** realpath that also works for files that do not exist yet (checks the nearest existing parent) */
export function realish(p: string): string {
  let cur = p
  const rest: string[] = []
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur)
    if (parent === cur) break
    rest.unshift(path.basename(cur))
    cur = parent
  }
  try {
    return path.join(fs.realpathSync(cur), ...rest)
  } catch {
    return p
  }
}

export function insideRoot(root: string, p: string): boolean {
  const abs = path.isAbsolute(p) ? p : path.join(root, p)
  const real = realish(path.normalize(abs))
  const realRoot = realish(root)
  return real === realRoot || real.startsWith(realRoot + path.sep)
}

export const MEMORY = '.orchestra/memory.md'
const PATH_KEYS = ['file_path', 'path', 'notebook_path']
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const ORCHESTRATOR_FILES = new Set([MEMORY, '.orchestra/todo.md', '.orchestra/journal.md', '.orchestra/presentation.json'])
const READ_ONLY_ROLES = new Set(['researcher', 'checker', 'explorer', 'architect', 'reviewer', 'security'])

/**
 * `skills` is a folder outside the project that may be read, never written. `downloads` is where
 * Claude Code keeps what this conversation itself fetched (PDFs, long pages): Read may open that.
 */
export function checkTool(call: ToolCall, root: string, skills?: string, downloads?: string): Decision {
  const { tool, input, agentType } = call

  if (tool === 'Bash') {
    const cmd = String(input.command ?? '')
    if (READ_ONLY_ROLES.has(agentType ?? '') && /((^|[^0-9&>])>(?!&)|\btee\b|\bsed\s+-i|\bmv\b|\bcp\b|\brm\b|\btouch\b|\bmkdir\b)/.test(cmd))
      return deny(`blocked: the ${agentType} agent is read-only`)
    return checkBash(cmd)
  }

  for (const k of PATH_KEYS) {
    const v = input[k]
    if (typeof v !== 'string' || !v) continue
    if (tool === 'Read' && downloads && path.isAbsolute(v) && insideRoot(downloads, v) && !isSecretPath(path.basename(v))) continue
    if (isSecretPath(v)) return deny(`blocked: ${v} looks like a secrets file`)
    if (!insideRoot(root, v) && !(skills && !WRITE_TOOLS.has(tool) && path.isAbsolute(v) && insideRoot(skills, v))) return deny(`blocked: ${v} is outside the project`)
  }

  if (WRITE_TOOLS.has(tool)) {
    const file = String(input.file_path ?? input.notebook_path ?? '')
    // the notes and the presentation of a session alone are the orchestrator's own
    if (!agentType && ORCHESTRATOR_FILES.has(path.relative(realish(root), realish(path.resolve(root, file))))) return ok
    if (!agentType) return deny('blocked: the orchestrator delegates code changes to the coder agents')
    if (READ_ONLY_ROLES.has(agentType)) return deny(`blocked: the ${agentType} agent is read-only`)
    if (agentType === 'docs' && !/\.(md|mdx|rst|txt)$/i.test(file))
      return deny('blocked: the docs agent may only edit documentation files')
    if (agentType === 'tester' && !/(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[a-z]+$|^test_|\/test_/i.test(file))
      return deny('blocked: the tester agent may only write test files')
  }
  return ok
}

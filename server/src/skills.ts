/**
 * Skills for the team, from popular open-source skill collections.
 *
 * Nothing here is bundled with Orchestra. "Install skills" downloads each skill from its own
 * GitHub repo, pinned to the exact commit that was reviewed, into ~/.orchestra/skills. A newer
 * upstream version is never pulled in without a new review and a new pin here.
 *
 * At the start of a run the installed skills are copied into the run's own folder (--add-dir) under
 * .claude/skills/ (git-ignored), so they are project skills of that run only: your own
 * ~/.claude setup is never touched.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HOME } from './paths.js'

export interface SkillSource {
  id: string
  name: string
  repo: string
  /** the reviewed commit */
  sha: string
  license: string
  url: string
}

export const SOURCES: SkillSource[] = [
  { id: 'superpowers', name: 'Superpowers (Jesse Vincent)', repo: 'obra/superpowers', sha: '22f0b463e7a5e579904dd6211a520321035526f7', license: 'MIT' },
  { id: 'addy', name: 'Agent Skills (Addy Osmani)', repo: 'addyosmani/agent-skills', sha: '57d90c8b288b6d87787e6451f24af6e095ef4488', license: 'MIT' },
  { id: 'webq', name: 'Web Quality Skills (Addy Osmani)', repo: 'addyosmani/web-quality-skills', sha: 'afa8da942115f2961fdbfa80807ea0b232ff6c00', license: 'MIT' },
  { id: 'mattpocock', name: 'Skills for Real Engineers (Matt Pocock)', repo: 'mattpocock/skills', sha: '26fa27ad68141638ee4bc87a99b37dbca79a13da', license: 'MIT' },
  { id: 'tob', name: 'Trail of Bits skills', repo: 'trailofbits/skills', sha: 'c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5', license: 'CC BY-SA 4.0' },
  { id: 'anthropic', name: 'Anthropic skills', repo: 'anthropics/skills', sha: 'c82f95bc9d46711013adb11f692bcd915f559ce0', license: 'Apache 2.0 (per skill)' },
  { id: 'vercel', name: 'Vercel agent skills', repo: 'vercel-labs/agent-skills', sha: '18e8440f8e9eebe072fe1617bf19af957e942a97', license: 'no license file' },
  { id: 'sentry', name: 'Sentry skills', repo: 'getsentry/skills', sha: 'a582c51ee29d0f35e6ac321340796f77d43da733', license: 'Apache 2.0' },
  { id: 'uiux', name: 'UI UX Pro Max', repo: 'nextlevelbuilder/ui-ux-pro-max-skill', sha: '95b29e8302d486bb41278b3e0d3602637d7e059a', license: 'MIT' },
  { id: 'unslop', name: 'unslop', repo: 'heydamir/unslop', sha: '896748a3220f50b16070b065941d9abba9e9b4f3', license: 'CC BY 4.0' },
].map((s) => ({ ...s, url: `https://github.com/${s.repo}` }))

/** skill name -> [source id, folder inside the repo, what it is good for] */
export const SKILLS: Record<string, [string, string, string]> = {
  // orchestrator
  'dispatching-parallel-agents': ['superpowers', 'skills/dispatching-parallel-agents', "Splitting work so that agents do not get in each other's way"],
  'verification-before-completion': ['superpowers', 'skills/verification-before-completion', 'Checking that something works before saying so'],
  'planning-and-task-breakdown': ['addy', 'skills/planning-and-task-breakdown', 'Cutting big work into small steps that can be checked'],
  // architect
  'sharp-edges': ['tob', 'plugins/sharp-edges/skills/sharp-edges', 'Spotting designs that are easy to misuse'],
  'codebase-design': ['mattpocock', 'skills/engineering/codebase-design', 'Clean borders between the parts of a program'],
  'api-and-interface-design': ['addy', 'skills/api-and-interface-design', 'APIs that are hard to use wrongly'],
  'spec-driven-development': ['addy', 'skills/spec-driven-development', 'Writing down what to build before building it'],
  // coder (and whoever needs facts about a library)
  'source-driven-development': ['addy', 'skills/source-driven-development', 'Following the official docs of the version you use'],
  'test-driven-development': ['superpowers', 'skills/test-driven-development', 'Writing the test first'],
  'systematic-debugging': ['superpowers', 'skills/systematic-debugging', 'Finding the cause of a bug before fixing it'],
  'incremental-implementation': ['addy', 'skills/incremental-implementation', 'Building in small steps that each work'],
  'frontend-design': ['anthropic', 'skills/frontend-design', 'Interfaces with a look of their own'],
  'frontend-ui-engineering': ['addy', 'skills/frontend-ui-engineering', 'Solid components, states and layouts'],
  'ui-ux-pro-max': ['uiux', '.claude/skills/ui-ux-pro-max', 'A library of styles, colours, fonts and UX rules'],
  unslop: ['unslop', 'skills/unslop', 'Removing the generic, machine-made look'],
  'react-best-practices': ['vercel', 'skills/react-best-practices', 'Fast and tidy React and Next.js'],
  'modern-python': ['tob', 'plugins/modern-python/skills/modern-python', 'Current Python tools and habits'],
  // tester
  'property-based-testing': ['tob', 'plugins/property-based-testing/skills/property-based-testing', 'Tests that try many inputs by themselves'],
  'mutation-testing': ['tob', 'plugins/mutation-testing/skills/mutation-testing', 'Finding out if the tests would catch a bug'],
  accessibility: ['webq', 'skills/accessibility', 'Usable with keyboard and screen reader'],
  // reviewer
  'find-bugs': ['sentry', 'skills/find-bugs', 'A checklist for bugs in a change'],
  'code-review-and-quality': ['addy', 'skills/code-review-and-quality', 'Reviewing correctness, design, security and speed'],
  'code-simplifier': ['sentry', 'skills/code-simplifier', 'Making code simpler without changing what it does'],
  'web-design-guidelines': ['vercel', 'skills/web-design-guidelines', 'Rules for good web interfaces'],
  'web-quality-audit': ['webq', 'skills/web-quality-audit', 'An overall check of a website'],
  performance: ['webq', 'skills/performance', 'Pages that load and react fast'],
  // security
  'differential-review': ['tob', 'plugins/differential-review/skills/differential-review', 'What a change makes less secure'],
  'fp-check': ['tob', 'plugins/fp-check/skills/fp-check', 'Telling real security problems from false alarms'],
  'security-review': ['sentry', 'skills/security-review', 'Injection, logins, access and other common holes'],
  'variant-analysis': ['tob', 'plugins/variant-analysis/skills/variant-analysis', 'Finding the same mistake elsewhere'],
  semgrep: ['tob', 'plugins/static-analysis/skills/semgrep', 'Scanning the code with Semgrep'],
  'supply-chain-risk-auditor': ['tob', 'plugins/supply-chain-risk-auditor/skills/supply-chain-risk-auditor', 'Risks in the packages you depend on'],
  'gha-security-review': ['sentry', 'skills/gha-security-review', 'Holes in GitHub Actions'],
  'security-and-hardening': ['addy', 'skills/security-and-hardening', 'Safe defaults when handling users and data'],
  // docs
  'documentation-and-adrs': ['addy', 'skills/documentation-and-adrs', 'Docs that stay true, and why things were decided'],
}

export const SKILL_STORE = path.join(HOME, 'skills')
const PIN_FILE = '.orchestra-pin'

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 })
}

/** installed means: present AND from the pinned commit */
export function isInstalled(name: string): boolean {
  const spec = SKILLS[name]
  if (!spec) return false
  const src = SOURCES.find((s) => s.id === spec[0])!
  try {
    return fs.readFileSync(path.join(SKILL_STORE, name, PIN_FILE), 'utf8').trim() === src.sha
  } catch {
    return false
  }
}

export function skillStatus() {
  return {
    sources: SOURCES.map((s) => ({
      ...s,
      skills: Object.entries(SKILLS).filter(([, v]) => v[0] === s.id).map(([n, v]) => ({ name: n, about: v[2], installed: isInstalled(n) })),
    })),
    installed: Object.keys(SKILLS).filter(isInstalled).length,
    total: Object.keys(SKILLS).length,
  }
}

let installing: Promise<void> | null = null

/** download every source at its pinned commit and copy the listed skill folders */
export function installSkills(): Promise<void> {
  if (installing) return installing
  installing = (async () => {
    fs.mkdirSync(SKILL_STORE, { recursive: true, mode: 0o700 })
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orchestra-skills-'))
    try {
      for (const src of SOURCES) {
        const names = Object.entries(SKILLS).filter(([n, v]) => v[0] === src.id && !isInstalled(n))
        if (!names.length) continue
        const dir = path.join(tmp, src.id)
        fs.mkdirSync(dir)
        git(dir, 'init', '-q')
        git(dir, 'fetch', '-q', '--depth', '1', `https://github.com/${src.repo}.git`, src.sha)
        git(dir, 'checkout', '-q', 'FETCH_HEAD')
        if (git(dir, 'rev-parse', 'HEAD').trim() !== src.sha) throw new Error(`${src.repo}: unexpected commit`)
        for (const [name, [, sub]] of names) {
          const from = path.join(dir, sub)
          if (!fs.existsSync(path.join(from, 'SKILL.md'))) throw new Error(`${src.repo}: ${sub} has no SKILL.md`)
          const to = path.join(SKILL_STORE, name)
          fs.rmSync(to, { recursive: true, force: true })
          fs.cpSync(from, to, { recursive: true, dereference: false, filter: (p) => !fs.lstatSync(p).isSymbolicLink() })
          fs.writeFileSync(path.join(to, PIN_FILE), src.sha + '\n')
        }
        await new Promise((r) => setImmediate(r))
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })().finally(() => {
    installing = null
  })
  return installing
}

/** give a run a fresh copy of the installed skills, in a folder of its own */
export function provideSkills(kit: string): string[] {
  const names = Object.keys(SKILLS).filter(isInstalled)
  const dir = path.join(kit, '.claude', 'skills')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  for (const name of names) fs.cpSync(path.join(SKILL_STORE, name), path.join(dir, name), { recursive: true })
  return names
}

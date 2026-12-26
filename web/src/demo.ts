/**
 * Demo mode (open the page with ?demo): plays a made-up run in the office so you can see how it
 * looks without starting Claude Code. Nothing is sent anywhere.
 */
import type { Office } from './office/engine'
import type { RunEvent } from './types'

type Step = [number, Partial<RunEvent> & { kind: string; agentId: string; agentType: string }]

const S: Step[] = [
  [0, { kind: 'run_start', agentId: 'main', agentType: 'orchestrator', text: 'add rate limiting to login', body: 'Add rate limiting to login' }],
  [1500, { kind: 'tool', agentId: 'main', agentType: 'orchestrator', tool: 'Agent', text: 'briefing the explorer: map the auth code', to: 'explorer', body: 'map the auth code' }],
  [1800, { kind: 'agent_start', agentId: 'e1', agentType: 'explorer' }],
  [5200, { kind: 'tool', agentId: 'e1', agentType: 'explorer', tool: 'Grep', text: 'searching for "login"' }],
  [7000, { kind: 'tool', agentId: 'e1', agentType: 'explorer', tool: 'Read', text: 'reading auth/routes.py' }],
  [9000, { kind: 'agent_stop', agentId: 'e1', agentType: 'explorer', text: 'login lives in auth/routes.py', body: 'login lives in auth/routes.py' }],
  [9300, { kind: 'tool', agentId: 'main', agentType: 'orchestrator', tool: 'Agent', text: 'briefing the architect', to: 'architect', body: 'plan the rate limiter' }],
  [9500, { kind: 'agent_start', agentId: 'a1', agentType: 'architect' }],
  [12500, { kind: 'tool', agentId: 'a1', agentType: 'architect', tool: 'Read', text: 'reading auth/routes.py' }],
  [15000, { kind: 'agent_stop', agentId: 'a1', agentType: 'architect', text: '2 parallel tasks: limiter + tests', body: '2 parallel tasks: limiter + tests' }],
  [15100, { kind: 'tool', agentId: 'main', agentType: 'orchestrator', tool: 'Agent', text: 'briefing the coder', to: 'coder', body: 'write the limiter' }],
  [15150, { kind: 'tool', agentId: 'main', agentType: 'orchestrator', tool: 'Agent', text: 'briefing the coder', to: 'coder', body: 'add the settings' }],
  [15200, { kind: 'agent_start', agentId: 'c1', agentType: 'coder' }],
  [15600, { kind: 'agent_start', agentId: 'c2', agentType: 'coder' }],
  [21000, { kind: 'tool', agentId: 'c1', agentType: 'coder', tool: 'Edit', text: 'editing auth/limiter.py' }],
  [21500, { kind: 'tool', agentId: 'c2', agentType: 'coder', tool: 'Write', text: 'writing auth/config.py' }],
  [24000, { kind: 'tool', agentId: 'c2', agentType: 'coder', tool: 'Bash', text: '$ rm -rf build/', blocked: true }],
  [26000, { kind: 'tool', agentId: 'c1', agentType: 'coder', tool: 'Bash', text: '$ pytest -q' }],
  [28000, { kind: 'agent_stop', agentId: 'c1', agentType: 'coder', text: 'limiter added', body: 'limiter added' }],
  [28500, { kind: 'agent_stop', agentId: 'c2', agentType: 'coder', text: 'config done', body: 'config done' }],
  [29000, { kind: 'agent_start', agentId: 't1', agentType: 'tester' }],
  [29200, { kind: 'agent_start', agentId: 'r1', agentType: 'reviewer' }],
  [29400, { kind: 'agent_start', agentId: 's1', agentType: 'security' }],
  [33500, { kind: 'tool', agentId: 't1', agentType: 'tester', tool: 'Write', text: 'writing tests/test_limiter.py' }],
  [34000, { kind: 'tool', agentId: 'r1', agentType: 'reviewer', tool: 'Read', text: 'reading the diff' }],
  [34500, { kind: 'tool', agentId: 's1', agentType: 'security', tool: 'Read', text: 'checking auth/limiter.py' }],
  [36000, { kind: 'tool', agentId: 's1', agentType: 'security', tool: 'Read', text: 'reading .env', blocked: true }],
  [38000, { kind: 'tool', agentId: 't1', agentType: 'tester', tool: 'Bash', text: '$ pytest tests/ -q' }],
  [41000, { kind: 'agent_stop', agentId: 'r1', agentType: 'reviewer', text: 'looks good, 1 nit', body: 'looks good, 1 nit' }],
  [42000, { kind: 'agent_stop', agentId: 's1', agentType: 'security', text: 'no issues found', body: 'no issues found' }],
  [43000, { kind: 'agent_stop', agentId: 't1', agentType: 'tester', text: '8 tests pass', body: '8 tests pass' }],
  [43500, { kind: 'agent_start', agentId: 'd1', agentType: 'docs' }],
  [47000, { kind: 'tool', agentId: 'd1', agentType: 'docs', tool: 'Edit', text: 'editing README.md' }],
  [50000, { kind: 'agent_stop', agentId: 'd1', agentType: 'docs', text: 'README updated', body: 'README updated' }],
  [51000, { kind: 'turn_end', agentId: 'main', agentType: 'orchestrator', body: 'Login now allows **5 attempts per minute** for each address.\n\n| File | Change |\n|---|---|\n| `auth/limiter.py` | new, counts the attempts |\n| `auth/config.py` | the limit is a setting |\n| `tests/test_limiter.py` | 8 tests, all pass |' }],
]

export function playDemo(office: Office, onEvent: (e: RunEvent) => void) {
  const runId = 'demo'
  const timers = S.map(([at, e], seq) =>
    setTimeout(() => {
      const ev = { seq, ts: Date.now(), runId, ...e } as RunEvent
      office.apply(ev)
      onEvent(ev)
    }, at),
  )
  return () => timers.forEach(clearTimeout)
}

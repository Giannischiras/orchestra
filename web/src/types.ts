export interface RunEvent {
  seq: number
  ts: number
  runId: string
  kind: string
  agentId: string
  agentType: string
  tool?: string
  text?: string
  blocked?: boolean
  body?: string
  more?: string
  /** an agent stopped without being sure, missing something, or without a way on */
  ended?: 'doubts' | 'needs' | 'stuck'
  to?: string
  url?: string
  /** there is a way back to before this */
  tree?: string
}

export interface UndoPlan {
  now: string
  files: { file: string; what: 'restore' | 'bring back' | 'remove' }[]
}

/** one entry in a sub-agent's terminal view */
export interface AgentLine {
  kind: 'brief' | 'text' | 'call' | 'out' | 'error' | 'add' | 'del'
  text: string
}

export interface Question {
  question: string
  header?: string
  options?: { label: string; description?: string }[]
  multiSelect?: boolean
}

export interface Ask {
  id: string
  runId: string
  agentId: string
  agentType: string
  tool: string
  text: string
  input: Record<string, unknown> & { questions?: Question[] }
  rules: { toolName: string; ruleContent?: string }[]
}

/** what the team does while you are away */
export type Mode = 'build' | 'research'

export interface RunInfo {
  id: string
  repo: string
  repoName: string
  prompt: string
  status: 'running' | 'exited'
  createdAt: number
  exitCode?: number
  /** a presentation waits for you */
  presents?: boolean
  auto?: { mode: Mode; hours: number; startedAt: number; until: number; round: number; state: 'working' | 'wrapping' | 'done' | 'stopped'; paused: boolean; usedUp?: number }
  /** of the 5-hour Claude limit, when known */
  usage?: { percent: number; resetsAt: number; week?: number }
}

export interface RoleInfo {
  role: string
  title: string
  model: string
  /** the model it has when you change nothing */
  usual: string
  /** what you told it to keep in mind */
  note?: string
  skills: string[]
  extra: string[]
  readOnly: boolean
}

export interface SkillSource {
  id: string
  name: string
  repo: string
  sha: string
  license: string
  url: string
  skills: { name: string; about: string; installed: boolean }[]
}

export interface SkillStatus {
  sources: SkillSource[]
  installed: number
  total: number
}

export interface Design {
  id: string
  title: string
  about: string
  file: string
  url: string
}
export interface DesignSet {
  topic: string
  ts: number
  designs: Design[]
}

export interface Todo {
  text: string
  done: boolean
}
export type TodoOp = 'add' | 'remove' | 'tick' | 'untick' | 'first'

export interface Project {
  path: string
  name: string
  group: 'projects' | 'other'
  isGit: boolean
  lastChange: number
  github?: string
  hasMemory: boolean
  note?: string
  fixed?: boolean
}

export interface GithubStatus {
  published: boolean
  url?: string
  visibility?: 'public' | 'private'
  ahead?: number
  user?: string
  uncommitted?: number
}

export interface Finding {
  file: string
  line?: number
  why: string
}

export interface Changes {
  files: number
  added: number
  removed: number
  list: { file: string; added: number; removed: number }[]
}

/** a page the team really opened */
export interface Page {
  url: string
  by: string[]
  ts: number
}

/** what a researcher or checker found, kept in the project */
export interface Report {
  id: string
  role: string
  ts: number
  text: string
}

export interface FlowNode {
  title: string
  text?: string
  color?: string
}
export type Block =
  | { type: 'text'; text: string }
  | { type: 'list'; items: string[]; numbered?: boolean }
  | { type: 'stats'; items: { value: string; label: string }[] }
  | { type: 'table'; columns: string[]; rows: string[][] }
  | { type: 'bars'; title?: string; unit?: string; items: { label: string; value: number }[] }
  | { type: 'flow'; caption?: string; columns: FlowNode[][] }
  | { type: 'note'; tone: 'info' | 'good' | 'warn' | 'bad'; title?: string; text: string }
  | { type: 'image'; file: string; caption?: string }

/** what the team shows you after working alone */
export interface Presentation {
  id: string
  mode?: Mode
  title: string
  summary: string
  tags: string[]
  sections: { title: string; blocks: Block[] }[]
  notes?: string
  startedAt: number
  endedAt: number
  hours: number
}

/** how often the team stops to ask, and what it may read */
export interface Options {
  likeClaude: boolean
  freeCommands: boolean
  freeReading: boolean
  folders: string[]
}

/** something in the project that can be run or opened */
export interface PreviewWay {
  id: string
  label: string
  does?: string
  problem?: string
}

export interface Preview {
  way: string
  label: string
  pages: boolean
  state: 'starting' | 'ready' | 'failed'
  url?: string
  log: string
}

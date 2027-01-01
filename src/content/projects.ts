import { z } from 'zod'
import { modules, weeks } from './index'
const text = z.string().trim().min(1)
const list = z.array(text)
export const tiers = ['Review', 'HOST', 'GUEST', 'HW'] as const
const milestone = z.object({
  id: z.string().regex(/^p[1-5]-[a-z0-9-]+$/),
  title: text,
  tier: z.enum(tiers),
  hours: z.number().positive(),
  lessons: list.min(1),
  objective: text,
  actions: list.min(3),
  commands: text,
  expected: list.min(2),
  hints: list.min(2),
  evidence: list.min(2),
  challenge: text,
})
const project = z.object({
  id: z.enum(['p1', 'p2', 'p3', 'p4', 'p5']),
  title: text,
  summary: text,
  prerequisite: text,
  outcome: text,
  milestones: z.array(milestone).min(5),
  resources: z.array(z.tuple([text, z.url({ protocol: /^https$/ })])).min(3),
  guide: text,
})
const guides = import.meta.glob<string>('./projects/*/guide.md', { query: '?raw', import: 'default', eager: true })
const metadata = import.meta.glob<Record<string, unknown>>('./projects/*/project.json', { import: 'default', eager: true })
export type Project = z.infer<typeof project>
export type Milestone = z.infer<typeof milestone>
export type EvidenceTier = (typeof tiers)[number]
export const projects = Object.entries(metadata).map(([path, raw]) => {
  const p = project.parse({ ...raw, guide: guides[path.replace('project.json', 'guide.md')] })
  if (!path.includes('/' + p.id + '/')) throw Error('Wrong project path: ' + path)
  for (const m of p.milestones) {
    if (!m.id.startsWith(p.id + '-')) throw Error('Wrong milestone ID: ' + m.id)
    for (const id of m.lessons) if (!modules[id] || !weeks.some(w => w.id === id)) throw Error('Unknown lesson ' + id)
  }
  return p
}).sort((a, b) => a.id.localeCompare(b.id))
if (new Set(projects.flatMap(p => p.milestones.map(m => m.id))).size !== projects.reduce((n,p)=>n+p.milestones.length,0)) throw Error('Duplicate project milestone')
export const projectById = (id: string) => projects.find(p => p.id === id)

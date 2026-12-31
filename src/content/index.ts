import { z } from 'zod'
import weeks from './curriculum/weeks.json'
import videos from './curriculum/videos.json'
import phases from './curriculum/phases.json'
import commands from './commands/list.json'
import glossary from './glossary/list.json'
export { weeks, videos, phases, commands, glossary }
export const playlist = 'https://www.youtube.com/playlist?list=PLj8OZpgBcVFubDGtEh46kL4BiGh6kXcN8'
export type Week = (typeof weeks)[number]
const s = z.string().trim().min(1)
const items = z.array(s)
const key = s.regex(/^[a-z][a-z0-9-]+$/)
const exercise = z.object({
  id: key,
  title: s,
  goal: s,
  minutes: z.number().int().positive(),
  env: s,
  tools: s,
  steps: items.min(2),
  commands: s,
  expected: s,
  why: s,
  pitfall: s,
  debug: s,
  criteria: items.min(2),
  extra: s,
  hints: items.min(2),
  solution: s,
})
const q = z
  .object({
    id: key,
    type: z.enum([
      'Chọn một',
      'Chọn nhiều',
      'Đúng / Sai',
      'Đọc code',
      'Dự đoán',
      'Debug',
      'Tự luận',
      'Tình huống',
    ]),
    topic: s,
    prompt: s,
    options: items,
    correct: z.array(z.number().int().nonnegative()),
    explanation: s,
  })
  .refine(
    (v) =>
      v.type === 'Tự luận'
        ? v.options.length === 0 && v.correct.length === 0
        : v.options.length >= 2 &&
          v.correct.length > 0 &&
          v.correct.every((i) => i < v.options.length) &&
          new Set(v.correct).size === v.correct.length &&
          (v.type === 'Chọn nhiều' ? v.correct.length >= 2 : v.correct.length === 1),
    'Sai đáp án',
  )
const schema = z.object({
  id: key,
  sample: z.boolean().optional(),
  summary: s,
  objectives: items.min(3),
  diagram: z.array(z.tuple([s, s])).min(3),
  interviews: items.min(5),
  check: items.min(3),
  ai: s,
  challenge: exercise,
  labs: z.array(exercise).min(2),
  quiz: z.array(q).min(10),
  cards: z.array(z.object({ id: key, front: s, back: s, topic: s })).min(10),
  resources: z.array(z.tuple([s, z.url({ protocol: /^https$/ })])).min(2),
  markdown: s,
})
export type Module = z.infer<typeof schema>
export type Lab = z.infer<typeof exercise>
export type Question = z.infer<typeof q>
export type Card = z.infer<typeof schema>['cards'][number] & { lesson: string }
const bodies = import.meta.glob<string>('./lessons/*/lesson.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const data = import.meta.glob<Record<string, unknown>>('./lessons/*/module.json', {
  import: 'default',
  eager: true,
})
export const modules = Object.fromEntries(
  Object.entries(data).map(([path, raw]) => {
    const lesson = schema.parse({ ...raw, markdown: bodies[path.replace('module.json', 'lesson.md')] })
    if (!path.includes('/' + lesson.id + '/') || !weeks.some((w) => w.id === lesson.id))
      throw Error(path)
    return [lesson.id, lesson]
  }),
) as Partial<Record<string, Module>>
export const ready = weeks.filter((w) => modules[w.id])
export const allLabs = ready.flatMap((w) => {
  const m = modules[w.id]!
  return [...m.labs, m.challenge].map((l) => ({ ...l, lesson: w.id, solo: l === m.challenge }))
})
export const bank = ready.flatMap((w) => modules[w.id]!.cards.map((c) => ({ ...c, lesson: w.id })))
export const byId = (id: string) => weeks.find((w) => w.id === id)
export const num = (w: Week) => String(weeks.indexOf(w) + 1).padStart(2, '0')
export const seconds = (stamp: string) => stamp.split(':').reduce((a, b) => a * 60 + Number(b), 0)
export const videoURL = (i: number, time = '0') =>
  'https://www.youtube.com/watch?v=' + videos[i].id + '&t=' + seconds(time) + 's'

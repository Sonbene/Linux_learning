import { z } from 'zod'
import { tiers } from '../content/projects'
import { hasEvidence } from './projectProgress'
import { allLabs, bank, modules, ready, type Question } from '../content'
const text = z.string(),
  id = text
    .min(1)
    .max(100)
    .regex(/^[a-z0-9][a-z0-9.-]*$/i)
    .refine((x) => !(x in Object.prototype))
const nat = z.number().int().nonnegative()
const time = nat.max(8640000000000000)
const dict = <T extends z.ZodType>(v: T) => z.record(id, v)
export const fields = [
  'Dự đoán',
  'Lệnh đã chạy',
  'Kết quả thực tế',
  'Vấn đề gặp phải',
  'Nguyên nhân gốc',
  'Cách xử lý',
  'Quan sát cá nhân',
  'Bằng chứng kiểm chứng',
] as const
export const logs = [
  'Môi trường',
  'Hành vi mong đợi',
  'Hành vi thực tế',
  'Thông báo lỗi',
  'Log',
  'Giả thuyết ban đầu',
  'Các bước điều tra',
  'Nguyên nhân gốc',
  'Giải pháp',
  'Cách kiểm chứng',
  'Phòng ngừa',
  'Bài học',
] as const
const note = z.object({
  id,
  title: text,
  body: text,
  tags: text,
  pinned: z.boolean(),
  lesson: text,
  updated: time,
})
const checks = z.array(nat).refine((a) => new Set(a).size === a.length)
const lab = z.object({ fields: z.record(z.string(), text), checks, done: z.boolean() })
const rating = z.enum(['Again', 'Hard', 'Good', 'Easy'])
const attempt = z
  .object({ lesson: id, at: time, pass: nat.max(100), answers: dict(z.boolean()), full: z.boolean() })
  .refine((a) => Object.keys(a.answers).length > 0)
const schedule = z.object({
  due: time,
  days: nat.max(36500),
  ease: z.number().min(1.3).max(3),
  reps: nat,
})
export const fileSchema = z.object({ dir: z.boolean(), body: text, mode: text.regex(/^[0-7]{3}$/) })
export const fsSchema = z
  .object({
    cwd: text,
    files: z.record(text.regex(/^\//), fileSchema),
    history: z.array(text),
    wins: z.array(nat),
  })
  .refine((v) => v.files['/']?.dir && v.files[v.cwd]?.dir && v.files['/home/dev']?.dir)
const projectRecord = z.object({
  tier: z.enum(tiers),
  status: z.enum(['NOT_RUN', 'PASS', 'FAIL']),
  prediction: text,
  actual: text,
  artifact: text,
  reflection: text,
  updated: time,
}).strict().refine(r => r.status !== 'PASS' || hasEvidence(r), 'Project PASS needs evidence')
const data = z
  .object({
    version: z.literal(1),
    readiness: dict(nat.max(2)).default({}),
    projectWork: dict(projectRecord).default({}),
    lessonStudy: dict(z.object({ sections: dict(nat.min(1).max(2)), chunk: id }).strict()).default({}),
    sessions: dict(checks).default({}),
    theme: z.enum(['dark', 'light']),
    mode: z.enum(['Tự lập', 'Hướng dẫn', 'Có AI']),
    font: nat.min(15).max(24),
    goal: nat.min(1).max(720),
    pass: nat.min(1).max(100),
    last: text,
    progress: dict(
      z.object({
        y: z.number().nonnegative(),
        percent: nat.max(100),
        checks,
        done: z.boolean(),
        saved: z.boolean(),
      }),
    ),
    labs: dict(lab),
    attempts: z.array(attempt),
    reviews: z.array(z.object({ card: id, at: time, rate: rating })),
    schedule: dict(schedule),
    cards: z.array(
      z.object({ id, lesson: text, front: text.min(1), back: text.min(1), topic: text.min(1) }),
    ),
    notes: z.array(note),
    journal: z.array(z.object({ id, title: text, fields: z.record(text, text), updated: time })),
    activity: z.record(z.iso.date(), nat.max(90000)),
    fs: fsSchema.optional(),
  })
  .strict()
export type Data = z.infer<typeof data>
export type Note = z.infer<typeof note>
export type Work = z.infer<typeof lab>
export type Attempt = z.infer<typeof attempt>
export type Rating = z.infer<typeof rating>
export type FS = z.infer<typeof fsSchema>
export const fresh = (): Data => ({
  version: 1,
  readiness: {},
  projectWork: {},
  lessonStudy: {},
  sessions: {},
  theme: 'dark',
  mode: 'Hướng dẫn',
  font: 17,
  goal: 120,
  pass: 80,
  last: '',
  progress: {},
  labs: {},
  attempts: [],
  schedule: {},
  reviews: [],
  cards: [],
  notes: [],
  journal: [],
  activity: {},
})
export const emptyReading = { y: 0, percent: 0, checks: [] as number[], done: false, saved: false }
export const emptyLab: Work = { fields: {}, checks: [], done: false }
export const storageKey = 'elm:v1'
export function restore(raw: string): Data {
  const v: unknown = JSON.parse(raw)
  if (!v || typeof v !== 'object' || !('version' in v) || v.version !== 1)
    throw Error('Phiên bản bản sao chưa được hỗ trợ.')
  const parsed = data.safeParse(v)
  if (!parsed.success) throw Error('Sai cấu trúc hoặc giá trị dữ liệu.')
  for (const list of [parsed.data.notes, parsed.data.journal, parsed.data.cards]) {
    if (new Set(list.map((x) => x.id)).size !== list.length) throw Error('ID trùng.')
  }
  if (parsed.data.cards.some((c) => bank.some((b) => b.id === c.id))) throw Error('ID thẻ đã sử dụng.')
  return parsed.data
}
export function nextReview(old: z.infer<typeof schedule> | undefined, rate: Rating, now = Date.now()) {
  const { days, ease, reps } = old ?? { days: 0, ease: 2.5, reps: 0 }
  const d =
    rate === 'Again'
      ? 0
      : rate === 'Hard'
        ? Math.max(1, Math.round(days * 1.2))
        : rate === 'Easy'
          ? Math.max(4, Math.round(days * ease * 1.3))
          : reps === 0
            ? 1
            : reps === 1
              ? 6
              : Math.round(days * ease)
  const interval = Math.min(d, 36500)
  return {
    days: interval,
    reps: rate === 'Again' ? 0 : reps + 1,
    ease: Math.max(1.3, Math.min(3, ease + { Again: -0.2, Hard: -0.15, Good: 0, Easy: 0.15 }[rate])),
    due: now + (interval ? interval * 86400000 : 600000),
  }
}
export function day(offset = 0, now = new Date()) {
  const d = new Date(now)
  d.setDate(d.getDate() + offset)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export const dateTime = (ts: number, lang: 'vi' | 'en' = 'vi') =>
  new Date(ts).toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
export const pct = (n: number, t: number) => (t ? Math.round((100 * n) / t) : 0)
export const duration = (sec: number, lang: 'vi' | 'en' = 'vi') =>
  sec < 60
    ? sec + (lang === 'en' ? ' sec' : ' giây')
    : sec < 3600
      ? Math.floor(sec / 60) + (lang === 'en' ? ' min' : ' phút')
      : Math.floor(sec / 3600) +
        (lang === 'en' ? ' h ' : ' giờ ') +
        Math.floor((sec % 3600) / 60) +
        (lang === 'en' ? ' min' : ' phút')
export const score = (a: Attempt) => {
  const v = Object.values(a.answers)
  return pct(v.filter(Boolean).length, v.length)
}
export const mark = (q: Question, choice: number[]) =>
  q.correct.length === choice.length && q.correct.every((x) => choice.includes(x))
export const toggle = <T>(a: T[], x: T) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x])
export function shuffle<T>(arr: T[]) {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
export function stats(d: Data) {
  const done = ready.filter((w) => d.progress[w.id]?.done).length
  const current =
    ready.find((w) => w.id === d.last && !d.progress[w.id]?.done) ??
    ready.find((w) => !d.progress[w.id]?.done) ??
    ready.at(-1)!
  let streak = 0
  for (let i = d.activity[day()] ? 0 : -1; d.activity[day(i)] > 0; i--) streak++
  const answers = d.attempts.flatMap((a) => Object.values(a.answers))
  const topics = ready.map((w) => {
    const qs = modules[w.id]!.quiz
    const attempts = d.attempts.filter((a) => a.lesson === w.id)
    const latest: Record<string, boolean> = {}
    for (const a of attempts) Object.assign(latest, a.answers)
    const labs = allLabs.filter((l) => l.lesson === w.id)
    const n = labs.filter((l) => d.labs[l.id]?.done).length
    const seen = qs.filter((x) => x.id in latest)
    const weak = seen.filter((q) => !latest[q.id])
    const breakdown = [...new Set(qs.map((q) => q.topic))].map((name) => {
      const subset = seen.filter((q) => q.topic === name)
      return { name, tried: subset.length, correct: subset.filter((q) => latest[q.id]).length }
    })
    return {
      w,
      weak,
      breakdown,
      n,
      total: labs.length,
      seen: seen.length,
      mastery:
        seen.length === qs.length
          ? Math.round((70 * (seen.length - weak.length)) / seen.length + (30 * n) / labs.length)
          : null,
    }
  })
  return {
    current,
    streak,
    answers,
    topics,
    done,
    finished: topics.reduce((n, x) => n + x.n, 0),
    accuracy: answers.length ? pct(answers.filter(Boolean).length, answers.length) : null,
  }
}

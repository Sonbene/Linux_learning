import { it, expect } from 'vitest'
import { complete, run, newFS } from '../src/lib/shell'
import { day, restore, nextReview, score, stats, fresh, mark } from '../src/lib/data'
import { modules, commands } from '../src/content'
it('validates all simulated commands on a fresh virtual tree', () => {
  expect(commands.length).toBeGreaterThanOrEqual(18)
  for (const c of commands) expect(run(newFS(), c.example).error, c.name).toBe(c.name === 'rmdir')
  expect(run(newFS(), 'whoami').output).toBe('dev\n')
  expect(complete(newFS(), 'cat lab/b').line).toBe('cat lab/boot.log ')
  expect(run(newFS(), 'gcc').error).toBe(true)
})
it('shell changes state, pipes and persists all five wins', () => {
  let fs = newFS()
  for (const s of [
    'mkdir work',
    'echo UART > work/bus.txt',
    'cat lab/boot.log | grep WARN > work/warn.log',
    'chmod 640 work/bus.txt',
    'mv work/bus.txt work/uart.txt',
    'cd work',
    'touch a',
    'echo 1 >> a',
    'cp a b',
    'rm a',
    'mkdir test',
    'rmdir test',
  ]) {
    const r = run(fs, s)
    expect(r.error, s).toBe(false)
    fs = r.fs
  }
  expect(fs.wins).toHaveLength(5)
  expect(run(fs, 'cat b').output).toBe('1\n')
  expect(restore(JSON.stringify({ ...fresh(), fs })).fs).toEqual(fs)
})
it('rejects damaged or incompatible backups', () => {
  for (const x of [
    {},
    null,
    { ...fresh(), pass: -1 },
    { ...fresh(), version: 2 },
    { ...fresh(), fs: {} },
  ])
    expect(() => restore(JSON.stringify(x))).toThrow()
})
it('schedules repeated reviews and resets on Again', () => {
  const a = nextReview(undefined, 'Good', 0)
  expect(a.days).toBe(1)
  expect(nextReview(a, 'Good').days).toBe(6)
  expect(nextReview(a, 'Again', 0).due).toBe(600000)
  expect(nextReview(a, 'Hard').days).toBe(1)
  expect(nextReview(a, 'Easy').days).toBe(4)
})
it('integrates quiz history, recent errors, activity and lab evidence', () => {
  const d = fresh(),
    m = modules.t01!
  expect(stats(d).accuracy).toBeNull()
  const answers = Object.fromEntries(m.quiz.map((q, i) => [q.id, i > 0]))
  d.attempts.push({ lesson: m.id, at: 1, pass: 80, answers, full: true })
  expect(score(d.attempts[0])).toBe(Math.round((100 * (m.quiz.length - 1)) / m.quiz.length))
  expect(stats(d).topics[0].mastery).toBe(Math.round((70 * (m.quiz.length - 1)) / m.quiz.length))
  d.attempts.push({ lesson: m.id, at: 2, pass: 80, answers: { [m.quiz[0].id]: true }, full: false })
  d.labs[m.labs[0].id] = { fields: {}, checks: [0], done: true }
  d.activity[day()] = 30
  const summary = stats(restore(JSON.stringify(d)))
  expect(summary.topics[0].mastery).toBe(Math.round(70 + 30 / (m.labs.length + 1)))
  expect(summary.streak).toBe(1)
  const q = m.quiz.find((x) => x.type === 'Chọn nhiều')!
  expect(mark(q, q.correct)).toBe(true)
  expect(mark(q, q.correct.slice(1))).toBe(false)
})

it('reads a saved v1 snapshot before the optional study sessions and diagnostic scores existed', () => {
  const old = {
    ...fresh(),
    last: 't02',
    schedule: { 't01-c1': nextReview(undefined, 'Good', 100) },
    progress: { t01: { checks: [0, 1, 2, 3], done: true, percent: 99, y: 700, saved: true } },
  }
  const raw = JSON.stringify(old, (k, v) => (k === 'readiness' || k === 'sessions' ? undefined : v))
  expect(restore(raw)).toEqual(old)
})

it('keeps legacy ten-question scores but marks current syllabus coverage independently', () => {
  const d = fresh()
  const answers = Object.fromEntries(modules.t01!.quiz.slice(0, 10).map((q, i) => [q.id, i > 0]))
  d.attempts.push({ lesson: 't01', at: 1, pass: 80, answers, full: true })
  const recovered = restore(JSON.stringify(d))
  expect(recovered.attempts).toEqual(d.attempts)
  expect(score(recovered.attempts[0])).toBe(90)
  expect(stats(recovered).topics[0].seen).toBe(10)
  expect(stats(recovered).topics[0].mastery).toBeNull()
})

import { expect, it } from 'vitest'
import {
  allLabs,
  bank,
  commands,
  glossary,
  modules,
  phases,
  ready,
  seconds,
  videos,
  weeks,
} from '../src/content'
it('guards IDs, order, links, lab volume, section depth and playlist bounds', () => {
  const ids = weeks.map((w) => w.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ready.length).toBeGreaterThanOrEqual(6)
  expect(videos).toHaveLength(11)
  for (const [i, w] of weeks.entries()) {
    expect(phases[w.phase]).toBeTruthy()
    for (const k of w.requires) expect(ids.slice(0, i)).toContain(k)
    expect(w.tasks).toHaveLength(6)
    expect(w.knowledge.length).toBeGreaterThanOrEqual(5)
    expect(new Set(w.knowledge).size).toBe(w.knowledge.length)
    expect(w.knowledge.every((s) => s.trim().length > 10)).toBe(true)
    for (const { video, times } of w.videos)
      for (const t of times) expect(seconds(t)).toBeLessThan(seconds(videos[video].duration))
  }
  const keys = [...bank, ...allLabs, ...ready.flatMap((w) => modules[w.id]!.quiz)].map((x) => x.id)
  expect(new Set(keys).size).toBe(keys.length)
  for (const w of ready) {
    const m = modules[w.id]!
    expect(m.markdown.split(/^## /m).length).toBeGreaterThanOrEqual(11)
    expect(m.markdown.split(/\s+/).length).toBeGreaterThanOrEqual(1500)
    expect(m.markdown).toMatch(/^### /m)
    expect(m.markdown).toContain('```c')
    expect(m.markdown).toContain('```bash')
    expect(new Set(m.quiz.map((q) => q.type)).size).toBe(8)
  }
  for (const g of glossary) expect(ids).toContain(g.lesson)
  for (const c of commands)
    for (const n of c.related.split(' ')) expect(commands.map((x) => x.name)).toContain(n)
})
it('keeps lessons discoverable, complete and in curriculum order', () => {
  expect(ready.map((w) => w.id)).toEqual(weeks.slice(0, ready.length).map((w) => w.id))
  const files = Object.keys(import.meta.glob('../src/content/lessons/*/lesson.md'))
  expect(files.length).toBe(ready.length)
  expect(new Set(glossary.map((g) => g.term)).size).toBe(glossary.length)
  for (const w of ready) {
    const m = modules[w.id]!
    expect(files).toContain('../src/content/lessons/' + w.id + '/lesson.md')
    expect(m.markdown.startsWith('## ')).toBe(true)
    expect((m.markdown.match(/^\x60{3}/gm)?.length || 0) % 2).toBe(0)
    expect(glossary.some((g) => g.lesson === w.id)).toBe(true)
    expect(new Set(m.quiz.map((q) => q.prompt)).size).toBe(m.quiz.length)
    expect(new Set(m.cards.map((c) => c.front)).size).toBe(m.cards.length)
    for (const [label, url] of m.resources) {
      expect(label.trim()).toBeTruthy()
      expect(new URL(url).protocol).toBe('https:')
    }
  }
})

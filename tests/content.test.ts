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
  expect(ready.length).toBeGreaterThanOrEqual(3)
  expect(videos).toHaveLength(11)
  for (const [i, w] of weeks.entries()) {
    expect(phases[w.phase]).toBeTruthy()
    for (const k of w.requires) expect(ids.slice(0, i)).toContain(k)
    expect(w.tasks).toHaveLength(6)
    for (const { video, times } of w.videos)
      for (const t of times) expect(seconds(t)).toBeLessThan(seconds(videos[video].duration))
  }
  const keys = [...bank, ...allLabs, ...ready.flatMap((w) => modules[w.id]!.quiz)].map((x) => x.id)
  expect(new Set(keys).size).toBe(keys.length)
  for (const w of ready) {
    const m = modules[w.id]!
    expect(m.markdown.split(/^## /m).length).toBeGreaterThanOrEqual(7)
    expect(m.markdown).toContain('```c')
    expect(m.markdown).toContain('```bash')
    expect(new Set(m.quiz.map((q) => q.type)).size).toBe(8)
  }
  for (const g of glossary) expect(ids).toContain(g.lesson)
  for (const c of commands)
    for (const n of c.related.split(' ')) expect(commands.map((x) => x.name)).toContain(n)
})

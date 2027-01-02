import { expect, it } from 'vitest'
import { modules, weeks } from '../src/content'
import { englishLessons, englishReaderLabels, hasEnglishLesson } from '../src/content/english'
import { localizedSections, splitLesson, chunks, studySummary } from '../src/lib/study'
import { translateLabel } from '../src/lib/locale'

const codeBlocks = (body: string) =>
  [...body.matchAll(/^\x60{3}([^\n]*)\n([\s\S]*?)^\x60{3}[^\n]*$/gm)]
    .filter((m) => !['flow', 'formula'].includes(m[1].trim()))
    .map((m) => m[0])
const expressions = (body: string) =>
  [...body.matchAll(/^\x60{3}formula\n([\s\S]*?)^\x60{3}/gm)].flatMap((m) =>
    m[1].trim().split('\n').map((line) => line.split(' :: ')[1]),
  )
it('bundles all forty English editions with every original section, code fence and formula expression', () => {
  const ids = weeks.slice(0, 40).map((w) => w.id)
  expect(Object.keys(englishLessons)).toEqual(ids)
  expect(hasEnglishLesson('t41')).toBe(false)
  let total = 0
  for (const id of ids) {
    const original = modules[id]!.markdown
    const english = englishLessons[id]
    const vi = splitLesson(original)
    const en = localizedSections(original, english)
    expect(en.length).toBe(vi.length)
    expect(en.map((s) => s.key)).toEqual(vi.map((s) => s.key))
    expect(en.every((s, i) => s.title !== vi[i].title && s.body.length > 150)).toBe(true)
    for (const [i, v] of vi.entries()) {
      expect(codeBlocks(en[i].body), id + ' section ' + i).toEqual(codeBlocks(v.body))
      expect(expressions(en[i].body), id + ' section ' + i).toEqual(expressions(v.body))
    }
    expect(chunks(en).map((x) => x.key)).toEqual(chunks(vi).map((x) => x.key))
    const marked = { [vi[0].key]: 2, [vi[1].key]: 1 }
    expect(studySummary(en, marked)).toEqual(studySummary(vi, marked))
    total += en.length
  }
  expect(total).toBe(1039)
})
it('ships English reader metadata without changing canonical IDs, check count or answer indexes', () => {
  for (const w of weeks.slice(0, 40)) {
    const m = modules[w.id]!
    for (const source of [m.summary, m.ai, ...m.objectives, ...m.check, ...m.interviews, ...m.diagram.flat(), w.prereq, ...w.knowledge]) {
      expect(englishReaderLabels[source], w.id + ': ' + source).toBeTruthy()
      expect(translateLabel('en', source)).toBe(englishReaderLabels[source])
      expect(translateLabel('vi', source)).toBe(source)
    }
  }
})
it('falls back to the source if an English section file is incomplete', () => {
  const original = modules.t01!.markdown
  expect(localizedSections(original, '## Incomplete\ntext')).toEqual(splitLesson(original))
})

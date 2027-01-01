import { readFileSync } from 'node:fs'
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
    expect(m.markdown.split(/^## /m).length).toBeGreaterThanOrEqual(21)
    expect(m.markdown.split(/\s+/).length).toBeGreaterThanOrEqual(5000)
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
  expect(ready.map((w) => w.id)).toEqual(weeks.filter((w) => modules[w.id]).map((w) => w.id))
  const firstMissing = weeks.findIndex((w) => !modules[w.id])
  if (firstMissing >= 0)
    for (const w of ready.filter((w) => weeks.indexOf(w) > firstMissing))
      expect(modules[w.id]?.sample).toBe(true)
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

it('keeps the complete T11 teaching sources identical to the downloadable lab', () => {
  const lesson = modules.t11!
  const code = [...lesson.markdown.matchAll(/^\x60{3}(?:c|makefile)\n([\s\S]*?)^\x60{3}/gm)].map(
    (match) => match[1].trim(),
  )
  for (const file of ['vchar_ram.h', 'vchar.c', 'Makefile', 'test.c'])
    expect(code).toContain(readFileSync('labs/t11/' + file, 'utf8').trim())
  const flows = [...lesson.markdown.matchAll(/^\x60{3}flow\n([\s\S]*?)^\x60{3}/gm)]
  expect(flows).toHaveLength(7)
  for (const flow of flows)
    expect(
      flow[1]
        .trim()
        .split('\n')
        .every((line) => /^.+\|.+$/.test(line)),
    ).toBe(true)
})

it('keeps six expanded chapters, diagrams and complete C sources aligned with their new lab', () => {
  const files = ['names.c', 'owned_packet.c', 'thread_queue.c', 'pages.c', 'unwind.c', 'events.c']
  for (const [index, file] of files.entries()) {
    const id = 't0' + (index + 1)
    const lesson = modules[id]!
    const code = [...lesson.markdown.matchAll(/^\x60{3}(?:c|makefile)\n([\s\S]*?)^\x60{3}/gm)].map(
      (match) => match[1].trim(),
    )
    expect(code).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    const flows = [...lesson.markdown.matchAll(/^\x60{3}flow\n([\s\S]*?)^\x60{3}/gm)]
    expect(flows.length).toBeGreaterThanOrEqual(3)
    for (const flow of flows)
      expect(
        flow[1]
          .trim()
          .split('\n')
          .every((line) => /^.+\|.+$/.test(line)),
      ).toBe(true)
    expect(lesson.labs.find((l) => l.id === id + '-l4')?.commands).toContain(file)
    expect(lesson.quiz).toHaveLength(21)
    expect(lesson.cards).toHaveLength(21)
  }
})

it('publishes the contiguous first eleven chapters without changing later planned weeks', () => {
  expect(ready.slice(0, 11).map((w) => w.id)).toEqual(
    Array.from({ length: 11 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  const fixtures = [
    ['collector.c', 'pty_demo.c', 'Makefile', 'test_collector.py'],
    ['abi.c', 'Makefile', 'manifest.sh'],
    ['guest_probe.c', 'smoke.sh', 'check_release.sh'],
    ['lifecycle.c', 'model.c', 'Makefile'],
  ]
  for (const [i, files] of fixtures.entries()) {
    const id = 't' + String(i + 7).padStart(2, '0')
    const m = modules[id]!
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|python|bash)\n([\s\S]*?)^\x60{3}/gm)].map(
      (match) => match[1].trim(),
    )
    for (const file of files)
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    const flows = [...m.markdown.matchAll(/^\x60{3}flow\n([\s\S]*?)^\x60{3}/gm)]
    expect(flows.length).toBeGreaterThanOrEqual(3)
    for (const flow of flows)
      expect(flow[1].trim().split('\n').every((line) => /^.+\|.+$/.test(line))).toBe(true)
  }
})

it('completes T12–T14 in sequence with exact downloadable sources and assessment depth', () => {
  expect(ready.slice(0, 14).map((w) => w.id)).toEqual(
    Array.from({ length: 14 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  const fixtures = [
    ['record.h', 'labrec.c', 'model.c', 'client.c', 'Makefile'],
    ['rec_uapi.h', 'control.c', 'layout.c', 'client.c', 'Makefile'],
    ['fifo_uapi.h', 'fifo.c', 'model.c', 'client.c', 'Makefile'],
  ]
  for (const [i, files] of fixtures.entries()) {
    const id = 't' + String(i + 12)
    const m = modules[id]!
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile)\n([\s\S]*?)^\x60{3}/gm)].map(
      (match) => match[1].trim(),
    )
    for (const file of files)
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    const flows = [...m.markdown.matchAll(/^\x60{3}flow\n([\s\S]*?)^\x60{3}/gm)]
    expect(flows.length).toBeGreaterThanOrEqual(3)
    for (const flow of flows)
      expect(flow[1].trim().split('\n').every((line) => /^.+\|.+$/.test(line))).toBe(true)
  }
  expect(readFileSync('labs/t13/record.h', 'utf8')).toBe(readFileSync('labs/t12/record.h', 'utf8'))
})

it('completes T15–T20 with source-identical labs and intact sequential curriculum', () => {
  expect(ready.slice(0, 20).map((w) => w.id)).toEqual(
    Array.from({ length: 20 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  const fixtures = [
    ['record.h', 'rec_uapi.h', 'p2_uapi.h', 'p2.c', 'model.c', 'client.c', 'Makefile'],
    ['contract.c', 'bisect_demo.sh', 'run_guest.sh', 'Makefile'],
    ['map_model.c', 'inventory.c', 'sim.sh', 'Makefile'],
    ['event_policy.h', 'events.c', 'raw_capture.c', 'model.c', 'Makefile'],
    ['threshold.h', 'threshold.c', 'model.c', 'client.c', 'Makefile'],
    ['debounce.c', 'test_debounce.py', 'Makefile'],
  ]
  for (const [i, files] of fixtures.entries()) {
    const id = 't' + String(i + 15)
    const m = modules[id]!
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|python|bash)\n([\s\S]*?)^\x60{3}/gm)].map(
      (match) => match[1].trim(),
    )
    for (const file of files)
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    const flows = [...m.markdown.matchAll(/^\x60{3}flow\n([\s\S]*?)^\x60{3}/gm)]
    expect(flows.length).toBeGreaterThanOrEqual(3)
    for (const flow of flows)
      expect(flow[1].trim().split('\n').every((line) => /^.+\|.+$/.test(line))).toBe(true)
  }
  expect(readFileSync('labs/t15/record.h', 'utf8')).toBe(readFileSync('labs/t12/record.h', 'utf8'))
  expect(readFileSync('labs/t15/rec_uapi.h', 'utf8')).toBe(readFileSync('labs/t13/rec_uapi.h', 'utf8'))
})

it('publishes T21 with complete synthetic DT fixtures and a source-identical C model', () => {
  const m = modules.t21!
  expect(ready.slice(0, 21).map((w) => w.id)).toEqual(
    Array.from({ length: 21 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  expect(m.markdown.match(/^## /gm)).toHaveLength(26)
  expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(5)
  expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(5)
  const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|dts|bash)\n([\s\S]*?)^\x60{3}/gm)].map(
    (match) => match[1].trim(),
  )
  for (const file of ['cells.c', 'Makefile', 'soc.dtsi', 'board-common.dtsi', 'board.dts', 'disabled.dts', 'dt-check.sh'])
    expect(blocks, file).toContain(readFileSync('labs/t21/' + file, 'utf8').trim())
  expect(m.labs).toHaveLength(3)
  expect(m.quiz).toHaveLength(21)
  expect(m.cards).toHaveLength(21)
  expect(m.interviews).toHaveLength(8)
  expect(glossary.filter((term) => term.lesson === 't21').length).toBeGreaterThanOrEqual(8)
})

it('publishes T22–T25 with exact lab sources, diagrams and independent assessments', () => {
  expect(ready.slice(0, 25).map((w) => w.id)).toEqual(
    Array.from({ length: 25 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  const fixtures = [
    ['marker.c', 'test_marker.py', 'marker.dts', 'missing.dts', 'change.dtso', 'guest-marker.dtso', 'edu,elm-marker.yaml', 'dt-check.sh', 'Makefile'],
    ['elm_platform.c', 'model.c', 'nodes.dtso', 'Makefile'],
    ['Kconfig', 'Kbuild', 'model.c', 'audit.py', 'Makefile'],
    ['stage.py', 'model.c', 'Makefile'],
  ]
  for (const [i, files] of fixtures.entries()) {
    const id = 't' + String(i + 22)
    const m = modules[id]!
    expect(m.markdown.match(/^## /gm)).toHaveLength(26)
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|python|bash|dts|yaml|kconfig)\n([\s\S]*?)^\x60{3}/gm)].map(
      (match) => match[1].trim(),
    )
    for (const file of files)
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(3)
    expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(2)
    expect(glossary.filter((term) => term.lesson === id).length).toBeGreaterThanOrEqual(6)
  }
})

it('publishes T26 LED device model with complete source-identical labs and assessments', () => {
  expect(ready.slice(0, 26).map((w) => w.id)).toEqual(
    Array.from({ length: 26 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  const m = modules.t26!
  expect(m.markdown.match(/^## /gm)).toHaveLength(26)
  const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|bash|dts)\n([\s\S]*?)^\x60{3}/gm)].map(
    (match) => match[1].trim(),
  )
  for (const file of ['elm_led.c', 'model.c', 'busy.c', 'base.dts', 'provider.dtsi', 'stock.dtso', 'custom.dtso', 'dt-check.sh', 'Makefile'])
    expect(blocks, file).toContain(readFileSync('labs/t26/' + file, 'utf8').trim())
  expect(m.labs).toHaveLength(3)
  expect(m.quiz).toHaveLength(21)
  expect(m.cards).toHaveLength(21)
  expect(m.interviews).toHaveLength(8)
  expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(5)
  expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(3)
  expect(glossary.filter((term) => term.lesson === 't26').length).toBeGreaterThanOrEqual(8)
})

it('publishes T27–T30 with exact lab sources and assessments', () => {
  expect(ready.slice(0, 30).map((w) => w.id)).toEqual(
    Array.from({ length: 30 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  const fixtures = [
    ['model.c', 'fixture.dts', 'dt-check.sh', 'Makefile'],
    ['model.c', 'audit.py', 'Makefile'],
    ['model.c', 'capture.py', 'Makefile'],
    ['model.c', 'pwm-leds.dts', 'dt-check.sh', 'Makefile'],
  ]
  for (const [i, files] of fixtures.entries()) {
    const id = 't' + String(i + 27)
    const m = modules[id]!
    expect(m.markdown.match(/^## /gm)).toHaveLength(26)
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|python|bash|dts)\n([\s\S]*?)^\x60{3}/gm)].map(
      (match) => match[1].trim(),
    )
    for (const file of files)
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(2)
    expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(2)
    expect(glossary.filter((term) => term.lesson === id).length).toBeGreaterThanOrEqual(6)
  }
})

it('publishes the boot chapters with complete models and stable assessments', () => {
  expect(ready.slice(0, 32).map((w) => w.id)).toEqual(
    Array.from({ length: 32 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  for (const id of ['t31', 't32']) {
    const m = modules[id]!
    const files = id === 't31' ? ['model.c', 'Makefile'] : ['model.c', 'diagnose.py', 'Makefile']
    expect(m.markdown.match(/^## /gm)).toHaveLength(26)
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|python|bash)\n([\s\S]*?)^\x60{3}/gm)].map(
      ([, body]) => body.trim(),
    )
    for (const file of files)
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(3)
    expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(2)
    expect(glossary.filter((term) => term.lesson === id).length).toBeGreaterThanOrEqual(6)
  }
})

it('publishes T33–T42 with complete source and stable assessments', () => {
  expect(ready.slice(0, 42).map((w) => w.id)).toEqual(
    Array.from({ length: 42 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  const extras: Record<string, string[]> = {
    t33: ['labinfo.c'],
    t37: ['symbols.c'],
    t39: ['safe_threads.c'],
    t42: ['manifest.py'],
  }
  for (let i = 33; i <= 42; i++) {
    const id = 't' + i
    const m = modules[id]!
    expect(m.markdown.match(/^## /gm)).toHaveLength(26)
    expect(m.markdown.split(/\s+/).length).toBeGreaterThanOrEqual(5000)
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile|python|bash)\n([\s\S]*?)^\x60{3}/gm)].map(
      ([, body]) => body.trim(),
    )
    for (const file of ['model.c', 'Makefile', ...(extras[id] || [])])
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(3)
    expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(2)
    expect(glossary.filter((term) => term.lesson === id).length).toBeGreaterThanOrEqual(6)
  }
})

it('publishes T43 telemetry collector and exact downloadable source', () => {
  const id = 't43'
  const m = modules[id]!
  expect(ready.slice(0, 43).map((w) => w.id)).toEqual(
    Array.from({ length: 43 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  expect(m.markdown.match(/^## /gm)).toHaveLength(26)
  expect(m.markdown.split(/\s+/).length).toBeGreaterThanOrEqual(5000)
  const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|makefile)\n([\s\S]*?)^\x60{3}/gm)].map(
    ([, body]) => body.trim(),
  )
  for (const file of ['gateway.c', 'Makefile'])
    expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
  expect(m.labs).toHaveLength(3)
  expect(m.quiz).toHaveLength(21)
  expect(m.cards).toHaveLength(21)
  expect(m.interviews).toHaveLength(8)
  expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(3)
  expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(2)
  expect(glossary.filter((term) => term.lesson === id).length).toBeGreaterThanOrEqual(6)
})

it('publishes all 48 chapters and exact T44–48 capstone sources', () => {
  expect(ready.map((w) => w.id)).toEqual(
    Array.from({ length: 48 }, (_, i) => 't' + String(i + 1).padStart(2, '0')),
  )
  for (const [index, script] of ['recover.py', 'evidence.py', 'ab.py', 'release.py', 'handoff.py'].entries()) {
    const id = 't' + (44 + index)
    const m = modules[id]!
    expect(m.markdown.match(/^## /gm)).toHaveLength(26)
    expect(m.markdown.split(/\s+/).length).toBeGreaterThanOrEqual(5000)
    const blocks = [...m.markdown.matchAll(/^\x60{3}(?:c|python|makefile)\n([\s\S]*?)^\x60{3}/gm)].map(
      ([, body]) => body.trim(),
    )
    for (const file of ['model.c', script, 'Makefile'])
      expect(blocks, id + '/' + file).toContain(readFileSync('labs/' + id + '/' + file, 'utf8').trim())
    expect(m.labs).toHaveLength(3)
    expect(m.quiz).toHaveLength(21)
    expect(m.cards).toHaveLength(21)
    expect(m.interviews).toHaveLength(8)
    expect(m.markdown.match(/^\x60{3}flow$/gm)!.length).toBeGreaterThanOrEqual(3)
    expect(m.markdown.match(/^\x60{3}formula$/gm)!.length).toBeGreaterThanOrEqual(2)
    expect(glossary.filter((term) => term.lesson === id).length).toBeGreaterThanOrEqual(6)
  }
})

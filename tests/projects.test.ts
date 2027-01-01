import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { projects } from '../src/content/projects'
import { modules } from '../src/content'
import { emptyReading, fresh, restore } from '../src/lib/data'
import { blankRecord, hasEvidence, projectCompletion, projectReport, validPass, type ProjectRecord } from '../src/lib/projectProgress'

describe('P1–P5 integrated projects', () => {
  it('validates the full guides, stable IDs, tier and lesson references', () => {
    expect(projects.map(p => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5'])
    const milestones = projects.flatMap(p => p.milestones)
    expect(milestones).toHaveLength(32)
    expect(new Set(milestones.map(m => m.id)).size).toBe(32)
    for (const p of projects) {
      expect(p.guide.match(/^## /gm)?.length).toBeGreaterThanOrEqual(8)
      expect(p.guide).toContain('```flow')
      expect(p.guide).toMatch(/^\|.+\|$/m)
      for (const m of p.milestones) {
        expect(m.id.startsWith(p.id + '-')).toBe(true)
        for (const id of m.lessons) expect(modules[id]).toBeDefined()
      }
    }
    const files = ['p1_rollover.py', 'p2_snapshot.c', 'p3_replay.py', 'p4_pipeline.py', 'p5_reconcile.py']
    projects.forEach((p,i) => expect(p.guide).toContain(readFileSync('labs/projects/' + files[i], 'utf8').trimEnd()))
  })
  it('only counts a matching tier with four completed evidence fields', () => {
    const p = projects[0], m = p.milestones[0]
    const complete: ProjectRecord = { ...blankRecord(m.tier), status: 'PASS', prediction: 'expect', actual: 'observed', artifact: 'run.json', reflection: 'limitation', updated: 1 }
    expect(hasEvidence(complete)).toBe(true)
    expect(validPass(m, complete)).toBe(true)
    expect(validPass(m, { ...complete, artifact: '  ' })).toBe(false)
    expect(validPass(m, { ...complete, tier: m.tier === 'HW' ? 'HOST' : 'HW' })).toBe(false)
    expect(validPass(m, { ...complete, status: 'FAIL' })).toBe(false)
    expect(projectCompletion(p, {}).passed).toBe(0)
    expect(projectCompletion(p, { [m.id]: complete }).passed).toBe(1)
    expect(projectCompletion(p, { [m.id]: complete }).next?.id).toBe(p.milestones[1].id)
    const report = projectReport(p, { [m.id]: complete })
    expect(report).toContain('Status: PASS')
    expect(report).toContain('Status: NOT_RUN')
    expect(report).toContain('Self-reported')
    expect(report).toContain('run.json')
  })
  it('round trips evidence and retains old progress, rejects incomplete PASS', () => {
    const p = projects[0], m = p.milestones[0], d = fresh()
    d.progress.t01 = { ...emptyReading, done: true }
    const old = restore(JSON.stringify(d, (k,v) => k === 'projectWork' ? undefined : v))
    expect(old.progress.t01.done).toBe(true)
    expect(old.projectWork).toEqual({})
    d.projectWork[m.id] = { ...blankRecord(m.tier), prediction: 'expect', actual: 'actual', artifact: 'run.json', reflection: 'scope', status: 'PASS', updated: 1 }
    expect(restore(JSON.stringify(d))).toEqual(d)
    d.projectWork[m.id].reflection = ''
    expect(() => restore(JSON.stringify(d))).toThrow()
  })
})

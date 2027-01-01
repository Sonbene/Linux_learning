import { describe, expect, it } from 'vitest'
import { modules, ready } from '../src/content'
import { chunks, sectionChunk, splitLesson, studySummary } from '../src/lib/study'
import { fresh, restore, emptyReading } from '../src/lib/data'
import { fdInitial,fdStep,ringInitial,ringStep,tailOf,logicalRing,maskStep,translateAddress,vcharWrite,debounceAt,pwmTiming } from '../src/lib/mechanisms'
import { mechanics } from '../src/content/mechanisms'
describe('learner-paced reader',()=>{
 it('partitions all 48 existing chapters, without replacing or skipping sections',()=>{
  expect(ready).toHaveLength(48)
  for(const w of ready){
   const sections=splitLesson(modules[w.id]!.markdown), g=chunks(sections)
   expect(new Set(sections.map(s=>s.key)).size).toBe(sections.length)
   expect(g.flatMap(c=>Array.from({length:c.end-c.start+1},(_,i)=>c.start+i))).toEqual(Array.from({length:sections.length+9},(_,i)=>i))
   for(let i=0;i<sections.length+9;i++)expect(g[sectionChunk(g,i)]).toMatchObject({start:expect.any(Number),end:expect.any(Number)})
   expect(g.filter(c=>c.key!=='intro'&&c.key!=='practice').every(c=>c.end-c.start+1<=5)).toBe(true)
  }
 })
 it('persists explicit section marks and old lesson progress without inflating mastery',()=>{
  const d=fresh(),s=splitLesson(modules.t11!.markdown)
  d.progress.t11={...emptyReading,done:true}
  const old=restore(JSON.stringify(d,(k,v)=>k==='lessonStudy'?undefined:v))
  expect(old.lessonStudy).toEqual({})
  expect(old.progress.t11.done).toBe(true)
  d.lessonStudy.t11={sections:{[s[0].key]:2,[s[1].key]:1},chunk:s[0].key}
  expect(studySummary(s,d.lessonStudy.t11.sections)).toEqual({understood:1,review:1,remaining:s.length-2})
  expect(restore(JSON.stringify(d))).toEqual(d)
  d.lessonStudy.t11.sections[s[0].key]=3
  expect(()=>restore(JSON.stringify(d))).toThrow()
 })
})
describe('mechanism models',()=>{
 it('uses known related lesson IDs',()=>{expect(mechanics).toHaveLength(7);for(const m of mechanics)for(const id of m.lessons)expect(modules[id]).toBeDefined()})
 it('dup shares position, independent open does not, close preserves shared OFD',()=>{
  let s=fdInitial()
  s=fdStep(s,{type:'open',fd:3});s=fdStep(s,{type:'dup',fd:4});s=fdStep(s,{type:'open',fd:5})
  s=fdStep(s,{type:'read',fd:3});expect(s.event).toContain('"A"')
  s=fdStep(s,{type:'read',fd:4});expect(s.event).toContain('"B"')
  s=fdStep(s,{type:'read',fd:5});expect(s.event).toContain('"A"')
  s=fdStep(s,{type:'close',fd:3});expect(s.offsets[s.fds[4]!]).toBe(2)
  s=fdStep(s,{type:'read',fd:4});s=fdStep(s,{type:'read',fd:4});s=fdStep(s,{type:'read',fd:4});expect(s.event).toContain('EOF')
  s=fdStep(s,{type:'close',fd:4});expect(Object.keys(s.offsets)).toHaveLength(1)
 })
 it('FIFO wrap, full/empty and invariant under repeated mutation',()=>{
  let s=ringInitial()
  expect(tailOf(s)).toBe(0);s=ringStep(s,'enqueue');expect(logicalRing(s)).toEqual([1,2,3])
  s=ringStep(s,'dequeue');expect(s.head).toBe(7);expect(tailOf(s)).toBe(1)
  s=ringStep(s,'enqueue');expect(logicalRing(s)).toEqual([2,3,4])
  for(let i=0;i<8;i++)s=ringStep(s,'enqueue')
  expect(s.used).toBe(8);expect(s.event).toContain('FULL')
  for(let i=0;i<9;i++)s=ringStep(s,'dequeue')
  expect(s.used).toBe(0);expect(s.event).toContain('EMPTY')
 })
 it('bit operations preserve unrelated bits, MMU preserves offset',()=>{
  expect(maskStep(0xa0,2,'set').value).toBe(0xa4)
  expect(maskStep(0xa4,2,'clear').value).toBe(0xa0)
  expect(maskStep(0xa0,5,'test').set).toBe(true)
  expect(translateAddress(0x1123)).toEqual({vpn:1,pfn:7,offset:0x123,physical:0x7123})
  expect(translateAddress(0x3123).physical).toBeNull()
 })
 it('character write bounds and partial copy; zero count precedes ENOSPC',()=>{
  expect(vcharWrite(252,8,2)).toEqual({requested:4,copied:2,pos:254,result:'2'})
  expect(vcharWrite(256,1,0).result).toBe('-ENOSPC')
  expect(vcharWrite(256,0,0).result).toBe('0')
  expect(vcharWrite(252,8,4)).toEqual({requested:4,copied:0,pos:252,result:'-EFAULT'})
 })
 it('debounce windows produce trace-specific edges and PWM honors boundary values',()=>{
  expect(debounceAt(46,20).accepted).toEqual([])
  expect(debounceAt(47,20).accepted).toEqual([{t:47,v:1}])
  expect(debounceAt(140,20).accepted).toEqual([{t:47,v:1},{t:120,v:0}])
  expect(debounceAt(140,3).accepted.length).toBeGreaterThan(2)
  expect(debounceAt(140,40).accepted).toEqual([{t:67,v:1},{t:140,v:0}])
  expect(pwmTiming(1000,25)).toEqual({hz:1000,high:250,low:750})
  expect(pwmTiming(500,0)).toEqual({hz:2000,high:0,low:500})
  expect(pwmTiming(500,100)).toEqual({hz:2000,high:500,low:0})
 })
})

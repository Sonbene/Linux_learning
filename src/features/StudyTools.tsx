import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, Clock3, Layers, Search, Workflow } from 'lucide-react'
import { CourseText, useLocale } from '../lib/locale'
import type { Module } from '../content'
import { relatedMechanisms } from '../content/mechanisms'
import { type ReadingSection, type StudyChunk, studySummary } from '../lib/study'
import { contains } from '../lib/search'
import { nextReview } from '../lib/data'
import { useStore } from '../lib/store'
import { Meter } from '../components/common'

export function SectionStatus({id,section}:{id:string;section:ReadingSection}){
 const {t}=useLocale();const {d,set}=useStore()
 const status=d.lessonStudy[id]?.sections[section.key]??0
 function toggle(value:number) {
  set(prev=>{
   const existing=prev.lessonStudy[id]??{sections:{},chunk:'intro'}, sections={...existing.sections}
   if(sections[section.key]===value)delete sections[section.key];else sections[section.key]=value
   return {lessonStudy:{...prev.lessonStudy,[id]:{...existing,sections}}}
  })
 }
 return <div className="sectionStatus"><small>{t('Tự kiểm tra mục này')}</small><div className="flex">
   <button aria-pressed={status===2} onClick={()=>toggle(2)}><CheckCircle2/>{t('Đã tự giải thích được')}</button>
   <button aria-pressed={status===1} onClick={()=>toggle(1)}><CircleHelp/>{t('Cần ôn lại')}</button>
 </div></div>
}
export function StudyOverview({id,sections,groups,paged,chunk,select,onToggle,onSearch,onJump}:{id:string;sections:ReadingSection[];groups:StudyChunk[];paged:boolean;chunk:number;select:(n:number)=>void;onToggle:()=>void;onSearch:()=>void;onJump:(n:number)=>void}){
 const {t}=useLocale();const {d}=useStore()
 const state=d.lessonStudy[id]?.sections??{},stats=studySummary(sections,state),sims=relatedMechanisms(id)
 const words=useMemo(()=>sections.reduce((n,s)=>n+s.body.replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g,'').trim().split(/\s+/).length,0),[sections])
 const needs=sections.map((s,i)=>({s,i})).filter(x=>state[x.s.key]===1)
 return <aside className="studyOverview panel">
   <div className="row wrap"><div><h3><BookOpen/> {t('Lộ trình trong bài')}</h3><small>{sections.length} {t('mục kiến thức')} · <Clock3/> {Math.ceil(words/180)} {t('phút đọc ước tính')}</small></div><button onClick={onSearch}><Search/>{t('Tìm trong bài')}</button></div>
   <div className="studyProgress"><div className="row wrap"><small>{stats.understood}/{sections.length} {t('mục tự xác nhận đã hiểu')}</small><small>{stats.review} {t('mục cần ôn')}</small></div><Meter value={Math.round(stats.understood/Math.max(1,sections.length)*100)}/></div>
   <div className="studyModes"><button aria-pressed={!paged} onClick={()=>{if(paged)onToggle()}}><BookOpen/>{t('Đọc toàn bài')}</button><button aria-pressed={paged} onClick={()=>{if(!paged)onToggle()}}><Layers/>{t('Học từng chặng')}</button></div>
   {paged&&<div className="stack"><label>{t('Chọn chặng')}<select value={chunk} onChange={e=>select(+e.target.value)}>{groups.map((g,i)=><option value={i} key={g.key}>{i+1}/{groups.length} · {t(g.label)}</option>)}</select></label><small>{groups[chunk].start===0?t('Khởi động'):groups[chunk].key==='practice'?t('Thực hành, quiz và tổng kết'):t('Mục')+' '+groups[chunk].start+'–'+groups[chunk].end}</small></div>}
   {needs.length>0&&<details className="studyReview"><summary>{t('Quay lại mục cần ôn')} ({needs.length})</summary>{needs.map(({s,i})=><button key={s.key} className="flat" onClick={()=>onJump(i+1)}><CourseText text={s.title}/></button>)}</details>}
   {sims.length>0&&<div className="studySimLinks"><strong><Workflow/> {t('Thử cơ chế trực quan')}</strong>{sims.map(m=><Link key={m.id} to={'/mo-phong/'+m.id}><CourseText text={m.title}/></Link>)}</div>}
   <small className="sub">{t('Đánh dấu sau khi tự giải thích; không tự cộng điểm quiz hay hoàn thành bài.')}</small>
 </aside>
}
export function ChunkNav({chunk,total,choose}:{chunk:number;total:number;choose:(n:number)=>void}){
 const {t}=useLocale()
 return <div className="chunkNav"><button disabled={chunk===0} onClick={()=>choose(chunk-1)}><ChevronLeft/>{t('Chặng trước')}</button><span aria-live="polite">{chunk+1}/{total}</span><button disabled={chunk===total-1} onClick={()=>choose(chunk+1)}>{t('Chặng sau')}<ChevronRight/></button></div>
}
export function SectionSearch({sections,go}:{sections:ReadingSection[];go:(n:number)=>void}){
 const {t}=useLocale(); const [q,setQ]=useState('')
 const found=q.trim()?sections.map((s,i)=>({s,i})).filter(({s})=>contains([s.title,s.body,s.originalTitle,s.originalBody],q)):[]
 return <div className="stack"><label>{t('Tìm tiêu đề, thuật ngữ hoặc code')}<input autoFocus value={q} onChange={e=>setQ(e.target.value)} placeholder="ioctl, f_pos, mutex…"/></label>
 <small>{q.trim()?found.length+' '+t('mục phù hợp'):t('Gõ từ khóa để tìm trong toàn bộ bài, kể cả chặng khác.')}</small>
 <div className="studySearchResults">{found.map(({s,i})=>{
 const excerpt=s.body.split('\n').find(line=>line.trim()&&contains(line,q))??s.originalBody?.split('\n').find(line=>line.trim()&&contains(line,q))??s.body.split('\n').find(line=>line.trim())??''
 return <button className="flat" key={s.key} onClick={()=>go(i+1)}><b><CourseText text={s.title}/></b><small>{excerpt.slice(0,220)}{excerpt.length>220?'…':''}</small></button>
 })}</div></div>
}
export function QuickRecall({m}:{m:Module}){
 const {t}=useLocale();const {d,set}=useStore();const [shown,show]=useState(''),[skipped,skip]=useState<string[]>([])
 const now=Date.now();const due=m.cards.filter(c=>!skipped.includes(c.id)&&(d.schedule[c.id]?.due??0)<=now).sort((a,b)=>(d.schedule[a.id]?.due??Infinity)-(d.schedule[b.id]?.due??Infinity))
 const c=due[0]
 return <aside className="panel pad stack quickRecall">
   <h3><CircleHelp/> {t('Nhớ lại trước khi xem đáp án')}</h3>
   {c?<><small><CourseText text={c.topic}/> · {due.length} {t('thẻ có thể ôn')}</small><b><CourseText text={c.front}/></b>
   {shown===c.id?<><div className="callout"><CourseText text={c.back}/></div><small>{t('Tự đối chiếu câu trả lời. Đánh giá sẽ cập nhật lịch spaced repetition thực.')}</small><div className="flex">{(['Again','Good'] as const).map(rate=><button key={rate} className={rate==='Good'?'primary':''} onClick={()=>{const at=Date.now();set(prev=>({schedule:{...prev.schedule,[c.id]:nextReview(prev.schedule[c.id],rate,at)},reviews:[...prev.reviews,{card:c.id,at,rate}]}));show('')}}>{rate} · {t(rate==='Good'?'Nhớ được':'Chưa nhớ')}</button>)}</div></>:<button className="fit" onClick={()=>show(c.id)}>{t('Xem đáp án')}</button>}
   <button className="flat fit" onClick={()=>{skip(s=>[...s,c.id]);show('')}}>{t('Bỏ qua thẻ này')}</button></>:<p>{t('Không còn thẻ trong lượt ôn nhanh này.')}</p>}
   <Link to={'/the/'+m.id}>{t('Mở toàn bộ flashcard của bài')}</Link>
 </aside>
}

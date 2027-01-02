// Keep headings as stable keys; unchanged sections survive content insertions.
export type ReadingSection = { title: string; body: string; key: string; originalTitle?: string; originalBody?: string }
export function sectionKey(title:string):string {
 let h=2166136261
 for(const c of title.trim().normalize('NFC')) h=Math.imul(h^c.charCodeAt(0),16777619)
 return 's-'+(h>>>0).toString(16).padStart(8,'0')
}
export function splitLesson(markdown:string):ReadingSection[] {
 return markdown.split(/^## /m).filter(Boolean).map(part=>{
   const [title,...body]=part.split('\n')
   return {title,body:body.join('\n'),key:sectionKey(title)}
 })
}
export type StudyChunk={label:string;start:number;end:number;key:string}
export function chunks(sections:ReadingSection[]):StudyChunk[] {
 const out:StudyChunk[]=[{label:'Mục tiêu và điều kiện',start:0,end:0,key:'intro'}]
 for(let i=0;i<sections.length;i+=5) {
   out.push({label:sections[i].title,start:i+1,end:Math.min(i+5,sections.length),key:sections[i].key})
 }
 out.push({label:'Sơ đồ, thực hành và ôn tập',start:sections.length+1,end:sections.length+8,key:'practice'})
 return out
}
export const sectionChunk=(all:StudyChunk[],index:number)=>Math.max(0,all.findIndex(c=>index>=c.start&&index<=c.end))
export function studySummary(sections:ReadingSection[],states:Record<string,number>) {
 const understood=sections.filter(s=>states[s.key]===2).length
 const review=sections.filter(s=>states[s.key]===1).length
 return {understood,review,remaining:sections.length-understood-review}
}

// Section status and chunk cursor always use the source (Vietnamese) identity.
// English headings have the same ordered section boundaries, validated in tests.
export function localizedSections(original: string, english?: string): ReadingSection[] {
 const source=splitLesson(original)
 if(!english)return source
 const localized=splitLesson(english)
 if(localized.length!==source.length)return source
 return localized.map((s,i)=>({...s,key:source[i].key,originalTitle:source[i].title,originalBody:source[i].body}))
}

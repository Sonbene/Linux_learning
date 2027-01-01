import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowRightLeft, Binary, Cpu, Layers, RotateCcw, Workflow, Zap } from 'lucide-react'
import { mechanics, type MechanismId } from '../content/mechanisms'
import { CourseText, useLocale } from '../lib/locale'
import { Page } from '../components/common'
import { fdInitial, fdStep, fileData, type Fd, ringInitial, ringStep, tailOf, logicalRing, maskStep, hex, pageSize, mapping, translateAddress, vcharWrite, bounceTrace, debounceAt, pwmTiming } from '../lib/mechanisms'
const icons={fd:Layers,vchar:Workflow,ring:ArrowRightLeft,mask:Binary,mmu:Cpu,debounce:Activity,pwm:Zap}
function Explain({text}:{text:string}) {return <p className="simExplain"><CourseText text={text}/></p>}
function Reset({run}:{run:()=>void}) {const {t}=useLocale();return <button onClick={run}><RotateCcw/>{t('Đặt lại mô hình')}</button>}
function Stat({label,value}:{label:string;value:string|number}) {return <div className="simStat"><small>{label}</small><b>{value}</b></div>}
function FD() {
 const {t}=useLocale();const [s,set]=useState(fdInitial)
 const fds:Fd[]=[3,4,5]
 return <div className="stack">
   <Explain text="Một file chứa ABCD. Ba slot fd minh họa cùng bảng descriptor của một process; open tạo open file description (OFD) mới, dup dùng lại OFD. Đây là mô hình chọn trước slot, Linux thật cấp fd trống thấp nhất."/>
   <div className="simFile"><small>inode / data</small><div className="simBytes">{[...fileData].map((c,i)=><div key={i}><small>{i}</small><b>{c}</b></div>)}</div></div>
   <div className="simFdGrid">{fds.map(fd=><div className="simCell" key={fd}><b>fd {fd}</b><span className="dim">{s.fds[fd]===undefined?t('Chưa mở'):'OFD '+s.fds[fd]}</span><div className="flex">{s.fds[fd]===undefined?<button onClick={()=>set(fdStep(s,{type:'open',fd}))}>open</button>:<><button onClick={()=>set(fdStep(s,{type:'read',fd}))}>read 1</button><button onClick={()=>set(fdStep(s,{type:'close',fd}))}>close</button></>}</div>{fd===4&&s.fds[4]===undefined&&s.fds[3]!==undefined&&<button onClick={()=>set(fdStep(s,{type:'dup',fd:4}))}>dup(3) → 4</button>}</div>)}</div>
   <div className="simStats">{Object.entries(s.offsets).map(([id,p])=><Stat key={id} label={'OFD '+id+' · f_pos'} value={p}/>)}</div>
   <output className="simOutput" aria-live="polite">{s.event}</output>
   <div className="row wrap"><Explain text="Thử open 3, dup sang 4, open 5. Dự đoán ba lần read(3), read(4), read(5); sau đó kiểm. OFD biến mất khi không còn fd nào trỏ tới (bỏ qua reference khác trong kernel)."/><Reset run={()=>set(fdInitial())}/></div>
 </div>
}
function Vchar() {
 const {t}=useLocale();const [pos,P]=useState(252),[count,C]=useState(8),[res,R]=useState(2),[sent,S]=useState(false)
 const v=vcharWrite(pos,count,res)
 const executed=sent?(v.requested===0?3:v.copied===0?4:5):0
 const update=(fn:(n:number)=>void,n:number)=>{fn(n);S(false)}
 return <div className="stack">
  <Explain text="Mô phỏng policy write của vchar.c (T11), capacity 256 byte. Giả định fd hợp lệ, đã qua VFS, không O_APPEND và đã lấy mutex; không mô phỏng scheduler, user pointer hay driver thật."/>
  <div className="simControls"><label>f_pos <strong>{pos}</strong><input type="range" min={0} max={256} value={pos} onChange={e=>update(P,+e.target.value)}/></label><label>count <strong>{count}</strong><input type="range" min={0} max={16} value={count} onChange={e=>update(C,+e.target.value)}/></label><label>residual <strong>{Math.min(res,v.requested)}</strong><input type="range" min={0} max={Math.max(1,v.requested)} disabled={v.requested===0} value={Math.min(res,v.requested)} onChange={e=>update(R,+e.target.value)}/></label></div>
  <div className="simPipeline">{['user write(fd, buf, count)','VFS → file_operations.write','check count / capacity; n = min(count, 256 − f_pos)','copy_from_user → residual','commit prefix → f_pos + copied'].map((x,i)=><div key={x} className={'simPipelineStep '+(sent?(i<executed?'isDone':'isSkipped'):'')}><span>{i+1}</span><code>{x}</code></div>)}</div>
  <Explain text="Dự đoán số byte được ghi trước khi bấm. Tại sao residual không phải số byte đã copy? Nếu count=0, buffer hết chỗ hoặc toàn bộ copy thất bại thì sao?"/>
  <button className="primary fit" onClick={()=>S(true)}>{t('Thử write')}</button>
  {sent&&<div className="stack" aria-live="polite"><div className="simStats"><Stat label="n" value={v.requested}/><Stat label="copied" value={v.copied}/><Stat label="f_pos →" value={v.pos}/><Stat label="return (kernel)" value={v.result}/></div><div className="simCapacity"><span style={{width:pos/256*100+'%'}}/><i style={{width:v.copied/256*100+'%'}}/></div><Explain text="Chỉ các bước viền xanh đã thực hiện. Thanh mô tả offset cũ và prefix mới ghi, không hàm ý toàn bộ byte trước offset đã được ghi. User space thấy -1 và errno khi kernel trả lỗi âm; EOF/zero count không tự động là lỗi."/></div>}
 </div>
}
function Ring() {
 const {t}=useLocale();const [s,set]=useState(ringInitial)
 const tail=tailOf(s)
 return <div className="stack">
  <Explain text="CAP = 8, bắt đầu head = 6, used = 2. head trỏ record cũ nhất, tail là vị trí enqueue kế tiếp (trùng head khi đầy hoặc rỗng). Mọi thao tác được tuần tự hóa; không mô phỏng race hay memory ordering."/>
  <div className="simStats"><Stat label="head" value={s.head}/><Stat label="used / CAP" value={s.used+'/8'}/><Stat label="tail" value={tail}/></div>
  <div className="ringSlots">{s.slots.map((v,i)=><div className={'ringSlot '+(v!==null?'occupied':'')+(i===s.head?' head':'')+(i===tail?' tail':'')} key={i}><small>{i}</small><b>{v===null?'·':'#'+v}</b><span>{[i===s.head?'H':'',i===tail?'T':''].filter(Boolean).join('/')||' '}</span></div>)}</div>
  <p className="simFormula">tail = ({s.head} + {s.used}) mod 8 = <b>{tail}</b></p>
  <div className="simFile"><small>FIFO · {t('Thứ tự logic')}</small><div className="flex">{logicalRing(s).length?logicalRing(s).map(v=><code key={v}>#{v}</code>):<span>∅</span>}</div></div>
  <div className="flex"><button className="primary" onClick={()=>set(ringStep(s,'enqueue'))}>enqueue #{s.next}</button><button onClick={()=>set(ringStep(s,'dequeue'))}>dequeue</button><Reset run={()=>set(ringInitial())}/></div>
  <output className="simOutput" aria-live="polite">{s.event}</output>
  <Explain text="Dự đoán: enqueue → dequeue → enqueue. Slot vật lý nào đổi, thứ tự logic nào còn lại? Khi hai reader chạy đồng thời, driver thật phải bảo vệ head/used và ownership bằng cơ chế phù hợp."/>
 </div>
}
function Mask() {
 const {t}=useLocale();const [word,W]=useState(0xA0),[bit,B]=useState(2),[last,L]=useState('—')
 function action(a:'set'|'clear'|'toggle'|'test'){const r=maskStep(word,bit,a);L(hex(word)+' '+({set:'|',clear:'& ~',toggle:'^',test:'&'}[a])+' '+hex(r.mask)+' → '+(a==='test'?(r.set?'true':'false'):hex(r.value)));W(r.value)}
 return <div className="stack"><Explain text="Thanh ghi minh họa unsigned 8-bit; chọn bit, dự đoán mask và phép toán rồi thực hiện. Trên board thật cần đọc TRM: không phải mọi register đều hỗ trợ read-modify-write (ví dụ W1C)."/>
 <div className="simStats"><Stat label="register" value={hex(word)}/><Stat label="mask" value={hex(1<<bit)}/><Stat label="bit" value={bit}/></div>
 <div className="bitRow">{Array.from({length:8},(_,i)=>7-i).map(i=><button key={i} aria-pressed={bit===i} aria-label={'bit '+i} onClick={()=>B(i)} className={word&(1<<i)?'bitOn':''}><small>{i}</small><b>{word&(1<<i)?1:0}</b></button>)}</div>
 <div className="flex">{(['set','clear','toggle','test'] as const).map(a=><button key={a} onClick={()=>action(a)}>{a}</button>)}<Reset run={()=>{W(0xA0);B(2);L('—')}}/></div>
 <output className="simOutput" aria-live="polite">{last}</output><Explain text="Test không thay đổi word. Đảo cùng một bit hai lần trả về giá trị cũ. Tại sao xóa bit bằng word AND NOT mask bảo toàn các bit còn lại? Đừng dùng mô hình này để ghi MMIO thật."/><small>{t('Mô hình RAM, không truy cập phần cứng.')}</small></div>
}
function MMU(){
 const {t}=useLocale();const [vpn,V]=useState(1),[off,O]=useState(0x123)
 const va=vpn*pageSize+off,r=translateAddress(va)
 return <div className="stack"><Explain text="Mô hình ánh xạ phẳng, page 4 KiB; giả định page table cố định của một process. Không mô phỏng TLB, permission, nhiều cấp bảng, demand paging hoặc handler lỗi thực."/>
 <div className="simControls"><label>VPN <strong>{vpn}</strong><input type="range" min={0} max={5} value={vpn} onChange={e=>V(+e.target.value)}/></label><label>offset <strong>{hex(off,3)}</strong><input type="range" min={0} max={4095} value={off} onChange={e=>O(+e.target.value)}/></label></div>
 <div className="simStats"><Stat label="Virtual address" value={hex(va,4)}/><Stat label="VPN" value={r.vpn}/><Stat label="Offset" value={hex(r.offset,3)}/></div>
 <div className="simMapping">{Array.from({length:6},(_,i)=><div key={i} className={'simMapRow '+(i===vpn?'selected':'')}><code>VPN {i}</code><span>→</span><code>{mapping[i]===undefined?'not present':'PFN '+mapping[i]}</code></div>)}</div>
 <output className="simOutput" aria-live="polite">{r.physical===null?t('Không có mapping trong mô hình; không tạo physical address.'):'PA = '+r.pfn+' × 4096 + '+off+' = '+hex(r.physical,4)}</output>
 <Explain text="Offset trong page không đổi khi dịch địa chỉ. Hai virtual addresses liên tiếp qua biên page có thể tới hai physical frames không liên tiếp. Not-present có thể được kernel xử lý hoặc dẫn tới lỗi, tùy VMA và nguyên nhân."/>
 </div>
}
function TraceTrack({edges,now,limit,label}:{edges:{t:number;v:number}[];now:number;limit:number;label:string}){
 const values=[{t:0,v:0},...edges]
 return <div className="simTrace"><small>{label}</small><div className="simTrack" role="img" aria-label={label+' '+values.map(e=>e.t+'ms='+e.v).join(', ')}>
 {values.map((e,i)=>{const end=values[i+1]?.t??limit;return <div key={e.t} className={'traceSegment '+(e.v?'traceHigh':'traceLow')} style={{left:e.t/limit*100+'%',width:(end-e.t)/limit*100+'%'}}/>})}
 {edges.map(e=><i key={e.t} className="traceMark" style={{left:e.t/limit*100+'%'}} title={e.t+' ms → '+e.v}/>)}
 <i className="simCursor" style={{left:now/limit*100+'%'}}/>
 </div></div>
}
function Debounce(){
 const {t}=useLocale();const [ms,M]=useState(0),[win,W]=useState(20)
 const r=debounceAt(ms,win)
 const timeline=[0,...bounceTrace.map(e=>e.t),120,140]
 const next=timeline.find(x=>x>ms)??140
 return <div className="stack"><Explain text="Trace synthetic có tám cạnh (ms), ban đầu logic 0. Khi raw khác stable, candidate phải tồn tại đủ window mới được commit. Mô hình timer lý tưởng settle trước edge cùng timestamp; thiết bị thật có clock, loss, IRQ và hardware debounce khác."/>
 <div className="simControls"><label>{t('Cửa sổ debounce')} <select value={win} onChange={e=>W(+e.target.value)}>{[3,20,40].map(n=><option key={n}>{n}</option>)}</select> ms</label><label>{t('Thời điểm')} <strong>{ms} ms</strong><input type="range" min={0} max={140} value={ms} onChange={e=>M(+e.target.value)}/></label></div>
 <div className="simStats"><Stat label="Raw" value={r.raw}/><Stat label="Stable" value={r.stable}/><Stat label="Accepted" value={r.accepted.length}/><Stat label="Candidate" value={r.pending?(ms-r.since)+' ms':'—'}/></div>
 <div className="simTiming"><div className="simTimeAxis"><span>0</span><span>140 ms</span></div><TraceTrack edges={bounceTrace} now={ms} limit={140} label="RAW"/><TraceTrack edges={r.accepted} now={ms} limit={140} label="STABLE"/><small>{t('Vạch đứng xanh: thời điểm đang quan sát; RAW gồm toàn bộ trace, STABLE chỉ gồm các cạnh đã xác nhận.')}</small></div>
 <div className="flex"><button className="primary" disabled={ms===140} onClick={()=>M(next)}>{t('Tiến đến mốc kế')}</button><button onClick={()=>M(140)}>{t('Chạy hết trace')}</button><Reset run={()=>M(0)}/></div>
 <output className="simOutput" aria-live="polite">{r.accepted.map(e=>e.t+'ms → '+e.v).join(' · ')||'—'}</output>
 <Explain text="So sánh window 3, 20, 40 ms: bao nhiêu logical edge và lúc nào? Window dài có thể bỏ qua pulse hợp lệ ngắn. Không suy ra kết quả đo hardware từ trace synthetic."/>
 </div>
}
function PWM(){
 const {t}=useLocale();const [period,P]=useState(1000),[duty,D]=useState(25)
 const r=pwmTiming(period,duty)
 return <div className="stack"><Explain text="PWM lý tưởng active high. Period là toàn chu kỳ, duty là tỷ lệ thời gian mức cao, frequency là nghịch đảo period. Mô hình không đo độ sáng hay xác minh giá trị provider thực tế."/>
 <div className="simControls"><label>Period <select value={period} onChange={e=>P(+e.target.value)}>{[100,500,1000,2000,10000].map(n=><option key={n} value={n}>{n} µs</option>)}</select></label><label>Duty cycle <strong>{duty}%</strong><input type="range" min={0} max={100} step={5} value={duty} onChange={e=>D(+e.target.value)}/></label></div>
 <div className="simStats"><Stat label="f (Hz)" value={r.hz}/><Stat label="HIGH (µs)" value={r.high}/><Stat label="LOW (µs)" value={r.low}/></div>
 <div className="simWave" role="img" aria-label={'PWM '+duty+'% high, '+period+' µs period'}>{[0,1,2].map(n=><div className="waveCycle" key={n}>{duty>0&&<div className="waveHigh" style={{width:duty+'%'}}/>}{duty<100&&<div className="waveLow" style={{width:(100-duty)+'%'}}/>}<small>{n*period} µs</small></div>)}</div>
 <div className="simFormula">f = 1,000,000 / {period} = <b>{r.hz} Hz</b></div><div className="simFormula">t<sub>HIGH</sub> = {period} × {duty}/100 = <b>{r.high} µs</b></div>
 <Explain text="Thử 0%, 25%, 50%, 100% ở cùng period rồi đổi period. 0 và 100 là level cố định trong mô hình, không có cạnh lặp. Driver thật có polarity, quantization, pinmux, glitch và giới hạn clock."/>
 <button className="fit" onClick={()=>{P(1000);D(25)}}><RotateCcw/>{t('Đặt lại mô hình')}</button>
 </div>
}
const panels:Record<MechanismId,()=>React.ReactElement>={fd:FD,vchar:Vchar,ring:Ring,mask:Mask,mmu:MMU,debounce:Debounce,pwm:PWM}
export function Mechanisms({id}:{id?:string}){
 const {t}=useLocale()
 const active=mechanics.find(x=>x.id===id)
 if(!active)return <Page title={t('Xưởng mô phỏng')} info={t('Hiểu cơ chế bằng thao tác và dự đoán. Các mô hình chạy cục bộ, không thực thi Linux thật.')}>
  <div className="simGallery">{mechanics.map(m=>{const Icon=icons[m.id];return <Link className="panel pad simCard" key={m.id} to={'/mo-phong/'+m.id}><Icon/><h2><CourseText text={m.title}/></h2><p><CourseText text={m.summary}/></p><small>{m.lessons.map(x=>x.toUpperCase()).join(' · ')}</small><span className="simCardAction">{t('Mở mô hình')}</span></Link>})}</div>
 </Page>
 const Panel=panels[active.id],Icon=icons[active.id]
 return <Page title={<CourseText text={active.title}/>} info={t('Mô hình tương tác · không phải thiết bị hoặc Linux thật')} action={<Link className="button" to="/mo-phong">{t('Tất cả mô hình')}</Link>}>
  <div className="simLayout"><div className="panel pad stack simPanel"><div className="flex simPanelTitle"><Icon/><b><CourseText text={active.summary}/></b></div><Panel key={active.id}/></div>
  <aside className="panel pad stack simAside"><h2>{t('Học cùng bài')}</h2>{active.lessons.map(id=><Link key={id} to={'/bai/'+id}>{id.toUpperCase()}</Link>)}<a href={active.source} target="_blank" rel="noreferrer">{t('Tài liệu gốc')}</a><h3>{t('Cách luyện')}</h3><ol><li>{t('Dự đoán trước khi thao tác.')}</li><li>{t('So sánh kết quả và giải thích sai khác.')}</li><li>{t('Chạy lại lab Linux để kiểm chứng.')}</li></ol></aside></div>
 </Page>
}

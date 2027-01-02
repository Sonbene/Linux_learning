import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Clock, Download, FolderKanban, ListChecks, Terminal, AlertCircle } from 'lucide-react'
import { projects, projectById, type Milestone, type Project } from '../content/projects'
import { byId } from '../content'
import { Code, CopyText, DownloadLabs, MD, Meter, Mode, Page, download } from '../components/common'
import { useLocale, CourseText } from '../lib/locale'
import { useStore } from '../lib/store'
import { blankRecord, hasEvidence, projectCompletion, projectReport, validPass, type ProjectRecord } from '../lib/projectProgress'

const labels = { NOT_RUN: 'Chưa chạy', PASS: 'Đạt tự xác nhận', FAIL: 'Chưa đạt' } as const
function MilestonePanel({ m, p, initialOpen }: { m: Milestone; p: Project; initialOpen: boolean }) {
  const { t } = useLocale()
  const { d, set, notify } = useStore()
  const [open, expand] = useState(initialOpen)
  const record = d.projectWork[m.id] ?? blankRecord(m.tier)
  const passed = validPass(m, record)
  const status = record.status === 'PASS' && !passed ? 'NOT_RUN' : record.status
  function change(field: 'prediction' | 'actual' | 'artifact' | 'reflection', value: string) {
    set(prev => ({ projectWork: { ...prev.projectWork, [m.id]: {
      ...(prev.projectWork[m.id] ?? blankRecord(m.tier)), tier: m.tier,
      [field]: value, status: 'NOT_RUN', updated: Date.now(),
    } } }))
  }
  function mark(status: ProjectRecord['status']) {
    if (status === 'PASS' && (record.tier !== m.tier || !hasEvidence(record))) return
    set(prev => ({ projectWork: { ...prev.projectWork, [m.id]: {
      ...(prev.projectWork[m.id] ?? blankRecord(m.tier)), tier: m.tier, status, updated: Date.now(),
    } } }))
    notify(t('Đã lưu bằng chứng dự án'))
  }
  return (
    <section className="panel projectMilestone" id={m.id}>
      <button className="row flat projectMilestoneToggle" aria-expanded={open} onClick={() => expand(!open)}>
        <span className={'projectStatusIcon ' + (passed ? 'pass' : status === 'FAIL' ? 'fail' : '')}>
          {passed ? <CheckCircle2 /> : status === 'FAIL' ? <AlertCircle /> : <ListChecks />}
        </span>
        <span className="grow"><b><CourseText text={m.title}/></b><small>{m.tier} · {m.hours} {t('giờ')} · {t(labels[status])}</small></span>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="pad stack projectMilestoneBody">
        <p><CourseText text={m.objective}/></p>
        <div className="flex projectRefs">{m.lessons.map(id => <Link key={id} to={'/bai/'+id}>{id.toUpperCase()} · {t(byId(id)?.title ?? id)}</Link>)}</div>
        <h3>{t('Các bước triển khai')}</h3>
        <ol>{m.actions.map(x=><li key={x}><CourseText text={x}/></li>)}</ol>
        <Code code={m.commands}/>
        <h3>{t('Tiêu chí nghiệm thu')}</h3>
        <ul>{m.expected.map(x=><li key={x}><CourseText text={x}/></li>)}</ul>
        <details className="projectHints"><summary>{t('Gợi ý điều tra')}</summary><ol>{m.hints.map(x=><li key={x}><CourseText text={x}/></li>)}</ol></details>
        <div className="callout"><b>{t('Thử thách độc lập')}</b><p><CourseText text={m.challenge}/></p></div>
        {d.mode === 'Có AI' && <div className="callout stack"><b>{t('Review câu trả lời của AI')}</b>
          <p><CourseText text="Hỏi AI về giả định, phản ví dụ và nguồn chính thức. Tự kiểm trước khi chấp nhận patch; không gửi log riêng."/></p>
          <CopyText text={'Review '+p.id.toUpperCase()+' / '+m.title+'. Hỏi tôi contract, giả định, một phép đo phân biệt hai giả thuyết và negative test. Không viết lời giải. Dùng source đúng tag và chờ bằng chứng đã ẩn dữ liệu riêng.'}/>
        </div>}
        <div className="projectEvidence stack">
          <h3>{t('Bằng chứng thực hiện')} <small>· {m.tier}</small></h3>
          <ul>{m.evidence.map(x=><li key={x}><CourseText text={x}/></li>)}</ul>
          <p className="sub">{t('Tự ghi kết quả sau khi thực hiện. Sửa bằng chứng sẽ đưa kết quả về Chưa chạy. Không dùng kết quả HOST thay cho GUEST hoặc HW.')}</p>
          <label>{t('Dự đoán')}<textarea aria-label={t('Dự đoán')} rows={3} value={record.prediction} onChange={e=>change('prediction',e.target.value)} /></label>
          <label>{t('Kết quả thực tế')}<textarea aria-label={t('Kết quả thực tế')} rows={4} value={record.actual} onChange={e=>change('actual',e.target.value)} /></label>
          <label>{t('Artifact / log kiểm chứng')}<textarea aria-label={t('Artifact / log kiểm chứng')} rows={3} value={record.artifact} onChange={e=>change('artifact',e.target.value)} /></label>
          <label>{t('RCA, giới hạn và bước tiếp')}<textarea aria-label={t('RCA, giới hạn và bước tiếp')} rows={3} value={record.reflection} onChange={e=>change('reflection',e.target.value)} /></label>
          <div className="flex wrap">
            <button className="primary" disabled={!hasEvidence(record) || record.tier !== m.tier} onClick={()=>mark('PASS')}>{t('Xác nhận đạt mốc')}</button>
            <button disabled={!record.actual.trim()} onClick={()=>mark('FAIL')}>{t('Ghi chưa đạt')}</button>
            {record.status !== 'NOT_RUN' && <button onClick={()=>mark('NOT_RUN')}>{t('Đặt về chưa chạy')}</button>}
          </div>
          <small>{t('Trạng thái')}: {t(labels[status])} · {t('Tự đánh giá, không phải chứng nhận kỹ thuật.')}</small>
        </div>
      </div>}
    </section>
  )
}
export function Projects({ id }: { id: string }) {
  const { t } = useLocale()
  const { d } = useStore()
  const p = projectById(id)
  if (id && !p) return <Page title={t('Không tìm thấy trang')}><Link to="/du-an">{t('Dự án thực chiến')}</Link></Page>
  if (!p) {
    const all = projects.map(p=>projectCompletion(p,d.projectWork))
    const passed = all.reduce((n,x)=>n+x.passed,0), total = all.reduce((n,x)=>n+x.total,0)
    return <Page title={t('Dự án thực chiến')} info={t('Từ bài học đến hồ sơ kỹ thuật có thể tái lập. Năm dự án theo lộ trình, không tự đánh dấu hoàn thành.') } action={<DownloadLabs/>}>
      <section className="panel pad projectHero stack">
        <div className="row"><div><h2>{t('Lộ trình thực hành P1–P5')}</h2><p className="sub">{t('Mốc đã ghi bằng chứng')}: {passed}/{total}</p></div><FolderKanban/></div>
        <Meter value={total ? Math.round(100*passed/total) : 0}/>
        <p>{t('Làm trên Linux/WSL2 hoặc VM riêng. HOST là kết quả chạy code trên máy học; GUEST và HW cần phép kiểm riêng. Dữ liệu dự án được lưu trong bản sao JSON của ứng dụng.')}</p>
      </section>
      <div className="projectCards">{projects.map(p=>{
        const progress=projectCompletion(p,d.projectWork)
        return <article key={p.id} className="panel pad stack projectCard">
          <div className="row"><span className="projectID">{p.id.toUpperCase()}</span><small className="flex"><Clock/>{p.milestones.reduce((n,m)=>n+m.hours,0)} {t('giờ')}</small></div>
          <h2><CourseText text={p.title}/></h2><p><CourseText text={p.summary}/></p>
          <small><CourseText text={p.prerequisite}/></small>
          <Meter value={progress.percent}/><small>{progress.passed}/{progress.total} {t('mốc đã đạt')}</small>
          <Link className="button" to={'/du-an/'+p.id}>{t('Mở dự án')}</Link>
        </article>
      })}</div>
      <div className="panel pad stack"><h2>{t('Kiểm thử host từ gói mã')}</h2><p>{t('Chạy lệnh trong thư mục đã giải nén. Không chạy code trên hosting; report được tạo trên máy của bạn.')}</p><Code code="python3 labs/projects/check.py all --report all-host-run.json"/></div>
    </Page>
  }
  const progress = projectCompletion(p,d.projectWork)
  return <Page key={p.id} title={<>{p.id.toUpperCase()} · <CourseText text={p.title}/></>} action={<Link className="button" to="/du-an">{t('Về danh sách dự án')}</Link>}>
    <div className="panel pad stack projectOverview">
      <p><CourseText text={p.summary}/></p>
      <div className="row wrap"><small><CourseText text={p.prerequisite}/></small><Mode/></div>
      <Meter value={progress.percent}/><div className="row wrap"><small>{progress.passed}/{progress.total} {t('mốc đã đạt')} · {t('Tự đánh giá, không phải chứng nhận kỹ thuật.')}</small>
        <button onClick={()=>download(p.id+'-portfolio.md',projectReport(p,d.projectWork))}><Download/>{t('Xuất báo cáo Markdown')}</button>
      </div>
      <p><b>{t('Sản phẩm cuối')}</b> · <CourseText text={p.outcome}/></p>
      <div className="flex wrap"><DownloadLabs/><a href={'#'+(progress.next?.id ?? p.milestones[0].id)} onClick={(e)=>{e.preventDefault();document.getElementById(progress.next?.id ?? p.milestones[0].id)?.scrollIntoView({behavior:'smooth',block:'start'})}} className="button"><ListChecks/>{t('Đến mốc tiếp theo')}</a></div>
    </div>
    <div className="projectLayout">
      <article className="panel pad prose projectGuide"><MD text={p.guide} course/></article>
      <aside className="projectSide"><div className="panel pad stack"><h2>{t('Mốc triển khai')}</h2>{p.milestones.map(m=><a key={m.id} className="projectAnchor" href={'#'+m.id} onClick={e=>{e.preventDefault();document.getElementById(m.id)?.scrollIntoView({behavior:'smooth',block:'start'})}}>{validPass(m,d.projectWork[m.id]) ? '✓ ' : ''}<CourseText text={m.title}/><small>{m.tier}</small></a>)}</div></aside>
    </div>
    <section className="projectWork stack"><h2>{t('Mốc triển khai và bằng chứng')}</h2><p className="sub">{t('Đọc hướng dẫn, dự đoán rồi chạy. Mỗi mốc có một phạm vi xác minh; chưa thực hiện thì ghi Chưa chạy.')}</p>
      {p.milestones.map(m=><MilestonePanel key={m.id} m={m} p={p} initialOpen={m.id === progress.next?.id}/>)}
    </section>
    <section className="panel pad stack"><h2>{t('Tài liệu chính thức')}</h2>
      {p.resources.map(([label,url])=><a key={url} href={url} target="_blank" rel="noreferrer">{label}</a>)}
      <div className="flex"><Terminal/><small>{t('Không gửi log hoặc dữ liệu học tập tới server.')}</small></div>
    </section>
  </Page>
}

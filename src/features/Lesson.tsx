import { CourseText, useLocale } from '../lib/locale'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bookmark, BookOpen, Focus, List, NotebookPen, Minus, Plus, PanelLeft } from 'lucide-react'
import { allLabs, modules, num, ready, weeks, type Module, type Week } from '../content'
import { emptyLab, emptyReading, fields, type Work } from '../lib/data'
import { useStore } from '../lib/store'
import {
  Checks,
  Code,
  CopyText,
  DownloadLabs,
  IconButton,
  MD,
  Meter,
  Modal,
  Mode,
  Terms,
  Page,
} from '../components/common'
import { Video } from './Roadmap'
import { createNote } from './Notebook'
import { chunks, sectionChunk, localizedSections } from '../lib/study'
import { englishLessons } from '../content/english'
import { StudyOverview, ChunkNav, QuickRecall, SectionSearch, SectionStatus } from './StudyTools'
const mindset = [
  'Cơ chế này giải quyết vấn đề gì? Nếu bỏ nó thì ca nào hỏng đầu tiên?',
  'Lần theo một thao tác từ ứng dụng tới vùng nhớ. Trạng thái nào được chia sẻ?',
  'Bạn đã giả định điều gì về độ dài, quyền sở hữu và môi trường chạy?',
  'Nếu không có AI, bạn sẽ tra mục nào trong tài liệu và đặt phép đo ở đâu?',
  'Thiết kế một phép thử chỉ thay đổi một biến. Kết quả nào sẽ bác bỏ giả thuyết?',
  'Khi review bản sửa của AI, bạn sẽ viết test nào để bắt câu trả lời có vẻ đúng?',
  'Trên board thật, điều gì thay đổi về timing, bus hoặc dung lượng? Một senior sẽ đánh đổi điều gì?',
]
function AI({ m }: { m: Module }) {
  const { t, lang } = useLocale()

  const englishReview = lang === 'en' && t(m.ai) !== m.ai
  const prompt = englishReview ? 'Act as a Linux reviewer. Do not write the fix for me. Ask about my assumptions, request a measurement that distinguishes two hypotheses, suggest authoritative documentation, and identify an overlooked boundary case. Wait for redacted logs before concluding.\n' + t(m.ai) :
    'Đóng vai reviewer Linux. Không viết hộ bản sửa. Với tình huống sau, hỏi tôi về giả định, yêu cầu một phép đo phân biệt hai giả thuyết, gợi ý tài liệu gốc và chỉ ra ca biên tôi bỏ sót. Chờ log đã ẩn dữ liệu nhạy cảm trước khi kết luận.\n' +
    m.ai
  return (
    <div className="callout stack">
      <b>{t('Review câu trả lời của AI')}</b>
      <div>
        <CourseText text={m.ai} />
      </div>
      <div>
        <CourseText text={prompt} />
      </div>
      <CopyText text={prompt} label={lang === 'en' ? (englishReview ? 'Copy English prompt' : 'Copy original Vietnamese prompt') : undefined} />
      <small>
        {t(
          'Chỉ chia sẻ ví dụ tối giản. Ghi dự đoán, xác nhận ở tài liệu gốc, chạy test phản ví dụ và lưu bằng chứng. Ứng dụng không gửi dữ liệu đến AI.',
        )}
      </small>
    </div>
  )
}
function Diagram({ m }: { m: Module }) {
  const [index, set] = useState(0)
  return (
    <div className="diagram">
      <div>
        {m.diagram.map(([name], i) => (
          <button key={name} onClick={() => set(i)} aria-pressed={index === i}>
            <CourseText text={name} />
          </button>
        ))}
      </div>
      <p aria-live="polite">
        <CourseText text={m.diagram[index][1]} />
      </p>
    </div>
  )
}
export function Lesson({
  w,
  m,
  focus,
  toggleFocus,
}: {
  w: Week
  m: Module
  focus: boolean
  toggleFocus: () => void
}) {
  const { t, lang } = useLocale()

  const { d, set, notify } = useStore(),
    go = useNavigate(),
    p = d.progress[w.id] ?? emptyReading
  const [modal, show] = useState('')
  const initial = useRef(p.y)
  const [percent, read] = useState(p.percent)
  const [activeSection, setActiveSection] = useState(0)
  const english = lang === 'en' ? englishLessons[w.id] : undefined
  const markdown = useMemo(() => localizedSections(m.markdown, english), [m.markdown, english])
  const groups = useMemo(() => chunks(markdown), [markdown])
  const [paged, setPaged] = useState(false)
  const pagedRef = useRef(false)
  const [chunk, setChunk] = useState(() => Math.max(0,groups.findIndex(g=>g.key===d.lessonStudy[w.id]?.chunk)))
  const pending = useRef<number | null>(null)
  const visible = (i:number) => !paged || (i>=groups[chunk].start && i<=groups[chunk].end)
  const choose = (n:number) => {
    if (n<0 || n>=groups.length) return
    setChunk(n)
    set((prev)=>({lessonStudy:{...prev.lessonStudy,[w.id]:{...(prev.lessonStudy[w.id]??{sections:{},chunk:'intro'}),chunk:groups[n].key}}}))
  }
  function jump(i:number) {
    show('')
    if(paged) {
      const n=sectionChunk(groups,i)
      if(n!==chunk){pending.current=i;choose(n);return}
    }
    requestAnimationFrame(()=>document.getElementById('section-'+i)?.scrollIntoView())
  }
  function chooseChunk(n:number){
    if(n<0||n>=groups.length)return
    if(n===chunk){jump(groups[n].start);return}
    pending.current=groups[n].start;choose(n)
  }
  function toggleView(){
    if(paged){
      pagedRef.current=false
      setPaged(false)
      pending.current=activeSection
    } else {
      pagedRef.current=true
      setPaged(true)
      // A saved group is intentional; otherwise continue near the current heading.
      const target=d.lessonStudy[w.id]?.chunk?chunk:sectionChunk(groups,activeSection)
      choose(target)
      pending.current=groups[target].start
    }
  }
  useLayoutEffect(()=>{
    if(pending.current===null)return
    const i=pending.current;pending.current=null
    requestAnimationFrame(()=>document.getElementById('section-'+i)?.scrollIntoView())
  },[chunk,paged])
  const record = (v: Partial<typeof p>) =>
    set((prev) => ({
      progress: { ...prev.progress, [w.id]: { ...(prev.progress[w.id] ?? emptyReading), ...v } },
    }))
  useLayoutEffect(() => {
    set((prev) => ({
      last: w.id,
      progress: { ...prev.progress, [w.id]: prev.progress[w.id] ?? emptyReading },
    }))
    let live = true
    const restore = () => {
      if (!live || pagedRef.current) return
      window.scrollTo(0, initial.current)
    }
    restore()
    document.fonts.ready.then(restore)
    let timer = 0,
      save = () => {}
    function update() {
      const y = Math.max(0, window.scrollY),
        progress = Math.min(
          100,
          Math.round((100 * y) / Math.max(1, document.documentElement.scrollHeight - innerHeight)),
        )
      if (!pagedRef.current) read(progress)
      const headings = document.querySelectorAll<HTMLElement>('article.prose h2[id^="section-"]')
      let current = 0
      headings.forEach((heading) => {
        if (heading.getClientRects().length && heading.getBoundingClientRect().top <= 120) current = Number(heading.id.slice(8))
      })
      setActiveSection(current)
      if (pagedRef.current) return
      clearTimeout(timer)
      save = () => {
        record({ y, percent: progress })
        timer = 0
      }
      timer = window.setTimeout(save, 180)
    }
    window.addEventListener('scroll', update)
    const flush = () => {
      if (timer) {
        clearTimeout(timer)
        save()
      }
    }
    window.addEventListener('pagehide', flush)
    return () => {
      live = false
      flush()
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('scroll', update)
    }
    // Only restore on entry. The route is keyed by stable lesson ID.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.id])
  const sections = [
    'Mục tiêu và điều kiện',
    ...markdown.map((s) => s.title),
    'Sơ đồ cơ chế',
    'Engineering Mindset – Tư duy kỹ sư',
    'Lab và thử thách',
    'Câu hỏi phỏng vấn',
    'Quiz và flashcard',
    'Tài liệu gốc',
    'Video tham khảo (tùy chọn)',
    'Tự kiểm tra',
  ]
  const block = (i: number) => 'section-' + i
  const toc = (
    <nav className="toc" aria-label={t('Mục lục')}>
      {sections.map((s, i) => (
        <button
          key={s}
          aria-current={activeSection === i ? 'location' : undefined}
          onClick={() => jump(i)}
        >
          <CourseText text={s} />
        </button>
      ))}
    </nav>
  )
  const index = weeks.indexOf(w),
    next = weeks[index + 1],
    prev = weeks[index - 1],
    base = markdown.length + 1
  const link = (x: Week) => (modules[x.id] ? '/bai/' + x.id : '/lo-trinh/' + x.id)
  const notes = d.notes.filter((n) => n.lesson === w.id)
  return (
    <>
      <div className="readerBar">
        <div className="flex">
          <IconButton label={t('Chương trình học')} onClick={() => show('Chương trình học')}>
            <PanelLeft />
          </IconButton>
          <IconButton label={t('Mục lục')} onClick={() => show('Mục lục')}>
            <List />
          </IconButton>
          <Mode />
        </div>
        <div className="flex">
          <IconButton label={t('Giảm cỡ chữ')} onClick={() => set({ font: Math.max(15, d.font - 1) })}>
            <Minus />
          </IconButton>
          <small>{d.font}</small>
          <IconButton label={t('Tăng cỡ chữ')} onClick={() => set({ font: Math.min(24, d.font + 1) })}>
            <Plus />
          </IconButton>
          <IconButton
            label={p.saved ? t('Bỏ đánh dấu') : t('Đánh dấu')}
            active={p.saved}
            onClick={() => {
              record({ saved: !p.saved })
              notify(p.saved ? t('Đã bỏ dấu') : t('Đã lưu trong Sổ tay'))
            }}
          >
            <Bookmark fill={p.saved ? 'currentColor' : 'none'} />
          </IconButton>
          <IconButton label={t('Ghi chú')} onClick={() => show('Ghi chú')}>
            <NotebookPen />
          </IconButton>
          <IconButton
            label={focus ? t('Thoát tập trung') : t('Tập trung')}
            active={focus}
            onClick={toggleFocus}
          >
            <Focus />
          </IconButton>
        </div>
        <Meter value={paged ? Math.round((chunk+1)/groups.length*100) : percent} />
      </div>
      <div className="reader">
        <article className="prose" style={{ fontSize: d.font + 'px' }}>
          <div className="eyebrow">
            {t('Bài ')}
            {num(w)} · {t(w.level)} · {w.hours}
            {t(' giờ')}
          </div>
          <h1>{t(w.title)}</h1>
          <p>
            <CourseText text={m.summary} />
          </p>
          {m.sample && (
            <aside className="callout stack" aria-label={t('Bài mẫu chuyên sâu')}>
              <strong>{t('Bài mẫu chuyên sâu · mở trước lộ trình')}</strong>
              <span>
                {t(
                  'Đọc trước để làm quen với cơ chế. Các bài tiên quyết và các bước thực hành kernel vẫn cần học và kiểm chứng theo lộ trình.',
                )}
              </span>
              <div className="flex">
                {w.requires.map((id) => (
                  <Link key={id} to={modules[id] ? '/bai/' + id : '/lo-trinh/' + id}>
                    {t(weeks.find((item) => item.id === id)?.title ?? '')}
                    {!modules[id] && ' (Coming Soon)'}
                  </Link>
                ))}
              </div>
            </aside>
          )}
          <StudyOverview id={w.id} sections={markdown} groups={groups} paged={paged} chunk={chunk} select={chooseChunk} onToggle={toggleView} onSearch={()=>show('Tìm trong bài')} onJump={jump}/>
          {paged&&<ChunkNav chunk={chunk} total={groups.length} choose={chooseChunk}/>}
          <div hidden={!visible(0)}>
          <h2 id={block(0)}>{t(sections[0])}</h2>
          <ul>
            {m.objectives.map((s) => (
              <li key={s}>
                <CourseText text={s} />
              </li>
            ))}
          </ul>
          <p>
            {t('Kiến thức cần có · ')}
            <CourseText text={w.prereq} />
          </p>
          <Terms week={w} />
          <details className="panel pad syllabus">
            <summary>
              {t('Phạm vi kiến thức cần nắm (')}
              {w.knowledge.length}
              {t(' nhóm)')}
            </summary>
            <ul>
              {w.knowledge.map((topic) => (
                <li key={topic}>
                  <CourseText text={topic} />
                </li>
              ))}
            </ul>
          </details>
          <p className="sub">
            {t(
              'Đọc từng phần theo mục lục. Tự giải thích cơ chế và dự đoán ví dụ trước khi thực hành. Video ở cuối bài là tài liệu bổ trợ.',
            )}
          </p>
          </div>
          {markdown.map((entry, i) => (
            <section className="lessonSection" key={entry.key} hidden={!visible(i+1)}>
              <h2 id={block(i + 1)}>
                <CourseText text={entry.title} />
              </h2>
              <MD text={entry.body} course={!english} />
              <SectionStatus id={w.id} section={entry}/>
            </section>
          ))}
          <div hidden={!visible(base)}>
          <h2 id={block(base)}>{t('Sơ đồ cơ chế')}</h2>
          <p>{t('Chọn từng khối để lần theo dữ liệu.')}</p>
          <Diagram m={m} />
          <h2 id={block(base + 1)}>{t(sections[base + 1])}</h2>
          <ol>
            {mindset.map((s) => (
              <li key={s}>
                <CourseText text={s} />
              </li>
            ))}
          </ol>
          <Link to={'/lo-trinh/' + w.id}>{t('Xem 6 buổi thực hành trong tuần')}</Link>
          {d.mode !== 'Có AI' && (
            <p>
              <CourseText text={m.ai} />
            </p>
          )}
          {d.mode === 'Có AI' && <AI m={m} />}
          <h2 id={block(base + 2)}>{t('Lab và thử thách')}</h2>
          <div className="stack">
            {allLabs
              .filter((l) => l.lesson === w.id)
              .map((l) => (
                <Link key={l.id} to={'/lab/' + l.id}>
                  {l.solo ? t('Thử thách') : 'Lab'} · <CourseText text={l.title} /> ({l.minutes}
                  {t(' phút)')}
                </Link>
              ))}
          </div>
          <h2 id={block(base + 3)}>{t('Câu hỏi phỏng vấn')}</h2>
          <ol>
            {m.interviews.map((q) => (
              <li key={q}>
                <CourseText text={q} />
              </li>
            ))}
          </ol>
          <h2 id={block(base + 4)}>{t('Quiz và flashcard')}</h2>
          <QuickRecall m={m}/>
          <div className="flex">
            <Link className="button" to={'/quiz/' + w.id}>
              {m.quiz.length}
              {t(' câu hỏi')}
            </Link>
            <Link className="button" to={'/the/' + w.id}>
              {m.cards.length}
              {t(' thẻ ôn tập')}
            </Link>
          </div>
          <h2 id={block(base + 5)} data-official-references="true">
            {t('Tài liệu gốc')}
          </h2>
          <ul>
            {m.resources.map(([label, url]) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  <CourseText text={label} />
                </a>
              </li>
            ))}
          </ul>
          <h2 id={block(base + 6)}>{t('Video tham khảo (tùy chọn)')}</h2>
          <details className="panel pad">
            <summary>{t('Xem video liên quan và mốc tham khảo')}</summary>
            <Video week={w} embed />
          </details>
          <h2 id={block(base + 7)}>{t('Tự kiểm tra')}</h2>
          <Checks
            items={m.check}
            values={p.checks}
            onChange={(checks) => record({ checks, done: p.done && checks.length === m.check.length })}
          />
          <button
            className="primary space"
            disabled={!m.check.every((_, i) => p.checks.includes(i))}
            onClick={() => {
              record({ done: !p.done })
              notify(p.done ? t('Đã mở lại bài') : t('Đã hoàn thành bài học'))
            }}
          >
            {p.done ? t('Mở lại bài') : t('Hoàn thành bài học')}
          </button>
          <p>
            <small>
              {t('Xác nhận kiến thức sau khi tự đối chiếu. Điểm quiz và lab được theo dõi riêng.')}
            </small>
          </p>
          <div className="row wrap space">
            {prev && (
              <Link to={link(prev)}>
                {t('Bài trước · ')}
                {t(prev.title)}
              </Link>
            )}
            {next && (
              <Link to={link(next)}>
                {t('Tiếp theo · ')}
                {t(next.title)}
                {!modules[next.id] ? ' (Coming Soon)' : ''}
              </Link>
            )}
          </div>
          </div>
          {paged&&<ChunkNav chunk={chunk} total={groups.length} choose={chooseChunk}/>}
        </article>
        {!focus && (
          <aside className="tocSide">
            <h3>{t('Trong bài này')}</h3>
            {toc}
          </aside>
        )}
      </div>
      {modal && (
        <Modal title={t(modal)} close={() => show('')}>
          {modal === 'Mục lục' ? (
            toc
          ) : modal === 'Tìm trong bài' ? (
            <SectionSearch sections={markdown} go={jump}/>
          ) : modal === 'Ghi chú' ? (
            <>
              <button
                className="primary"
                onClick={() => {
                  const n = createNote(w.id, w.title)
                  set({ notes: [n, ...d.notes] })
                  go('/so-tay/' + n.id)
                }}
              >
                {t('Ghi chú mới')}
              </button>
              {notes.map((n) => (
                <Link key={n.id} to={'/so-tay/' + n.id}>
                  {n.title || t('Không tiêu đề')}
                </Link>
              ))}
            </>
          ) : (
            weeks.map((x) => (
              <Link key={x.id} onClick={() => show('')} to={link(x)}>
                {num(x)} · {t(x.title)} {!modules[x.id] && '· Coming Soon'}
              </Link>
            ))
          )}
        </Modal>
      )}
    </>
  )
}
export function Labs({ id }: { id?: string }) {
  const { t } = useLocale()

  const { d, set, notify } = useStore(),
    l = allLabs.find((x) => x.id === id)
  const [hints, reveal] = useState(0),
    [solution, solve] = useState(false)
  if (!l)
    return (
      <Page
        title={t('Phòng lab')}
        info={t('Thực hành trên Linux thật. Tải gói mã nguồn, giải nén và mở thư mục tương ứng.')}
        action={<DownloadLabs />}
      >
        {ready.map((w) => (
          <div className="space panel pad" key={w.id}>
            <Link to={'/bai/' + w.id}>
              {t('Bài ')}
              {num(w)} · {t(w.title)}
            </Link>
            {allLabs
              .filter((x) => x.lesson === w.id)
              .map((x) => (
                <Link key={x.id} className="lessonRow" to={'/lab/' + x.id}>
                  <BookOpen />
                  <b>
                    <CourseText text={x.title} />
                  </b>
                  <small>
                    {d.labs[x.id]?.done
                      ? t('Đã xong')
                      : (x.solo ? t('Thử thách') : 'Lab') + ' · ' + x.minutes + t(' phút')}
                  </small>
                </Link>
              ))}
          </div>
        ))}
      </Page>
    )
  const work = d.labs[l.id] ?? emptyLab,
    mode = d.mode
  const edit = (v: Partial<Work>) => set({ labs: { ...d.labs, [l.id]: { ...work, ...v } } })
  const input = (name: string) => (
    <label key={name}>
      {t(name)}
      <textarea
        rows={2}
        value={work.fields[name] ?? ''}
        onChange={(e) =>
          edit({
            fields: { ...work.fields, [name]: e.target.value },
            done: work.done && !(name === fields[2] && !e.target.value.trim()),
          })
        }
      />
    </label>
  )
  const locked = mode === 'Tự lập' && !work.fields[fields[0]]?.trim()
  const ok =
    !locked &&
    l.criteria.every((_, i) => work.checks.includes(i)) &&
    !!work.fields[fields[2]]?.trim() &&
    (mode !== 'Có AI' || !!work.fields[fields[7]]?.trim())
  return (
    <Page
      title={<CourseText text={l.title} />}
      info={(l.solo ? t('Thử thách độc lập') : t('Lab hướng dẫn')) + ' · ' + l.minutes + t(' phút')}
      action={<Mode />}
    >
      <div className="narrow stack">
        <div className="panel pad stack">
          <Link to={'/bai/' + l.lesson}>{t('Về bài học')}</Link>
          <h2>
            <CourseText text={l.goal} />
          </h2>
          <span>
            <CourseText text={l.env} />
            <br />
            <CourseText text={l.tools} />
          </span>
          <DownloadLabs />
          {mode === 'Có AI' && <AI m={modules[l.lesson]!} />}
          <p>
            {t('Ghi điều bạn nghĩ sẽ xảy ra và cách kiểm tra trước khi xem lệnh.')}{' '}
            {mode === 'Tự lập' ? t('Cần dự đoán để mở thí nghiệm. Hãy đọc tài liệu gốc trước.') : ''}
          </p>
          {input(fields[0])}
        </div>
        {!locked && (
          <>
            <section className="panel pad stack">
              <h2>{t('Thực hành trên Linux')}</h2>
              <ol>
                {l.steps.map((s) => (
                  <li key={s}>
                    <CourseText text={s} />
                  </li>
                ))}
              </ol>
              <Code code={l.commands} />
              <details>
                <summary>{t('Đối chiếu kết quả dự kiến')}</summary>
                <p>
                  <CourseText text={l.expected} />
                </p>
                <p>
                  <CourseText text={l.why} />
                </p>
              </details>
              <details>
                <summary>{t('Lỗi thường gặp và cách debug')}</summary>
                <p>
                  <CourseText text={l.pitfall} />
                </p>
                <p>
                  <CourseText text={l.debug} />
                </p>
              </details>
              {mode !== 'Tự lập' &&
                l.hints.slice(0, hints).map((h, i) => (
                  <div className="callout" key={h}>
                    {t('Gợi ý ')}
                    {i + 1} · <CourseText text={h} />
                  </div>
                ))}
              <div className="flex">
                {mode !== 'Tự lập' && hints < l.hints.length && (
                  <button onClick={() => reveal(hints + 1)}>
                    {t('Gợi ý ')}
                    {hints + 1}/{l.hints.length}
                  </button>
                )}
                {(mode === 'Tự lập' || hints >= l.hints.length) && (
                  <button onClick={() => solve(!solution)}>
                    {solution ? t('Ẩn') : 'Xem'}
                    {t(' lời giải')}
                  </button>
                )}
              </div>
              {solution && (
                <div className="callout">
                  <CourseText text={l.solution} />
                </div>
              )}
              <b>{t('Thử thêm')}</b>
              <CourseText text={l.extra} />
            </section>
            <section className="panel pad stack">
              <h2>{t('Nhật ký thí nghiệm')}</h2>
              <small>
                {t('Tự lưu trên máy này. Cần ghi kết quả thực tế và đánh dấu các tiêu chí')}
                {mode === 'Có AI' ? t(' kèm bằng chứng kiểm chứng') : ''}.
              </small>
              {fields.slice(1).map(input)}
              <Checks
                items={l.criteria}
                values={work.checks}
                onChange={(checks) => edit({ checks, done: false })}
              />
              <div className="flex">
                <button
                  className="primary"
                  disabled={!ok && !work.done}
                  onClick={() => {
                    edit({ done: !work.done })
                    notify(work.done ? t('Đã mở lại') : t('Đã lưu kết quả'))
                  }}
                >
                  {work.done ? t('Mở lại lab') : t('Hoàn thành lab')}
                </button>
                <Link to="/lab">{t('Tất cả lab')}</Link>
              </div>
            </section>
          </>
        )}
      </div>
    </Page>
  )
}

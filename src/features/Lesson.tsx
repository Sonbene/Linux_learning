import { useLayoutEffect, useRef, useState } from 'react'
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
  const prompt =
    'Đóng vai reviewer Linux. Không viết hộ bản sửa. Với tình huống sau, hỏi tôi về giả định, yêu cầu một phép đo phân biệt hai giả thuyết, gợi ý tài liệu gốc và chỉ ra ca biên tôi bỏ sót. Chờ log đã ẩn dữ liệu nhạy cảm trước khi kết luận.\n' +
    m.ai
  return (
    <div className="callout stack">
      <b>Review câu trả lời của AI</b>
      <div>{m.ai}</div>
      <div>{prompt}</div>
      <CopyText text={prompt} />
      <small>
        Chỉ chia sẻ ví dụ tối giản. Ghi dự đoán, xác nhận ở tài liệu gốc, chạy test phản ví dụ và lưu
        bằng chứng. Ứng dụng không gửi dữ liệu đến AI.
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
            {name}
          </button>
        ))}
      </div>
      <p aria-live="polite">{m.diagram[index][1]}</p>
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
  const { d, set, notify } = useStore(),
    go = useNavigate(),
    p = d.progress[w.id] ?? emptyReading
  const [modal, show] = useState('')
  const initial = useRef(p.y)
  const [percent, read] = useState(p.percent)
  const [activeSection, setActiveSection] = useState(0)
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
      if (!live) return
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
      read(progress)
      const headings = document.querySelectorAll<HTMLElement>('article.prose h2[id^="section-"]')
      let current = 0
      headings.forEach((heading, i) => {
        if (heading.getBoundingClientRect().top <= 120) current = i
      })
      setActiveSection(current)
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
  const markdown = m.markdown
    .split(/^## /m)
    .filter(Boolean)
    .map((part) => {
      const [title, ...body] = part.split('\n')
      return { title, body: body.join('\n') }
    })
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
    <nav className="toc" aria-label="Mục lục">
      {sections.map((s, i) => (
        <button
          key={s}
          aria-current={activeSection === i ? 'location' : undefined}
          onClick={() => {
            show('')
            requestAnimationFrame(() => document.getElementById(block(i))?.scrollIntoView())
          }}
        >
          {s}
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
          <IconButton label="Chương trình học" onClick={() => show('Chương trình học')}>
            <PanelLeft />
          </IconButton>
          <IconButton label="Mục lục" onClick={() => show('Mục lục')}>
            <List />
          </IconButton>
          <Mode />
        </div>
        <div className="flex">
          <IconButton label="Giảm cỡ chữ" onClick={() => set({ font: Math.max(15, d.font - 1) })}>
            <Minus />
          </IconButton>
          <small>{d.font}</small>
          <IconButton label="Tăng cỡ chữ" onClick={() => set({ font: Math.min(24, d.font + 1) })}>
            <Plus />
          </IconButton>
          <IconButton
            label={p.saved ? 'Bỏ đánh dấu' : 'Đánh dấu'}
            active={p.saved}
            onClick={() => {
              record({ saved: !p.saved })
              notify(p.saved ? 'Đã bỏ dấu' : 'Đã lưu trong Sổ tay')
            }}
          >
            <Bookmark fill={p.saved ? 'currentColor' : 'none'} />
          </IconButton>
          <IconButton label="Ghi chú" onClick={() => show('Ghi chú')}>
            <NotebookPen />
          </IconButton>
          <IconButton
            label={focus ? 'Thoát tập trung' : 'Tập trung'}
            active={focus}
            onClick={toggleFocus}
          >
            <Focus />
          </IconButton>
        </div>
        <Meter value={percent} />
      </div>
      <div className="reader">
        <article className="prose" style={{ fontSize: d.font + 'px' }}>
          <div className="eyebrow">
            Bài {num(w)} · {w.level} · {w.hours} giờ
          </div>
          <h1>{w.title}</h1>
          <p>{m.summary}</p>
          {m.sample && (
            <aside className="callout stack" aria-label="Bài mẫu chuyên sâu">
              <strong>Bài mẫu chuyên sâu · mở trước lộ trình</strong>
              <span>
                Đọc trước để làm quen với cơ chế. Các bài tiên quyết và các bước thực hành kernel vẫn cần
                học và kiểm chứng theo lộ trình.
              </span>
              <div className="flex">
                {w.requires.map((id) => (
                  <Link key={id} to={modules[id] ? '/bai/' + id : '/lo-trinh/' + id}>
                    {weeks.find((item) => item.id === id)?.title}
                    {!modules[id] && ' (Coming Soon)'}
                  </Link>
                ))}
              </div>
            </aside>
          )}
          <h2 id={block(0)}>{sections[0]}</h2>
          <ul>
            {m.objectives.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <p>Kiến thức cần có · {w.prereq}</p>
          <Terms week={w} />
          <details className="panel pad syllabus">
            <summary>Phạm vi kiến thức cần nắm ({w.knowledge.length} nhóm)</summary>
            <ul>
              {w.knowledge.map((topic) => (
                <li key={topic}>{topic}</li>
              ))}
            </ul>
          </details>
          <p className="sub">
            Đọc từng phần theo mục lục. Tự giải thích cơ chế và dự đoán ví dụ trước khi thực hành. Video
            ở cuối bài là tài liệu bổ trợ.
          </p>
          {markdown.map(({ title, body }, i) => (
            <section key={title}>
              <h2 id={block(i + 1)}>{title}</h2>
              <MD text={body} />
            </section>
          ))}
          <h2 id={block(base)}>Sơ đồ cơ chế</h2>
          <p>Chọn từng khối để lần theo dữ liệu.</p>
          <Diagram m={m} />
          <h2 id={block(base + 1)}>{sections[base + 1]}</h2>
          <ol>
            {mindset.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <Link to={'/lo-trinh/' + w.id}>Xem 6 buổi thực hành trong tuần</Link>
          {d.mode !== 'Có AI' && <p>{m.ai}</p>}
          {d.mode === 'Có AI' && <AI m={m} />}
          <h2 id={block(base + 2)}>Lab và thử thách</h2>
          <div className="stack">
            {allLabs
              .filter((l) => l.lesson === w.id)
              .map((l) => (
                <Link key={l.id} to={'/lab/' + l.id}>
                  {l.solo ? 'Thử thách' : 'Lab'} · {l.title} ({l.minutes} phút)
                </Link>
              ))}
          </div>
          <h2 id={block(base + 3)}>Câu hỏi phỏng vấn</h2>
          <ol>
            {m.interviews.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
          <h2 id={block(base + 4)}>Quiz và flashcard</h2>
          <div className="flex">
            <Link className="button" to={'/quiz/' + w.id}>
              {m.quiz.length} câu hỏi
            </Link>
            <Link className="button" to={'/the/' + w.id}>
              {m.cards.length} thẻ ôn tập
            </Link>
          </div>
          <h2 id={block(base + 5)}>Tài liệu gốc</h2>
          <ul>
            {m.resources.map(([label, url]) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  {label}
                </a>
              </li>
            ))}
          </ul>
          <h2 id={block(base + 6)}>Video tham khảo (tùy chọn)</h2>
          <details className="panel pad">
            <summary>Xem video liên quan và mốc tham khảo</summary>
            <Video week={w} embed />
          </details>
          <h2 id={block(base + 7)}>Tự kiểm tra</h2>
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
              notify(p.done ? 'Đã mở lại bài' : 'Đã hoàn thành bài học')
            }}
          >
            {p.done ? 'Mở lại bài' : 'Hoàn thành bài học'}
          </button>
          <p>
            <small>Xác nhận kiến thức sau khi tự đối chiếu. Điểm quiz và lab được theo dõi riêng.</small>
          </p>
          <div className="row wrap space">
            {prev && <Link to={link(prev)}>Bài trước · {prev.title}</Link>}
            {next && (
              <Link to={link(next)}>
                Tiếp theo · {next.title}
                {!modules[next.id] ? ' (Coming Soon)' : ''}
              </Link>
            )}
          </div>
        </article>
        {!focus && (
          <aside className="tocSide">
            <h3>Trong bài này</h3>
            {toc}
          </aside>
        )}
      </div>
      {modal && (
        <Modal title={modal} close={() => show('')}>
          {modal === 'Mục lục' ? (
            toc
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
                Ghi chú mới
              </button>
              {notes.map((n) => (
                <Link key={n.id} to={'/so-tay/' + n.id}>
                  {n.title || 'Không tiêu đề'}
                </Link>
              ))}
            </>
          ) : (
            weeks.map((x) => (
              <Link key={x.id} onClick={() => show('')} to={link(x)}>
                {num(x)} · {x.title} {!modules[x.id] && '· Coming Soon'}
              </Link>
            ))
          )}
        </Modal>
      )}
    </>
  )
}
export function Labs({ id }: { id?: string }) {
  const { d, set, notify } = useStore(),
    l = allLabs.find((x) => x.id === id)
  const [hints, reveal] = useState(0),
    [solution, solve] = useState(false)
  if (!l)
    return (
      <Page
        title="Phòng lab"
        info="Thực hành trên Linux thật. Tải gói mã nguồn, giải nén và mở thư mục tương ứng."
        action={<DownloadLabs />}
      >
        {ready.map((w) => (
          <div className="space panel pad" key={w.id}>
            <Link to={'/bai/' + w.id}>
              Bài {num(w)} · {w.title}
            </Link>
            {allLabs
              .filter((x) => x.lesson === w.id)
              .map((x) => (
                <Link key={x.id} className="lessonRow" to={'/lab/' + x.id}>
                  <BookOpen />
                  <b>{x.title}</b>
                  <small>
                    {d.labs[x.id]?.done
                      ? 'Đã xong'
                      : (x.solo ? 'Thử thách' : 'Lab') + ' · ' + x.minutes + ' phút'}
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
      {name}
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
      title={l.title}
      info={(l.solo ? 'Thử thách độc lập' : 'Lab hướng dẫn') + ' · ' + l.minutes + ' phút'}
      action={<Mode />}
    >
      <div className="narrow stack">
        <div className="panel pad stack">
          <Link to={'/bai/' + l.lesson}>Về bài học</Link>
          <h2>{l.goal}</h2>
          <span>
            {l.env}
            <br />
            {l.tools}
          </span>
          <DownloadLabs />
          {mode === 'Có AI' && <AI m={modules[l.lesson]!} />}
          <p>
            Ghi điều bạn nghĩ sẽ xảy ra và cách kiểm tra trước khi xem lệnh.{' '}
            {mode === 'Tự lập' ? 'Cần dự đoán để mở thí nghiệm. Hãy đọc tài liệu gốc trước.' : ''}
          </p>
          {input(fields[0])}
        </div>
        {!locked && (
          <>
            <section className="panel pad stack">
              <h2>Thực hành trên Linux</h2>
              <ol>
                {l.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <Code code={l.commands} />
              <details>
                <summary>Đối chiếu kết quả dự kiến</summary>
                <p>{l.expected}</p>
                <p>{l.why}</p>
              </details>
              <details>
                <summary>Lỗi thường gặp và cách debug</summary>
                <p>{l.pitfall}</p>
                <p>{l.debug}</p>
              </details>
              {mode !== 'Tự lập' &&
                l.hints.slice(0, hints).map((h, i) => (
                  <div className="callout" key={h}>
                    Gợi ý {i + 1} · {h}
                  </div>
                ))}
              <div className="flex">
                {mode !== 'Tự lập' && hints < l.hints.length && (
                  <button onClick={() => reveal(hints + 1)}>
                    Gợi ý {hints + 1}/{l.hints.length}
                  </button>
                )}
                {(mode === 'Tự lập' || hints >= l.hints.length) && (
                  <button onClick={() => solve(!solution)}>{solution ? 'Ẩn' : 'Xem'} lời giải</button>
                )}
              </div>
              {solution && <div className="callout">{l.solution}</div>}
              <b>Thử thêm</b>
              {l.extra}
            </section>
            <section className="panel pad stack">
              <h2>Nhật ký thí nghiệm</h2>
              <small>
                Tự lưu trên máy này. Cần ghi kết quả thực tế và đánh dấu các tiêu chí
                {mode === 'Có AI' ? ' kèm bằng chứng kiểm chứng' : ''}.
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
                    notify(work.done ? 'Đã mở lại' : 'Đã lưu kết quả')
                  }}
                >
                  {work.done ? 'Mở lại lab' : 'Hoàn thành lab'}
                </button>
                <Link to="/lab">Tất cả lab</Link>
              </div>
            </section>
          </>
        )}
      </div>
    </Page>
  )
}

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock3,
  Flame,
  FlaskConical,
  Layers3,
  ListChecks,
  Play,
  Target,
  Timer,
  Pencil,
  CalendarCheck2,
  ChartNoAxesColumn,
} from 'lucide-react'
import { allLabs, bank, modules, num, phases, ready, weeks } from '../content'
import { dateTime, day, duration, pct, stats, type Data } from '../lib/data'
import { useStore } from '../lib/store'
import { Empty, IconButton, Meter, Modal, Page } from '../components/common'
import Board from '../components/Board'
export function Activity({ d }: { d: Data }) {
  const now = new Date(),
    offset = (now.getDay() + 6) % 7
  const [detail, setDetail] = useState(''),
    [cursor, choose] = useState(0)
  const days = Array.from({ length: 7 * 19 }, (_, i) => i - 18 * 7 - offset)
  const active = days.filter((x) => x <= 0 && d.activity[day(x)]).length
  const month = (i: number) => Number(day(i).split('-')[1])
  const seconds = days
    .filter((x) => x <= 0 && x >= -offset)
    .reduce((sum, i) => sum + (d.activity[day(i)] || 0), 0)
  return (
    <section className="panel pad activity">
      <div className="row">
        <h2>Hoạt động học tập</h2>
        <Link title="Phân tích" to="/thong-ke">
          <ChartNoAxesColumn />
        </Link>
      </div>
      <div className="sub">
        {duration(seconds)} tuần này · {active} ngày học trên lịch
      </div>
      <div className="calendar">
        <div className="axis">
          <span>T2</span>
          <span>T4</span>
          <span>T6</span>
          <span>CN</span>
        </div>
        <div className="heat">
          {days.map((i) => {
            const date = day(i),
              v = d.activity[date] || 0,
              title = date.split('-').reverse().join('/') + ' · ' + duration(v)
            return (
              <div key={i} className="cell">
                {(i + offset) % 7 === 0 && (i === days[0] || month(i) !== month(i - 7)) && i < -6 && (
                  <span>Th {month(i)}</span>
                )}
                {i <= 0 && (
                  <button
                    type="button"
                    title={title}
                    aria-label={title}
                    data-date={i}
                    tabIndex={i === cursor ? 0 : -1}
                    onFocus={() => {
                      choose(i)
                      setDetail(title)
                    }}
                    onKeyDown={(event) => {
                      const move: Record<string, number> = {
                        ArrowUp: -1,
                        ArrowDown: 1,
                        ArrowLeft: -7,
                        ArrowRight: 7,
                      }
                      const delta = move[event.key]
                      if (delta) {
                        event.preventDefault()
                        event.currentTarget
                          .closest('.heat')
                          ?.querySelector<HTMLButtonElement>('[data-date="' + (i + delta) + '"]')
                          ?.focus()
                      }
                    }}
                    onClick={() => setDetail(title)}
                    data-level={v >= 5400 ? 4 : v >= 2700 ? 3 : v >= 900 ? 2 : v ? 1 : 0}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div className="row legend">
        <small aria-live="polite">{detail || '19 tuần gần đây'}</small>
        <div className="flex">
          Ít{' '}
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} data-level={i} />
          ))}{' '}
          Nhiều
        </div>
      </div>
    </section>
  )
}
function Goal() {
  const { d, set } = useStore(),
    [edit, show] = useState(false)
  const today = d.activity[day()] || 0,
    progress = Math.min(100, (100 * today) / (d.goal * 60))
  return (
    <section className="panel pad goal">
      <div className="row">
        <h2>Mục tiêu hôm nay</h2>
        <IconButton label="Đổi mục tiêu" onClick={() => show(true)}>
          <Pencil />
        </IconButton>
      </div>
      <div className="ringArea">
        <div className="ring">
          <svg viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="52" />
            <circle
              style={{ opacity: progress ? 1 : 0 }}
              cx="60"
              cy="60"
              r="52"
              pathLength="100"
              strokeDasharray={progress + ' 100'}
            />
          </svg>
          <div>
            <strong>{Math.floor(progress)}%</strong>
            <small>đạt được</small>
          </div>
        </div>
        <div className="stack goalInfo">
          <div>
            <span>
              <Timer />
              Thời gian học
            </span>
            <b>
              {Math.floor(today / 60)} <em>/ {d.goal} phút</em>
            </b>
          </div>
          <div>
            <span>
              <Flame />
              Chuỗi học
            </span>
            <b>
              {stats(d).streak} <em>ngày</em>
            </b>
          </div>
        </div>
      </div>
      <small>
        {progress >= 100
          ? 'Đã đạt mục tiêu hôm nay.'
          : today
            ? duration(d.goal * 60 - today) + ' nữa để đạt mục tiêu.'
            : 'Thời gian tự ghi khi bạn học và thực hành.'}
      </small>
      {edit && (
        <Modal title="Mục tiêu mỗi ngày" close={() => show(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              set({ goal: Number(new FormData(e.currentTarget).get('time')) })
              show(false)
            }}
          >
            <label>
              Số phút học mỗi ngày
              <input type="number" required name="time" min={1} max={720} defaultValue={d.goal} />
            </label>
            <button className="primary">Lưu mục tiêu</button>
          </form>
        </Modal>
      )}
    </section>
  )
}
export function Dashboard() {
  const { d } = useStore(),
    { current: w, done, finished, accuracy, topics } = stats(d)
  const m = modules[w.id]!,
    p = d.progress[w.id]
  const [now, clock] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => clock(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [])
  const cards = [...bank, ...d.cards],
    due = cards.filter((c) => d.schedule[c.id]?.due <= now),
    unseen = cards.filter((c) => !d.schedule[c.id])
  const pendingLab = allLabs.find((l) => l.lesson === w.id && !d.labs[l.id]?.done)
  const from = Math.max(0, weeks.filter((x) => x.phase === w.phase).indexOf(w) - 3)
  const weak = topics.find((t) => t.weak.length),
    total = Object.values(d.activity).reduce((a, b) => a + b, 0)
  const next = Object.values(d.schedule)
    .filter((s) => s.due > now)
    .sort((a, b) => a.due - b.due)[0]
  const phase = weeks.filter((x) => x.phase === w.phase),
    finishedPhase = phase.filter((x) => d.progress[x.id]?.done).length
  const numbers = [
    { label: 'Bài hoàn thành', value: done, unit: '/ ' + ready.length, icon: BookOpen, to: '/lo-trinh' },
    {
      label: 'Lab & thử thách',
      value: finished,
      unit: '/ ' + allLabs.length,
      icon: FlaskConical,
      to: '/lab',
    },
    {
      label: 'Độ chính xác quiz',
      value: accuracy === null ? '—' : accuracy + '%',
      unit: accuracy === null ? 'Chưa làm' : '',
      icon: ListChecks,
      to: '/quiz',
    },
    {
      label: due.length || !unseen.length ? 'Thẻ đến hạn' : 'Thẻ mới',
      value: due.length || unseen.length,
      unit: 'thẻ',
      icon: Layers3,
      to: '/the',
    },
  ]
  return (
    <Page
      title="Tổng quan"
      action={
        <div className="today flex">
          <CalendarDays />
          {new Date().toLocaleDateString('vi-VN', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </div>
      }
    >
      {ready
        .filter((item) => modules[item.id]?.sample)
        .map((item) => (
          <Link className="panel sampleLink" to={'/bai/' + item.id} key={item.id}>
            <BookOpen aria-hidden="true" />
            <div>
              <small>Bài mẫu chuyên sâu · đọc trước</small>
              <b>{item.title}</b>
            </div>
            <span className="sub">Mở bài</span>
          </Link>
        ))}
      <div className="dashGrid">
        <section className="panel hero">
          <Board />
          <div className="heroText">
            <div className="eyebrow">
              <span>Chặng {String(w.phase + 1).padStart(2, '0')}</span>
              <i /> Bài {num(w)}
            </div>
            <h2>{w.title}</h2>
            <p>{m.summary}</p>
            <div className="flex meta">
              <span>
                <Clock3 />
                {w.hours} giờ
              </span>
              <span>
                <FlaskConical />
                {m.labs.length} lab
              </span>
              <span>
                <ListChecks />
                {m.quiz.length} câu hỏi
              </span>
            </div>
            <Link className="primary button" to={'/bai/' + w.id}>
              <Play fill="currentColor" />
              {p?.done ? 'Ôn lại bài' : p ? 'Tiếp tục học' : 'Bắt đầu học'}
            </Link>
          </div>
        </section>
        <Goal />
        <div className="panel metrics">
          {numbers.map(({ label, value, unit, icon: Icon, to }) => (
            <Link to={to} key={label}>
              <span className="statIcon">
                <Icon />
              </span>
              <div>
                <span>{label}</span>
                <strong>
                  {value} <em>{unit}</em>
                </strong>
              </div>
            </Link>
          ))}
        </div>
        <section className="panel pad next">
          <div className="row">
            <h2>Tiến độ học tập</h2>
            <Link to="/lo-trinh">Xem lộ trình</Link>
          </div>
          <div className="row sub">
            <span>
              Chặng {w.phase + 1} · {phases[w.phase]}
            </span>
            <b>
              {finishedPhase}/{phase.length} bài
            </b>
          </div>
          <Meter value={pct(finishedPhase, phase.length)} />
          {phase.slice(from, from + 4).map((x) => {
            const pass = d.progress[x.id]?.done
            return (
              <Link
                className={'lessonRow ' + (x === w ? 'current' : '')}
                key={x.id}
                to={modules[x.id] ? '/bai/' + x.id : '/lo-trinh/' + x.id}
              >
                {pass ? <CheckCircle2 /> : x === w ? <Play /> : <Circle />}
                <small>{num(x)}</small>
                <b>{x.title}</b>
                <small>
                  {!modules[x.id]
                    ? 'Coming Soon'
                    : pass
                      ? 'Hoàn thành'
                      : d.progress[x.id]
                        ? d.progress[x.id].percent + '%'
                        : x === w
                          ? 'Bắt đầu'
                          : 'Chưa học'}
                </small>
              </Link>
            )
          })}
        </section>
        <Activity d={d} />
        <section className="panel pad">
          <div className="row">
            <h2>Gợi ý tiếp theo</h2>
            <Target />
          </div>
          {weak ? (
            <p>
              Xem lại phần <Link to={'/bai/' + weak.w.id}>{weak.weak[0].topic}</Link> rồi{' '}
              <Link to={'/quiz/' + weak.w.id}>thử lại câu sai</Link>.
            </p>
          ) : done === ready.length ? (
            <p>
              Ôn lại kiến thức với <Link to="/the">flashcard</Link>.
            </p>
          ) : pendingLab ? (
            <p>
              <Link to={'/lab/' + pendingLab.id}>{pendingLab.title}</Link> · {pendingLab.goal}
            </p>
          ) : (
            <p>
              <Link to={'/quiz/' + w.id}>Làm quiz</Link> để kiểm tra kiến thức sau lab.
            </p>
          )}
          <small>
            {weak
              ? 'Cần ôn ' + weak.weak.length + ' câu trong bài ' + num(weak.w)
              : 'Chưa có câu sai cần ôn.'}{' '}
            · Tổng thời gian {duration(total)}
          </small>
        </section>
        <section className="panel pad">
          <div className="row">
            <h2>Lịch ôn tập</h2>
            <CalendarCheck2 />
          </div>
          <p>
            <Link to="/the">{due.length} thẻ đến hạn</Link> · {unseen.length} thẻ mới.
          </p>
          <small>
            {next ? 'Lần ôn kế tiếp ' + dateTime(next.due) : 'Đánh giá thẻ để lên lịch lần sau.'}
          </small>
        </section>
      </div>
    </Page>
  )
}
export function Analytics() {
  const { d } = useStore(),
    { topics, answers, accuracy, finished, streak } = stats(d)
  const week = Array.from({ length: 7 }, (_, i) => day(i - 6)),
    sec = week.map((k) => d.activity[k] ?? 0)
  const wrong = ready
    .flatMap((w) =>
      modules[w.id]!.quiz.map((q) => ({
        q,
        w,
        n: d.attempts.filter((a) => a.answers[q.id] === false).length,
      })),
    )
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n)
  const seen = new Set<string>(),
    repeated = d.reviews.filter((r) => {
      const v = seen.has(r.card)
      seen.add(r.card)
      return v
    })
  return (
    <Page
      title="Thống kê"
      info="Dữ liệu trên trình duyệt này. Thời gian học dừng khi rời cửa sổ hoặc không tương tác trong 2 phút."
    >
      <div className="dashGrid analytics">
        <section className="panel pad">
          <h2>7 ngày gần nhất</h2>
          <div className="sub">
            {duration(sec.reduce((a, b) => a + b, 0))} · {sec.filter(Boolean).length}/7 ngày hoạt động ·
            chuỗi {streak} ngày
          </div>
          {week.map((k, i) => (
            <div key={k} className="dayRow">
              <small>{k.slice(5)}</small>
              <Meter value={Math.min(100, pct(sec[i], d.goal * 60))} />
              <small>{duration(sec[i])}</small>
            </div>
          ))}
        </section>
        <Activity d={d} />
      </div>
      <section className="panel pad stack space">
        <h2>Mức độ nắm vững</h2>
        <p>
          Điểm ước tính gồm 70% tỷ lệ đúng theo lần trả lời mới nhất của từng câu và 30% tỷ lệ lab cùng
          thử thách đã xác nhận. Chỉ tính sau khi trả lời đủ bộ câu hỏi. Câu tự luận do bạn tự chấm.
        </p>
        {topics.map((t) => (
          <div key={t.w.id}>
            <div className="row">
              <Link to={'/bai/' + t.w.id}>{t.w.title}</Link>
              <b>{t.mastery === null ? 'Chưa đủ dữ liệu' : t.mastery + '%'}</b>
            </div>
            <small>
              {t.seen} câu đã thử · {t.n}/{t.total} thực hành{' '}
              {t.weak.length ? '· Ôn ' + [...new Set(t.weak.map((q) => q.topic))].join(', ') : ''}
            </small>
            {t.mastery !== null && <Meter value={t.mastery} />}
          </div>
        ))}
        <p>
          Độ chính xác qua {answers.length} lượt trả lời{' '}
          <b>{accuracy === null ? '—' : accuracy + '%'}</b> · Thực hành {finished}/{allLabs.length} · Tỷ
          lệ nhớ khi ôn lại{' '}
          <b>
            {repeated.length
              ? pct(repeated.filter((x) => x.rate !== 'Again').length, repeated.length) + '%'
              : '—'}
          </b>{' '}
          ({repeated.length} lượt, bỏ lần đầu, tính mọi mức trừ Again).
        </p>
        <h2>Kiến thức theo chủ đề</h2>
        <small>
          Số câu đúng theo lần trả lời gần nhất trên tổng số câu đã thử. Chủ đề chưa làm được để trống.
        </small>
        {topics.map((t) => (
          <details key={t.w.id}>
            <summary>{t.w.title}</summary>
            {t.breakdown.map((b) => (
              <div className="row space" key={b.name}>
                <span>{b.name}</span>
                <span>{b.tried ? b.correct + ' / ' + b.tried : '—'}</span>
              </div>
            ))}
          </details>
        ))}
        <h2>Câu thường sai</h2>
        {wrong.length ? (
          wrong.map(({ q, w, n }) => (
            <Link key={q.id} to={'/quiz/' + w.id}>
              {n} lần · {q.prompt}
            </Link>
          ))
        ) : (
          <Empty>Chưa có câu sai.</Empty>
        )}
      </section>
    </Page>
  )
}

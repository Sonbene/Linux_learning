import { CourseText, useLocale } from '../lib/locale'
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
import {
  dateTime as dateLabel,
  day,
  duration as durationLabel,
  pct,
  stats,
  type Data,
} from '../lib/data'
import { useStore } from '../lib/store'
import { Empty, IconButton, Meter, Modal, Page } from '../components/common'
import Board from '../components/Board'
export function Activity({ d }: { d: Data }) {
  const { t: tr, lang } = useLocale()
  const duration = (value: number) => durationLabel(value, lang)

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
        <h2>{tr('Hoạt động học tập')}</h2>
        <Link title={tr('Phân tích')} to="/thong-ke">
          <ChartNoAxesColumn />
        </Link>
      </div>
      <div className="sub">
        {duration(seconds)}
        {tr(' tuần này · ')}
        {active}
        {tr(' ngày học trên lịch')}
      </div>
      <div className="calendar">
        <div className="axis">
          <span>{tr('T2')}</span>
          <span>{tr('T4')}</span>
          <span>{tr('T6')}</span>
          <span>{tr('CN')}</span>
        </div>
        <div className="heat">
          {days.map((i) => {
            const date = day(i),
              v = d.activity[date] || 0,
              title = date.split('-').reverse().join('/') + ' · ' + duration(v)
            return (
              <div key={i} className="cell">
                {(i + offset) % 7 === 0 && (i === days[0] || month(i) !== month(i - 7)) && i < -6 && (
                  <span>
                    {lang === 'en'
                      ? new Date(2000, month(i) - 1, 1).toLocaleString('en-US', { month: 'short' })
                      : 'Th ' + month(i)}
                  </span>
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
        <small aria-live="polite">{detail || tr('19 tuần gần đây')}</small>
        <div className="flex">
          {tr('Ít')}{' '}
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} data-level={i} />
          ))}{' '}
          {tr('Nhiều')}
        </div>
      </div>
    </section>
  )
}
function Goal() {
  const { t: tr, lang } = useLocale()
  const duration = (value: number) => durationLabel(value, lang)

  const { d, set } = useStore(),
    [edit, show] = useState(false)
  const today = d.activity[day()] || 0,
    progress = Math.min(100, (100 * today) / (d.goal * 60))
  return (
    <section className="panel pad goal">
      <div className="row">
        <h2>{tr('Mục tiêu hôm nay')}</h2>
        <IconButton label={tr('Đổi mục tiêu')} onClick={() => show(true)}>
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
            <small>{tr('đạt được')}</small>
          </div>
        </div>
        <div className="stack goalInfo">
          <div>
            <span>
              <Timer />
              {tr('Thời gian học')}
            </span>
            <b>
              {Math.floor(today / 60)}{' '}
              <em>
                / {d.goal}
                {tr(' phút')}
              </em>
            </b>
          </div>
          <div>
            <span>
              <Flame />
              {tr('Chuỗi học')}
            </span>
            <b>
              {stats(d).streak} <em>{tr('ngày')}</em>
            </b>
          </div>
        </div>
      </div>
      <small>
        {progress >= 100
          ? tr('Đã đạt mục tiêu hôm nay.')
          : today
            ? duration(d.goal * 60 - today) + tr(' nữa để đạt mục tiêu.')
            : tr('Thời gian tự ghi khi bạn học và thực hành.')}
      </small>
      {edit && (
        <Modal title={tr('Mục tiêu mỗi ngày')} close={() => show(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              set({ goal: Number(new FormData(e.currentTarget).get('time')) })
              show(false)
            }}
          >
            <label>
              {tr('Số phút học mỗi ngày')}
              <input type="number" required name="time" min={1} max={720} defaultValue={d.goal} />
            </label>
            <button className="primary">{tr('Lưu mục tiêu')}</button>
          </form>
        </Modal>
      )}
    </section>
  )
}
export function Dashboard() {
  const { t: tr, lang } = useLocale()
  const duration = (value: number) => durationLabel(value, lang)
  const dateTime = (value: number) => dateLabel(value, lang)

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
      title={tr('Tổng quan')}
      action={
        <div className="today flex">
          <CalendarDays />
          {new Date().toLocaleDateString(lang === 'en' ? 'en-US' : 'vi-VN', {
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
              <small>{tr('Bài mẫu chuyên sâu · đọc trước')}</small>
              <b>{tr(item.title)}</b>
            </div>
            <span className="sub">{tr('Mở bài')}</span>
          </Link>
        ))}
      <div className="dashGrid">
        <section className="panel hero">
          <Board />
          <div className="heroText">
            <div className="eyebrow">
              <span>
                {tr('Chặng ')}
                {String(w.phase + 1).padStart(2, '0')}
              </span>
              <i />
              {tr(' Bài ')}
              {num(w)}
            </div>
            <h2>{tr(w.title)}</h2>
            <p>
              <CourseText text={m.summary} />
            </p>
            <div className="flex meta">
              <span>
                <Clock3 />
                {w.hours}
                {tr(' giờ')}
              </span>
              <span>
                <FlaskConical />
                {m.labs.length} lab
              </span>
              <span>
                <ListChecks />
                {m.quiz.length}
                {tr(' câu hỏi')}
              </span>
            </div>
            <Link className="primary button" to={'/bai/' + w.id}>
              <Play fill="currentColor" />
              {p?.done ? tr('Ôn lại bài') : p ? tr('Tiếp tục học') : tr('Bắt đầu học')}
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
                <span>{tr(label)}</span>
                <strong>
                  {value} <em>{tr(unit)}</em>
                </strong>
              </div>
            </Link>
          ))}
        </div>
        <section className="panel pad next">
          <div className="row">
            <h2>{tr('Tiến độ học tập')}</h2>
            <Link to="/lo-trinh">{tr('Xem lộ trình')}</Link>
          </div>
          <div className="row sub">
            <span>
              {tr('Chặng ')}
              {w.phase + 1} · {tr(phases[w.phase])}
            </span>
            <b>
              {finishedPhase}/{phase.length}
              {tr(' bài')}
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
                <b>{tr(x.title)}</b>
                <small>
                  {!modules[x.id]
                    ? 'Coming Soon'
                    : pass
                      ? tr('Hoàn thành')
                      : d.progress[x.id]
                        ? d.progress[x.id].percent + '%'
                        : x === w
                          ? tr('Bắt đầu')
                          : tr('Chưa học')}
                </small>
              </Link>
            )
          })}
        </section>
        <Activity d={d} />
        <section className="panel pad">
          <div className="row">
            <h2>{tr('Gợi ý tiếp theo')}</h2>
            <Target />
          </div>
          {weak ? (
            <p>
              {tr('Xem lại phần ')}
              <Link to={'/bai/' + weak.w.id}>
                <CourseText text={weak.weak[0].topic} />
              </Link>
              {tr(' rồi')} <Link to={'/quiz/' + weak.w.id}>{tr('thử lại câu sai')}</Link>.
            </p>
          ) : done === ready.length ? (
            <p>
              {tr('Ôn lại kiến thức với ')}
              <Link to="/the">flashcard</Link>.
            </p>
          ) : pendingLab ? (
            <p>
              <Link to={'/lab/' + pendingLab.id}>
                <CourseText text={pendingLab.title} />
              </Link>{' '}
              · <CourseText text={pendingLab.goal} />
            </p>
          ) : (
            <p>
              <Link to={'/quiz/' + w.id}>{tr('Làm quiz')}</Link>
              {tr(' để kiểm tra kiến thức sau lab.')}
            </p>
          )}
          <small>
            {weak
              ? tr('Cần ôn ') + weak.weak.length + tr(' câu trong bài ') + num(weak.w)
              : tr('Chưa có câu sai cần ôn.')}{' '}
            {tr('· Tổng thời gian ')}
            {duration(total)}
          </small>
        </section>
        <section className="panel pad">
          <div className="row">
            <h2>{tr('Lịch ôn tập')}</h2>
            <CalendarCheck2 />
          </div>
          <p>
            <Link to="/the">
              {due.length}
              {tr(' thẻ đến hạn')}
            </Link>{' '}
            · {unseen.length}
            {tr(' thẻ mới.')}
          </p>
          <small>
            {next ? tr('Lần ôn kế tiếp ') + dateTime(next.due) : tr('Đánh giá thẻ để lên lịch lần sau.')}
          </small>
        </section>
      </div>
    </Page>
  )
}
export function Analytics() {
  const { t: tr, lang } = useLocale()
  const duration = (value: number) => durationLabel(value, lang)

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
      title={tr('Thống kê')}
      info={tr(
        'Dữ liệu trên trình duyệt này. Thời gian học dừng khi rời cửa sổ hoặc không tương tác trong 2 phút.',
      )}
    >
      <div className="dashGrid analytics">
        <section className="panel pad">
          <h2>{tr('7 ngày gần nhất')}</h2>
          <div className="sub">
            {duration(sec.reduce((a, b) => a + b, 0))} · {sec.filter(Boolean).length}
            {tr('/7 ngày hoạt động · chuỗi ')}
            {streak}
            {tr(' ngày')}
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
        <h2>{tr('Mức độ nắm vững')}</h2>
        <p>
          {tr(
            'Điểm ước tính gồm 70% tỷ lệ đúng theo lần trả lời mới nhất của từng câu và 30% tỷ lệ lab cùng thử thách đã xác nhận. Chỉ tính sau khi trả lời đủ bộ câu hỏi. Câu tự luận do bạn tự chấm.',
          )}
        </p>
        {topics.map((t) => (
          <div key={t.w.id}>
            <div className="row">
              <Link to={'/bai/' + t.w.id}>{tr(t.w.title)}</Link>
              <b>{t.mastery === null ? tr('Chưa đủ dữ liệu') : t.mastery + '%'}</b>
            </div>
            <small>
              {t.seen}
              {tr(' câu đã thử · ')}
              {t.n}/{t.total}
              {tr(' thực hành')}{' '}
              {t.weak.length ? tr('· Ôn ') + [...new Set(t.weak.map((q) => q.topic))].join(', ') : ''}
            </small>
            {t.mastery !== null && <Meter value={t.mastery} />}
          </div>
        ))}
        <p>
          {tr('Độ chính xác qua ')}
          {answers.length}
          {tr(' lượt trả lời')} <b>{accuracy === null ? '—' : accuracy + '%'}</b>
          {tr(' · Thực hành ')}
          {finished}/{allLabs.length}
          {tr(' · Tỷ lệ nhớ khi ôn lại')}{' '}
          <b>
            {repeated.length
              ? pct(repeated.filter((x) => x.rate !== 'Again').length, repeated.length) + '%'
              : '—'}
          </b>{' '}
          ({repeated.length}
          {tr(' lượt, bỏ lần đầu, tính mọi mức trừ Again).')}
        </p>
        <h2>{tr('Kiến thức theo chủ đề')}</h2>
        <small>
          {tr(
            'Số câu đúng theo lần trả lời gần nhất trên tổng số câu đã thử. Chủ đề chưa làm được để trống.',
          )}
        </small>
        {topics.map((t) => (
          <details key={t.w.id}>
            <summary>{tr(t.w.title)}</summary>
            {t.breakdown.map((b) => (
              <div className="row space" key={b.name}>
                <span>
                  <CourseText text={b.name} />
                </span>
                <span>{b.tried ? b.correct + ' / ' + b.tried : '—'}</span>
              </div>
            ))}
          </details>
        ))}
        <h2>{tr('Câu thường sai')}</h2>
        {wrong.length ? (
          wrong.map(({ q, w, n }) => (
            <Link key={q.id} to={'/quiz/' + w.id}>
              {n}
              {tr(' lần · ')}
              <CourseText text={q.prompt} />
            </Link>
          ))
        ) : (
          <Empty>{tr('Chưa có câu sai.')}</Empty>
        )}
      </section>
    </Page>
  )
}

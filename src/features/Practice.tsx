import { CourseText, useLocale } from '../lib/locale'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ChevronDown, ChevronUp, CornerDownLeft, RotateCcw, SquareTerminal } from 'lucide-react'
import { bank, byId, modules, ready, type Card, type Question } from '../content'
import { useStore } from '../lib/store'
import {
  dateTime,
  mark,
  nextReview,
  score,
  shuffle,
  toggle,
  type Attempt,
  type Rating,
} from '../lib/data'
import { complete, goals, newFS, run } from '../lib/shell'
import { ChooseLesson, contains, Empty, Filter, Meter, Modal, Page } from '../components/common'
export function Terminal() {
  const { t } = useLocale()

  const { d, set, notify } = useStore(),
    fs = d.fs ?? newFS()
  const [line, type] = useState(''),
    [screen, print] = useState<{ cmd: string; output: string; error: boolean }[]>([])
  const [pos, seek] = useState(fs.history.length)
  const input = useRef<HTMLInputElement>(null),
    shell = useRef<HTMLDivElement>(null)
  const add = (cmd: string, output: string, error = false, clear = false) =>
    print((lines) => (clear ? [] : [...lines.slice(-80), { cmd, output, error }]))
  function execute() {
    const result = run(fs, line)
    add('dev@board:' + fs.cwd + ' $ ' + line, result.output, result.error, result.clear)
    if (result.fs.wins.length > fs.wins.length) notify(t('Đã vượt thử thách ') + result.fs.wins.length)
    set({ fs: result.fs })
    seek(result.fs.history.length)
    type('')
    input.current?.focus()
  }
  function history(delta: number) {
    const i = Math.min(fs.history.length, Math.max(0, pos + delta))
    type(fs.history[i] ?? '')
    seek(i)
    input.current?.focus()
  }
  function tab() {
    const result = complete(fs, line)
    if (result.matches.length > 1) add('', result.matches.join('   '))
    else type(result.line)
    input.current?.focus()
  }
  useEffect(() => {
    shell.current?.scrollTo(0, shell.current.scrollHeight)
  }, [screen])
  const idx = fs.wins.length
  return (
    <Page
      title="Terminal"
      info={t('Mô phỏng cục bộ · Không chạy lệnh trên Linux thật hoặc máy chủ.')}
      action={
        <button
          onClick={() => {
            if (confirm(t('Đặt lại hệ tệp mô phỏng, lịch sử và thử thách terminal?'))) {
              set({ fs: newFS() })
              print([])
              seek(0)
              type('')
            }
          }}
        >
          <RotateCcw />
          {t('Đặt lại')}
        </button>
      }
    >
      <div className="console">
        <div className="row">
          <span className="flex">
            <SquareTerminal />
            dev@board
          </span>
          <small>{t('Shell mô phỏng')}</small>
        </div>
        <div className="output" ref={shell} onClick={() => input.current?.focus()}>
          {screen.length === 0 && (
            <div className="welcome">{t('Embedded Linux Mastery · gõ help để xem lệnh')}</div>
          )}
          {screen.map((s, i) => (
            <div key={i}>
              <div>{s.cmd}</div>
              <div className={s.error ? 'err' : 'result'}>{s.output}</div>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              execute()
            }}
          >
            <span>{fs.cwd} $ </span>
            <input
              aria-label={t('Nhập lệnh')}
              value={line}
              ref={input}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                type(e.target.value)
                seek(fs.history.length)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab' && !e.shiftKey && line) {
                  e.preventDefault()
                  tab()
                }
                if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                  e.preventDefault()
                  history(e.key === 'ArrowUp' ? -1 : 1)
                }
              }}
            />
          </form>
        </div>
        <div className="flex toolbar">
          <button onClick={tab}>Tab</button>
          <button aria-label={t('Lệnh trước')} onClick={() => history(-1)}>
            <ChevronUp />
          </button>
          <button aria-label={t('Lệnh sau')} onClick={() => history(1)}>
            <ChevronDown />
          </button>
          <button onClick={execute}>
            <CornerDownLeft />
            {t('Chạy')}
          </button>
        </div>
      </div>
      <section className="space panel pad stack">
        <div className="row">
          <h2>{t('Thử thách terminal')}</h2>
          <b>
            {idx}/{goals.length}
          </b>
        </div>
        {goals.map((g, i) => (
          <div className={idx === i ? 'callout' : 'muted'} key={g.title}>
            {i < idx ? <Check /> : i + 1 + '. '}
            <CourseText text={g.title} />
            {i === idx && (
              <details>
                <summary>{t('Gợi ý')}</summary>
                <p>
                  <CourseText text={g.hint} />
                </p>
              </details>
            )}
          </div>
        ))}
        <details>
          <summary>{t('Giới hạn mô phỏng')}</summary>
          <p>
            {t(
              'Chấm lần lượt theo trạng thái sau mỗi lệnh thành công. Hỗ trợ file văn bản, đường dẫn, pipe đơn giản và &gt;, &gt;&gt; ở cuối. grep dùng chuỗi con. Quyền chỉ mô phỏng đọc và ghi file của chủ sở hữu. Không có process, timestamp, biến shell, compiler, mạng, thiết bị hay quyền thư mục thật. Lệnh lỗi được hoàn tác. Lưu 200 lệnh gần nhất, giới hạn trạng thái 600.000 ký tự. Không nhập bí mật.',
            )}
          </p>
        </details>
        <Link to="/lenh">{t('Tra cứu các lệnh hỗ trợ')}</Link>
      </section>
    </Page>
  )
}
function QuestionView({ q, submit }: { q: Question; submit: (ok: boolean) => void }) {
  const { t } = useLocale()

  const [chosen, choose] = useState<number[]>([]),
    [result, done] = useState<boolean>(),
    [response, write] = useState(''),
    [self, show] = useState(false)
  return (
    <div className="stack">
      <small>
        {t(q.type)} · <CourseText text={q.topic} />
      </small>
      <h2>
        <CourseText text={q.prompt} />
      </h2>
      {q.type === 'Tự luận' ? (
        <>
          <textarea
            aria-label={t('Câu trả lời')}
            rows={4}
            value={response}
            readOnly={self}
            onChange={(e) => write(e.target.value)}
          />
          {!self && (
            <button disabled={!response.trim()} onClick={() => show(true)}>
              {t('Xem tiêu chí tự chấm')}
            </button>
          )}
        </>
      ) : (
        <>
          {q.options.map((o, i) => (
            <label
              className={
                'option ' +
                (result === undefined
                  ? ''
                  : q.correct.includes(i)
                    ? 'correct'
                    : chosen.includes(i)
                      ? 'incorrect'
                      : '')
              }
              key={i}
            >
              <input
                type={q.type === 'Chọn nhiều' ? 'checkbox' : 'radio'}
                name="answer"
                disabled={result !== undefined}
                checked={chosen.includes(i)}
                onChange={() => choose(q.type === 'Chọn nhiều' ? toggle(chosen, i) : [i])}
              />
              <CourseText text={o} />
              {result !== undefined && q.correct.includes(i) && <Check />}
            </label>
          ))}
          {result === undefined && (
            <button className="primary" disabled={!chosen.length} onClick={() => done(mark(q, chosen))}>
              {t('Kiểm tra')}
            </button>
          )}
        </>
      )}
      {(self || result !== undefined) && (
        <div className="callout">
          <b>{self ? t('Tự đánh giá') : result ? t('Chính xác') : t('Cần xem lại')}</b>
          <p>
            <CourseText text={q.explanation} />
          </p>
        </div>
      )}
      {self && (
        <div className="flex">
          <button onClick={() => submit(false)}>{t('Chưa đạt')}</button>
          <button className="primary" onClick={() => submit(true)}>
            {t('Đạt')}
          </button>
        </div>
      )}
      {result !== undefined && (
        <button className="primary" onClick={() => submit(result)}>
          {t('Tiếp tục')}
        </button>
      )}
    </div>
  )
}
export function Quiz({ id }: { id: string }) {
  const { t, lang } = useLocale()

  const { d, set } = useStore(),
    go = useNavigate()
  const lesson = modules[id] ?? modules[ready[0].id]!,
    qs = lesson.quiz
  const [round, load] = useState<Question[]>([]),
    [answers, save] = useState<Record<string, boolean>>({})
  const index = Object.keys(answers).length
  const attempts = d.attempts.filter((a) => a.lesson === lesson.id).reverse()
  const last = attempts[0]
  const wrong = qs.filter((q) => attempts.find((a) => q.id in a.answers)?.answers[q.id] === false)
  function start(list: Question[]) {
    save({})
    load(shuffle(list))
  }
  function submit(ok: boolean) {
    const row = { ...answers, [round[index].id]: ok }
    if (index + 1 < round.length) {
      save(row)
      return
    }
    const attempt: Attempt = {
      lesson: lesson.id,
      answers: row,
      pass: d.pass,
      at: Date.now(),
      full: round.length === qs.length,
    }
    set({ attempts: [...d.attempts, attempt] })
    load([])
    save({})
  }
  return (
    <Page
      title="Quiz"
      info={t('Ngưỡng đạt ') + d.pass + t('% · Câu tự luận tự chấm theo tiêu chí')}
      action={!round.length && <ChooseLesson id={lesson.id} onChange={(x) => go('/quiz/' + x)} />}
    >
      <div className="narrow stack">
        <section className="panel pad stack">
          {round.length ? (
            <>
              <div className="row">
                <b>
                  {t('Câu ')}
                  {index + 1}/{round.length}
                </b>
                <button
                  onClick={() => {
                    if (confirm(t('Bỏ lượt đang làm?'))) load([])
                  }}
                >
                  {t('Dừng')}
                </button>
              </div>
              <Meter value={(100 * index) / round.length} />
              <QuestionView key={round[index].id} q={round[index]} submit={submit} />
            </>
          ) : (
            <>
              <Link to={'/bai/' + lesson.id}>{t(byId(lesson.id)?.title ?? '')}</Link>
              <h2>
                {last
                  ? t('Lần gần nhất · ') +
                    score(last) +
                    '% · ' +
                    (score(last) >= last.pass ? t('Đạt') : t('Chưa đạt'))
                  : t('Kiểm tra khả năng vận dụng')}
              </h2>
              <p>
                {qs.length}
                {t(
                  ' câu theo thứ tự ngẫu nhiên. Mỗi câu một điểm, câu chọn nhiều cần đúng toàn bộ lựa chọn. Lịch sử lưu sau khi hoàn tất lượt.',
                )}
              </p>
              <div className="flex">
                <button className="primary" onClick={() => start(qs)}>
                  {t('Bắt đầu quiz')}
                </button>
                {!!wrong.length && (
                  <button onClick={() => start(wrong)}>
                    {t('Làm lại ')}
                    {wrong.length}
                    {t(' câu sai')}
                  </button>
                )}
              </div>
              {!!wrong.length && (
                <p>
                  {t('Nên ôn')}{' '}
                  <Link to={'/bai/' + lesson.id}>
                    {[...new Set(wrong.map((q) => q.topic))].join(', ')}
                  </Link>
                  .
                </p>
              )}
            </>
          )}
        </section>
        <section className="panel pad stack">
          <h2>{t('Lịch sử quiz')}</h2>
          {!attempts.length && <Empty>{t('Chưa hoàn tất lượt nào.')}</Empty>}
          {attempts.map((a) => (
            <details key={a.at}>
              <summary>
                {dateTime(a.at, lang)} · {a.full ? t('Cả bài') : t('Câu sai')} · {score(a)}
                {t('% (mốc ')}
                {a.pass}%)
              </summary>
              {Object.entries(a.answers).map(([key, v]) => (
                <p key={key}>
                  {v ? t('Đúng') : 'Sai'} ·{' '}
                  <CourseText text={qs.find((q) => q.id === key)?.prompt ?? key} />
                </p>
              ))}
            </details>
          ))}
        </section>
      </div>
    </Page>
  )
}
function NewCard({ id, close }: { id: string; close: () => void }) {
  const { t } = useLocale()

  const { d, set } = useStore()
  const [lesson, select] = useState(id || ready[0].id)
  return (
    <Modal title={t('Tạo flashcard')} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget),
            val = (x: string) => String(data.get(x)).trim()
          if (!val('front') || !val('back') || !val('topic')) return
          set({
            cards: [
              ...d.cards,
              {
                id: crypto.randomUUID(),
                front: val('front'),
                back: val('back'),
                topic: val('topic'),
                lesson,
              },
            ],
          })
          close()
        }}
      >
        <ChooseLesson id={lesson} onChange={select} />
        <label>
          {t('Chủ đề')}
          <input name="topic" required defaultValue="Cá nhân" />
        </label>
        <label>
          {t('Câu hỏi')}
          <textarea name="front" required />
        </label>
        <label>
          {t('Đáp án')}
          <textarea name="back" required />
        </label>
        <button className="primary">{t('Lưu thẻ')}</button>
      </form>
    </Modal>
  )
}
export function Cards({ id, q }: { id: string; q: string }) {
  const { t, lang } = useLocale()

  const { d, set } = useStore(),
    go = useNavigate()
  const [now, time] = useState(Date.now),
    [topic, pick] = useState(''),
    [find, search] = useState(q),
    [revealed, show] = useState(''),
    [creating, create] = useState(false)
  useEffect(() => {
    const t = setInterval(() => time(Date.now()), 15000)
    return () => clearInterval(t)
  }, [])
  const all: Card[] = [...d.cards, ...bank].filter((c) => !id || c.lesson === id)
  const exact = all.some((c) => c.id === find)
  const filtered = all.filter(
    (c) =>
      (!topic || c.topic === topic) &&
      (exact ? c.id === find : contains([c.front, c.back, c.topic], find)),
  )
  const due = (c: Card) => d.schedule[c.id]?.due ?? 0
  const sorted = filtered.sort((a, b) => (due(a) || Infinity) - (due(b) || Infinity))
  const queue = sorted.filter((c) => due(c) <= now),
    c = queue[0]
  function review(rate: Rating) {
    const at = Date.now()
    set({
      schedule: { ...d.schedule, [c.id]: nextReview(d.schedule[c.id], rate, at) },
      reviews: [...d.reviews, { at, card: c.id, rate }],
    })
    show('')
    time(at)
  }
  return (
    <Page
      title="Flashcard"
      info={
        queue.filter((x) => d.schedule[x.id]).length +
        t(' thẻ đến hạn · ') +
        queue.filter((x) => !d.schedule[x.id]).length +
        t(' thẻ mới · ') +
        filtered.length +
        t(' thẻ trong bộ lọc')
      }
      action={
        <button className="primary" onClick={() => create(true)}>
          {t('Tạo thẻ')}
        </button>
      }
    >
      <div className="flex spaceBelow">
        <ChooseLesson
          id={id}
          all={t('Tất cả bài')}
          onChange={(x) => {
            pick('')
            search('')
            go('/the/' + x)
          }}
        />
        <select aria-label={t('Chủ đề')} value={topic} onChange={(e) => pick(e.target.value)}>
          <option value="">{t('Mọi chủ đề')}</option>
          {[...new Set(all.map((c) => c.topic))].map((x) => (
            <option key={x} value={x}>
              {t(x)}
            </option>
          ))}
        </select>
        <Filter q={find} set={search} placeholder={t('Lọc thẻ…')} />
      </div>
      <div className="narrow stack">
        <section className="panel pad flash stack">
          {c ? (
            <>
              <Link to={'/bai/' + c.lesson}>
                {t(byId(c.lesson)?.title ?? '')} ·{' '}
                {bank.some((x) => x.id === c.id) ? <CourseText text={c.topic} /> : c.topic}
              </Link>
              <h2>{bank.some((x) => x.id === c.id) ? <CourseText text={c.front} /> : c.front}</h2>
              {revealed !== c.id ? (
                <button className="primary" onClick={() => show(c.id)}>
                  {t('Hiện đáp án')}
                </button>
              ) : (
                <>
                  <p>{bank.some((x) => x.id === c.id) ? <CourseText text={c.back} /> : c.back}</p>
                  <div className="flex ratings">
                    {(['Again', 'Hard', 'Good', 'Easy'] as const).map((r) => {
                      const n = nextReview(d.schedule[c.id], r)
                      return (
                        <button key={r} onClick={() => review(r)}>
                          {r} <small>{n.days ? n.days + t(' ngày') : t('10 phút')}</small>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </>
          ) : (
            <Empty>
              {filtered.length
                ? t('Đã ôn xong. Lượt tiếp theo ') + dateTime(due(sorted[0]), lang)
                : t('Không có thẻ phù hợp.')}
            </Empty>
          )}
        </section>
        <details className="panel pad" open={exact && !c}>
          <summary>{t('Tất cả thẻ và lịch hẹn')}</summary>
          {sorted.map((x) => (
            <details key={x.id} open={exact && !c}>
              <summary>
                {bank.some((card) => card.id === x.id) ? <CourseText text={x.front} /> : x.front} ·{' '}
                {due(x) ? dateTime(due(x), lang) : t('Mới')}
              </summary>
              <p>{bank.some((card) => card.id === x.id) ? <CourseText text={x.back} /> : x.back}</p>
            </details>
          ))}
        </details>
        <details className="panel pad">
          <summary>{t('Lịch sử ôn tập')}</summary>
          {!d.reviews.some((r) => filtered.some((x) => x.id === r.card)) && (
            <Empty>{t('Chưa đánh giá thẻ.')}</Empty>
          )}
          {[...d.reviews].reverse().map((r, i) => {
            const card = filtered.find((x) => x.id === r.card)
            return card ? (
              <p key={i}>
                {dateTime(r.at, lang)} · {r.rate} ·{' '}
                {bank.some((x) => x.id === card.id) ? <CourseText text={card.front} /> : card.front}
              </p>
            ) : null
          })}
        </details>
        <details className="panel pad">
          <summary>{t('Cách lên lịch')}</summary>
          <p>
            {t(
              'Biến thể SM-2. Again đặt lại chuỗi, ôn sau 10 phút. Hard nhân khoảng cũ với 1,2 (ít nhất 1 ngày). Good lần đầu 1 ngày, lần hai 6 ngày, sau đó nhân hệ số dễ. Easy nhân thêm 1,3 và tối thiểu 4 ngày. Hệ số ban đầu 2,5, thay đổi lần lượt −0,2 / −0,15 / 0 / +0,15, giới hạn 1,3 đến 3. Làm tròn ngày, mỗi ngày 24 giờ.',
            )}
          </p>
        </details>
      </div>
      {creating && (
        <NewCard
          id={id}
          close={() => {
            create(false)
            pick('')
            search('')
          }}
        />
      )}
    </Page>
  )
}

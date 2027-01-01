import { CourseText, useLocale } from '../lib/locale'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Readiness } from './Readiness'
import { Check, ChevronDown, GitBranch, List, LockKeyhole } from 'lucide-react'
import {
  byId,
  modules,
  num,
  phases,
  playlist,
  seconds,
  videoURL,
  videos,
  weeks,
  type Week,
} from '../content'
import { useStore } from '../lib/store'
import { Checks, contains, Empty, Filter, Page } from '../components/common'
export function Video({ week: w, embed = false }: { week: Week; embed?: boolean }) {
  const { t } = useLocale()

  const [watch, setWatch] = useState(false)
  return (
    <div className="stack">
      {w.videos.map(({ video: i, times }) => (
        <div key={i}>
          <a href={videoURL(i)} target="_blank" rel="noreferrer">
            Tech HD · {i + 1}. <CourseText text={videos[i].title} />
          </a>
          <p>
            <CourseText text={videos[i].overview} />
          </p>
          <div className="flex">
            {times.map((t) => (
              <a key={t} className="tag" target="_blank" rel="noreferrer" href={videoURL(i, t)}>
                {t}
              </a>
            ))}
          </div>
          {embed &&
            (watch ? (
              <iframe
                title={videos[i].title}
                src={
                  'https://www.youtube-nocookie.com/embed/' +
                  videos[i].id +
                  '?start=' +
                  seconds(times[0])
                }
                allowFullScreen
              />
            ) : (
              <button className="space" onClick={() => setWatch(true)}>
                {t('Tải video YouTube')}
              </button>
            ))}
        </div>
      ))}
      {!w.videos.length && (
        <p>
          {t('Tuần bổ sung. Không có mốc xem bắt buộc trong')}{' '}
          <a href={playlist} target="_blank" rel="noreferrer">
            playlist Tech HD
          </a>
          .
        </p>
      )}
      <small>
        {t(
          'Mốc từ bản phân tích phụ đề đã lưu. Các mục tiêu, giải thích và lab là phần học bổ sung. Video và tài liệu bên ngoài cần mạng.',
        )}
      </small>
    </div>
  )
}
export function Roadmap({ id }: { id?: string }) {
  const { t } = useLocale()

  const { d, set: save } = useStore()
  const count = weeks.reduce(
    (n, w) => n + (d.sessions[w.id]?.filter((i) => i < w.tasks.length).length ?? 0),
    0,
  )
  const [list, setList] = useState(false),
    [q, search] = useState('')
  const [open, set] = useState<string[]>(id ? [id] : [])
  const groups = phases
    .map((name, i) => ({
      name,
      i,
      nodes: weeks.filter((w) => w.phase === i && contains([name, t(name), w, t(w.title)], q)),
    }))
    .filter((x) => x.nodes.length)
  return (
    <Page
      title={t('Lộ trình')}
      info={
        phases.length +
        t(' chặng · ') +
        weeks.length +
        t(' tuần · 6 buổi × 2 giờ mỗi tuần · 5 dự án từ P1 đến P5')
      }
    >
      <div className="row wrap spaceBelow">
        <Link className="button" to="/du-an">{t('Dự án thực chiến')}</Link>
        <Link className="button" to="/mo-phong">{t('Xưởng mô phỏng')}</Link>
        <Filter q={q} set={search} placeholder={t('Tìm tuần, công cụ, kỹ năng…')} />
        <div className="seg">
          <button aria-pressed={!list} onClick={() => setList(false)}>
            <GitBranch />
            {t('Lộ trình')}
          </button>
          <button aria-pressed={list} onClick={() => setList(true)}>
            <List />
            {t('Danh sách')}
          </button>
        </div>
      </div>
      <details className="panel pad">
        <summary>{t('Tài liệu video bổ trợ và cách học')}</summary>
        <p>
          {t(
            'Học lý thuyết theo đề cương từng tuần, dự đoán rồi làm thử, sau đó nhờ AI phản biện và kiểm chứng lại. Video được sử dụng tùy chọn. Mỗi tuần lưu code, log, test và một kết luận có giới hạn. Các chủ đề ngoài playlist như IPC, SPI và Yocto được đánh dấu mở rộng.',
          )}
        </p>
        {videos.map((v, i) => (
          <details key={v.id}>
            <summary>
              {i + 1}. <CourseText text={v.title} /> · {v.duration}
            </summary>
            <p>
              <CourseText text={v.overview} />
            </p>
            {v.markers.map(([time, label]) => (
              <p key={time}>
                <a href={videoURL(i, time)} target="_blank" rel="noreferrer">
                  {time}
                </a>{' '}
                <CourseText text={label} />
              </p>
            ))}
            <p>
              {t('Học thêm · ')}
              <CourseText text={v.extension} />
            </p>
          </details>
        ))}
      </details>
      <Readiness />
      <p className="sub">
        {count}/{weeks.reduce((n, w) => n + w.tasks.length, 0)}
        {t(
          ' buổi đã thực hiện. Mở từng tuần để ghi nhận buổi tự học. Chỉ các bài đã phát hành mới có phần đọc, quiz và lab chi tiết.',
        )}
      </p>
      {!groups.length && <Empty>{t('Không có tuần phù hợp.')}</Empty>}
      {groups.map(({ name, i, nodes }) => (
        <section className={'phase ' + (list ? 'list' : '')} key={t(name)}>
          <h2>
            {t('Chặng ')}
            {i + 1} · {t(name)}
          </h2>
          {nodes.map((w) => {
            const active = open.includes(w.id),
              published = !!modules[w.id],
              status = published
                ? d.progress[w.id]?.done
                  ? 'Hoàn thành'
                  : d.progress[w.id]
                    ? 'Đang học'
                    : 'Sẵn sàng'
                : 'Coming Soon'
            return (
              <article id={w.id} className="node panel" key={w.id}>
                <button
                  className="row flat"
                  aria-expanded={active}
                  onClick={() => set(active ? open.filter((x) => x !== w.id) : [...open, w.id])}
                >
                  <span className="serial">{num(w)}</span>
                  <span className="grow">
                    <b>{t(w.title)}</b>
                    {modules[w.id]?.sample && (
                      <small className="sampleLabel">{t('Bài mẫu chuyên sâu · mở trước')}</small>
                    )}
                    <small>
                      {t(w.level)} · {w.hours}
                      {t(' giờ · ')}
                      {w.videos.length ? t('Tech HD + bổ sung') : t('Bổ sung')}
                    </small>
                  </span>
                  <small className="flex">
                    {!published ? <LockKeyhole /> : d.progress[w.id]?.done ? <Check /> : null}
                    {t(status)}
                  </small>
                  <ChevronDown />
                </button>
                {active && (
                  <div className="pad stack">
                    <div>
                      <CourseText text={w.objective} />
                    </div>
                    <div>
                      <b>{t('Đầu vào')}</b> · <CourseText text={w.prereq} />
                    </div>
                    <div className="flex">
                      {t('Bài liên quan')}{' '}
                      {[
                        ...new Set([
                          ...w.requires,
                          ...weeks.filter((x) => x.requires.includes(w.id)).map((x) => x.id),
                        ]),
                      ].map((k) => (
                        <Link key={k} to={'/lo-trinh/' + k}>
                          {t(byId(k)?.title ?? '')}
                        </Link>
                      ))}
                    </div>
                    <div>
                      <b>{t('Công cụ')}</b> · <CourseText text={w.tools} />
                    </div>
                    <code>{w.source}</code>
                    {w.extra && (
                      <div>
                        {t('Mở rộng · ')}
                        <CourseText text={w.extra} />
                      </div>
                    )}
                    <div>
                      <b>{t('Kiến thức cần nắm')}</b>
                      <ul className="knowledgeList">
                        {w.knowledge.map((topic) => (
                          <li key={topic}>
                            <CourseText text={topic} />
                          </li>
                        ))}
                      </ul>
                    </div>
                    <details>
                      <summary>{t('Video tham khảo (tùy chọn)')}</summary>
                      <Video week={w} />
                    </details>
                    <div>
                      <b>{t('Thực hành trong tuần')}</b>
                      <Checks
                        items={w.tasks}
                        values={d.sessions[w.id] ?? []}
                        onChange={(values) => save({ sessions: { ...d.sessions, [w.id]: values } })}
                      />
                    </div>
                    <div>
                      {t('Dễ sai · ')}
                      <CourseText text={w.pitfall} />
                    </div>
                    <div>
                      <CourseText text={w.question} />
                    </div>
                    <div>
                      <b>{t('Đầu ra cần chứng minh')}</b> · <CourseText text={w.outcome} />
                    </div>
                    {published && (
                      <Link className="button primary fit" to={'/bai/' + w.id}>
                        {t('Mở bài học')}
                      </Link>
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </section>
      ))}
    </Page>
  )
}

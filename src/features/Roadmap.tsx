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
  const [watch, setWatch] = useState(false)
  return (
    <div className="stack">
      {w.videos.map(({ video: i, times }) => (
        <div key={i}>
          <a href={videoURL(i)} target="_blank" rel="noreferrer">
            Tech HD · {i + 1}. {videos[i].title}
          </a>
          <p>{videos[i].overview}</p>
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
                Tải video YouTube
              </button>
            ))}
        </div>
      ))}
      {!w.videos.length && (
        <p>
          Tuần bổ sung. Không có mốc xem bắt buộc trong{' '}
          <a href={playlist} target="_blank" rel="noreferrer">
            playlist Tech HD
          </a>
          .
        </p>
      )}
      <small>
        Mốc từ bản phân tích phụ đề đã lưu. Các mục tiêu, giải thích và lab là phần học bổ sung. Video và
        tài liệu bên ngoài cần mạng.
      </small>
    </div>
  )
}
export function Roadmap({ id }: { id?: string }) {
  const { d, set: save } = useStore()
  const count = weeks.reduce(
    (n, w) => n + (d.sessions[w.id]?.filter((i) => i < w.tasks.length).length ?? 0),
    0,
  )
  const [list, setList] = useState(false),
    [q, search] = useState('')
  const [open, set] = useState<string[]>(id ? [id] : [])
  const groups = phases
    .map((name, i) => ({ name, i, nodes: weeks.filter((w) => w.phase === i && contains([name, w], q)) }))
    .filter((x) => x.nodes.length)
  return (
    <Page
      title="Lộ trình"
      info={
        phases.length +
        ' chặng · ' +
        weeks.length +
        ' tuần · 6 buổi × 2 giờ mỗi tuần · 5 dự án từ P1 đến P5'
      }
    >
      <div className="row wrap spaceBelow">
        <Filter q={q} set={search} placeholder="Tìm tuần, công cụ, kỹ năng…" />
        <div className="seg">
          <button aria-pressed={!list} onClick={() => setList(false)}>
            <GitBranch />
            Lộ trình
          </button>
          <button aria-pressed={list} onClick={() => setList(true)}>
            <List />
            Danh sách
          </button>
        </div>
      </div>
      <details className="panel pad">
        <summary>Tài liệu video bổ trợ và cách học</summary>
        <p>
          Học lý thuyết theo đề cương từng tuần, dự đoán rồi làm thử, sau đó nhờ AI phản biện và kiểm
          chứng lại. Video được sử dụng tùy chọn. Mỗi tuần lưu code, log, test và một kết luận có giới
          hạn. Các chủ đề ngoài playlist như IPC, SPI và Yocto được đánh dấu mở rộng.
        </p>
        {videos.map((v, i) => (
          <details key={v.id}>
            <summary>
              {i + 1}. {v.title} · {v.duration}
            </summary>
            <p>{v.overview}</p>
            {v.markers.map(([time, label]) => (
              <p key={time}>
                <a href={videoURL(i, time)} target="_blank" rel="noreferrer">
                  {time}
                </a>{' '}
                {label}
              </p>
            ))}
            <p>Học thêm · {v.extension}</p>
          </details>
        ))}
      </details>
      <Readiness />
      <p className="sub">
        {count}/{weeks.reduce((n, w) => n + w.tasks.length, 0)} buổi đã thực hiện. Mở từng tuần để ghi
        nhận buổi tự học. Chỉ các bài đã phát hành mới có phần đọc, quiz và lab chi tiết.
      </p>
      {!groups.length && <Empty>Không có tuần phù hợp.</Empty>}
      {groups.map(({ name, i, nodes }) => (
        <section className={'phase ' + (list ? 'list' : '')} key={name}>
          <h2>
            Chặng {i + 1} · {name}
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
                    <b>{w.title}</b>
                    {modules[w.id]?.sample && (
                      <small className="sampleLabel">Bài mẫu chuyên sâu · mở trước</small>
                    )}
                    <small>
                      {w.level} · {w.hours} giờ · {w.videos.length ? 'Tech HD + bổ sung' : 'Bổ sung'}
                    </small>
                  </span>
                  <small className="flex">
                    {!published ? <LockKeyhole /> : d.progress[w.id]?.done ? <Check /> : null}
                    {status}
                  </small>
                  <ChevronDown />
                </button>
                {active && (
                  <div className="pad stack">
                    <div>{w.objective}</div>
                    <div>
                      <b>Đầu vào</b> · {w.prereq}
                    </div>
                    <div className="flex">
                      Bài liên quan{' '}
                      {[
                        ...new Set([
                          ...w.requires,
                          ...weeks.filter((x) => x.requires.includes(w.id)).map((x) => x.id),
                        ]),
                      ].map((k) => (
                        <Link key={k} to={'/lo-trinh/' + k}>
                          {byId(k)?.title}
                        </Link>
                      ))}
                    </div>
                    <div>
                      <b>Công cụ</b> · {w.tools}
                    </div>
                    <code>{w.source}</code>
                    {w.extra && <div>Mở rộng · {w.extra}</div>}
                    <div>
                      <b>Kiến thức cần nắm</b>
                      <ul className="knowledgeList">
                        {w.knowledge.map((topic) => (
                          <li key={topic}>{topic}</li>
                        ))}
                      </ul>
                    </div>
                    <details>
                      <summary>Video tham khảo (tùy chọn)</summary>
                      <Video week={w} />
                    </details>
                    <div>
                      <b>Thực hành trong tuần</b>
                      <Checks
                        items={w.tasks}
                        values={d.sessions[w.id] ?? []}
                        onChange={(values) => save({ sessions: { ...d.sessions, [w.id]: values } })}
                      />
                    </div>
                    <div>Dễ sai · {w.pitfall}</div>
                    <div>{w.question}</div>
                    <div>
                      <b>Đầu ra cần chứng minh</b> · {w.outcome}
                    </div>
                    {published && (
                      <Link className="button primary fit" to={'/bai/' + w.id}>
                        Mở bài học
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

import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Upload } from 'lucide-react'
import { allLabs, bank, byId, commands, glossary, modules, videos, weeks } from '../content'
import { ranked } from '../lib/search'
import { day, fresh, restore, type Data } from '../lib/data'
import { useStore } from '../lib/store'
import { Code, contains, download, Empty, Filter, Modal, Mode, Page } from '../components/common'
export function Reference({ terms, q }: { terms: boolean; q: string }) {
  const [filter, search] = useState(q),
    [cat, select] = useState('')
  const list = terms
    ? glossary.filter((x) => contains(x, filter))
    : commands.filter((x) => contains(x, filter) && (!cat || x.group === cat))
  return (
    <Page
      title={terms ? 'Thuật ngữ' : 'Lệnh Linux'}
      info={
        terms
          ? 'Định nghĩa Anh – Việt và ví dụ trong ngữ cảnh.'
          : 'Ví dụ dùng trạng thái ban đầu của terminal mô phỏng. Một số tùy chọn và định dạng đã được giản lược.'
      }
      action={!terms && <Link to="/terminal">Mở terminal</Link>}
    >
      <div className="flex spaceBelow">
        <Filter
          q={filter}
          set={search}
          placeholder={terms ? 'Tìm thuật ngữ…' : 'Tìm tên lệnh, ví dụ…'}
        />
        {!terms && (
          <select aria-label="Nhóm lệnh" value={cat} onChange={(e) => select(e.target.value)}>
            <option value="">Mọi nhóm</option>
            {[...new Set(commands.map((c) => c.group))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      <div className="stack">
        {list.map((x) =>
          'term' in x ? (
            <details open={!!filter} key={x.term} className="panel pad">
              <summary>
                {x.term} · {x.vi}
              </summary>
              <p>{x.definition}</p>
              <p>Hiểu đơn giản · {x.plain}</p>
              <code>{x.example}</code>
              <p>Liên quan · {x.related}</p>
              <Link to={(modules[x.lesson] ? '/bai/' : '/lo-trinh/') + x.lesson}>
                {byId(x.lesson)?.title}
              </Link>
            </details>
          ) : (
            <details open={!!filter} key={x.name} className="panel pad">
              <summary>
                <code>{x.name}</code> · {x.purpose}
              </summary>
              <p>
                <code>{x.syntax}</code> · {x.options}
              </p>
              <Code code={x.example} />
              <p>Kết quả · {x.output}</p>
              <p>Dễ sai · {x.mistake}</p>
              <p>Trên hệ nhúng · {x.usage}</p>
              <div className="flex">
                Liên quan{' '}
                {x.related.split(' ').map((n) => (
                  <Link key={n} to={'/lenh?q=' + n}>
                    {n}
                  </Link>
                ))}
              </div>
            </details>
          ),
        )}
        {!list.length && <Empty>Không có kết quả.</Empty>}
      </div>
    </Page>
  )
}
export function Finder({ close }: { close: () => void }) {
  const { d } = useStore(),
    [q, search] = useState(''),
    nav = useNavigate(),
    [index, pick] = useState(0)
  const item = (group: string, name: string, path: string, body: unknown) => ({
    group,
    name,
    path,
    body,
  })
  const results = ranked(
    [
      ...weeks.flatMap((w) =>
        (modules[w.id]?.resources ?? []).map(([label, url]) =>
          item('Tài liệu', label, '/bai/' + w.id + '?refs=1', url),
        ),
      ),
      ...commands.map((x) => item('Lệnh', x.name, '/lenh?q=' + x.name, x)),
      ...glossary.map((x) => item('Thuật ngữ', x.term, '/tu-dien?q=' + encodeURIComponent(x.term), x)),
      ...d.notes.map((x) => item('Sổ tay', x.title || 'Ghi chú', '/so-tay/' + x.id, x)),
      ...d.journal.map((x) => item('Debug', x.title || 'Sự cố', '/debug/' + x.id, x)),
      ...allLabs.map((x) => item('Lab', x.title, '/lab/' + x.id, x)),
      ...[...d.cards, ...bank].map((x) => item('Thẻ', x.front, '/the?q=' + x.id, x)),
      ...weeks.map((w) =>
        item(
          modules[w.id] ? 'Bài học' : 'Lộ trình',
          w.title,
          (modules[w.id] ? '/bai/' : '/lo-trinh/') + w.id,
          [
            w,
            modules[w.id]?.summary,
            modules[w.id]?.objectives,
            modules[w.id]?.markdown,
            modules[w.id]?.diagram,
            modules[w.id]?.interviews,
            modules[w.id]?.ai,
            modules[w.id]?.check,
            w.videos.map((x) => videos[x.video]),
          ],
        ),
      ),
    ],
    q,
  )
  return (
    <Modal title="Tìm kiếm toàn bộ" close={close}>
      <div
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[index] && e.target instanceof HTMLInputElement) {
            e.preventDefault()
            nav(results[index].path)
            close()
          }
          if (['ArrowDown', 'ArrowUp'].includes(e.key) && results.length) {
            e.preventDefault()
            const i = (index + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
            pick(i)
            document.getElementById('hit' + i)?.scrollIntoView({ block: 'nearest' })
          }
        }}
      >
        <Filter
          q={q}
          set={(s) => {
            search(s)
            pick(0)
          }}
          placeholder="Bài học, lệnh, lab, ghi chú…"
        />
        <div className="hits">
          {results.map((r, i) => (
            <Link
              key={i}
              id={'hit' + i}
              className={index === i ? 'chosen' : ''}
              to={r.path}
              onClick={close}
            >
              <small>{r.group}</small>
              {r.name}
            </Link>
          ))}
        </div>
      </div>
      {!results.length && (
        <Empty>
          {q ? 'Không tìm thấy kết quả.' : 'Gõ có dấu hoặc không dấu. Dùng ↑ ↓ để chọn, Enter để mở.'}
        </Empty>
      )}
    </Modal>
  )
}
export function Settings() {
  const { d, set, replace, notify } = useStore(),
    input = useRef<HTMLInputElement>(null)
  const [pending, stage] = useState<Data>(),
    [err, error] = useState('')
  return (
    <Page
      title="Cài đặt"
      info="Dữ liệu chỉ nằm trong trình duyệt và thiết bị này. Chưa có đồng bộ đám mây."
    >
      <div className="narrow stack">
        <section className="panel pad stack">
          <h2>Học tập</h2>
          <div className="row wrap">
            Giao diện
            <button onClick={() => set({ theme: d.theme === 'dark' ? 'light' : 'dark' })}>
              {d.theme === 'dark' ? 'Sáng' : 'Tối'}
            </button>
          </div>
          <label className="row wrap">
            Chế độ học
            <Mode />
          </label>
          <label>
            Điểm đạt quiz · {d.pass}%
            <input
              type="range"
              min="1"
              max="100"
              value={d.pass}
              onChange={(e) => set({ pass: +e.target.value })}
            />
          </label>
          <label>
            Cỡ chữ bài học · {d.font}px
            <input
              type="range"
              min="15"
              max="24"
              value={d.font}
              onChange={(e) => set({ font: +e.target.value })}
            />
          </label>
          <p>Mục tiêu {d.goal} phút mỗi ngày. Đổi bằng biểu tượng bút tại Tổng quan.</p>
        </section>
        <section className="panel pad stack">
          <h2>Sao lưu và khôi phục</h2>
          <p>
            Xuất JSON trước khi đổi máy hoặc xóa dữ liệu trình duyệt. Bản sao gồm cả ghi chú, log và lịch
            sử terminal ở dạng văn bản. Giữ file ở nơi riêng tư.
          </p>
          <div className="flex">
            <button
              className="primary"
              onClick={() =>
                download('linux-mastery-' + day() + '.json', JSON.stringify(d), 'application/json')
              }
            >
              <Download />
              Xuất JSON
            </button>
            <button onClick={() => input.current?.click()}>
              <Upload />
              Nhập JSON
            </button>
          </div>
          <input
            hidden
            type="file"
            ref={input}
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try {
                error('')
                if (file.size > 16000000) throw Error()
                stage(restore(await file.text()))
              } catch {
                error(
                  'Bản sao không hợp lệ, sai phiên bản hoặc vượt 16 MB. Dữ liệu hiện tại được giữ nguyên.',
                )
              }
            }}
          />
          {err && <div role="alert">{err}</div>}
          {pending && (
            <Modal title="Thay thế dữ liệu hiện tại?" close={() => stage(undefined)}>
              <p>
                Bản sao v{pending.version} gồm {pending.notes.length} ghi chú, {pending.attempts.length}{' '}
                lượt quiz, {pending.reviews.length} lượt ôn. Khôi phục sẽ ghi đè toàn bộ dữ liệu đang có.
              </p>
              <button
                onClick={() => {
                  replace(pending)
                  stage(undefined)
                  notify('Đã khôi phục dữ liệu')
                }}
              >
                Xác nhận khôi phục
              </button>
            </Modal>
          )}
          <p>
            Đặt lại sẽ xóa tiến độ, nội dung cá nhân, cài đặt và terminal mô phỏng trên trình duyệt này.
          </p>
          <button
            className="danger fit"
            onClick={() => {
              if (
                confirm(
                  'Xóa toàn bộ dữ liệu học trên trình duyệt này? Không thể hoàn tác nếu chưa xuất bản sao.',
                )
              ) {
                replace(fresh())
                notify('Đã đặt lại')
              }
            }}
          >
            Đặt lại toàn bộ
          </button>
        </section>
        <section className="panel pad stack">
          <h2>Học ngoại tuyến</h2>
          <p>
            Bản production lưu giao diện, bài học và mã lab khi tải thành công lần đầu. Video và link tài
            liệu cần Internet. Trình duyệt có thể thu hồi bộ nhớ cache.
          </p>
          <small>
            {navigator.serviceWorker?.controller
              ? 'Trang đang được service worker quản lý.'
              : 'Chưa được service worker quản lý. Tải lại sau lần cài đặt đầu.'}
          </small>
        </section>
      </div>
    </Page>
  )
}

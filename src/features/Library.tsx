import { CourseText, LanguageSelect, useLocale } from '../lib/locale'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Upload } from 'lucide-react'
import { allLabs, bank, byId, commands, glossary, modules, videos, weeks } from '../content'
import { ranked } from '../lib/search'
import { englishLessons } from '../content/english'
import { projects } from '../content/projects'
import { mechanics } from '../content/mechanisms'
import { day, fresh, restore, type Data } from '../lib/data'
import { useStore } from '../lib/store'
import { Code, contains, download, Empty, Filter, Modal, Mode, Page } from '../components/common'
export function Reference({ terms, q }: { terms: boolean; q: string }) {
  const { t } = useLocale()

  const [filter, search] = useState(q),
    [cat, select] = useState('')
  const list = terms
    ? glossary.filter((x) => contains(x, filter))
    : commands.filter((x) => contains(x, filter) && (!cat || x.group === cat))
  return (
    <Page
      title={terms ? t('Thuật ngữ') : t('Lệnh Linux')}
      info={
        terms
          ? t('Định nghĩa Anh – Việt và ví dụ trong ngữ cảnh.')
          : t(
              'Ví dụ dùng trạng thái ban đầu của terminal mô phỏng. Một số tùy chọn và định dạng đã được giản lược.',
            )
      }
      action={!terms && <Link to="/terminal">{t('Mở terminal')}</Link>}
    >
      <div className="flex spaceBelow">
        <Filter
          q={filter}
          set={search}
          placeholder={terms ? t('Tìm thuật ngữ…') : t('Tìm tên lệnh, ví dụ…')}
        />
        {!terms && (
          <select aria-label={t('Nhóm lệnh')} value={cat} onChange={(e) => select(e.target.value)}>
            <option value="">{t('Mọi nhóm')}</option>
            {[...new Set(commands.map((c) => c.group))].map((x) => (
              <option key={x} value={x}>
                {t(x)}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="stack">
        {list.map((x) =>
          'term' in x ? (
            <details open={!!filter} key={x.term} className="panel pad">
              <summary>
                {x.term} · <CourseText text={x.vi} />
              </summary>
              <p>
                <CourseText text={x.definition} />
              </p>
              <p>
                {t('Hiểu đơn giản · ')}
                <CourseText text={x.plain} />
              </p>
              <code>{x.example}</code>
              <p>
                {t('Liên quan · ')}
                <CourseText text={x.related} />
              </p>
              <Link to={(modules[x.lesson] ? '/bai/' : '/lo-trinh/') + x.lesson}>
                {t(byId(x.lesson)?.title ?? '')}
              </Link>
            </details>
          ) : (
            <details open={!!filter} key={x.name} className="panel pad">
              <summary>
                <code>{x.name}</code> · <CourseText text={x.purpose} />
              </summary>
              <p>
                <code>{x.syntax}</code> · <CourseText text={x.options} />
              </p>
              <Code code={x.example} />
              <p>
                {t('Kết quả · ')}
                <CourseText text={x.output} />
              </p>
              <p>
                {t('Dễ sai · ')}
                <CourseText text={x.mistake} />
              </p>
              <p>
                {t('Trên hệ nhúng · ')}
                <CourseText text={x.usage} />
              </p>
              <div className="flex">
                {t('Liên quan')}{' '}
                {x.related.split(' ').map((n) => (
                  <Link key={n} to={'/lenh?q=' + n}>
                    {n}
                  </Link>
                ))}
              </div>
            </details>
          ),
        )}
        {!list.length && <Empty>{t('Không có kết quả.')}</Empty>}
      </div>
    </Page>
  )
}
export function Finder({ close }: { close: () => void }) {
  const { t } = useLocale()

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
      ...mechanics.map((m)=>item('Xưởng mô phỏng', t(m.title), '/mo-phong/'+m.id,m)),
      ...projects.map((p) => item('Dự án thực chiến', p.id.toUpperCase() + ' · ' + t(p.title), '/du-an/' + p.id, p)),
      ...commands.map((x) => item('Lệnh', x.name, '/lenh?q=' + x.name, x)),
      ...glossary.map((x) => item('Thuật ngữ', x.term, '/tu-dien?q=' + encodeURIComponent(x.term), x)),
      ...d.notes.map((x) => item('Sổ tay', x.title || 'Ghi chú', '/so-tay/' + x.id, x)),
      ...d.journal.map((x) => item('Debug', x.title || 'Sự cố', '/debug/' + x.id, x)),
      ...allLabs.map((x) => item('Lab', x.title, '/lab/' + x.id, x)),
      ...[...d.cards, ...bank].map((x) => item('Thẻ', x.front, '/the?q=' + x.id, x)),
      ...weeks.map((w) =>
        item(
          modules[w.id] ? 'Bài học' : 'Lộ trình',
          t(w.title),
          (modules[w.id] ? '/bai/' : '/lo-trinh/') + w.id,
          [
            w,
            t(w.title),
            modules[w.id]?.summary,
            modules[w.id]?.objectives,
            modules[w.id]?.markdown,
            englishLessons[w.id],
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
    <Modal title={t('Tìm kiếm toàn bộ')} close={close}>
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
          placeholder={t('Bài học, lệnh, lab, ghi chú…')}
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
              <small>{t(r.group)}</small>
              {['Sổ tay', 'Debug'].includes(r.group) || d.cards.some((card) => card.front === r.name) ? (
                r.name
              ) : (
                <CourseText text={r.name} />
              )}
            </Link>
          ))}
        </div>
      </div>
      {!results.length && (
        <Empty>
          {q
            ? t('Không tìm thấy kết quả.')
            : t('Gõ có dấu hoặc không dấu. Dùng ↑ ↓ để chọn, Enter để mở.')}
        </Empty>
      )}
    </Modal>
  )
}
export function Settings() {
  const { t } = useLocale()

  const { d, set, replace, notify } = useStore(),
    input = useRef<HTMLInputElement>(null)
  const [pending, stage] = useState<Data>(),
    [err, error] = useState('')
  return (
    <Page
      title={t('Cài đặt')}
      info={t('Dữ liệu chỉ nằm trong trình duyệt và thiết bị này. Chưa có đồng bộ đám mây.')}
    >
      <div className="narrow stack">
        <section className="panel pad stack">
          <h2>{t('Học tập')}</h2>
          <label className="row wrap">
            Language / Ngôn ngữ <LanguageSelect />
          </label>
          <div className="row wrap">
            {t('Giao diện')}
            <button onClick={() => set({ theme: d.theme === 'dark' ? 'light' : 'dark' })}>
              {d.theme === 'dark' ? t('Sáng') : t('Tối')}
            </button>
          </div>
          <label className="row wrap">
            {t('Chế độ học')}
            <Mode />
          </label>
          <label>
            {t('Điểm đạt quiz · ')}
            {d.pass}%
            <input
              type="range"
              min="1"
              max="100"
              value={d.pass}
              onChange={(e) => set({ pass: +e.target.value })}
            />
          </label>
          <label>
            {t('Cỡ chữ bài học · ')}
            {d.font}px
            <input
              type="range"
              min="15"
              max="24"
              value={d.font}
              onChange={(e) => set({ font: +e.target.value })}
            />
          </label>
          <p>
            {t('Mục tiêu ')}
            {d.goal}
            {t(' phút mỗi ngày. Đổi bằng biểu tượng bút tại Tổng quan.')}
          </p>
        </section>
        <section className="panel pad stack">
          <h2>{t('Sao lưu và khôi phục')}</h2>
          <p>
            {t(
              'Xuất JSON trước khi đổi máy hoặc xóa dữ liệu trình duyệt. Bản sao gồm cả ghi chú, log và lịch sử terminal ở dạng văn bản. Giữ file ở nơi riêng tư.',
            )}
          </p>
          <div className="flex">
            <button
              className="primary"
              onClick={() =>
                download('linux-mastery-' + day() + '.json', JSON.stringify(d), 'application/json')
              }
            >
              <Download />
              {t('Xuất JSON')}
            </button>
            <button onClick={() => input.current?.click()}>
              <Upload />
              {t('Nhập JSON')}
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
                  t(
                    'Bản sao không hợp lệ, sai phiên bản hoặc vượt 16 MB. Dữ liệu hiện tại được giữ nguyên.',
                  ),
                )
              }
            }}
          />
          {err && <div role="alert">{err}</div>}
          {pending && (
            <Modal title={t('Thay thế dữ liệu hiện tại?')} close={() => stage(undefined)}>
              <p>
                {t('Bản sao v')}
                {pending.version}
                {t(' gồm ')}
                {pending.notes.length}
                {t(' ghi chú, ')}
                {pending.attempts.length} {t('lượt quiz, ')}
                {pending.reviews.length}
                {t(' lượt ôn. Khôi phục sẽ ghi đè toàn bộ dữ liệu đang có.')}
              </p>
              <button
                onClick={() => {
                  replace(pending)
                  stage(undefined)
                  notify(t('Đã khôi phục dữ liệu'))
                }}
              >
                {t('Xác nhận khôi phục')}
              </button>
            </Modal>
          )}
          <p>
            {t(
              'Đặt lại sẽ xóa tiến độ, nội dung cá nhân, cài đặt và terminal mô phỏng trên trình duyệt này.',
            )}
          </p>
          <button
            className="danger fit"
            onClick={() => {
              if (
                confirm(
                  t(
                    'Xóa toàn bộ dữ liệu học trên trình duyệt này? Không thể hoàn tác nếu chưa xuất bản sao.',
                  ),
                )
              ) {
                replace(fresh())
                notify(t('Đã đặt lại'))
              }
            }}
          >
            {t('Đặt lại toàn bộ')}
          </button>
        </section>
        <section className="panel pad stack">
          <h2>{t('Học ngoại tuyến')}</h2>
          <p>
            {t(
              'Bản production lưu giao diện, bài học và mã lab khi tải thành công lần đầu. Video và link tài liệu cần Internet. Trình duyệt có thể thu hồi bộ nhớ cache.',
            )}
          </p>
          <small>
            {navigator.serviceWorker?.controller
              ? t('Trang đang được service worker quản lý.')
              : t('Chưa được service worker quản lý. Tải lại sau lần cài đặt đầu.')}
          </small>
        </section>
      </div>
    </Page>
  )
}

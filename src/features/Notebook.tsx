import { useLocale } from '../lib/locale'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bookmark, Download, Pin, Plus, Trash, Upload } from 'lucide-react'
import { ready } from '../content'
import { dateTime, logs, type Note } from '../lib/data'
import { useStore } from '../lib/store'
import {
  ChooseLesson,
  contains,
  download,
  Empty,
  Filter,
  IconButton,
  MD,
  Page,
} from '../components/common'
const templates: Record<string, string[]> = {
  'Khái niệm kỹ thuật': [
    'Bài toán',
    'Mô hình trực quan',
    'Cơ chế bên trong',
    'Ví dụ tối giản',
    'Nguồn đối chiếu',
  ],
  'Phiên debug': ['Triệu chứng', 'Môi trường', 'Hai giả thuyết', 'Phép đo', 'Kết luận'],
  'Thí nghiệm phần cứng': [
    'Board và revision',
    'Tài liệu, sơ đồ và giới hạn',
    'Thiết lập đo',
    'Dự đoán',
    'Kết quả, sai số và log',
  ],
  'Phân tích nguyên nhân gốc': [
    'Ảnh hưởng',
    'Cách tái hiện',
    'Chuỗi nguyên nhân',
    'Bản sửa',
    'Test hồi quy',
  ],
  'Bài học rút ra': ['Điều tôi từng nghĩ', 'Bằng chứng mới', 'Điều đã thay đổi', 'Cách áp dụng'],
  'Quyết định kỹ thuật': [
    'Bối cảnh',
    'Các lựa chọn',
    'Tiêu chí và đánh đổi',
    'Quyết định',
    'Khi nào xem xét lại',
  ],
}
export function createNote(lesson = '', title = '', body = ''): Note {
  return { id: crypto.randomUUID(), title, body, tags: '', lesson, pinned: false, updated: Date.now() }
}
export function Notebook({ id }: { id?: string }) {
  const { t, lang } = useLocale()

  const { d, set, notify } = useStore(),
    nav = useNavigate(),
    [q, find] = useState(''),
    [view, preview] = useState(false)
  const [template, choose] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const n = d.notes.find((x) => x.id === id)
  const notes = d.notes
    .filter((x) => contains(x, q))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated - a.updated)
  function add(note: Note) {
    set((prev) => ({ notes: [note, ...prev.notes] }))
    nav('/so-tay/' + note.id)
  }
  function edit(v: Partial<Note>) {
    set({ notes: d.notes.map((x) => (x.id === id ? { ...x, ...v, updated: Date.now() } : x)) })
  }
  const saved = ready.filter((w) => d.progress[w.id]?.saved)
  if (n)
    return (
      <Page
        title={t('Ghi chú')}
        info={t('Tự lưu · ') + dateTime(n.updated, lang)}
        action={<Link to="/so-tay">{t('Về sổ tay')}</Link>}
      >
        <div className="panel pad stack">
          <div className="row wrap">
            <ChooseLesson
              id={n.lesson}
              all={t('Không liên kết')}
              onChange={(lesson) => edit({ lesson })}
            />
            <div className="flex">
              <IconButton
                label={n.pinned ? t('Bỏ ghim') : 'Ghim'}
                active={n.pinned}
                onClick={() => edit({ pinned: !n.pinned })}
              >
                <Pin />
              </IconButton>
              <button
                onClick={() =>
                  download(
                    'note-' + n.id + '.md',
                    '# ' +
                      n.title.replaceAll('\n', ' ') +
                      '\n\n<!-- elm ' +
                      JSON.stringify([n.tags, n.lesson]).replaceAll('--', '\\u002d\\u002d') +
                      ' -->\n\n' +
                      n.body,
                  )
                }
              >
                <Download />
                Markdown
              </button>
              <IconButton
                label={t('Xóa ghi chú')}
                onClick={() => {
                  if (confirm(t('Xóa ghi chú này?'))) {
                    set({ notes: d.notes.filter((x) => x.id !== id) })
                    nav('/so-tay')
                  }
                }}
              >
                <Trash />
              </IconButton>
            </div>
          </div>
          <label>
            {t('Tiêu đề')}
            <input value={n.title} onChange={(e) => edit({ title: e.target.value })} />
          </label>
          <label>
            {t('Thẻ, cách nhau bằng dấu phẩy')}
            <input value={n.tags} onChange={(e) => edit({ tags: e.target.value })} />
          </label>
          <div className="flex">
            <button onClick={() => preview(!view)}>
              {view ? t('Chỉnh sửa') : t('Xem trước Markdown')}
            </button>
            {n.lesson && <Link to={'/bai/' + n.lesson}>{t('Đến bài học')}</Link>}
          </div>
          {view ? (
            <div className="prose">
              <MD text={n.body} />
            </div>
          ) : (
            <textarea
              aria-label={t('Nội dung Markdown')}
              className="mono"
              value={n.body}
              rows={16}
              placeholder={t('Viết Markdown. Dùng ```c cho khối code.')}
              onChange={(e) => edit({ body: e.target.value })}
            />
          )}
        </div>
      </Page>
    )
  return (
    <Page
      title={t('Sổ tay')}
      info={t('Ghi chép Markdown, đoạn code và dấu trang cá nhân.')}
      action={
        <button onClick={() => input.current?.click()}>
          <Upload />
          {t('Nhập Markdown')}
        </button>
      }
    >
      <input
        hidden
        ref={input}
        type="file"
        accept=".md,.markdown,text/markdown"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (!file) return
          e.target.value = ''
          try {
            if (file.size > 1000000) throw Error()
            const text = (await file.text()).replaceAll('\r\n', '\n')
            const head = text.match(/^# (.*)\n\n<!-- elm (.*) -->\n\n/)
            const note = createNote(
              '',
              head ? head[1] : file.name.replace(/\.md$/i, ''),
              head ? text.slice(head[0].length) : text,
            )
            if (head) {
              const [tags, lesson] = JSON.parse(head[2])
              if (typeof tags !== 'string' || typeof lesson !== 'string') throw Error()
              note.tags = tags
              note.lesson = ready.some((w) => w.id === lesson) ? lesson : ''
            }
            add(note)
          } catch {
            notify(t('Không đọc được ghi chú. Giới hạn 1 MB.'))
          }
        }}
      />
      <div className="flex spaceBelow">
        <Filter q={q} set={find} placeholder={t('Tìm nội dung, tag…')} />
        <select aria-label={t('Mẫu ghi chú')} value={template} onChange={(e) => choose(e.target.value)}>
          <option value="">{t('Trang trống')}</option>
          {Object.keys(templates).map((k) => (
            <option key={k} value={k}>
              {t(k)}
            </option>
          ))}
        </select>
        <button
          className="primary"
          onClick={() =>
            add(
              createNote(
                '',
                t(template),
                template ? templates[template].map((x) => '## ' + t(x) + '\n\n').join('') : '',
              ),
            )
          }
        >
          <Plus />
          {t('Ghi chú mới')}
        </button>
      </div>
      {saved.length > 0 && (
        <div className="panel pad stack spaceBelow">
          <h2>
            <Bookmark />
            {t(' Đã đánh dấu')}
          </h2>
          {saved.map((w) => (
            <Link key={w.id} to={'/bai/' + w.id}>
              {t(w.title)}
            </Link>
          ))}
        </div>
      )}
      <div className="stack">
        {notes.map((x) => (
          <Link className="panel pad item" key={x.id} to={'/so-tay/' + x.id}>
            <h3>
              {x.pinned && <Pin />} {x.title || t('Không tiêu đề')}
            </h3>
            <p>{x.body.slice(0, 160)}</p>
            <small>
              {dateTime(x.updated, lang)} · {x.tags}
            </small>
          </Link>
        ))}
        {!notes.length && (
          <Empty>
            {q ? t('Không có ghi chú phù hợp.') : t('Chọn một mẫu hoặc tạo ghi chú trống để bắt đầu.')}
          </Empty>
        )}
      </div>
    </Page>
  )
}
export function Journal({ id }: { id?: string }) {
  const { t, lang } = useLocale()

  const { d, set } = useStore(),
    nav = useNavigate(),
    [q, find] = useState('')
  const entry = d.journal.find((x) => x.id === id)
  function edit(v: { title?: string; fields?: Record<string, string> }) {
    set({ journal: d.journal.map((x) => (x.id === id ? { ...x, ...v, updated: Date.now() } : x)) })
  }
  if (entry)
    return (
      <Page
        title={t('Điều tra lỗi')}
        info={t('Tự lưu · ') + dateTime(entry.updated, lang)}
        action={<Link to="/debug">{t('Về nhật ký')}</Link>}
      >
        <div className="panel pad stack">
          <div className="callout">
            {t(
              'Cố định môi trường và input. Đề xuất hai nguyên nhân cạnh tranh, chỉ thay đổi một biến và lưu cả dấu vết trước lẫn sau. Xóa bí mật khỏi log.',
            )}
          </div>
          <label>
            {t('Tên sự cố')}
            <input value={entry.title} onChange={(e) => edit({ title: e.target.value })} />
          </label>
          <div className="formgrid">
            {logs.map((s) => (
              <label key={s}>
                {t(s)}
                <textarea
                  rows={4}
                  className={s === 'Log' ? 'mono' : ''}
                  value={entry.fields[s] ?? ''}
                  onChange={(e) => edit({ fields: { ...entry.fields, [s]: e.target.value } })}
                />
              </label>
            ))}
          </div>
          <button
            className="fit"
            onClick={() => {
              if (confirm(t('Xóa bản ghi điều tra?'))) {
                set({ journal: d.journal.filter((x) => x.id !== id) })
                nav('/debug')
              }
            }}
          >
            <Trash />
            {t('Xóa bản ghi')}
          </button>
        </div>
      </Page>
    )
  const list = d.journal.filter((x) => contains(x, q)).sort((a, b) => b.updated - a.updated)
  return (
    <Page
      title={t('Nhật ký debug')}
      info={t('Từ triệu chứng đến nguyên nhân gốc và phép thử hồi quy.')}
      action={
        <button
          className="primary"
          onClick={() => {
            const id = crypto.randomUUID()
            set({ journal: [{ id, updated: Date.now(), title: '', fields: {} }, ...d.journal] })
            nav('/debug/' + id)
          }}
        >
          <Plus />
          {t('Ghi sự cố')}
        </button>
      }
    >
      <div className="stack">
        <Filter q={q} set={find} placeholder={t('Tìm lỗi, log, giả thuyết…')} />
        {!list.length && <Empty>{t('Chưa có bản ghi phù hợp.')}</Empty>}
        {list.map((x) => (
          <Link className="panel pad item" key={x.id} to={'/debug/' + x.id}>
            {x.title || t('Chưa đặt tên')}
            <p>{x.fields['Nguyên nhân gốc'] || x.fields['Hành vi thực tế']}</p>
            <small>{dateTime(x.updated, lang)}</small>
          </Link>
        ))}
      </div>
    </Page>
  )
}

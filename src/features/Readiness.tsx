import { CourseText, useLocale } from '../lib/locale'
import { useStore } from '../lib/store'
import tasks from '../content/curriculum/readiness.json'

export function Readiness() {
  const { t: label } = useLocale()

  const { d, set } = useStore()
  const marks = d.readiness
  const core = tasks.filter((t) => t.group === 'B')
  const assessed = tasks.filter((t) => t.id in marks).length
  const total = core.reduce((n, t) => n + (marks[t.id] ?? 0), 0)
  const done = core.every((t) => t.id in marks)
  const gaps = core.filter((t) => (marks[t.id] ?? 0) < (t.required ? 2 : 1))
  return (
    <details className="panel pad space">
      <summary>
        {label('Tự đánh giá đầu vào · ')}
        {assessed}/{tasks.length}
        {label(' mục')}
      </summary>
      <p>
        {label(
          'Làm mỗi phép thử trong tối đa 20 phút. Sau 5 phút tự nhớ, bạn có thể tra man page. Giữ log hoặc diff trong sổ tay. Chấm 0 nếu chưa làm được, 1 nếu cần gợi ý, 2 khi tự làm, giải thích và đưa ra phản ví dụ.',
        )}
      </p>
      <p>
        {label(
          'Nhóm B giúp bạn chuẩn bị cho kernel. Nhóm S cần kiểm chứng riêng trên môi trường liên quan.',
        )}
      </p>
      {tasks.map((t) => (
        <details key={t.id}>
          <summary>
            {t.group} · <CourseText text={t.name} /> ·{' '}
            {marks[t.id] === undefined ? label('Chưa chấm') : marks[t.id] + '/2'}
          </summary>
          <p>
            <CourseText text={t.task} />
          </p>
          <p>
            <CourseText text={t.evidence} />
          </p>
          <label>
            {label('Điểm ')}
            {t.name}{' '}
            <select
              value={marks[t.id] ?? ''}
              onChange={(e) => {
                const next = { ...marks }
                if (!e.target.value) delete next[t.id]
                else next[t.id] = Number(e.target.value)
                set({ readiness: next })
              }}
            >
              <option value="">{label('Chưa chấm')}</option>
              <option value="0">{label('0 · Chưa làm được')}</option>
              <option value="1">{label('1 · Cần gợi ý')}</option>
              <option value="2">{label('2 · Tự chứng minh')}</option>
            </select>
          </label>
        </details>
      ))}
      <div className="callout space" aria-live="polite">
        {!done ? (
          label('Chấm đủ nhóm B để nhận gợi ý học bù.')
        ) : (
          <>
            {label('Nhóm B đạt ')}
            {total}/{core.length * 2}.{' '}
            {total < 10
              ? label('Dành 3–6 tuần củng cố C, ownership, Make, Git và POSIX.')
              : total < 16 || gaps.length
                ? label('Dành 1–3 tuần tự viết lại, tạo ca biên và thi lại.')
                : label('Đã đạt ngưỡng nền tảng đề xuất. Tiếp tục theo lộ trình.')}
            {!!gaps.length && (
              <p>
                {label('Ưu tiên ')}
                {gaps.map((t) => t.name).join(', ')}.
              </p>
            )}
          </>
        )}
      </div>
      <p>
        {label(
          'Trước tuần 9, hướng tới 16/18 điểm nhóm B, không có mục 0. C, pointer, memory và Linux C cần đạt 2. Với điện tử, MCU và cross-build, cần tự chứng minh từng kỹ năng liên quan trước khi dùng thiết bị thật.',
        )}
      </p>
    </details>
  )
}

import { CourseText, useLocale } from '../lib/locale'
import { Children, memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, Download, Search, X } from 'lucide-react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import '../lib/highlighting'
import { Formula } from './Formula'
import { Highlight, themes, type Language } from 'prism-react-renderer'
import { useStore } from '../lib/store'
import { glossary, ready, type Week } from '../content'
export { contains } from '../lib/search'
export function Page({
  title,
  info,
  action,
  children,
}: {
  title: ReactNode
  info?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <>
      <div className="pageTitle">
        <div>
          <h1>{title}</h1>
          {info && <p>{info}</p>}
        </div>
        {action}
      </div>
      {children}
    </>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const { t } = useLocale()

  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector('input')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="pad stack">
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" aria-label={t('Đóng')} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function IconButton({
  label,
  onClick,
  children,
  active = false,
}: {
  label: string
  onClick: () => void
  children: ReactNode
  active?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={'icon ' + (active ? 'chosen' : '')}
    >
      {children}
    </button>
  )
}
export function Filter({
  q,
  set,
  placeholder = 'Tìm kiếm…',
}: {
  q: string
  set: (s: string) => void
  placeholder?: string
}) {
  const { t } = useLocale()
  return (
    <label className="filter">
      <Search />
      <input
        type="search"
        aria-label={t(placeholder)}
        value={q}
        placeholder={t(placeholder)}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function ChooseLesson({
  id,
  onChange,
  all,
}: {
  id: string
  onChange: (id: string) => void
  all?: string
}) {
  const { t } = useLocale()

  return (
    <select aria-label={t('Chọn bài học')} value={id} onChange={(e) => onChange(e.target.value)}>
      {all && <option value="">{all}</option>}
      {ready.map((w) => (
        <option key={w.id} value={w.id}>
          {t(w.title)}
        </option>
      ))}
    </select>
  )
}
export function Mode() {
  const { t } = useLocale()

  const { d, set } = useStore()
  return (
    <select
      aria-label={t('Chế độ học')}
      value={d.mode}
      onChange={(e) => set({ mode: e.target.value as typeof d.mode })}
    >
      {['Tự lập', 'Hướng dẫn', 'Có AI'].map((m) => (
        <option key={m} value={m}>
          {t(m)}
        </option>
      ))}
    </select>
  )
}
export function Meter({ value }: { value: number }) {
  const { t } = useLocale()

  return (
    <div
      className="meter"
      role="progressbar"
      aria-valuenow={value}
      aria-label={t('Tiến độ')}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: value + '%' }} />
    </div>
  )
}
export function CopyText({ text, label }: { text: string; label?: string }) {
  const { t } = useLocale()

  const [copied, set] = useState(false)
  const { notify } = useStore()
  return (
    <button
      className="flat"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set(true)
          setTimeout(() => set(false), 1800)
        } catch {
          notify(t('Trình duyệt chặn clipboard. Hãy chọn văn bản để sao chép.'))
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? t('Đã chép') : (label ?? t('Sao chép'))}
    </button>
  )
}
export function Code({ code, lang = 'bash' }: { code: string; lang?: string }) {
  const {t}=useLocale()
  const [wrap,setWrap]=useState(false),[lines,setLines]=useState(false)
  return (
    <div className={'code '+(wrap?'codeWrap ':'')+(lines?'codeLines':'')}>
      <div className="row">
        <small>{lang}</small>
        <div className="flex codeActions">
          <button className="flat" aria-pressed={wrap} onClick={()=>setWrap(!wrap)}>{t('Xuống dòng')}</button>
          <button className="flat" aria-pressed={lines} onClick={()=>setLines(!lines)}>{t('Số dòng')}</button>
          <CopyText text={code} />
        </div>
      </div>
      <Highlight code={code.trimEnd()} language={lang as Language} theme={themes.vsDark}>
        {({ tokens, getLineProps, getTokenProps }) => (
          <pre tabIndex={0} translate="no">
            {tokens.map((l, i) => (
              <div key={i} data-line={i+1} {...getLineProps({ line: l })}>
                {l.map((token, j) => (
                  <span key={j} {...getTokenProps({ token })} />
                ))}
              </div>
            ))}
          </pre>
        )}
      </Highlight>
    </div>
  )
}
function FlowMap({ source, course }: { source: string; course: boolean }) {
  const { t } = useLocale()
  const [stepwise,setStepwise]=useState(false),[step,setStep]=useState(0)
  const steps = source
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf('|')
      return i > -1 ? [line.slice(0, i).trim(), line.slice(i + 1).trim()] : [line.trim(), '']
    })
  return (
    <figure className="flowMap" aria-label={t('Sơ đồ luồng thực thi')}>
      <div className="flowHeader"><small>{t('Sơ đồ luồng thực thi')} · {steps.length} {t('bước')}</small><button className="flat" aria-pressed={stepwise} onClick={()=>{setStepwise(!stepwise);setStep(0)}}>{t(stepwise?'Xem toàn bộ':'Xem từng bước')}</button></div>
      {stepwise&&<div className="flowStepRail" aria-label={t('Các bước')} >{steps.map(([label],i)=><button key={i} aria-pressed={i===step} title={label} onClick={()=>setStep(i)}>{i+1}</button>)}</div>}
      <ol>
        {steps.map(([label, explanation], i) => (
          <li key={label + i} hidden={stepwise&&step!==i}>
            <details open>
              <summary>{course ? <CourseText text={label} /> : label}</summary>
              <p>{course ? <CourseText text={explanation} /> : explanation}</p>
            </details>
          </li>
        ))}
      </ol>
      {stepwise&&<div className="row flowNav"><button disabled={step===0} onClick={()=>setStep(step-1)}>{t('Bước trước')}</button><small aria-live="polite">{step+1}/{steps.length}</small><button disabled={step===steps.length-1} onClick={()=>setStep(step+1)}>{t('Bước sau')}</button></div>}
    </figure>
  )
}
// Keep Markdown subtrees mounted during reading-position updates, including open flow steps.
const translateChildren = (children: ReactNode) =>
  Children.map(children, (part) => (typeof part === 'string' ? <CourseText text={part} /> : part))
const ProseTags = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'th',
  'td',
  'blockquote',
  'strong',
  'em',
  'del',
] as const
const localizedMarkdown = Object.fromEntries(
  ProseTags.map((Tag) => [
    Tag,
    ({ children, ...rest }: { children?: ReactNode; node?: unknown }) => {
      const attrs = { ...rest }
      delete attrs.node
      return <Tag {...attrs}>{translateChildren(children)}</Tag>
    },
  ]),
) as Components
export const MD = memo(function MD({ text, course = false }: { text: string; course?: boolean }) {
  const { t } = useLocale()

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        ...(course ? localizedMarkdown : {}),
        table: ({ children }) => (
          <div
            className="mdTableScroll"
            role="region"
            aria-label={t('Bảng nội dung · cuộn ngang khi cần')}
            tabIndex={0}
          >
            <table className="mdTable">{children}</table>
          </div>
        ),
        pre: ({ children }) => <>{children}</>,
        code: ({ className, children }) =>
          className === 'language-flow' ? (
            <FlowMap source={String(children)} course={course} />
          ) : className === 'language-formula' ? (
            <Formula source={String(children)} course={course} />
          ) : className ? (
            <Code lang={className.replace('language-', '')} code={String(children)} />
          ) : (
            <code translate="no">{children}</code>
          ),
        img: ({ alt }) => <span>{course ? <CourseText text={alt} /> : alt}</span>,
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer">
            {course ? translateChildren(children) : children}
          </a>
        ),
      }}
    >
      {text}
    </ReactMarkdown>
  )
})
export function Terms({ week }: { week: Week }) {
  const { t } = useLocale()

  return (
    <div className="flex">
      {glossary
        .filter((x) => x.lesson === week.id)
        .map((x) => (
          <details className="term" key={x.term}>
            <summary>{x.term}</summary>
            <p>
              <CourseText text={x.definition} />
            </p>
            <Link to={'/tu-dien?q=' + encodeURIComponent(x.term)}>{t('Xem ví dụ')}</Link>
          </details>
        ))}
    </div>
  )
}
export function Checks({
  items,
  values,
  onChange,
}: {
  items: string[]
  values: number[]
  onChange: (v: number[]) => void
}) {
  return (
    <div className="checks">
      {items.map((item, i) => (
        <label key={item}>
          <input
            type="checkbox"
            checked={values.includes(i)}
            onChange={(e) => onChange(e.target.checked ? [...values, i] : values.filter((v) => v !== i))}
          />
          <CourseText text={item} />
        </label>
      ))}
    </div>
  )
}
export function DownloadLabs() {
  const { t } = useLocale()

  return (
    <a className="button" href="./labs.zip" download>
      <Download />
      {t('Mã lab (.zip)')}
    </a>
  )
}
export function download(name: string, text: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type })),
    link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}

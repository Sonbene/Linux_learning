import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, Download, Search, X } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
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
  title: string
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
          <button className="icon" aria-label="Đóng" onClick={close}>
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
  return (
    <label className="filter">
      <Search />
      <input
        type="search"
        aria-label={placeholder}
        value={q}
        placeholder={placeholder}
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
  return (
    <select aria-label="Chọn bài học" value={id} onChange={(e) => onChange(e.target.value)}>
      {all && <option value="">{all}</option>}
      {ready.map((w) => (
        <option key={w.id} value={w.id}>
          {w.title}
        </option>
      ))}
    </select>
  )
}
export function Mode() {
  const { d, set } = useStore()
  return (
    <select
      aria-label="Chế độ học"
      value={d.mode}
      onChange={(e) => set({ mode: e.target.value as typeof d.mode })}
    >
      {['Tự lập', 'Hướng dẫn', 'Có AI'].map((m) => (
        <option key={m}>{m}</option>
      ))}
    </select>
  )
}
export function Meter({ value }: { value: number }) {
  return (
    <div
      className="meter"
      role="progressbar"
      aria-valuenow={value}
      aria-label="Tiến độ"
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: value + '%' }} />
    </div>
  )
}
export function CopyText({ text }: { text: string }) {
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
          notify('Trình duyệt chặn clipboard. Hãy chọn văn bản để sao chép.')
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? 'Đã chép' : 'Sao chép'}
    </button>
  )
}
export function Code({ code, lang = 'bash' }: { code: string; lang?: string }) {
  return (
    <div className="code">
      <div className="row">
        <small>{lang}</small>
        <CopyText text={code} />
      </div>
      <Highlight code={code.trimEnd()} language={lang as Language} theme={themes.vsDark}>
        {({ tokens, getLineProps, getTokenProps }) => (
          <pre tabIndex={0}>
            {tokens.map((l, i) => (
              <div key={i} {...getLineProps({ line: l })}>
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
function FlowMap({ source }: { source: string }) {
  const steps = source
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf('|')
      return i > -1 ? [line.slice(0, i).trim(), line.slice(i + 1).trim()] : [line.trim(), '']
    })
  return (
    <figure className="flowMap" aria-label="Sơ đồ luồng thực thi">
      <ol>
        {steps.map(([label, explanation], i) => (
          <li key={label + i}>
            <details open>
              <summary>{label}</summary>
              <p>{explanation}</p>
            </details>
          </li>
        ))}
      </ol>
    </figure>
  )
}
// Keep Markdown subtrees mounted during reading-position updates, including open flow steps.
export const MD = memo(function MD({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        table: ({ children }) => (
          <div
            className="mdTableScroll"
            role="region"
            aria-label="Bảng nội dung · cuộn ngang khi cần"
            tabIndex={0}
          >
            <table className="mdTable">{children}</table>
          </div>
        ),
        pre: ({ children }) => <>{children}</>,
        code: ({ className, children }) =>
          className === 'language-flow' ? (
            <FlowMap source={String(children)} />
          ) : className === 'language-formula' ? (
            <Formula source={String(children)} />
          ) : className ? (
            <Code lang={className.replace('language-', '')} code={String(children)} />
          ) : (
            <code>{children}</code>
          ),
        img: ({ alt }) => <span>{alt}</span>,
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        ),
      }}
    >
      {text}
    </ReactMarkdown>
  )
})
export function Terms({ week }: { week: Week }) {
  return (
    <div className="flex">
      {glossary
        .filter((x) => x.lesson === week.id)
        .map((x) => (
          <details className="term" key={x.term}>
            <summary>{x.term}</summary>
            <p>{x.definition}</p>
            <Link to={'/tu-dien?q=' + encodeURIComponent(x.term)}>Xem ví dụ</Link>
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
          {item}
        </label>
      ))}
    </div>
  )
}
export function DownloadLabs() {
  return (
    <a className="button" href="./labs.zip" download>
      <Download />
      Mã lab (.zip)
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

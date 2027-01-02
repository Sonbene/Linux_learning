import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import dictionary from './en.json'
import { englishReaderLabels } from '../content/english'

export type Language = 'vi' | 'en'
type Status = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'unavailable' | 'error'
type NativeTranslator = { translate: (text: string) => Promise<string>; destroy?: () => void }
type NativeAPI = {
  availability: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<string>
  create: (options: {
    sourceLanguage: string
    targetLanguage: string
    monitor: (target: EventTarget) => void
  }) => Promise<NativeTranslator>
}
const api = () => (globalThis as typeof globalThis & { Translator?: NativeAPI }).Translator
const pair = { sourceLanguage: 'vi', targetLanguage: 'en' }
export const languageKey = 'elm:language'
const en = dictionary as Record<string, string>
const vietnamese = /[À-ỹĐđ]/u
export function translateLabel(lang: Language, source: string): string {
  if (lang !== 'en')
    return source.replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&')
  const key = source.trim().replace(/\s+/g, ' ')
  const localized = Object.hasOwn(englishReaderLabels, key) ? englishReaderLabels[key] : Object.hasOwn(en, key) ? en[key] : undefined
  return localized !== undefined ? source.replace(source.trim(), localized) : source
}
const initial = (): Language => {
  try {
    return localStorage.getItem(languageKey) === 'en' ? 'en' : 'vi'
  } catch {
    return 'vi'
  }
}
// Only public course content enters this cache. Personal data never enters it.
const memory = new Map<string, string>()
let db: Promise<IDBDatabase | null> | undefined
function database() {
  return (db ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open('elm-public-translations-v1', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('vi-en')
      request.onsuccess = () => resolve(request.result)
      request.onerror = request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  }))
}
async function cached(source: string): Promise<string | undefined> {
  const local = memory.get(source)
  if (local !== undefined) return local
  const connection = await database()
  if (!connection) return
  return new Promise((resolve) => {
    try {
      const req = connection.transaction('vi-en').objectStore('vi-en').get(source)
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : undefined)
      req.onerror = () => resolve(undefined)
    } catch {
      resolve(undefined)
    }
  })
}
async function save(source: string, result: string) {
  if (memory.size >= 3000) memory.delete(memory.keys().next().value!)
  memory.set(source, result)
  const connection = await database()
  try {
    if (connection) {
      await new Promise<void>((resolve) => {
        const transaction = connection.transaction('vi-en', 'readwrite')
        transaction.oncomplete = transaction.onabort = transaction.onerror = () => resolve()
        transaction.objectStore('vi-en').put(result, source)
      })
    }
  } catch {
    /* Session cache remains valid. */
  }
}
// Protect inline technical examples such as backtick-delimited C expressions,
// flags, exact numeric formulas, paths and URLs; markdown inline code is never submitted.
export async function translateProse(translator: NativeTranslator, source: string): Promise<string> {
  const spans = source.split(
    /(`[^`\n]+`|https?:\/\/[^\s]+|\b0x[0-9a-fA-F]+\b|(?:\/[\w.-]+){2,}|\b[\w]+\([^()\n]*\)|(?:\b\w+\s*[=<>+%]\s*[\w()+%*/-]+))/g,
  )
  const result: string[] = []
  for (let i = 0; i < spans.length; i++) {
    const part = spans[i]
    if (i % 2 || !vietnamese.test(part)) {
      result.push(part)
      continue
    }
    // Most rendered paragraphs are short. Bound unusually long passages.
    const chunks = part.match(/[\s\S]{1,1200}(?:\s|$)|[\s\S]{1,1200}/g) ?? []
    for (const chunk of chunks) {
      if (!vietnamese.test(chunk) || !chunk.trim()) {
        result.push(chunk)
        continue
      }
      const translated = await translator.translate(chunk.trim())
      result.push(chunk.match(/^\s*/)?.[0] + translated + chunk.match(/\s*$/)?.[0])
    }
  }
  return result.join('')
}
type Locale = {
  lang: Language
  choose: (lang: Language) => void
  t: (source: string) => string
  status: Status
  download: number
  enable: () => void
  request: (source: string, active: () => boolean) => Promise<string | undefined>
}
const LocaleContext = createContext<Locale>({
  lang: 'vi',
  choose: () => {},
  t: (s) => s,
  status: 'idle',
  download: 0,
  enable: () => {},
  request: async () => undefined,
})
export const useLocale = () => useContext(LocaleContext)
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState(initial)
  const [status, setStatus] = useState<Status>('idle')
  const [download, setDownload] = useState(0)
  const translator = useRef<NativeTranslator | null>(null)
  const pending = useRef(false)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const statusCheck = useRef(0)
  const t = useCallback((source: string) => translateLabel(lang, source), [lang])
  const choose = (next: Language) => setLang(next)
  const enable = useCallback(() => {
    const native = api()
    if (!native || pending.current || translator.current) return
    pending.current = true
    setStatus('downloading')
    setDownload(0)
    // Downloads require a user gesture; already-installed models can be reopened.
    native
      .create({
        ...pair,
        monitor(target) {
          target.addEventListener('downloadprogress', (event) => {
            const loaded = (event as ProgressEvent).loaded
            if (Number.isFinite(loaded))
              setDownload(Math.max(0, Math.min(100, Math.round(loaded * 100))))
          })
        },
      })
      .then((value) => {
        translator.current = value
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
      .finally(() => {
        pending.current = false
      })
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    try {
      localStorage.setItem(languageKey, lang)
    } catch {
      /* Language still works for this visit. */
    }
    const id = ++statusCheck.current
    if (lang !== 'en' || translator.current || pending.current) return
    const native = api()
    if (!native) {
      setStatus('unavailable')
      return
    }
    setStatus('checking')
    native
      .availability(pair)
      .then((availability) => {
        if (statusCheck.current !== id || pending.current || translator.current) return
        if (availability === 'available') enable()
        else setStatus(availability === 'unavailable' ? 'unavailable' : 'available')
      })
      .catch(() => {
        if (statusCheck.current === id) setStatus('unavailable')
      })
  }, [lang, enable])
  const request = useCallback(async (source: string, active: () => boolean) => {
    const existing = await cached(source)
    if (existing !== undefined) return existing
    if (!translator.current || !active()) return
    // Serialize calls, cancel off-screen work before it begins, and reuse exact passages.
    const job = queue.current.then(async () => {
      if (!active()) return
      const again = await cached(source)
      if (again !== undefined) return again
      try {
        const value = await translateProse(translator.current!, source)
        if (!value.trim()) return undefined
        await save(source, value)
        return value
      } catch {
        return undefined
      }
    })
    queue.current = job.catch(() => undefined)
    return job
  }, [])
  return (
    <LocaleContext.Provider value={{ lang, choose, t, status, download, enable, request }}>
      {children}
    </LocaleContext.Provider>
  )
}
export function LanguageSelect({ compact = false }: { compact?: boolean }) {
  const { lang, choose } = useLocale()
  return (
    <select
      className="languageSelect"
      aria-label="Language / Ngôn ngữ"
      title="Tiếng Việt / English"
      value={lang}
      onChange={(e) => choose(e.target.value === 'en' ? 'en' : 'vi')}
    >
      <option value="vi">{compact ? 'VI' : 'VI · Tiếng Việt'}</option>
      <option value="en">{compact ? 'EN' : 'EN · English'}</option>
    </select>
  )
}
export function TranslationNotice({ bundled = false }: { bundled?: boolean }) {
  const { lang, status, download, enable } = useLocale()
  if (lang !== 'en') return null
  if (bundled) return (
    <aside className="translationNotice" role="status">
      <div>
        <strong>English reader edition · available offline</strong>
        <small>The English article, objectives, mechanism diagram, interviews and self-checks are included with the site. Code and commands are preserved from the Vietnamese original. This edition is adapted for clarity, not a word-for-word translation. Labs, quiz questions, flashcards and other linked material may still use Vietnamese or optional on-device translation.</small>
      </div>
      {(status === 'available' || status === 'error') && <button onClick={enable}>{status === 'error' ? 'Retry translation' : 'Enable translation for remaining material'}</button>}
    </aside>
  )
  return (
    <aside className="translationNotice" role="status" aria-live="polite">
      <div>
        <strong>English course content</strong>
        <small>
          {status === 'ready'
            ? 'On-device machine translation is active. Visible passages translate progressively; untranslated passages remain in Vietnamese. Verify technical details against the original.'
            : status === 'unavailable'
              ? 'On-device translation is unavailable in this browser. The interface is in English; untranslated lessons remain in Vietnamese. Open in a supported Chrome browser or use your browser’s page translation.'
              : status === 'downloading'
                ? 'Preparing the browser’s translation model… ' + download + '%'
                : status === 'error'
                  ? 'The translation model could not start. Retry or use browser page translation.'
                  : status === 'checking'
                    ? 'Checking browser translation support…'
                    : 'Enable on-device translation for lesson text, labs, quizzes and review cards. Cached translations are reused. No personal learning data is translated.'}
        </small>
      </div>
      {(status === 'available' || status === 'error') && (
        <button onClick={enable}>
          {status === 'error' ? 'Retry translation' : 'Enable lesson translation'}
        </button>
      )}
    </aside>
  )
}
// This component is exclusively for public curriculum content. Do not wrap user notes,
// terminal inputs, journal entries, or custom flashcards.
export function CourseText({ text }: { text: string | undefined }) {
  const { lang, t, status, request } = useLocale()
  const source = text ?? ''
  const label = t(source)
  const [visible, setVisible] = useState(false)
  const [translation, setTranslation] = useState<{ source: string; value: string }>()
  const ref = useRef<HTMLSpanElement>(null)
  const needs = lang === 'en' && label === source && vietnamese.test(source)
  useEffect(() => {
    if (!needs) return
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '500px',
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [needs])
  useEffect(() => {
    if (!needs || !visible) return
    let active = true
    void request(source, () => active).then((value) => {
      if (active && value !== undefined) setTranslation({ source, value })
    })
    return () => {
      active = false
    }
  }, [needs, source, status, visible, request])
  if (!needs) return <>{label}</>
  const translated = translation?.source === source ? translation.value : undefined
  return (
    <span ref={ref} lang={translated ? 'en' : 'vi'}>
      {translated ?? source}
    </span>
  )
}

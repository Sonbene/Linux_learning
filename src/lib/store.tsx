import { useLocale } from './locale'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { day, fresh, restore, storageKey, type Data } from './data'
type Store = {
  d: Data
  set: (v: Partial<Data> | ((d: Data) => Partial<Data>)) => void
  replace: (v: Data) => void
  notify: (s: string) => void
}
const Context = createContext<Store | null>(null)
export const useStore = () => useContext(Context)!
export function Provider({ children }: { children: ReactNode }) {
  const { t } = useLocale()

  const [failed, setFailed] = useState(false)
  const [d, update] = useState<Data>(() => {
    try {
      const v = localStorage.getItem(storageKey)
      return v ? restore(v) : fresh()
    } catch {
      setFailed(true)
      return fresh()
    }
  })
  const [warning, warn] = useState(false)
  const [msg, notify] = useState('')
  const { pathname } = useLocation()
  const active = useRef(Date.now())
  const set: Store['set'] = (v) => update((d) => ({ ...d, ...(typeof v === 'function' ? v(d) : v) }))
  useEffect(() => {
    document.documentElement.dataset.theme = d.theme
    if (!failed)
      try {
        localStorage.setItem(storageKey, JSON.stringify(d))
        warn(false)
      } catch {
        warn(true)
      }
  }, [d, failed])
  useEffect(() => {
    if (msg) {
      const id = setTimeout(() => notify(''), 3000)
      return () => clearTimeout(id)
    }
  }, [msg])
  useEffect(() => {
    active.current = Date.now()
    if (!/^\/(bai|lab|quiz|the|terminal|so-tay|debug|lenh|tu-dien|du-an|mo-phong)(\/|$)/.test(pathname)) return
    let last = Date.now()
    function tick() {
      const now = Date.now(),
        delta = Math.floor((now - last) / 1000)
      if (
        delta >= 1 &&
        delta <= 10 &&
        !document.hidden &&
        document.hasFocus() &&
        now - active.current <= 120000
      ) {
        const date = day()
        set((prev) => ({
          activity: { ...prev.activity, [date]: Math.min(90000, (prev.activity[date] ?? 0) + delta) },
        }))
      }
      last = now
    }
    const pulse = () => {
      active.current = Date.now()
    }
    const events = ['scroll', 'pointerdown', 'keydown', 'focus']
    events.forEach((x) => window.addEventListener(x, pulse, true))
    const t = setInterval(tick, 5000)
    return () => {
      clearInterval(t)
      events.forEach((x) => window.removeEventListener(x, pulse, true))
    }
  }, [pathname])
  return (
    <Context.Provider
      value={{
        d,
        set,
        replace(v) {
          setFailed(false)
          update(v)
        },
        notify,
      }}
    >
      {(failed || warning) && (
        <aside role="alert" className="warning">
          {failed
            ? t(
                'Không đọc được bản lưu. Tự lưu đang tắt để bảo vệ dữ liệu cũ. Hãy khôi phục hoặc đặt lại trong Cài đặt.',
              )
            : t('Không thể lưu. Hãy xuất JSON ngay và kiểm tra dung lượng trình duyệt.')}
        </aside>
      )}
      {children}
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </Context.Provider>
  )
}

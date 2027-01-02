import { LanguageProvider, LanguageSelect, TranslationNotice, useLocale } from './lib/locale'
import { createRoot } from 'react-dom/client'
import { HashRouter, Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useEffect, useLayoutEffect, useState } from 'react'
import {
  BookOpen,
  BookOpenText,
  ChartNoAxesColumn,
  ChevronRight,
  ChevronsLeft,
  ClipboardList,
  FlaskConical,
  FolderKanban,
  Workflow,
  Layers3,
  LayoutDashboard,
  Map,
  Menu,
  Moon,
  NotebookPen,
  PanelsTopLeft,
  PanelLeftOpen,
  Search,
  Settings2,
  SquareTerminal,
  Sun,
  TerminalSquare,
  Bug,
  WifiOff,
  X,
} from 'lucide-react'
import { Provider, useStore } from './lib/store'
import { byId, modules, ready } from './content'
import { hasEnglishLesson } from './content/english'
import { Dashboard, Analytics } from './features/Dashboard'
import { Roadmap } from './features/Roadmap'
import { Projects } from './features/Projects'
import { Mechanisms } from './features/Mechanisms'
import { Lesson, Labs } from './features/Lesson'
import { Cards, Quiz, Terminal } from './features/Practice'
import { Journal, Notebook } from './features/Notebook'
import { Reference, Finder, Settings } from './features/Library'
import { IconButton } from './components/common'
import './styles.css'

const nav = [
  {
    label: 'Học tập',
    links: [
      ['', 'Tổng quan', LayoutDashboard],
      ['lo-trinh', 'Lộ trình', Map],
      ['du-an', 'Dự án thực chiến', FolderKanban],
      ['mo-phong', 'Xưởng mô phỏng', Workflow],
      ['lab', 'Phòng lab', FlaskConical],
      ['terminal', 'Terminal', SquareTerminal],
    ],
  },
  {
    label: 'Ôn luyện',
    links: [
      ['quiz', 'Quiz', ClipboardList],
      ['the', 'Flashcard', Layers3],
      ['thong-ke', 'Thống kê', ChartNoAxesColumn],
    ],
  },
  {
    label: 'Công cụ',
    links: [
      ['so-tay', 'Sổ tay', NotebookPen],
      ['debug', 'Nhật ký debug', Bug],
      ['lenh', 'Lệnh Linux', TerminalSquare],
      ['tu-dien', 'Thuật ngữ', BookOpenText],
    ],
  },
] as const
function App() {
  const { t } = useLocale()

  const { d, set } = useStore(),
    loc = useLocation(),
    go = useNavigate()
  const [drawer, open] = useState(false),
    [compact, collapse] = useState(false),
    [finder, find] = useState(false),
    [focus, focusOn] = useState(false)
  const [online, network] = useState(navigator.onLine)
  const [, path, id] = loc.pathname.split('/'),
    q = new URLSearchParams(loc.search).get('q') || ''
  const w = byId(id)
  const current = t(
    nav.flatMap((g) => [...g.links]).find((x) => x[0] === path)?.[1] ??
      (path === 'bai' ? 'Bài học' : path === 'cai-dat' ? 'Cài đặt' : 'Liên kết không hợp lệ'),
  )
  useLayoutEffect(() => {
    open(false)
    focusOn(false)

    if (path !== 'bai') window.scrollTo(0, 0)
    if (path === 'lo-trinh' && id) document.getElementById(id)?.scrollIntoView({ block: 'start' })
    if (path === 'bai' && loc.search.includes('refs=1'))
      requestAnimationFrame(() =>
        Array.from(document.querySelectorAll('h2'))
          .find((x) => x.hasAttribute('data-official-references'))
          ?.scrollIntoView(),
      )
  }, [loc.key, id, path, loc.search])
  useEffect(() => {
    document.title = current + ' · Embedded Linux Mastery'
  }, [current])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) find(true)
      }
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        open(false)
        focusOn(false)
      }
    }
    const change = () => network(navigator.onLine)
    window.addEventListener('keydown', key)
    window.addEventListener('online', change)
    window.addEventListener('offline', change)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('online', change)
      window.removeEventListener('offline', change)
    }
  }, [])
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1001px)')
    const resize = () => {
      if (wide.matches) open(false)
    }
    wide.addEventListener('change', resize)
    if (drawer) document.querySelector<HTMLAnchorElement>('.sidebar .active')?.focus()
    return () => wide.removeEventListener('change', resize)
  }, [drawer])
  const theme = d.theme === 'dark'
  const active = modules[d.last] ? d.last : ready[0].id
  function content() {
    switch (path) {
      case '':
        return <Dashboard />
      case 'lo-trinh':
        return <Roadmap id={id} />
      case 'bai':
        if (w && modules[id])
          return <Lesson w={w} m={modules[id]!} focus={focus} toggleFocus={() => focusOn(!focus)} />
        break
      case 'mo-phong':
        return <Mechanisms id={id || ''} />
      case 'du-an':
        return <Projects id={id || ''} />
      case 'lab':
        return <Labs id={id} />
      case 'terminal':
        return <Terminal />
      case 'quiz':
        return <Quiz id={id || active} />
      case 'the':
        return <Cards id={id || ''} q={q} />
      case 'thong-ke':
        return <Analytics />
      case 'so-tay':
        return <Notebook id={id} />
      case 'debug':
        return <Journal id={id} />
      case 'lenh':
      case 'tu-dien':
        return <Reference terms={path === 'tu-dien'} q={q} />
      case 'cai-dat':
        return <Settings />
    }
    return (
      <div className="panel pad">
        <h1>{w ? 'Coming Soon' : t('Không tìm thấy trang')}</h1>
        <Link to="/lo-trinh">{t('Về lộ trình')}</Link>
      </div>
    )
  }
  return (
    <div
      className={
        'app ' + (compact ? 'compact ' : '') + (drawer ? 'drawer ' : '') + (focus ? 'focus ' : '')
      }
    >
      <button className="skip" onClick={() => document.querySelector('main')?.focus()}>
        {t('Đến nội dung')}
      </button>
      {drawer && (
        <button className="scrim" aria-label={t('Đóng điều hướng')} onClick={() => open(false)} />
      )}
      <aside className="sidebar">
        <div className="brand">
          <Link to="/">
            <img src="./mark.svg" width="39" height="39" alt="" />
            <span>
              Embedded Linux<small>MASTERY</small>
            </span>
          </Link>
          <button className="icon mobile" aria-label={t('Đóng menu')} onClick={() => open(false)}>
            <X />
          </button>
        </div>
        <nav aria-label={t('Điều hướng chính')}>
          {nav.map((g) => (
            <div key={t(g.label)}>
              <div className="groupLabel">{t(g.label)}</div>
              {g.links.map(([route, label, Icon]) => (
                <NavLink
                  key={route}
                  to={'/' + route}
                  end={!route}
                  className={({ isActive }) =>
                    isActive || (path === 'bai' && route === 'lo-trinh') ? 'active' : ''
                  }
                >
                  <Icon />
                  {t(label)}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sideBottom">
          <NavLink to="/cai-dat">
            <Settings2 />
            {t('Cài đặt')}
          </NavLink>
          <button className="flat desktop" onClick={() => collapse(true)}>
            <ChevronsLeft />
            {t('Thu gọn')}
          </button>
        </div>
      </aside>
      <div className="workspace" inert={drawer}>
        <header className="top">
          <div className="flex crumb">
            <button className="icon mobile" aria-label={t('Mở menu')} onClick={() => open(true)}>
              <Menu />
            </button>
            {compact ? (
              <button
                className="icon desktop"
                aria-label={t('Mở thanh bên')}
                onClick={() => collapse(false)}
              >
                <PanelLeftOpen />
              </button>
            ) : (
              <PanelsTopLeft className="desktop" />
            )}
            <span className="desktop">{t('Không gian học tập')}</span>
            <ChevronRight className="desktop" />
            <b className="desktop">{current}</b>
            <Link className="mobile wordmark" to="/">
              Embedded Linux <span>Mastery</span>
            </Link>
          </div>
          <div className="flex topActions">
            <LanguageSelect compact />
            {!online && (
              <span title={t('Ngoại tuyến')}>
                <WifiOff />
              </span>
            )}
            <button className="searchTrigger" aria-label={t('Tìm kiếm')} onClick={() => find(true)}>
              <Search />
              <span>{t('Tìm kiếm...')}</span>
              <kbd>Ctrl K</kbd>
            </button>
            <IconButton
              label={theme ? t('Chế độ sáng') : t('Chế độ tối')}
              onClick={() => set({ theme: theme ? 'light' : 'dark' })}
            >
              {theme ? <Sun /> : <Moon />}
            </IconButton>
            <button
              className="profile"
              aria-label={t('Thiết lập học tập')}
              title={t('Thiết lập học tập')}
              onClick={() => go('/cai-dat')}
            >
              <BookOpen />
            </button>
          </div>
        </header>
        <main tabIndex={-1} key={loc.pathname + loc.search}>
          {['bai', 'lab', 'quiz', 'the', 'lo-trinh', 'lenh', 'tu-dien', 'terminal', 'cai-dat'].includes(
            path,
          ) && <TranslationNotice bundled={path === 'bai' && hasEnglishLesson(id)} />}
          {content()}
        </main>
      </div>
      {finder && <Finder close={() => find(false)} />}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <HashRouter>
    <LanguageProvider>
      <Provider>
        <App />
      </Provider>
    </LanguageProvider>
  </HashRouter>,
)
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* Offline availability is reported in settings. */
    }),
  )

import type { FS } from './data'
import commands from '../content/commands/list.json'
const directory = () => ({ dir: true, body: '', mode: '755' })
const file = (body = '') => ({ dir: false, body, mode: '644' })
const home = '/home/dev'
export function newFS(): FS {
  return {
    cwd: home,
    history: [],
    wins: [],
    files: {
      '/': directory(),
      '/home': directory(),
      [home]: directory(),
      [home + '/lab']: directory(),
      [home + '/lab/boot.log']: file('INFO boot\nWARN uart\nINFO ready\n'),
      [home + '/readme.txt']: file('Embedded Linux Mastery\n'),
      '/tmp': directory(),
      '/etc': directory(),
      '/etc/hostname': file('board\n'),
    },
  }
}
export const goals = [
  {
    title: 'Tạo thư mục work trong /home/dev.',
    hint: 'Dùng mkdir với đường dẫn tuyệt đối.',
    test: (s: FS) => s.files[home + '/work']?.dir,
  },
  {
    title: 'Ghi đúng một dòng UART vào work/bus.txt.',
    hint: 'Kết hợp echo với dấu >.',
    test: (s: FS) => s.files[home + '/work/bus.txt']?.body === 'UART\n',
  },
  {
    title: 'Lọc dòng WARN của lab/boot.log vào work/warn.log bằng grep.',
    hint: 'Đưa nội dung file qua pipe rồi chuyển hướng kết quả.',
    test: (s: FS, cmd: string) =>
      /\bgrep\b/.test(cmd) && s.files[home + '/work/warn.log']?.body === 'WARN uart\n',
  },
  {
    title: 'Đổi quyền work/bus.txt thành 640.',
    hint: 'Dùng chmod với ba chữ số bát phân.',
    test: (s: FS) => s.files[home + '/work/bus.txt']?.mode === '640',
  },
  {
    title: 'Đổi tên bus.txt thành uart.txt trong work và giữ nội dung.',
    hint: 'mv nhận hai đường dẫn.',
    test: (s: FS) =>
      !s.files[home + '/work/bus.txt'] && s.files[home + '/work/uart.txt']?.body === 'UART\n',
  },
]
export function resolve(cwd: string, path: string) {
  const parts: string[] = []
  const raw = path.replace(/^~(?=\/|$)/, home)
  for (const p of (raw.startsWith('/') ? raw : cwd + '/' + raw).split('/')) {
    if (p === '..') parts.pop()
    else if (p && p !== '.') parts.push(p)
  }
  return '/' + parts.join('/')
}
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1)
const parent = (p: string) => p.slice(0, p.lastIndexOf('/')) || '/'
export function complete(fs: FS, line: string) {
  const token = line.split(/[\s|>]/).at(-1) ?? ''
  const prefix = line.slice(0, line.length - token.length)
  const start = token.slice(0, token.lastIndexOf('/') + 1)
  const options =
    !prefix.trim() || prefix.trimEnd().endsWith('|')
      ? commands.map((x) => x.name)
      : Object.keys(fs.files)
          .filter((p) => p !== '/' && parent(p) === resolve(fs.cwd, start))
          .map((p) => start + base(p) + (fs.files[p].dir ? '/' : ''))
  const matches = options.filter((x) => x.startsWith(token))
  return {
    line: matches.length === 1 ? prefix + matches[0] + (matches[0].endsWith('/') ? '' : ' ') : line,
    matches,
  }
}
function lex(line: string) {
  const parts: string[][] = [[]]
  let buf = '',
    quoted = '',
    inside = false,
    redirect = ''
  function flush() {
    if (inside) parts.at(-1)!.push(buf)
    inside = false
    buf = ''
  }
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '\\' && quoted !== "'" && i + 1 < line.length) {
      buf += line[++i]
      inside = true
    } else if (quoted) {
      if (c === quoted) quoted = ''
      else buf += c
    } else if (c === "'" || c === '"') {
      quoted = c
      inside = true
    } else if (/\s/.test(c)) flush()
    else if (c === '|' || c === '>') {
      flush()
      if (redirect || !parts.at(-1)!.length) throw Error('sh: syntax error')
      if (c === '>') {
        redirect = c
        if (line[i + 1] === '>') {
          redirect += '>'
          i++
        }
      }
      parts.push([])
    } else {
      buf += c
      inside = true
    }
  }
  flush()
  if (quoted || !parts.at(-1)!.length || (redirect && parts.at(-1)!.length !== 1))
    throw Error('sh: syntax error near end of line')
  return { target: redirect ? parts.pop()![0] : undefined, append: redirect === '>>', parts }
}
export function run(before: FS, raw: string) {
  const fs = structuredClone(before),
    line = raw.trim()
  if (!line) return { fs, output: '', clear: false, error: false }
  fs.history = [...fs.history, line].slice(-200)
  try {
    if (line.length > 2000) throw Error('sh: command too long')
    const { target, append, parts } = lex(line)
    let input = ''
    const f = fs.files
    for (const [cmd, ...args] of parts) {
      const err = (m: string): never => {
        throw Error(cmd + ': ' + m)
      }
      const path = (p: string) => resolve(fs.cwd, p)
      const exists = (p: string) => f[p] || err(p + ': No such file or directory')
      const dir = (p: string) => {
        if (!exists(p).dir) err(p + ': Not a directory')
      }
      const read = (p: string) => {
        const a = exists(p)
        if (a.dir) err(p + ': Is a directory')
        if (!(Number(a.mode[0]) & 4)) err(p + ': Permission denied')
        return a.body
      }
      const access = (p: string) => {
        dir(parent(p))
        if (f[p]?.dir) err(p + ': Is a directory')
        if (f[p] && !(Number(f[p].mode[0]) & 2)) err(p + ': Permission denied')
      }
      const a = args[0],
        b = args[1]
      const paths = args.map(path)
      const need = (n = 1) => {
        if (args.length < n) err('missing operand')
        if (args.length > n) err('too many arguments')
      }
      let out = ''
      switch (cmd) {
        case 'pwd':
          out = fs.cwd + '\n'
          break
        case 'whoami':
          out = 'dev\n'
          break
        case 'echo':
          out = (a === '-n' ? args.slice(1) : args).join(' ') + (a === '-n' ? '' : '\n')
          break
        case 'cd': {
          if (args.length > 1) err('too many arguments')
          const p = path(a ?? home)
          dir(p)
          fs.cwd = p
          break
        }
        case 'ls': {
          const opts = args.filter((x) => x.startsWith('-')).join('')
          if (/[^la-]/.test(opts)) err('unsupported option')
          const p = path(args.find((x) => !x.startsWith('-')) ?? '.')
          const list = exists(p).dir
            ? Object.keys(f)
                .filter(
                  (x) =>
                    x !== '/' && parent(x) === p && (opts.includes('a') || !base(x).startsWith('.')),
                )
                .sort()
            : [p]
          out = list
            .map(
              (x) =>
                (opts.includes('l') ? (f[x].dir ? 'd' : '-') + f[x].mode + ' ' : '') +
                base(x) +
                (f[x].dir ? '/' : '') +
                '\n',
            )
            .join('')
          break
        }
        case 'mkdir':
        case 'touch': {
          const deep = cmd === 'mkdir' && a === '-p'
          const ps = deep ? paths.slice(1) : paths
          if (!ps.length) err('missing operand')
          for (const p of ps) {
            if (cmd === 'mkdir') {
              if (f[p] && (!deep || !f[p].dir)) err(p + ': File exists')
              if (deep) {
                let q = ''
                for (const x of p.split('/').filter(Boolean)) {
                  q += '/' + x
                  f[q] ??= directory()
                  dir(q)
                }
              } else {
                dir(parent(p))
                f[p] = directory()
              }
            } else {
              dir(parent(p))
              f[p] ??= file()
            }
          }
          break
        }
        case 'cat':
          out = paths.length ? paths.map(read).join('') : input
          break
        case 'cp':
        case 'mv': {
          need(2)
          const from = paths[0],
            to = f[paths[1]]?.dir ? resolve(paths[1], base(from)) : paths[1]
          if (from === to) err('same file')
          read(from)
          access(to)
          f[to] = { ...f[from] }
          if (cmd === 'mv') delete f[from]
          break
        }
        case 'rm':
        case 'rmdir': {
          if (!paths.length) err('missing operand')
          for (const p of paths) {
            if (cmd === 'rm') {
              if (exists(p).dir) err(p + ': Is a directory')
            } else {
              dir(p)
              if (['/', '/home', home, fs.cwd].includes(p)) err('Device or resource busy')
              if (Object.keys(f).some((x) => parent(x) === p)) err('Directory not empty')
            }
            delete f[p]
          }
          break
        }
        case 'chmod':
          need(2)
          if (!/^[0-7]{3}$/.test(a)) err('invalid mode')
          exists(path(b)).mode = a
          break
        case 'grep': {
          const opts = a?.startsWith('-') ? a : ''
          if (/[^inv-]/.test(opts)) err('unsupported option')
          const [pat, p] = args.slice(opts ? 1 : 0)
          if (pat === undefined) err('missing pattern')
          const data = p ? read(path(p)) : input
          const norm = (s: string) => (opts.includes('i') ? s.toLowerCase() : s)
          const lines = data.split('\n')
          if (data.endsWith('\n')) lines.pop()
          out = lines
            .map((s, i) =>
              norm(s).includes(norm(pat)) !== opts.includes('v')
                ? (opts.includes('n') ? i + 1 + ':' : '') + s + '\n'
                : '',
            )
            .join('')
          break
        }
        case 'find': {
          const start = a && a !== '-name' ? a : '.',
            root = path(start)
          exists(root)
          const pattern = args[args.indexOf('-name') + 1]
          if (args.includes('-name') && !pattern) err('missing pattern')
          const match = (s: string) => {
            if (!args.includes('-name')) return true
            const chunks = pattern.split('*')
            let rest = s
            for (let i = 0; i < chunks.length; i++) {
              const piece = chunks[i]
              if (i === chunks.length - 1 && i > 0) return rest.endsWith(piece)
              const j = rest.indexOf(piece)
              if (j < 0 || (!i && j !== 0)) return false
              rest = rest.slice(j + piece.length)
            }
            return !rest
          }
          out = Object.keys(f)
            .filter(
              (x) => (x === root || x.startsWith(root === '/' ? '/' : root + '/')) && match(base(x)),
            )
            .sort()
            .map((x) => (start === '.' ? '.' + x.slice(root === '/' ? 0 : root.length) : x) + '\n')
            .join('')
          break
        }
        case 'history':
          out = fs.history.map((x, i) => '  ' + (i + 1) + '  ' + x + '\n').join('')
          break
        case 'clear':
          break
        case 'help':
          out = commands.map((c) => c.name).join('  ') + '\nTab · ↑ ↓ · | · > · >>\n'
          break
        default:
          err('command not found')
      }
      if (out.length > 50000) err('output limit')
      input = out
    }
    if (target !== undefined) {
      const p = resolve(fs.cwd, target)
      if (!target || !f[parent(p)]?.dir) throw Error('sh: No such file or directory')
      if (f[p]?.dir) throw Error('sh: Is a directory')
      if (f[p] && !(Number(f[p].mode[0]) & 2)) throw Error('sh: Permission denied')
      f[p] ??= file()
      f[p].body = (append ? f[p].body : '') + input
      input = ''
    }
    if (JSON.stringify(fs).length > 600000) throw Error('sh: simulator quota exceeded')
    const idx = fs.wins.length
    if (goals[idx]?.test(fs, line)) fs.wins.push(idx)
    return { fs, output: input, clear: line === 'clear', error: false }
  } catch (e) {
    return {
      fs: { ...before, history: fs.history },
      output: (e as Error).message,
      clear: false,
      error: true,
    }
  }
}

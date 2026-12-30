import { it, expect } from 'vitest'
import { ranked, contains } from '../src/lib/search'
it('ranks names and complete Vietnamese phrases above scattered matching words', () => {
  const scattered = { name: 'Bài một', text: ['thanh dữ liệu', 'ghi lên đĩa'] }
  const exact = { name: 'Bài bốn', text: ['đọc thanh ghi có tác dụng phụ'] }
  const title = { name: 'Đọc thanh ghi', text: [] }
  const term = { name: 'Thanh ghi', text: [] }
  expect(ranked([scattered, exact, title, term], '  THANH   ghi ')).toEqual([
    term,
    title,
    exact,
    scattered,
  ])
  expect(ranked([scattered, exact], 'doc thanh ghi')[0]).toEqual(exact)
  expect(ranked([exact], ' ')).toEqual([])
  expect(contains({ hiddenKey: 'Độ dài' }, 'do dai')).toBe(true)
  expect(contains({ hiddenKey: 'Độ dài' }, 'hiddenKey')).toBe(false)
})

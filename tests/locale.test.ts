import { describe, expect, it } from 'vitest'
import { translateLabel, translateProse } from '../src/lib/locale'
import weeks from '../src/content/curriculum/weeks.json'

describe('language selection', () => {
  it('preserves Vietnamese source and provides English titles for all weeks', () => {
    for (const week of weeks) {
      expect(translateLabel('vi', week.title)).toBe(week.title)
      expect(translateLabel('en', week.title)).not.toBe(week.title)
    }
    expect(translateLabel('en', ' Bài học ')).toBe(' Lesson ')
    expect(translateLabel('en', 'Lab')).toBe('Lab')
  })
  it('never submits protected code, paths, formulas or URL spans to the engine', async () => {
    const calls: string[] = []
    const source =
      'Dùng `read(fd, buf, 4)` ở /dev/vchar, rồi tính head=(7+2)%8 và xem https://docs.kernel.org/; giá trị 0xFF.'
    const translated = await translateProse(
      {
        translate: async (text) => {
          calls.push(text)
          return 'EN'
        },
      },
      source,
    )
    for (const protectedSpan of [
      '`read(fd, buf, 4)`',
      '/dev/vchar',
      'head=(7+2)%8',
      'https://docs.kernel.org/;',
      '0xFF',
    ]) {
      expect(translated).toContain(protectedSpan)
      expect(calls.join(' ')).not.toContain(protectedSpan)
    }
    expect(calls.length).toBeGreaterThan(0)
  })
})

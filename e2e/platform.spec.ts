import { test, expect, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import weeks from '../src/content/curriculum/weeks.json' with { type: 'json' }
import type { Module } from '../src/content'
const published = weeks.flatMap(({ id }) => {
  const file = 'src/content/lessons/' + id + '/module.json'
  return existsSync(file) ? [JSON.parse(readFileSync(file, 'utf8')) as Omit<Module, 'markdown'>] : []
})
const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const log: string[] = []
  errors.set(page, log)
  page.on('pageerror', (e) => log.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') log.push(e.text())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) log.push(r.url())
  })
})
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]))
const data = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('elm:v1') || '{}'))
// Compare every authored table against the rendered DOM. Fenced code (including flow maps)
// is excluded so C operators, logging examples and terminal pipes aren't counted as tables.
function tableShapes(id: string) {
  const source = readFileSync('src/content/lessons/' + id + '/lesson.md', 'utf8')
  const prose = source.replace(/^\x60{3}[^\n]*\n[\s\S]*?^\x60{3}[ \t]*$/gm, '')
  return [...prose.matchAll(/^(\|[^\n]+\|)\n(\|(?:\s*:?-+:?\s*\|)+)\n((?:\|[^\n]+\|(?:\n|$))*)/gm)].map(
    ([, header, , body]) => ({
      columns: header.split(/(?<!\\)\|/).length - 2,
      rows: body.trim().split('\n').filter(Boolean).length,
    }),
  )
}
async function checkLessonTables(page: Page, id: string) {
  const tables = page.locator('article table.mdTable')
  const expected = tableShapes(id)
  await expect(tables, id + ': authored table count').toHaveCount(expected.length)
  const shapes = await tables.evaluateAll((nodes) =>
    nodes.map((node) => ({
      columns: node.querySelectorAll('thead th').length,
      rows: node.querySelectorAll('tbody tr').length,
    })),
  )
  expect(shapes, id + ': table dimensions').toEqual(expected)
  const wrongRow = await tables.evaluateAll((nodes) =>
    nodes.some((node) => {
      const columns = node.querySelectorAll('thead th').length
      return [...node.querySelectorAll('tbody tr')].some((row) => row.children.length !== columns)
    }),
  )
  expect(wrongRow, id + ': complete table rows').toBe(false)
}
async function checkLessonFormulas(page: Page, id: string) {
  const source = readFileSync('src/content/lessons/' + id + '/lesson.md', 'utf8')
  const expected = [...source.matchAll(/^\x60{3}formula\n([\s\S]*?)^\x60{3}/gm)]
    .flatMap(([, body]) => body.trim().split('\n').map((line) => line.split('::')[1].trim()))
  const formulas = page.locator('article .formulaCard math')
  await expect(formulas).toHaveCount(expected.length)
  expect(await formulas.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))).toEqual(expected)
  expect(await formulas.evaluateAll((nodes) => nodes.every((node) => node.namespaceURI === 'http://www.w3.org/1998/Math/MathML'))).toBe(true)
  await expect(page.locator('article .formulaFallback')).toHaveCount(0)
}
for (const width of [360, 390, 768, 1440]) {
  test('navigation and content at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/')
    await expect(page.getByText('Bắt đầu học')).toBeVisible()
    if (process.env.QA_IMAGES) await page.screenshot({ path: '/tmp/dash' + width + '.png' })
    if (width < 1000) await page.getByLabel('Mở menu').click()
    await page.getByRole('link', { name: 'Lộ trình', exact: true }).click()
    await expect(page.locator('.node')).toHaveCount(48)
    await page.getByText('Danh sách', { exact: true }).click()
    await page.getByLabel('Chế độ sáng').click()
    for (const path of [
      '',
      ...published.map((m) => 'bai/' + m.id),
      'lab/t04-l3',
      'lab/t05-l2',
      'lab/t06-l1',
      'lab',
      'lab/t01-l1',
      'terminal',
      'quiz',
      'the',
      'thong-ke',
      'so-tay',
      'debug',
      'lenh',
      'tu-dien',
      'cai-dat',
      'lo-trinh/t48',
      'du-an',
      'du-an/p1',
      'mo-phong',
      'mo-phong/ring',
    ]) {
      await page.goto('/#/' + path)
      await expect(page.locator('main h1')).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      if (path.startsWith('bai/')) {
        const entry = weeks.find((w) => w.id === path.slice(4))!
        await expect(page.locator('main h1')).toHaveText(entry.title)
        await expect(page.getByText(/Engineering Mindset/).first()).toBeAttached()
        await expect(page.locator('article pre').first()).toBeAttached()
        await checkLessonTables(page, entry.id)
        await checkLessonFormulas(page, entry.id)
        const step = page.locator('.diagram button').last()
        await step.click()
        await expect(step).toHaveAttribute('aria-pressed', 'true')
        await expect(page.locator('.diagram p')).toHaveText(
          published.find((m) => m.id === entry.id)!.diagram.at(-1)![1],
        )
        if (process.env.QA_IMAGES && entry.id === 't06')
          await page.screenshot({ path: '/tmp/lesson' + width + '.png' })
      }
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
          message: path,
          timeout: 1800,
        })
        .toBeLessThanOrEqual(width)
    }
    await page.getByLabel('Chế độ tối').click()
  })
}
test('lesson completion and lesson-linked Markdown persist', async ({ page }) => {
  await page.goto('/#/bai/t01')
  await page.getByLabel('Đánh dấu', { exact: true }).click()
  await expect(page.locator('.checks input')).toHaveCount(4)
  for (const el of await page.locator('.checks input').all()) await el.check()
  await page.getByText('Hoàn thành bài học', { exact: true }).click()
  await page.reload()
  await expect(page.getByText('Mở lại bài', { exact: true })).toBeVisible()
  await page.getByLabel('Ghi chú', { exact: true }).click()
  await page.getByText('Ghi chú mới').click()
  await page.getByLabel('Nội dung Markdown').fill('## Device data')
  await page.reload()
  await expect(page.getByLabel('Nội dung Markdown')).toHaveValue('## Device data')
  await page.keyboard.press('Control+k')
  await page.getByRole('searchbox').fill('device data')
  await expect(page.locator('.hits a').first()).toContainText('Sổ tay')
})
test('independent prediction, evidence and lab completion', async ({ page }) => {
  await page.goto('/#/lab/t01-l1')
  await page.getByLabel('Chế độ học').selectOption('Tự lập')
  await expect(page.locator('pre')).toHaveCount(0)
  await page.getByLabel('Dự đoán').fill('EOF')
  await page.getByLabel('Kết quả thực tế').fill('0')
  await page.getByLabel('Chế độ học').selectOption('Có AI')
  await page.getByLabel('Bằng chứng kiểm chứng').fill('w=4 n=0')
  for (const c of await page.locator('.checks input').all()) await c.check()
  await page.getByText('Hoàn thành lab').click()
  await page.reload()
  await expect(page.getByText('Mở lại lab')).toBeVisible()
})
for (const lesson of published)
  test(lesson.id + ' grades all randomly ordered quiz types', async ({ page }) => {
    await page.goto('/#/quiz/' + lesson.id)
    await page.getByText('Bắt đầu quiz').click()
    for (let i = 0; i < lesson.quiz.length; i++) {
      await expect(
        page.getByText('Câu ' + (i + 1) + '/' + lesson.quiz.length, { exact: true }),
      ).toBeVisible()
      const normalize = (value: string) => value.trim().replace(/\s+/g, ' ')
      const prompt = normalize(await page.locator('main h2').first().innerText())
      const q = lesson.quiz.find((x) => normalize(x.prompt) === prompt)
      if (!q) throw new Error('Quiz prompt not found in ' + lesson.id + ': ' + prompt)
      if (q.type === 'Tự luận') {
        await page.getByLabel('Câu trả lời').fill('Đo offset và độ dài.')
        await page.getByText('Xem tiêu chí tự chấm').click()
        await page.getByText('Đạt', { exact: true }).click()
      } else {
        for (const j of q.correct) await page.locator('.option').nth(j).click()
        await page.getByText('Kiểm tra', { exact: true }).click()
        await page.getByText('Tiếp tục', { exact: true }).click()
      }
    }
    await expect(page.getByText('Lần gần nhất · 100% · Đạt')).toBeVisible()
  })
test('terminal, flashcard, backup, validation and reset', async ({ page }) => {
  await page.goto('/#/terminal')
  const input = page.getByLabel('Nhập lệnh')
  await input.fill('mkdir work')
  await input.press('Enter')
  await input.press('ArrowUp')
  await expect(input).toHaveValue('mkdir work')
  await page.goto('/#/the')
  await page.getByText('Hiện đáp án').click()
  await page.getByRole('button', { name: /Good/ }).click()
  await page.reload()
  await expect.poll(async () => Object.keys((await data(page)).schedule).length).toBe(1)
  await page.goto('/#/cai-dat')
  const down = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Xuất JSON', exact: true }).click()
  const file = await (await down).path()
  page.once('dialog', (d) => d.accept())
  await page.getByText('Đặt lại toàn bộ').click()
  expect((await data(page)).reviews).toHaveLength(0)
  const upload = page.locator('input[type=file]')
  await upload.setInputFiles({
    name: 'wrong.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await expect(page.getByRole('alert')).toBeVisible()
  await upload.setInputFiles(file)
  await page.getByText('Xác nhận khôi phục').click()
  await page.reload()
  await page.getByRole('button', { name: 'Xuất JSON', exact: true }).waitFor()
  expect((await data(page)).fs.wins).toHaveLength(1)
  expect((await data(page)).reviews).toHaveLength(1)
})
test('production cache survives offline reload', async ({ page, context }) => {
  await page.goto('/#/bai/t02')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('main h1')).toContainText('C nâng cao')
  await page.goto('/#/bai/t03')
  await expect(page.locator('main h1')).toContainText('Hàng đợi')
  for (const lesson of published.slice(3)) {
    await page.goto('/#/bai/' + lesson.id)
    await page.reload()
    await expect(page.locator('main h1')).toHaveText(weeks.find((w) => w.id === lesson.id)!.title)
    await expect(page.locator('article pre').first()).toBeAttached()
    await checkLessonTables(page, lesson.id)
  }
  await page.goto('/#/mo-phong/ring')
  await expect(page.locator('.simPanel')).toBeVisible()
  await page.getByRole('button',{name:'enqueue #3',exact:true}).click()
  await expect(page.locator('.simOutput')).toContainText('slot 0')
  const archive = await page.evaluate(
    async () => (await (await fetch('labs.zip')).arrayBuffer()).byteLength,
  )
  expect(archive).toBe(readFileSync('public/labs.zip').length)
  await context.setOffline(false)
})
test('direct roadmap links and baseline scores survive reload', async ({ page }) => {
  await page.goto('/#/lo-trinh/t01')
  await expect(page.locator('#t01 button[aria-expanded]')).toHaveAttribute('aria-expanded', 'true')
  await page.locator('#t01 input[type=checkbox]').first().check()
  await page.getByText(/Tự đánh giá đầu vào/).click()
  await page.getByText(/B · C nâng cao/).click()
  await page.getByLabel('Điểm C nâng cao').selectOption('2')
  await page.reload()
  await expect(page.getByText(/1\/288 buổi/)).toBeVisible()
  await expect(page.getByText(/Tự đánh giá đầu vào/)).toContainText('1/12')
  await expect(page.locator('#t01 input[type=checkbox]').first()).toBeChecked()
  await page.locator('#t01').getByRole('link', { name: 'C nâng cao và lifetime' }).click()
  await expect(page.locator('#t02 button[aria-expanded]')).toHaveAttribute('aria-expanded', 'true')
})
test('Markdown import, export, pinned note, journal and personal card', async ({ page }) => {
  await page.goto('/#/so-tay')
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'VFS.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('## Test read\n\n| Command | Result |\n|---|---:|\n| `read()` | 4 |'),
    })
  await page.getByLabel('Ghim', { exact: true }).click()
  await page.getByText('Xem trước Markdown').click()
  await expect(page.getByRole('heading', { name: 'Test read' })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(1)
  await expect(page.getByRole('columnheader', { name: 'Command' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'read()' }).locator('code')).toHaveText('read()')
  const exported = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Markdown', exact: true }).click()
  const file = await (await exported).path()
  await page.getByText('Về sổ tay').click()
  await page.locator('input[type=file]').setInputFiles(file)
  await expect(page.getByLabel('Tiêu đề')).toHaveValue('VFS')
  await page.goto('/#/debug')
  await page.getByText('Ghi sự cố').click()
  await page.getByLabel('Tên sự cố').fill('UART fixture')
  await page.getByLabel('Nguyên nhân gốc').fill('Missing stop bit')
  await page.reload()
  await expect(page.getByLabel('Nguyên nhân gốc')).toHaveValue('Missing stop bit')
  await page.goto('/#/the')
  await page.getByText('Tạo thẻ', { exact: true }).click()
  await page.locator('textarea[name=front]').fill('Giao thức nào?')
  await page.locator('textarea[name=back]').fill('UART')
  await page.getByText('Lưu thẻ').click()
  await page.getByPlaceholder('Lọc thẻ…').fill('giao thuc nao')
  await expect(page.locator('.flash h2')).toHaveText('Giao thức nào?')
})
test('focus, reading position, goal, hints and saved data', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Đổi mục tiêu').click()
  await page.locator('input[type=number]').fill('45')
  await page.getByText('Lưu mục tiêu').click()
  await page.getByText('Bắt đầu học', { exact: true }).click()
  await page.getByLabel('Tập trung', { exact: true }).click()
  await expect(page.locator('.sidebar')).toBeHidden()
  await page.getByLabel('Thoát tập trung').click()
  await page.locator('article pre').first().scrollIntoViewIfNeeded()
  await expect.poll(async () => (await data(page)).progress.t01?.y).toBeGreaterThan(400)
  const y = (await data(page)).progress.t01.y
  await page.goto('/#/lab/t01-l1')
  await page.getByRole('button', { name: /Gợi ý 1/ }).click()
  await expect(page.getByText(/Gợi ý 1 ·/)).toBeVisible()
  await page.goto('/#/bai/t01')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y - 80)
  expect((await data(page)).goal).toBe(45)
})

test('a three-lesson v1 export survives new content and a subsequent save', async ({ page }) => {
  const sample = {
    version: 1,
    theme: 'dark',
    mode: 'Hướng dẫn',
    font: 17,
    goal: 120,
    pass: 80,
    last: 't01',
    progress: { t01: { y: 560, percent: 99, checks: [0, 1, 2, 3], done: true, saved: true } },
    labs: {},
    attempts: [],
    schedule: { 't01-c1': { days: 1, reps: 1, ease: 2.5, due: 86400100 } },
    reviews: [{ at: 100, card: 't01-c1', rate: 'Good' }],
    cards: [],
    notes: [
      {
        id: 'example',
        title: 'Fixture v1',
        body: 'Đã so sánh read và pread.',
        tags: '',
        lesson: '',
        pinned: false,
        updated: 120,
      },
    ],
    journal: [],
    activity: {},
  }
  const source = process.env.LEGACY_TEST_FIXTURE
    ? readFileSync(process.env.LEGACY_TEST_FIXTURE)
    : Buffer.from(JSON.stringify(sample))
  const old = JSON.parse(source.toString())
  await page.goto('/#/cai-dat')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'sample.json', mimeType: 'application/json', buffer: source })
  await page.getByText('Xác nhận khôi phục').click()
  await page.goto('/#/bai/t06')
  await page.getByLabel('Đánh dấu', { exact: true }).click()
  await page.reload()
  await expect(page.getByLabel('Bỏ đánh dấu', { exact: true })).toBeVisible()
  const saved = await data(page)
  expect(saved.progress.t01).toEqual(old.progress.t01)
  expect(saved.schedule).toEqual(old.schedule)
  expect(saved.reviews).toEqual(old.reviews)
  expect(saved.notes).toEqual(old.notes)
  expect(saved.progress.t06.saved).toBe(true)
})
test('new practical modules, manual disclosure and next roadmap node', async ({ page }) => {
  for (const m of published.slice(3)) {
    await page.goto('/#/bai/' + m.id)
    const links = page.locator('article a[href^="#/lab/"]')
    await expect(links).toHaveCount(m.labs.length + 1)
    for (const l of [...m.labs, m.challenge]) {
      await page.locator('article a[href="#/lab/' + l.id + '"]').click()
      await expect(page.locator('main h1')).toHaveText(l.title)
      await expect(page.getByText(l.solution, { exact: true })).not.toBeAttached()
      for (let i = 0; i < l.hints.length; i++)
        await page.getByRole('button', { name: 'Gợi ý ' + (i + 1) + '/' }).click()
      await page.getByText('Xem lời giải').click()
      await expect(page.getByText(l.solution, { exact: true })).toBeVisible()
      await page.getByText('Về bài học').click()
    }
  }
  const lastId = published.at(-1)?.id
  const next = weeks[weeks.findIndex((w) => w.id === lastId) + 1]
  if (next) {
    await page.getByRole('link', { name: /Tiếp theo.*Coming Soon/ }).click()
    await expect(page.locator('#' + next.id + ' button[aria-expanded]')).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  } else {
    expect(lastId).toBe('t48')
    await page.goto('/#/bai/t48')
    await expect(page.locator('article section > h2')).toHaveCount(26)
    await expect(page.getByRole('link', { name: /Tiếp theo.*Coming Soon/ })).toHaveCount(0)
  }
})

test('new cards are distinct from scheduled reviews and can be found by topic', async ({ page }) => {
  await page.goto('/')
  const total = published.reduce((n, m) => n + m.cards.length, 0)
  await expect(page.locator('.metrics')).toContainText('Thẻ mới')
  await expect(page.getByText('0 thẻ đến hạn', { exact: true })).toBeVisible()
  await page.goto('/#/the/t04')
  await page.getByLabel('Chủ đề', { exact: true }).selectOption('MMU')
  await page.getByText('Hiện đáp án').click()
  await page.getByRole('button', { name: /Again/ }).click()
  await page.goto('/')
  await expect(page.getByText('0 thẻ đến hạn', { exact: true })).toBeVisible()
  await expect(page.locator('main')).toContainText(total - 1 + ' thẻ mới')
  await page.keyboard.press('Control+k')
  await page.getByRole('searchbox').fill('Khi nao doc thanh ghi co the thay doi trang thai')
  await page.getByRole('searchbox').press('Enter')
  await expect(page.locator('main h1')).toHaveText('CPU, MMU và tín hiệu')
})
test('failed question persists across reload, can be retried without losing the first result', async ({
  page,
}) => {
  await page.goto('/#/quiz/t06')
  const lesson = published.find((m) => m.id === 't06')!
  const missed = lesson.quiz.find((q) => q.type === 'Đúng / Sai')!
  await page.getByText('Bắt đầu quiz').click()
  for (let i = 0; i < lesson.quiz.length; i++) {
    const prompt = await page.locator('main h2').first().innerText()
    const current = lesson.quiz.find((x) => x.prompt === prompt)!
    if (current.type === 'Tự luận') {
      await page.getByLabel('Câu trả lời').fill('Theo dõi fd qua mỗi lần open và close.')
      await page.getByText('Xem tiêu chí tự chấm').click()
      await page.getByText('Đạt', { exact: true }).click()
    } else {
      for (const index of current.correct)
        await page
          .locator('.option')
          .nth(current === missed ? 1 - index : index)
          .click()
      await page.getByText('Kiểm tra', { exact: true }).click()
      if (current === missed) await expect(page.getByText('Cần xem lại', { exact: true })).toBeVisible()
      await page.getByText('Tiếp tục', { exact: true }).click()
    }
  }
  await page.reload()
  await page.getByText('Làm lại 1 câu sai').click()
  await expect(page.locator('main h2').first()).toHaveText(missed.prompt)
  await page.locator('.option').nth(missed.correct[0]).click()
  await page.getByText('Kiểm tra', { exact: true }).click()
  await page.getByText('Tiếp tục', { exact: true }).click()
  await expect(page.getByText('Lần gần nhất · 100% · Đạt')).toBeVisible()
  const d = await data(page)
  expect(d.attempts).toHaveLength(2)
  expect(d.attempts[0].answers[missed.id]).toBe(false)
  expect(d.attempts[1].answers).toEqual({ [missed.id]: true })
})

test('textbook syllabus, long chapter TOC and optional videos', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/lo-trinh/t48')
  await expect(page.locator('#t48').getByText('Kiến thức cần nắm')).toBeVisible()
  await expect(page.locator('#t48 .knowledgeList li')).toHaveCount(weeks[47].knowledge.length)
  await page.goto('/#/bai/t01')
  await expect(page.locator('article h2').first()).toHaveText('Mục tiêu và điều kiện')
  await page.getByText('Phạm vi kiến thức cần nắm', { exact: false }).click()
  await expect(page.locator('.syllabus li')).toHaveCount(weeks[0].knowledge.length)
  await page.getByRole('button', { name: 'Mục lục', exact: true }).click()
  await page.locator('.toc').getByRole('button', { name: 'Quyền truy cập, owner và group' }).click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const target = [...document.querySelectorAll('article h2')].find(
          (h) => h.textContent === 'Quyền truy cập, owner và group',
        )
        return Math.abs(target!.getBoundingClientRect().top)
      }),
    )
    .toBeLessThan(180)
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Mục lục', exact: true }).click()
  await page
    .locator('.toc')
    .getByRole('button', { name: 'Video tham khảo (tùy chọn)', exact: true })
    .click()
  await expect(page.getByText('Xem video liên quan và mốc tham khảo')).toBeVisible()
  await page.getByText('Xem video liên quan và mốc tham khảo').click()
  await expect(page.getByRole('button', { name: 'Tải video YouTube' }).first()).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('out-of-order character device sample, inline flow and prerequisite links', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 })
  await page.goto('/')
  await page.locator('.sampleLink[href="#/bai/t11"]').click()
  await expect(page.locator('main h1')).toContainText('Character Device Driver')
  await expect(page.getByLabel('Bài mẫu chuyên sâu', { exact: true })).toBeVisible()
  await expect(page.locator('article section > h2')).toHaveCount(26)
  await expect(page.locator('.flowMap')).toHaveCount(7)
  const detail = page.locator('.flowMap details').first()
  await expect(detail).toHaveAttribute('open', '')
  await detail.locator('summary').click()
  await expect(detail).not.toHaveAttribute('open', '')
  await detail.locator('summary').click()
  await expect(detail).toHaveAttribute('open', '')
  await page.getByRole('button', { name: 'Mục lục', exact: true }).click()
  await page.getByRole('button', { name: /16 · Mã nguồn hoàn chỉnh/ }).click()
  await expect(page.locator('article h2').filter({ hasText: '16 · Mã nguồn hoàn chỉnh' })).toBeVisible()
  await expect(page.locator('article pre').filter({ hasText: 'module_init(vchar_init)' })).toHaveCount(1)
  const next = weeks.find((w) => !published.some((m) => m.id === w.id))
  if (next) {
    await page.goto('/#/lo-trinh/' + next.id)
    await expect(page.locator('#' + next.id).getByText('Coming Soon', { exact: true })).toBeVisible()
  }
  await page.goto('/#/lo-trinh/t11')
  await expect(page.locator('#t11').getByText('Bài mẫu chuyên sâu · mở trước')).toBeVisible()
})

test('six textbook chapters expose their new C labs and interactive flows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const m of published.filter((m) => /^t0[1-6]$/.test(m.id))) {
    await page.goto('/#/bai/' + m.id)
    await expect(page.locator('article section > h2')).toHaveCount(
      readFileSync('src/content/lessons/' + m.id + '/lesson.md', 'utf8').match(/^## /gm)!.length,
    )
    const flow = page.locator('.flowMap details').first()
    await flow.locator('summary').click()
    await expect(flow).not.toHaveAttribute('open', '')
    await flow.locator('summary').click()
    await expect(flow).toHaveAttribute('open', '')
    const lab = m.labs.find((l) => l.id === m.id + '-l4')!
    await page.locator('article a[href="#/lab/' + lab.id + '"]').click()
    await expect(page.locator('main h1')).toHaveText(lab.title)
    await expect(page.getByText(lab.solution, { exact: true })).not.toBeAttached()
    await page.getByRole('button', { name: 'Gợi ý 1/' }).click()
    await expect(page.getByText('Gợi ý 1 · ' + lab.hints[0], { exact: true })).toBeVisible()
  }
})

test('P1 and kernel chapters integrate diagrams, labs and review cards', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 })
  for (const m of published.filter((m) => ['t07', 't08', 't09', 't10'].includes(m.id))) {
    await page.goto('/#/bai/' + m.id)
    await expect(page.locator('article section > h2')).toHaveCount(
      readFileSync('src/content/lessons/' + m.id + '/lesson.md', 'utf8').match(/^## /gm)!.length,
    )
    const flow = page.locator('.flowMap details').first()
    await flow.locator('summary').click()
    await expect(flow).not.toHaveAttribute('open', '')
    await flow.locator('summary').click()
    await expect(flow).toHaveAttribute('open', '')
    const l = m.labs[0]
    await page.locator('article a[href="#/lab/' + l.id + '"]').click()
    await expect(page.locator('main h1')).toHaveText(l.title)
    await expect(page.getByText(l.solution, { exact: true })).not.toBeAttached()
    await page.getByRole('button', { name: 'Gợi ý 1/' }).click()
    await expect(page.getByText('Gợi ý 1 · ' + l.hints[0], { exact: true })).toBeVisible()
    await page.goto('/#/bai/' + m.id)
    await expect(page.locator('article a[href="#/lab/' + m.challenge.id + '"]')).toHaveCount(1)
  }
})

test('T12–T14 expose full chapters, progressive hints and independent challenges', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 })
  for (const m of published.filter((m) => ['t12', 't13', 't14'].includes(m.id))) {
    await page.goto('/#/bai/' + m.id)
    await expect(page.locator('article section > h2')).toHaveCount(26)
    expect(await page.locator('.flowMap').count()).toBeGreaterThanOrEqual(3)
    const flow = page.locator('.flowMap details').first()
    await flow.locator('summary').click()
    await expect(flow).not.toHaveAttribute('open', '')
    await flow.locator('summary').click()
    await expect(flow).toHaveAttribute('open', '')
    const lab = m.labs[0]
    await page.locator('article a[href="#/lab/' + lab.id + '"]').click()
    await expect(page.locator('main h1')).toHaveText(lab.title)
    await expect(page.getByText(lab.solution, { exact: true })).not.toBeAttached()
    await page.getByRole('button', { name: 'Gợi ý 1/' }).click()
    await expect(page.getByText('Gợi ý 1 · ' + lab.hints[0], { exact: true })).toBeVisible()
    await page.goto('/#/bai/' + m.id)
    await expect(page.locator('article a[href="#/lab/' + m.challenge.id + '"]')).toHaveCount(1)
  }
})

test('T13 ioctl table is readable, scrollable and complete on mobile in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 })
  await page.goto('/#/bai/t13')
  const section = page.locator('article section').filter({
    has: page.getByRole('heading', { name: '7. Hướng copy và validation chính xác', exact: true }),
  })
  const table = section.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText([
    'Command', 'Buffer ứng dụng', 'Kernel thao tác', 'Thành công',
  ])
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(table.locator('tbody tr').last().getByRole('cell')).toHaveText([
    'Unknown', 'không cần truy cập', 'từ chối theo exact cmd', 'ENOTTY',
  ])
  const wrapper = section.getByRole('region', { name: 'Bảng nội dung · cuộn ngang khi cần' })
  await wrapper.scrollIntoViewIfNeeded()
  await expect(wrapper).toBeVisible()
  expect(await wrapper.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  await wrapper.focus()
  await expect(wrapper).toBeFocused()
  await wrapper.press('ArrowRight')
  await expect.poll(() => wrapper.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  const header = table.getByRole('columnheader').first()
  const darkBackground = await header.evaluate((el) => getComputedStyle(el).backgroundColor)
  await page.getByLabel('Chế độ sáng').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(await header.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(darkBackground)
  await expect(table.locator('tbody tr')).toHaveCount(3)
  if (process.env.QA_IMAGES) {
    await wrapper.evaluate((el) => { el.scrollLeft = 0 })
    await wrapper.screenshot({ path: '/tmp/elm-table-mobile.png' })
  }
})

for (const m of published.filter((m) => ['t15', 't16', 't17', 't18', 't19', 't20', 't21', 't22', 't23', 't24', 't25', 't26', 't27', 't28', 't29', 't30', 't31', 't32', 't33', 't34', 't35', 't36', 't37', 't38', 't39', 't40', 't41', 't42', 't43', 't44', 't45', 't46', 't47', 't48'].includes(m.id))) {
  test(m.id + ' renders the full textbook, lab and hidden hints', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 850 })
    await page.goto('/#/bai/' + m.id)
    await expect(page.locator('article section > h2')).toHaveCount(26)
    expect(await page.locator('.flowMap').count()).toBeGreaterThanOrEqual(3)
    expect(await page.locator('article table').count()).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await expect(page.locator('article a[href="#/lab/' + m.challenge.id + '"]')).toHaveCount(1)
    const lab = m.labs[0]
    await page.locator('article a[href="#/lab/' + lab.id + '"]').click()
    await expect(page.locator('main h1')).toHaveText(lab.title)
    await expect(page.getByText(lab.solution, { exact: true })).not.toBeAttached()
    await page.getByRole('button', { name: 'Gợi ý 1/' }).click()
    await expect(page.getByText('Gợi ý 1 · ' + lab.hints[0], { exact: true })).toBeVisible()
  })
}


test('T14 FIFO derivation and math formatting remain readable in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 })
  await page.goto('/#/bai/t14')
  const section = page.locator('article section').filter({
    has: page.getByRole('heading', { name: '8. Xây dựng mô hình producer/consumer', exact: true }),
  })
  const cards = section.locator('.formulaCard')
  await expect(cards).toHaveCount(2)
  const example = cards.last()
  await expect(example.locator('.formulaLabel')).toHaveText([
    '1. Ban đầu — head = 6, used = 2',
    '2. Writer enqueue vào slot 0',
    '3. Reader pop slot 6',
    '4. Tính slot cho writer tiếp theo',
  ])
  await expect(example.locator('math').last()).toHaveAttribute('aria-label', 'tail = (7 + 2) mod 8 = 1')
  await expect(example.locator('.formulaDetail').last()).toContainText('7 → 0 → 1')
  await example.scrollIntoViewIfNeeded()
  const formula = example.locator('.formulaScroll').last()
  await formula.focus()
  await expect(formula).toBeFocused()
  expect(await formula.evaluate((el) => el.clientWidth)).toBeGreaterThan(100)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  const dark = await formula.evaluate((el) => getComputedStyle(el).color)
  if (process.env.QA_IMAGES) await example.screenshot({ path: '/tmp/elm-fifo-dark.png' })
  await page.getByLabel('Chế độ sáng').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(await formula.evaluate((el) => getComputedStyle(el).color)).not.toBe(dark)
  if (process.env.QA_IMAGES) await example.screenshot({ path: '/tmp/elm-fifo-light.png' })
  await page.goto('/#/bai/t02')
  await expect(page.locator('.formulaCard mfrac')).toHaveCount(1)
  await expect(page.locator('.formulaCard msup')).toHaveCount(3)
})

test('projects persist self-reported evidence, invalidate edits and export the portfolio', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 })
  await page.goto('/#/du-an')
  await expect(page.getByRole('link', { name: 'Mở dự án', exact: true })).toHaveCount(5)
  await page.getByRole('link', { name: 'Mở dự án', exact: true }).first().click()
  await expect(page.locator('main h1')).toContainText('P1')
  await expect(page.locator('.projectMilestone')).toHaveCount(6)
  expect(await page.locator('.projectGuide .flowMap').count()).toBeGreaterThan(0)
  expect(await page.locator('.projectGuide table').count()).toBeGreaterThan(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const first = page.locator('.projectMilestone').first()
  const pass = first.getByRole('button', {name:'Xác nhận đạt mốc'})
  await expect(pass).toBeDisabled()
  await first.getByLabel('Dự đoán', {exact:true}).fill('Wire contract prediction')
  await first.getByLabel('Kết quả thực tế', {exact:true}).fill('Golden vector matches')
  await first.getByLabel('Artifact / log kiểm chứng', {exact:true}).fill('contract.txt')
  await first.getByLabel('RCA, giới hạn và bước tiếp', {exact:true}).fill('Review only')
  await pass.click()
  await expect(page.locator('.projectOverview')).toContainText('1/6 mốc đã đạt')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', {name:'Xuất báo cáo Markdown'}).click()
  ])
  expect(download.suggestedFilename()).toBe('p1-portfolio.md')
  await page.reload()
  await expect(page.locator('.projectOverview')).toContainText('1/6 mốc đã đạt')
  const toggle = first.locator('.projectMilestoneToggle')
  await expect(toggle).toBeVisible()
  // The next unfinished milestone opens on reload; inspect the completed panel itself.
  if (!(await first.locator('.projectMilestoneBody').isVisible())) {
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(first.locator('.projectMilestoneBody')).toBeVisible()
  await expect(first.getByLabel('Artifact / log kiểm chứng', {exact:true})).toHaveValue('contract.txt')
  await first.getByLabel('Kết quả thực tế', {exact:true}).fill('Retest required')
  await expect(page.locator('.projectOverview')).toContainText('0/6 mốc đã đạt')
  await first.getByRole('button', {name:'Ghi chưa đạt'}).click()
  await expect(first).toContainText('Chưa đạt')
  await page.goto('/#/du-an/p5')
  await expect(page.locator('.projectMilestone')).toHaveCount(8)
  await expect(page.locator('main h1')).toContainText('P5')
})

test('reader chunks, section marks, in-lesson search and code tools', async ({page})=>{
  await page.setViewportSize({width:390,height:850})
  await page.goto('/#/bai/t11')
  await expect(page.locator('.lessonSection')).toHaveCount(26)
  await expect(page.locator('.lessonSection:visible')).toHaveCount(26)
  await page.getByRole('button',{name:'Học từng chặng',exact:true}).click()
  await page.getByLabel('Chọn chặng').selectOption('0')
  await expect(page.locator('.lessonSection:visible')).toHaveCount(0)
  await page.getByLabel('Chọn chặng').selectOption('1')
  await expect(page.locator('.lessonSection:visible')).toHaveCount(5)
  const first=page.locator('.lessonSection:visible').first()
  await first.getByRole('button',{name:'Cần ôn lại',exact:true}).click()
  await expect(page.locator('.studyOverview')).toContainText('1 mục cần ôn')
  await page.getByRole('button',{name:'Tìm trong bài',exact:true}).click()
  await page.getByLabel('Tìm tiêu đề, thuật ngữ hoặc code').fill('copy_from_user')
  await expect(page.locator('.studySearchResults button').first()).toBeVisible()
  await page.locator('.studySearchResults button').first().click()
  await expect(page.locator('.lessonSection:visible').first()).toBeAttached()
  await page.getByRole('button',{name:'Đọc toàn bài',exact:true}).click()
  await expect(page.locator('.lessonSection:visible')).toHaveCount(26)
  const code=page.locator('article .code').first()
  await code.getByRole('button',{name:'Xuống dòng',exact:true}).click()
  await expect(code).toHaveClass(/codeWrap/)
  await code.getByRole('button',{name:'Số dòng',exact:true}).click()
  await expect(code).toHaveClass(/codeLines/)
  const flow=page.locator('article .flowMap').first()
  await flow.getByRole('button',{name:'Xem từng bước',exact:true}).click()
  await expect(flow.locator('li:visible')).toHaveCount(1)
  await flow.getByRole('button',{name:'Bước sau',exact:true}).click()
  await expect(flow.locator('.flowNav')).toContainText('2/')
  const recall=page.locator('.quickRecall')
  const before=(await data(page)).reviews.length
  await recall.getByRole('button',{name:'Xem đáp án',exact:true}).click()
  await recall.getByRole('button',{name:'Good · Nhớ được',exact:true}).click()
  expect((await data(page)).reviews.length).toBe(before+1)
  await page.reload()
  await expect(page.locator('.studyOverview')).toContainText('1 mục cần ôn')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('mechanism workshop exercises render and respond on mobile',async({page})=>{
 await page.setViewportSize({width:360,height:850})
 await page.goto('/#/mo-phong')
 await expect(page.locator('.simCard')).toHaveCount(7)
 for(const id of ['fd','vchar','ring','mask','mmu','debounce','pwm']){
  await page.goto('/#/mo-phong/'+id)
  await expect(page.locator('.simPanel')).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth),id).toBeLessThanOrEqual(360)
 }
 await page.goto('/#/mo-phong/ring')
 await page.getByRole('button',{name:'enqueue #3',exact:true}).click()
 await expect(page.locator('output')).toContainText('slot 0')
 await page.getByRole('button',{name:'dequeue',exact:true}).click()
 await expect(page.locator('.simFormula')).toContainText('(7 + 2) mod 8 = 1')
 await page.goto('/#/mo-phong/vchar')
 await page.getByRole('button',{name:'Thử write',exact:true}).click()
 await expect(page.locator('.simStat').filter({hasText:'copied'}).locator('b')).toHaveText('2')
 await page.goto('/#/mo-phong/debounce')
 await page.getByRole('button',{name:'Chạy hết trace',exact:true}).click()
 await expect(page.locator('output')).toContainText('47ms → 1')
 await expect(page.locator('output')).toContainText('120ms → 0')
 await page.getByLabel('Chế độ sáng').click()
 await expect(page.locator('html')).toHaveAttribute('data-theme','light')
})

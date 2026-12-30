import { test, expect, type Page } from '@playwright/test'
import lesson from '../src/content/lessons/t01/module.json' with { type: 'json' }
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
      'bai/t01',
      'bai/t02',
      'bai/t03',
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
    ]) {
      await page.goto('/#/' + path)
      await expect(page.locator('main h1')).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      if (path.startsWith('bai/'))
        await expect(page.getByText(/Engineering Mindset/).first()).toBeAttached()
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
test('quiz grades all randomly ordered types', async ({ page }) => {
  await page.goto('/#/quiz/t01')
  await page.getByText('Bắt đầu quiz').click()
  for (let i = 0; i < 10; i++) {
    await expect(page.getByText('Câu ' + (i + 1) + '/10', { exact: true })).toBeVisible()
    const prompt = await page.locator('main h2').first().innerText()
    const q = lesson.quiz.find((x) => x.prompt === prompt)!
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
    .setInputFiles({ name: 'VFS.md', mimeType: 'text/markdown', buffer: Buffer.from('## Test read') })
  await page.getByLabel('Ghim', { exact: true }).click()
  await page.getByText('Xem trước Markdown').click()
  await expect(page.getByRole('heading', { name: 'Test read' })).toBeVisible()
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

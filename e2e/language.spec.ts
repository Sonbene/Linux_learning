import { test, expect } from '@playwright/test'

for (const width of [360, 390, 768, 1440]) {
  test('English interface and preserved progress at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.addInitScript(() => {
      Object.defineProperty(globalThis, 'Translator', { value: undefined, configurable: true })
    })
    await page.goto('/#/bai/t01')
    await expect(page.locator('article h1')).toHaveText('Linux nền tảng và file I/O')
    await page.getByRole('button', { name: 'Đánh dấu', exact: true }).click()
    const selector = page.locator('header .languageSelect')
    await selector.selectOption('en')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.locator('article h1')).toHaveText('Linux foundations and file I/O')
    await expect(page.getByText(/On-device translation is unavailable/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Remove bookmark', exact: true })).toBeVisible()
    await expect(page.locator('header')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await page.reload()
    await expect(selector).toHaveValue('en')
    await expect(page.getByRole('button', { name: 'Remove bookmark', exact: true })).toBeVisible()
    await page.goto('/#/cai-dat')
    await expect(page.locator('main h1')).toHaveText('Settings')
    await page.locator('main .languageSelect').selectOption('vi')
    await expect(page.locator('main h1')).toHaveText('Cài đặt')
    await page.goto('/#/bai/t01')
    await expect(page.locator('article h1')).toHaveText('Linux nền tảng và file I/O')
    await expect(page.getByRole('button', { name: 'Bỏ đánh dấu', exact: true })).toBeVisible()
  })
}
test('on-device lesson translation, preserved code and cache', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'Translator', {
      configurable: true,
      value: {
        availability: async () => 'downloadable',
        create: async ({
          sourceLanguage,
          targetLanguage,
        }: {
          sourceLanguage: string
          targetLanguage: string
        }) => {
          if (sourceLanguage !== 'vi' || targetLanguage !== 'en') throw Error('Wrong language pair')
          return { translate: async (source: string) => 'TEST EN: ' + source }
        },
      },
    })
  })
  await page.goto('/#/bai/t01')
  const code = await page.locator('article pre').first().innerText()
  await page.locator('header .languageSelect').selectOption('en')
  await page.getByRole('button', { name: 'Enable lesson translation' }).click()
  await expect(page.getByText(/On-device machine translation is active/)).toBeVisible()
  await expect(page.locator('article span[lang="en"]').first()).toBeVisible()
  expect(await page.locator('article pre').first().innerText()).toBe(code)
  await page.reload()
  await expect(page.locator('article span[lang="en"]').first()).toBeVisible()
  await page.locator('header .languageSelect').selectOption('vi')
  await expect(page.locator('article span[lang="en"]')).toHaveCount(0)
  expect(errors).toEqual([])
})

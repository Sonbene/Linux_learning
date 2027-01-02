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
    await expect(page.getByText('English reader edition · available offline', {exact:true})).toBeVisible()
    await expect(page.locator('.lessonSection h2').first()).toHaveText('What is Linux? The layers of an embedded Linux system')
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
  await page.goto('/#/bai/t31')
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

test('all thirty bundled readers work offline, preserve section marks and keep code intact', async ({ page, context }) => {
  test.setTimeout(240000)
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, 'Translator', { value: undefined, configurable: true })
  })
  await page.setViewportSize({width:390,height:850})
  await page.goto('/#/bai/t01')
  const first=page.locator('.lessonSection').first()
  await first.getByRole('button',{name:'Cần ôn lại',exact:true}).click()
  const original=await page.locator('article pre').first().innerText()
  await page.locator('header .languageSelect').selectOption('en')
  await expect(first.getByRole('button',{name:'Needs review',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect.poll(() => page.locator('article pre').first().innerText()).toBe(original)
  await page.evaluate(async()=>{await navigator.serviceWorker.ready})
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  for(let i=1;i<=30;i++){
    const id='t'+String(i).padStart(2,'0')
    await page.goto('/#/bai/'+id)
    await page.reload()
    await expect(page.getByText('English reader edition · available offline',{exact:true})).toBeVisible()
    await expect(page.locator('.lessonSection').first()).toBeAttached()
    await expect(page.locator('.lessonSection').first().locator('h2')).not.toBeEmpty()
    await expect(page.locator('article pre').first()).toBeAttached()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
  await page.goto('/#/bai/t01')
  await page.locator('header .languageSelect').selectOption('vi')
  await expect(first.getByRole('button',{name:'Cần ôn lại',exact:true})).toHaveAttribute('aria-pressed','true')
  await context.setOffline(false)
})

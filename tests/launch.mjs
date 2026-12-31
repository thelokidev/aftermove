import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
export async function launch() {
  const dir = resolve('dist')
  await mkdir('artifacts', { recursive: true })
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1440, height: 900 },
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  })
  const errors = []
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const page = await context.newPage()
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await page.goto(worker.url().replace('launch.js', 'review.html'))
  page.setDefaultTimeout(6000)
  await page.locator('.board').waitFor()
  return { context, page, worker, errors }
}

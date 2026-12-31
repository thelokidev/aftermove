import { launch } from './launch.mjs'
const { context, page } = await launch()
await page.evaluate(() => document.fonts.ready)
for (const [width, height] of [
  [1440, 900],
  [1280, 720],
  [390, 844],
  [1024, 768],
  [1920, 1080],
]) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(120)
  await page.screenshot({ path: 'artifacts/' + width + '.png', fullPage: true })
  console.log(
    width,
    await page.evaluate(() => [
      document.body.scrollWidth,
      document.body.scrollHeight,
      document.querySelector('.list').clientHeight,
    ]),
  )
}
await page.getByText('Import game').click()
await page.locator('dialog').screenshot({ path: 'artifacts/import.png' })
await context.close()

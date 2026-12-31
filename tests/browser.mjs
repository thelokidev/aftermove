import { launch } from './launch.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import axe from 'axe-core'
import { parseGame } from '../src/core.ts'
import sample from '../src/sample.json' with { type: 'json' }
const pgn =
  '[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2025.04.21"]\n[White "Cat"]\n[Black "Dog"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
const { page, context, errors } = await launch()
const button = (name) => page.getByRole('button', { name, exact: true })
const click = async (name) => button(name).click()
const text = async (sel) => await page.locator(sel).innerText()
const complete = () => page.getByText('Analysis complete').waitFor({ timeout: 25000 })
const press = (key) => page.keyboard.press(key)
const fixture = {
  pgn,
  end_time: 1700000000,
  rules: 'chess',
  white: { username: 'Cat', result: 'checkmated' },
  black: { username: 'Dog', result: 'win' },
  time_class: 'blitz',
}
try {
  assert.equal(await page.locator('.square').count(), 64)
  await page.evaluate(axe.source)
  const audit = async () =>
    assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.map((v) => v.id)), [])
  await audit()
  assert.match(await text('.verdict'), /Qd1/)
  await page.locator('.accuracy button').first().click()
  await page.locator('.category').nth(4).locator('summary').click()
  await click('22. Qd1')
  await press('ArrowLeft')
  assert.match(await text('.verdict'), /Nb8/)
  await press('ArrowRight')
  await click('Show line')
  await audit()
  await click('Next in line')
  await press('Escape')
  await click('Key moments 7')
  assert.equal(await page.locator('.cell').count(), 7)
  await click('Moves')
  await press('Home')
  await click('Play')
  await page.waitForTimeout(1300)
  await click('Pause')
  assert.match(await text('.verdict'), /e4/)
  await press('f')
  assert.equal(await page.locator('.player strong').first().innerText(), 'KingsideKai')
  await click('Import game')
  await audit()
  await click('Paste or upload PGN')
  await page.getByLabel('Game PGN').fill(pgn.replaceAll('0-1', '*'))
  await click('Review game')
  await page.getByRole('alert').waitFor()
  await page.getByLabel('Game PGN').fill(pgn)
  await click('Review game')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await complete()
  await press('End')
  assert.match(await text('.verdict'), /Qh4#/)
  assert.match(await text('.feedback'), /Checkmate/)
  console.log('Local WASM, replay, engine preview and PGN validation passed')
  const exported = page.waitForEvent('download')
  await click('Export annotated PGN')
  assert.equal(parseGame(await readFile(await (await exported).path(), 'utf8')).terminal.mate, 0)
  await page.reload()
  await complete()
  assert.match(await text('.verdict'), /Qh4#/)
  await click('Review settings')
  await click('Quick Depth 10')
  await click('Reanalyze game')
  await complete()
  assert.match(await text('.status'), /Depth 10/)
  console.log('Export, local history, and reanalysis passed')
  let requests = 0
  await context.route('https://api.chess.com/**', async (route) => {
    requests++
    assert.equal(route.request().url(), 'https://api.chess.com/pub/player/dog/games/2025/04')
    if (requests === 1) await route.fulfill({ status: 429 })
    else
      await route.fulfill({
        json: { games: [fixture, { ...fixture, rules: 'bughouse' }, { ...fixture, end_time: 0 }] },
      })
  })
  await click('Import game')
  await click('Chess.com archive')
  await page.getByLabel('Username').fill('Dog')
  await page.getByLabel('Month').fill('2025-04')
  await click('Find games')
  await page.getByText(/rate limiting/).waitFor()
  await click('Find games')
  await page.locator('.entry').click()
  assert.equal(await page.locator('.player strong').first().innerText(), 'Cat')
  assert.equal(requests, 2)
  await click('Import game')
  await click('Paste or upload PGN')
  await page.locator('input[type=file]').setInputFiles({
    name: 'test.pgn',
    mimeType: 'text/plain',
    buffer: Buffer.from(sample.replace('NightRook', 'TestBlack')),
  })
  await page.waitForFunction(() => document.querySelector('textarea')?.value.includes('TestBlack'))
  await click('Review game')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('.status .link').click()
  await page.getByText('Resume').waitFor()
  await click('Resume')
  await complete()
  assert.match(await text('.summary'), /TestBlack/)
  await click('History')
  await click('Clear history')
  await click('Confirm deletion of all reviews')
  await page.reload()
  await page.getByText('Sample game').waitFor()
  console.log('Mock archive, file import, pause/resume and deletion passed')
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [390, 844],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height })
    assert.ok(
      await page.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth && document.querySelector('.list').clientHeight > 85,
      ),
    )
  }
  assert.deepEqual(errors, [])
  const zip = unzipSync(await readFile('Aftermove-1.1.0.zip'))
  assert.ok(zip['manifest.json'] && zip['stockfish-19-lite-single.wasm'])
  console.log('Responsive layouts and ZIP checks passed')
} finally {
  await context.close()
}

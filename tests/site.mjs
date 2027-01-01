import { launch } from './launch.mjs'
import assert from 'node:assert/strict'
import { gameKey } from '../src/routes.ts'

const { context, worker } = await launch()
const site = await context.newPage()
site.setDefaultTimeout(5000)
const url = 'https://www.chess.com/game/live/103'
const header = '[Event "Live Chess"]\n[Site "Chess.com"]\n[White "Cat"]\n[Black "Dog"]\n[Result "0-1"]\n'
const pgn = header + '[Link "' + url + '"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
const native =
  '<div class="game-result">0-1</div><div class="actions"><button id="original" data-cy="game-review">Game Review</button><div class="pair"><button>New game</button><button>Rematch</button></div></div>'
const fixture =
  '<!doctype html><style>body{background:#211b16;font:16px system-ui;color:ivory;padding:20px}article{width:390px;background:#312820;padding:22px;border-radius:12px}nav{display:flex;justify-content:space-between}a{color:white}.actions{margin-top:48px}button{background:#48423d;border:none;font:bold 16px system-ui;width:100%;color:white;padding:12px;border-radius:7px}#original{background:#699542}.pair{display:flex;gap:10px;margin-top:12px}.game-result{padding-top:20px;text-align:center}</style><article><nav><a class="player-component" href="/member/Cat">Cat</a> <div class="game-info"><time datetime="2025-04-21">Apr 21, 2025</time></div></nav><p class="player-bottom"><a href="/member/Dog">Dog</a></p><section></section></article>'
const game = {
  url,
  pgn,
  rules: 'chess',
  end_time: 1745222400,
  time_class: 'rapid',
  white: { username: 'Cat', result: 'checkmated' },
  black: { username: 'Dog', result: 'win' },
}
const button = site.getByRole('button', { name: 'Aftermove Review' })
const calls = []
let status = 200
try {
  await context.route('https://www.chess.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: fixture }),
  )
  await context.route('https://api.chess.com/**', (route) => {
    calls.push(route.request().url())
    if (status === 403) return route.fulfill({ status, body: 'blocked' })
    return route.fulfill({
      json: {
        games: [
          {
            ...game,
            url: url + '0',
            end_time: 1745222500,
            pgn: pgn.replace('Cat', 'Unrelated'),
          },
          { ...game, url: url.replace('live', 'daily') },
          game,
        ],
      },
    })
  })
  const render = (html) =>
    site.locator('section').evaluate((el, content) => (el.innerHTML = content), html)
  await site.goto('https://www.chess.com/game/103')
  await render('<button>Resign</button><button>Offer draw</button>' + native)
  await site.waitForTimeout(500)
  assert.equal(await button.count(), 0)
  await render(native)
  await button.waitFor()
  assert.ok(
    await site
      .locator('#original')
      .evaluate((n) => n.previousElementSibling?.id === 'aftermove-postgame'),
  )
  await render(native)
  await button.waitFor()
  assert.equal(await button.count(), 1)
  await button.evaluate((b) => b.click())
  await site.waitForTimeout(250)
  assert.equal(context.pages().filter((p) => p.url().includes('review.html')).length, 1)
  assert.equal(calls.length, 0)
  await site.locator('article').screenshot({ path: 'artifacts/launcher-fixture.png' })
  async function open() {
    const nextPromise = context.waitForEvent('page', { timeout: 10000 })
    await button.click({ timeout: 5000 })
    const next = await nextPromise
    next.setDefaultTimeout(8500)
    await next.waitForURL(worker.url().replace('launch.js', 'review.html') + '*')
    return next
  }
  const review = await open()
  await review.getByText('Analysis complete').waitFor()
  assert.deepEqual(calls, ['https://api.chess.com/pub/player/dog/games/2025/04'])
  assert.equal(await review.locator('.player strong').last().innerText(), 'Dog')
  assert.equal(await review.locator('.player strong').first().innerText(), 'Cat')
  assert.equal(await review.locator('.cell').count(), 4)
  assert.equal(await review.locator('.chip').count(), 0)
  assert.equal(await review.locator('.square').count(), 64)
  assert.equal(review.url().includes('#'), false)
  await review.close()
  const cached = await open()
  await cached.getByText('Analysis complete').waitFor()
  assert.equal(calls.length, 1)
  await cached.close()
  console.log(
    'Post-game mounting, trusted click, exact ID, separate tab, local worker, orientation and offline reopen passed',
  )
  await site.evaluate(() => {
    window.history.pushState(null, '', '/game/104')
    document.querySelector('nav a').remove()
    document.querySelector('.player-bottom').innerHTML =
      '<img alt="Avatar of Dog" width="20" height="20"><button>Dog</button>'
  })
  await render('<button>Resign</button>')
  await button.waitFor({ state: 'detached' })
  await render(native)
  const delayed = await open()
  await delayed.getByRole('alert').waitFor()
  assert.equal(await delayed.locator('.board').count(), 0)
  assert.match(await delayed.getByRole('alert').innerText(), /public archive/)
  status = 403
  await delayed.getByRole('button', { name: 'Retry lookup' }).click()
  await delayed.getByText(/archive is unavailable/).waitFor()
  await delayed.getByRole('button', { name: 'Paste or upload PGN' }).click()
  await delayed.getByLabel('Game PGN').fill(pgn)
  await delayed.getByRole('button', { name: 'Review game' }).click()
  await delayed.getByText(/does not match this game/).waitFor()
  await delayed.getByLabel('Game PGN').fill(pgn.replace('/103', '/104'))
  await delayed.getByRole('button', { name: 'Review game' }).click()
  await delayed.getByText('Analysis complete').waitFor()
  await delayed.close()
  await site.goto('https://www.chess.com/analysis/game/live/103/analysis?move=0')
  await render('<button>Game Review</button>')
  await button.waitFor()
  assert.equal(gameKey(site.url()), 'live.103')
  await site.goto('https://www.chess.com/play/online')
  await render(native)
  await site.waitForTimeout(450)
  assert.equal(await button.count(), 0)
  await render('<a href="/analysis/game/live/103/review">Game Review</a><button>Rematch</button>')
  await button.waitFor()
  const linked = await open()
  await linked.getByText('Analysis complete').waitFor()
  await linked.close()
  console.log(
    'Route changes, delayed archive, 403, wrong PGN protection, manual recovery and linked games passed',
  )
  await site.goto('https://www.chess.com/game/live/105')
  const shared = pgn.replace('/103', '/105')
  await render(native + '<button aria-label="Share"><span></span></button>')
  await site.evaluate((data) => {
    document.querySelector('[aria-label="Share"]').onclick = () => {
      const panel = document.createElement('div')
      panel.setAttribute('role', 'dialog')
      panel.innerHTML = '<button role="tab">PGN</button><button aria-label="Close">×</button>'
      panel.firstChild.onclick = () =>
        setTimeout(() => {
          const field = document.createElement('textarea')
          field.value = data
          panel.append(field)
        }, 100)
      panel.lastChild.onclick = () => panel.remove()
      document.body.append(panel)
    }
  }, shared)
  const count = calls.length
  const direct = await open()
  await direct.getByText('Analysis complete').waitFor()
  assert.equal(calls.length, count)
  assert.equal(await site.locator('[role=dialog]').count(), 0)
  assert.equal(await direct.locator('.cell').count(), 4)
  assert.equal(direct.url().includes('#'), false)
  assert.equal(await direct.evaluate(() => JSON.parse(localStorage['aftermove.v1'])[0].pgn), shared)
  await context.grantPermissions(['clipboard-read'])
  assert.equal(
    (await direct.evaluate(() => navigator.clipboard.readText())).replaceAll('\r', ''),
    shared,
  )
  await direct.close()
  console.log('Share → PGN, automatic clipboard, no archive calls, local analysis and cleanup passed')
} finally {
  await context.close()
}

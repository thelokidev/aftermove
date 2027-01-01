import { chromium, expect, test as base, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fakeChessCom } from './sites';

const test = base.extend<{ user: string | null; context: BrowserContext }>({
  user: ['Duke', { option: true }],
  context: async ({ user }, use) => {
    const dist = resolve('dist');
    const ctx = await chromium.launchPersistentContext('', {
      // Extensions need the full browser; without a channel Playwright picks its headless shell.
      ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }),
      headless: true, viewport: { width: 1280, height: 800 },
      args: ['--headless=new', `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-sandbox'],
    });
    await fakeChessCom(ctx, { user });
    await use(ctx);
    await ctx.close();
  },
});

// The overlay lives in a closed shadow root, so tests reach the panel as a frame.
const hasPanel = (page: Page) => page.frames().some((f) => f.url().endsWith('/panel.html'));
const panelOf = async (page: Page) => {
  await expect.poll(() => hasPanel(page), { timeout: 15_000 }).toBe(true);
  return page.frames().find((f) => f.url().endsWith('/panel.html'))!;
};
const set = (page: Page, change: object) => page.evaluate((c) => void Object.assign((window as unknown as { g: object }).g, c), change);
const pagePly = (page: Page) => page.evaluate(() => (window as unknown as { g: { ply: number } }).g.ply);
const menu = (page: Page) => page.locator('#sidebar-main-menu').getByText('Aftermove');
const tab = (page: Page) => page.locator('.tabs-component').getByText('Aftermove');

test('sits in the game sidebar as a tab and stays in step with the board', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.chess.com/game/live/1');
  const panel = await panelOf(page);
  await expect(panel.locator('#players')).toContainText('Philidor');
  await panel.locator('#moves button', { hasText: 'Qb3' }).click();
  await expect(panel.locator('#moves [aria-current]')).toHaveText(/Qb3/);
  expect(await pagePly(page)).toBe(13);
  await set(page, { ply: 18 });
  await expect(panel.locator('#insight')).toContainText('9… b5');
  await expect(panel.locator('.pv').first()).toBeVisible();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: 'test-results/docked.png' });

  await panel.getByRole('button', { name: 'Previous move' }).click();
  await expect.poll(() => pagePly(page)).toBe(17);
  await panel.getByRole('button', { name: 'Next move' }).click();
  await expect.poll(() => pagePly(page)).toBe(18);

  // A move tried on the site's own board becomes a side line, and stepping back leaves it again.
  await page.evaluate(() => void ((window as unknown as { g: { side: string } }).g.side = 'rn2kb1r/p3qppp/2p2n2/1B2p1B1/4P3/1QN5/PPP2PPP/R3K2R b KQkq - 0 10'));
  await expect(panel.locator('#moves .side')).toHaveText(/10\. Bxb5/);
  await expect(panel.locator('#insight')).toContainText('Your line');
  await expect(panel.locator('#moves .mv')).toHaveCount(33);
  await panel.getByRole('button', { name: 'Previous move' }).click();
  await expect(panel.locator('#insight')).toContainText('9… b5');

  await page.getByText('New Game').click(); // the site's own tab gets its place back
  await expect.poll(() => hasPanel(page)).toBe(false);
  await tab(page).click();
  await panelOf(page);
});

test("lists the signed-in user's old games and analyses one without leaving the page", async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.chess.com/home');
  await menu(page).click();
  const panel = await panelOf(page);
  await expect(panel.locator('.game')).toHaveCount(14); // variants are left out
  await expect(panel.locator('.game').first()).toContainText('Rival63');
  await panel.getByRole('button', { name: 'Load older games' }).click();
  await expect(panel.locator('.game')).toHaveCount(16);
  await panel.locator('.game').first().click();
  await expect(panel.locator('#players')).toContainText('Duke');
  await expect(panel.locator('#board img')).toHaveCount(32); // the site's own piece set
  for (let i = 0; i < 19; i++) await page.keyboard.press('ArrowRight');
  await expect(panel.locator('#insight')).toContainText('10. Nxb5');
  await expect(panel.locator('#loader')).toContainText('Whole game analysed', { timeout: 90_000 });
  await page.screenshot({ path: 'test-results/full.png' });
  await expect(panel.locator('#gauge')).toHaveAttribute('aria-label', /^Evaluation \d/);
  await panel.getByRole('tab', { name: 'Game report' }).click();
  await expect(panel.locator('.acc strong').first()).toHaveText(/^\d/);
  await expect(panel.locator('.moment').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/report.png' });
  expect(context.pages().filter((p) => p.url().startsWith('chrome-extension')).length).toBe(0);
  expect(page.url()).toBe('https://www.chess.com/home');
  await page.keyboard.press('Escape');
  await expect.poll(() => hasPanel(page)).toBe(false);
});

test.describe('signed out', () => {
  test.use({ user: null });
  test('asks for a username once and reports a wrong one', async ({ context }) => {
    const page = await context.newPage();
    await page.goto('https://www.chess.com/home');
    await menu(page).click();
    const panel = await panelOf(page);
    await panel.getByLabel('Chess.com username').fill('nobody');
    await panel.getByRole('button', { name: 'Show' }).click();
    await expect(panel.locator('#games')).toContainText('no player with that name');
    await panel.getByLabel('Chess.com username').fill('Duke');
    await panel.getByRole('button', { name: 'Show' }).click();
    await expect(panel.locator('.game')).toHaveCount(14);
    await page.reload();
    await menu(page).click();
    await expect((await panelOf(page)).locator('.game')).toHaveCount(14);
  });
});

test.describe('watching other people', () => {
  test.use({ user: 'SomeoneElse' }); // Duke would be a player in this game
test('follows a live game in the sidebar and in the full view, then reviews it', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.chess.com/events/x/1');
  await set(page, { ply: 6, moves: 6, result: '*' });
  const panel = await panelOf(page);
  await expect(panel.locator('#players')).toContainText('Live');
  await set(page, { ply: 7, moves: 7 });
  await expect(panel.locator('#moves button')).toHaveCount(7, { timeout: 2000 });
  await set(page, { ply: 3, moves: 8 }); // scrolled back while a move arrives
  await expect(panel.locator('#moves [aria-current]')).toHaveText(/Nf3/);
  await expect(panel.locator('#moves button')).toHaveCount(8);

  await set(page, { ply: 8 });
  await menu(page).click();
  await expect(panel.locator('#games')).toContainText('Live now');
  await expect(panel.locator('#insight')).toContainText('4… Bxf3');
  await set(page, { ply: 9, moves: 9 });
  await expect(panel.locator('#insight')).toContainText('5. Qxf3');
  await page.keyboard.press('ArrowLeft'); // looking back stops following, going to the end resumes
  await set(page, { ply: 10, moves: 10 });
  await expect(panel.locator('#moves button')).toHaveCount(10);
  await expect(panel.locator('#insight')).toContainText('4… Bxf3');
  await panel.getByRole('button', { name: 'Last move' }).click();
  await set(page, { ply: 33, moves: 33, result: '1-0' });
  await expect(panel.locator('#moves [aria-current]')).toHaveText(/Rd8#/);
  await expect(panel.locator('#players')).not.toContainText('Live');
});
});

test('playing locks this tab and every other one, until the game ends', async ({ context }) => {
  const watching = await context.newPage();
  await watching.goto('https://www.chess.com/game/live/1');
  await set(watching, { ply: 10 });
  const other = await panelOf(watching);
  await expect(other.locator('.pv').first()).toBeVisible({ timeout: 30_000 });

  const mine = await context.newPage();
  await mine.goto('https://www.chess.com/game/live/2');
  await set(mine, { ply: 6, moves: 6, mode: 'playing', as: 1, result: '*' });
  await expect.poll(() => hasPanel(mine)).toBe(false);
  await menu(mine).click(); // the menu can't open it either
  await mine.waitForTimeout(400);
  expect(hasPanel(mine)).toBe(false);

  await watching.bringToFront();
  await expect(other.locator('#notice')).toContainText('You have a game running');
  await expect(other.locator('#content')).toBeHidden();
  await expect.poll(() => watching.workers().length).toBe(0);
  await menu(watching).click();
  await other.locator('.game').nth(3).click(); // nor can an old game be opened for analysis
  await expect(other.locator('#content')).toBeHidden();

  await mine.bringToFront();
  await set(mine, { mode: 'analysis', as: undefined }); // can't tell: stays off
  await mine.waitForTimeout(600);
  expect(hasPanel(mine)).toBe(false);
  await set(mine, { mode: 'playing', as: 1, result: '0-1' });
  await panelOf(mine);
  await watching.bringToFront();
  await expect(other.locator('#content')).toBeVisible();
});

test('moves tried on the board are kept beside the game and exported', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.chess.com/home');
  await menu(page).click();
  const panel = await panelOf(page);
  await panel.locator('.game').first().click();
  const square = (s: string) => panel.locator(`#board [data-sq=${s}]`);
  await panel.locator('#moves .mv', { hasText: 'Nf3' }).click();
  await expect(panel.locator('#moves .mv[aria-current]')).toContainText('Nf3');
  await square('d7').click(); // by clicking
  await square('d5').click();
  await expect(panel.locator('#moves .side')).toHaveText(/2… d5/);
  await square('e4').dragTo(square('d5')); // and by dragging
  await expect(panel.locator('#moves .side')).toHaveText(/2… d5 ?3\. exd5/);
  await expect(panel.locator('#moves .mv')).toHaveCount(33);
  await expect(panel.locator('#insight .q')).toBeVisible({ timeout: 20_000 }); // graded like any move
  await page.screenshot({ path: 'test-results/sideline.png' });

  await page.mouse.click(400, 20); // away from the frame: the arrow keys still work
  await page.keyboard.press('ArrowLeft');
  await expect(panel.locator('#moves .side [aria-current]')).toHaveText(/d5/);
  const [file] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download' }).click()]);
  const pgn = readFileSync(await file.path(), 'utf8');
  expect(pgn).toMatch(/2\.\.\. d6 .*\( 2\.\.\. d5 .*3\. exd5 .*\) 3\. d4/s);

  await page.keyboard.press('Escape');
  await page.reload();
  await menu(page).click();
  const again = await panelOf(page);
  await again.locator('.game').first().click();
  await expect(again.locator('#moves .side')).toHaveText(/2… d5 ?3\. exd5/);
  await again.getByRole('button', { name: /Remove the line/ }).click();
  await expect(again.locator('#moves .side')).toHaveCount(0);
});

test('plays the game through, and stops when the user steps in', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.chess.com/game/live/1');
  const panel = await panelOf(page);
  const play = panel.getByRole('button', { name: 'Play the game' });
  const paused = async () => {
    await expect(play).toBeVisible();
    const at = await pagePly(page);
    await page.waitForTimeout(2300);
    expect(await pagePly(page)).toBe(at);
  };
  await play.click(); // from the end of the game it starts over, on the site's own board
  await expect.poll(() => pagePly(page)).toBe(0);
  await expect.poll(() => pagePly(page), { timeout: 6000 }).toBe(2);
  await panel.getByRole('button', { name: 'Pause' }).click();
  await paused();
  await set(page, { ply: 31 });
  await expect(panel.locator('#moves [aria-current]')).toHaveText(/Qb8/);
  await play.click();
  await expect.poll(() => pagePly(page), { timeout: 6000 }).toBe(33);
  await expect(play).toBeVisible({ timeout: 4000 }); // stops by itself at the end

  await menu(page).click();
  await panel.locator('.game').nth(1).click();
  await page.mouse.click(400, 20);
  await page.keyboard.press('Space');
  await expect(panel.locator('#moves [aria-current]')).toHaveText(/e5/, { timeout: 5000 });
  await page.keyboard.press('ArrowLeft'); // stepping takes over
  await expect(panel.locator('#moves [aria-current]')).toHaveText(/e4/);
  await expect(play).toBeVisible();
  await panel.getByRole('button', { name: 'Flip board' }).click();
  await expect(panel.locator('#top')).toContainText('Duke');
  await expect(panel.locator('#board > div').first()).toHaveAttribute('data-sq', 'h1');
  await page.screenshot({ path: 'test-results/play.png' });
});

test('the full-size engine can be chosen', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.chess.com/game/live/1');
  const panel = await panelOf(page);
  await panel.getByRole('tab', { name: 'Settings' }).click();
  await panel.getByRole('combobox', { name: 'Depth' }).selectOption('quick');
  await panel.getByRole('combobox', { name: 'Engine' }).selectOption('full');
  await expect(panel.locator('#loader')).toContainText('%');
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'test-results/loading.png' });
  await expect(panel.locator('#loader')).toContainText('Stockfish 19 Full, depth 12', { timeout: 90_000 });
});

test('tabs are independent', async ({ context }) => {
  const [a, b] = [await context.newPage(), await context.newPage()];
  await a.goto('https://www.chess.com/game/live/1');
  await b.goto('https://www.chess.com/game/live/2');
  const [pa, pb] = [await panelOf(a), await panelOf(b)];
  await set(b, { ply: 4 });
  await expect(pb.locator('#moves [aria-current]')).toHaveText(/d6/);
  await a.bringToFront();
  await expect(pa.locator('#moves [aria-current]')).toHaveText(/Rd8#/);
});

test('replay latency and move list stability', async ({ context }) => {
  const page = await context.newPage();
  await page.goto('https://www.chess.com/game/live/1');
  const panel = await panelOf(page);
  await panel.locator('#moves .mv[aria-current]').waitFor();
  const measure = () => panel.evaluate(async () => {
    const samples: number[] = [];
    const first = document.querySelector('#moves .mv');
    for (let i = 0; i < 16; i++) {
      const get = () => Array.from(document.querySelectorAll('#moves .mv')).findIndex(el => el.hasAttribute('aria-current'));
      const old = get();
      const start = performance.now();
      document.querySelector<HTMLButtonElement>('#nav [aria-label="Previous move"]')!.click();
      await new Promise<void>((resolve, reject) => {
        const observe = () => {
          if (get() !== old) return resolve();
          if (performance.now() - start > 2000) return reject(new Error('Move stalled'));
          requestAnimationFrame(observe);
        };
        requestAnimationFrame(observe);
      });
      samples.push(Math.round(performance.now() - start));
    }
    samples.sort((a,b) => a-b);
    return { medianMs: samples[7], worstMs: samples[15], stable: first === document.querySelector('#moves .mv') };
  });
  const dock = await measure();
  await menu(page).click();
  await panel.locator('#board').waitFor();
  const full = await measure();
  console.log({ dock, full });
  expect(dock.stable && full.stable).toBe(true);
  expect(await pagePly(page)).toBe(17);
});

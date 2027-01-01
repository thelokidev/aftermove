import type { BrowserContext } from '@playwright/test';
import { buildLine } from '../../src/core/game';
import { OPERA, OPERA_PGN } from '../fixtures/opera';

const line = buildLine(OPERA);
const LETTER = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' } as Record<string, string>;

/** A stand-in for Chess.com with the layout, class names and theme variables the real page had on 2026-12-31. */
const page = (user: string | null, board: boolean) => `<!doctype html><html><head><title>game</title><style>
  @font-face { font-family: "Chess Sans"; src: url("/bundles/web/fonts/chess-sans/ChessSans-Bold.woff2") format("woff2"); font-weight: 700; }
  body { margin: 0; background: #302e2b; font: 14px system-ui; color: #fff; --theme-background-color: #302e2b; --color-bg-opaque: #262421; --color-bg-container-light: rgba(255,255,255,.08);
    --color-icon-subtle: rgba(255,255,255,.4); --color-icon-boldest: rgba(255,255,255,.85); --color-icon-default: rgba(255,255,255,.5); --color-text-link: #009fd9; --color-icon-win: #81b64c;
    --theme-board-style-image: url('https://assets-themes.chess.com/image/x/200.png'); ${[...'wb'].flatMap((c) => [...'pnbrqk'].map((p) => `--theme-piece-set-${c}${p}: url('https://assets-themes.chess.com/image/y/150/${c}${p}.png');`)).join('')} }
  #sidebar-main-menu { position: fixed; left: 0; top: 0; width: 170px; height: 100vh; background: rgba(0,0,0,.2); padding: 60px 8px; box-sizing: border-box; }
  .sidebar-link { display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 6px; color: #fff; text-decoration: none; font-weight: 700; }
  wc-chess-board { position: absolute; left: 228px; top: 66px; width: 640px; height: 640px; background: #779556; }
  #board-layout-sidebar { position: absolute; left: 948px; top: 16px; width: 300px; height: 780px; background: rgba(0,0,0,.2); border-radius: 5px; }
  .tabs-component { display: flex; height: 57px; } .tabs-tab { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; font-size: 12px; cursor: pointer; background: rgba(0,0,0,.14); }
  .tabs-active { background: none; }
</style></head><body>
<nav id="sidebar-main-menu"><div id="favorited-tabs"><div data-pin="play"><div class="sidebar-link-desktop-wrapper"><a class="sidebar-link" href="/play"><span class="sidebar-link-text">Play</span></a></div></div></div></nav>
${board ? `<div id="board-layout-evaluation" style="position:absolute;left:182px;top:66px;width:30px;height:640px"></div><wc-chess-board class="board"></wc-chess-board>
<div id="board-layout-sidebar" class="board-layout-sidebar"><div role="tablist" class="tabs-component"><div data-tab="game" role="tab" class="tabs-tab tabs-active"><span class="tabs-label">Analysis</span></div><div data-tab="newGame" role="tab" class="tabs-tab"><span class="tabs-label">New Game</span></div></div></div>` : ''}
<script>
  window.context = ${JSON.stringify(user ? { user: { username: user } } : {})};
  const L = ${JSON.stringify({ fens: line.fens, sans: line.plies.map((p) => p.san) })};
  window.g = { ply: 33, moves: 33, mode: 'observing', as: undefined, result: '1-0' };
  const b = document.querySelector('wc-chess-board');
  if (b) b.game = { getMode: () => ({ name: g.mode }), getPlayingAs: () => g.as, getResult: () => g.result, getVariant: () => 'chess',
    getHeaders: () => ({ White: 'Morphy', Black: 'Duke', WhiteElo: '2690', BlackElo: '2100', Result: g.result, TimeControl: '180' }),
    getRawLines: () => [L.sans.slice(0, g.moves).map((san, i) => ({ san, beforeFen: L.fens[i] }))],
    getSelectedNode: () => g.side ? { ids: { move: 0, line: 1 } } : g.ply ? { ids: { move: g.ply - 1, line: 0 } } : undefined, getFEN: () => g.side ?? L.fens[g.ply],
    getPGN: () => L.sans.map((s, i) => s + ' {[%clk 0:0' + (2 - Math.floor(i / 17)) + ':' + String(59 - ((i * 3) % 50)).padStart(2, '0') + ']}').join(' '),
    getOptions: () => ({ flipped: false }), moveForward: () => { g.ply++ }, moveBackward: () => { if (g.side) g.side = null; else g.ply-- }, resetToMainLine: () => { g.side = null } };
</script></body></html>`;

export async function fakeChessCom(context: BrowserContext, o: { user: string | null }): Promise<void> {
  await context.route('https://www.chess.com/**', (r) => {
    const { pathname } = new URL(r.request().url());
    if (pathname.startsWith('/bundles')) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ contentType: 'text/html', body: page(o.user, pathname !== '/home') });
  });
  await context.route('https://assets-themes.chess.com/**', (r) => {
    const m = /\/([wb])([pnbrqk])\.png$/.exec(r.request().url());
    const body = m
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="82" font-size="88" text-anchor="middle" fill="${m[1] === 'w' ? '#f9f9f9' : '#4b4847'}" stroke="#222" stroke-width="2">${LETTER[m[2]]}&#xFE0E;</text></svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="#ebecd0"/>${Array.from({ length: 64 }, (_, i) => ((i >> 3) + i) % 2 ? `<rect x="${i % 8}" y="${i >> 3}" width="1" height="1" fill="#739552"/>` : '').join('')}</svg>`;
    return r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body });
  });
  const game = (n: number, rules = 'chess') => ({
    url: `https://www.chess.com/game/live/${n}`, pgn: OPERA_PGN.replace('[Result', '[Variant "Standard"]\n[Result'), rules, time_class: 'blitz', time_control: '180', end_time: 1798000000 - (100 - n) * 86400,
    white: { username: n % 2 ? 'Duke' : `Rival${n}`, rating: 1500 + n, result: 'win' }, black: { username: n % 2 ? `Rival${n}` : 'Duke', rating: 1500, result: 'checkmated' },
  });
  await context.route('https://api.chess.com/**', (r) => {
    const { pathname } = new URL(r.request().url());
    const root = '/pub/player/duke/games/';
    if (pathname === `${root}archives`) return r.fulfill({ json: { archives: ['11', '12'].map((m) => `https://api.chess.com${root}2026/${m}`) } });
    if (pathname === `${root}2026/12`) return r.fulfill({ json: { games: [...Array.from({ length: 14 }, (_, i) => game(50 + i)), game(90, 'bughouse')] } });
    if (pathname === `${root}2026/11`) return r.fulfill({ json: { games: [game(1), game(2)] } });
    return r.fulfill({ status: 404, json: {} });
  });
}

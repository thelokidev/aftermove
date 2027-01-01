/**
 * Runs in the page's own world, because Chess.com keeps the game on its board element, where
 * an isolated content script cannot see it. Read-only, except for moving the
 * page's own move cursor when the user clicks a move in the overlay.
 */
import type { ChessComSnapshot } from '../sites/chesscom';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const attempt = <T>(f: () => T): T | null => {
  try {
    return f() ?? null;
  } catch {
    return null;
  }
};

const post = (msg: object) => window.postMessage(msg, location.origin);

function chessComBoard(): Any {
  let best: Any = null;
  let size = 0;
  for (const el of document.querySelectorAll<HTMLElement>('wc-chess-board')) {
    const w = el.getBoundingClientRect().width;
    if ((el as Any).game && w > size) [best, size] = [el, w];
  }
  if (best && !best.hasAttribute('data-aftermove')) {
    document.querySelectorAll('wc-chess-board[data-aftermove]').forEach((e) => e.removeAttribute('data-aftermove'));
    best.setAttribute('data-aftermove', '');
  }
  return best;
}

/** The signed-in user. The menu's own profile link backs up the page's data. */
function chessComUser(): string | null {
  const fromPage = attempt(() => (window as Any).context.user.username) ?? attempt(() => (window as Any).chesscom.user.username);
  if (typeof fromPage === 'string' && fromPage) return fromPage;
  const link = document.querySelector<HTMLAnchorElement>('#sidebar-main-menu a[href*="/member/"]');
  return link ? decodeURIComponent(/\/member\/([^/?#]+)/.exec(link.href)?.[1] ?? '') || null : null;
}

let pgnKey = '';
let pgn = '';

function readChessCom(): ChessComSnapshot | null {
  const el = chessComBoard();
  if (!el) return null;
  const g = el.game;
  const main: Any[] | null = attempt(() => g.getRawLines()[0]);
  const sans: string[] = main ? main.map((n) => n.san) : attempt(() => g.getHistorySANs()) ?? [];
  const ids: Any = attempt(() => g.getSelectedNode()?.ids);
  const result = attempt(() => g.getResult()) as string | null;
  const headers = (attempt(() => g.getHeaders()) ?? {}) as Record<string, string>;
  const key = `${location.pathname}|${sans.length}|${sans.at(-1)}|${result}`;
  if (key !== pgnKey) {
    pgnKey = key;
    pgn = attempt(() => g.getPGN()) ?? '';
  }
  return {
    path: location.pathname,
    mode: attempt(() => g.getMode().name),
    playingAs: attempt(() => g.getPlayingAs()),
    result,
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])),
    variant: attempt(() => g.getVariant()),
    sans,
    initialFen: main?.[0]?.beforeFen ?? null,
    fen: attempt(() => g.getFEN()) ?? '',
    ply: ids ? (ids.line === 0 ? ids.move + 1 : null) : 0,
    flipped: el.classList.contains('flipped') || !!attempt(() => g.getOptions().flipped),
    user: chessComUser(),
    hasPlayerControls: !!document.querySelector('[class*="resign-button"], [data-cy*="resign"], button[aria-label="Resign"]'),
    pgn,
  };
}

function jumpTo(ply: number): void {
  const g = chessComBoard()?.game;
  if (!g) return;
  const at = (): number | null => {
    const ids = attempt(() => g.getSelectedNode()?.ids) as Any;
    return ids ? (ids.line === 0 ? ids.move + 1 : null) : 0;
  };
  if (at() === null) attempt(() => g.resetToMainLine());
  if (at() === null) attempt(() => g.selectLineStart());
  for (let guard = 0; guard < 600; guard++) {
    const now = at();
    if (now === null || now === ply) return;
    attempt(() => (now < ply ? g.moveForward() : g.moveBackward()));
    if (at() === now) return;
  }
}

// Read back navigation immediately. Polling still detects site-driven moves and role changes.
let previous = 'null';
function syncBoard(): void {
  if (document.hidden) return;
  const snapshot = readChessCom();
  const key = JSON.stringify(snapshot);
  if (key === previous) return;
  previous = key;
  post({ aftermove: 'snapshot', snapshot });
}
setInterval(syncBoard, 200);
document.addEventListener('visibilitychange', syncBoard);
window.addEventListener('pageshow', () => { previous = ''; syncBoard(); });
window.addEventListener('keydown', (e) => {
  if (e.key.startsWith('Arrow')) requestAnimationFrame(syncBoard);
});

setInterval(() => post({ aftermove: 'user', user: chessComUser() }), 2000);
post({ aftermove: 'user', user: chessComUser() });
window.addEventListener('message', (e) => {
  if (e.source !== window) return;
  if (e.data?.aftermove === 'ready') { previous = ''; syncBoard(); }
  if (e.data?.aftermove === 'jump') {
    jumpTo(Number(e.data.ply));
    syncBoard();
  }
  if (e.data?.aftermove === 'step') {
    const g = chessComBoard()?.game;
    attempt(() => (e.data.by > 0 ? g.moveForward() : g.moveBackward()));
    syncBoard();
  }
});

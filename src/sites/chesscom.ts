import { isFinalResult } from '../core/fairplay';
import { parseClocks, variantProblem } from '../core/game';
import type { GameState, Role } from '../core/types';
import { START_FEN } from '../core/types';

export const emptyState = (): GameState => ({
  site: SITE, role: 'none', gameId: '', players: { white: '', black: '' }, result: '*',
  initialFen: START_FEN, sans: [], ply: null, flipped: false,
});

const hidden = (el: Element | null): boolean => !el || el.getBoundingClientRect().width === 0;

const SITE = 'Chess.com';
const ICON = '<svg width="24" height="24" aria-hidden="true" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="46" height="46" rx="13" fill="#ffcb7d"/><path fill="#2c1a0d" d="M9 32c0-10 2-18 13-23l-1-4 9 6 6 9 4 5-5 5-9-5-3 5h9l3 5H13l5-9 5-6-8 4zM11 37h26v3H11z"/><path d="m28 16 5 3-5 1z" fill="#ffcb7d"/></svg>';


/** What the page-side bridge reads off the board element. */
export interface ChessComSnapshot {
  path: string;
  mode: string | null;
  playingAs: number | null;
  result: string | null;
  headers: Record<string, string>;
  variant: string | null;
  sans: string[];
  initialFen: string | null;
  fen: string;
  ply: number | null;
  flipped: boolean;
  user: string | null;
  hasPlayerControls: boolean;
  pgn: string;
}

const GAME_PAGE = /^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(?:game\/|live\b|play\b|events\/|analysis\/game\/)/;

/**
 * Chess.com's board reports its own mode: "playing" for a participant, "observing" for a viewer.
 * A running game counts as watched only when that and every other sign agree.
 */
export function roleOfChessCom(s: ChessComSnapshot): Role {
  if (!GAME_PAGE.test(s.path)) return 'none';
  if (isFinalResult(s.result)) return s.sans.length ? 'finished' : 'none';
  if (s.playingAs || s.mode === 'playing' || s.hasPlayerControls) return 'playing';
  const me = s.user?.toLowerCase();
  if (me && [s.headers.White, s.headers.Black].some((n) => n?.toLowerCase() === me)) return 'playing';
  if (s.mode === 'observing' && !s.path.includes('/analysis/') && s.result === '*') return 'spectating';
  return 'unknown';
}

export function stateFromSnapshot(s: ChessComSnapshot): GameState {
  const role = roleOfChessCom(s);
  const h = s.headers;
  const real = (v: string | undefined) => (v && v !== 'null' && v !== '?' ? v : undefined);
  const id = /\/(?:live|daily|computer|game)\/(\d+)/.exec(s.path)?.[1] ?? s.path;
  const base: GameState = {
    ...emptyState(),
    role,
    humanOpponent: !/bot|computer|coach/i.test(`${h.Event ?? ''} ${s.path}`) && (s.sans.length > 0 || s.path.includes('/game/')),
    gameId: `${id}|${real(h.White) ?? ''}|${real(h.Black) ?? ''}`,
    players: {
      white: real(h.White) ?? 'White', black: real(h.Black) ?? 'Black',
      whiteElo: real(h.WhiteElo), blackElo: real(h.BlackElo),
    },
    result: role === 'finished' ? s.result! : '*',
    termination: h.Termination,
    timeControl: real(h.TimeControl),
    unsupportedVariant: variantProblem(real(h.Variant) ?? s.variant ?? undefined),
    initialFen: real(h.FEN) ?? s.initialFen ?? START_FEN,
    flipped: s.flipped,
  };
  // Nothing about the position leaves this file while you are playing.
  if (role !== 'spectating' && role !== 'finished') return base;
  return { ...base, sans: s.sans, clocks: parseClocks(s.pgn), ply: s.ply, variationFen: s.ply === null ? s.fen : undefined };
}

export class ChessComAdapter {
  private user: string | null = null;

  start(report: (s: GameState) => void): void {
    let sent = '';
    window.addEventListener('message', (e) => {
      if (e.source === window && e.data?.aftermove === 'user') this.user = e.data.user;
      if (e.source !== window || e.data?.aftermove !== 'snapshot') return;
      const snap = e.data.snapshot as ChessComSnapshot | null;
      const s = snap ? stateFromSnapshot(snap) : emptyState();
      const key = JSON.stringify(s);
      if (key === sent) return;
      sent = key;
      report(s);
    });
    window.postMessage({ aftermove: 'ready' }, location.origin);
  }

  board(): HTMLElement | null {
    return document.querySelector<HTMLElement>('wc-chess-board[data-aftermove], wc-chess-board');
  }

  /** Where an evaluation bar goes: the slot Chess.com keeps for one, or any free strip left of the board. */
  gauge(): DOMRect | null {
    const b = this.board()?.getBoundingClientRect();
    if (!b?.width) return null;
    const slot = document.querySelector('#board-layout-evaluation')?.getBoundingClientRect();
    if (slot && slot.width >= 22 && slot.right <= b.left + 1) return new DOMRect(slot.left + 6, b.top, 20, b.height);
    const nav = document.querySelector('#sidebar-main-menu')?.getBoundingClientRect();
    const edge = nav && nav.width < innerWidth / 2 ? nav.right : 0;
    const w = Math.min(20, b.left - edge - 6);
    return w >= 6 ? new DOMRect(b.left - w - 4, b.top, w, b.height) : null;
  }

  /** The page's side column, below its tabs, when the layout has room for one. */
  dock(): DOMRect | null {
    const side = document.querySelector('#board-layout-sidebar, .board-layout-sidebar');
    const tabs = side?.querySelector('.tabs-component');
    if (!side || hidden(side)) return null;
    const r = side.getBoundingClientRect();
    if (r.width < 280 || r.height < 360) return null;
    const top = tabs && !hidden(tabs) ? tabs.getBoundingClientRect().bottom : r.top;
    return new DOMRect(r.left, top, r.width, r.bottom - top);
  }

  /** Where the full view starts, so that the site's own menu stays in reach. */
  stage(): { left: number; top: number } {
    const nav = document.querySelector('#sidebar-main-menu')?.getBoundingClientRect();
    // On narrow screens the menu is a bar along an edge instead of a column.
    if (!nav || nav.width > innerWidth / 2) return { left: 0, top: nav && nav.top <= 0 ? Math.max(0, nav.bottom) : 0 };
    return { left: Math.max(0, nav.right), top: 0 };
  }

  /** Adds the menu entry and the sidebar tab. Called repeatedly, since the page rebuilds both. */
  decorate(ui: { openFull(): void; setDock(open: boolean): void; dockOpen: boolean }): void {
    const menu = document.querySelector('#sidebar-main-menu #favorited-tabs');
    if (menu && !document.querySelector('#sidebar-main-menu [data-aftermove]')) {
      const row = document.createElement('div');
      row.setAttribute('data-aftermove', '');
      row.className = 'sidebar-link-desktop-wrapper sidebar-mobile-hidden';
      const a = document.createElement('a');
      a.href = '#aftermove';
      a.className = 'cc-button-component cc-button-ghost cc-bg-ghost cc-button-medium sidebar-link';
      a.innerHTML = `${ICON}<span class="sidebar-link-text cc-text-large-bold">Aftermove</span>`;
      a.querySelector('svg')!.setAttribute('class', 'cc-icon-size-24 cc-button-icon sidebar-link-icon');
      a.addEventListener('click', (e) => {
        e.preventDefault();
        ui.openFull();
      });
      row.append(a);
      menu.after(row);
    }

    const tabs = document.querySelector<HTMLElement>('#board-layout-sidebar .tabs-component, .board-layout-sidebar .tabs-component');
    if (!tabs) return;
    let tab = tabs.querySelector<HTMLElement>('[data-aftermove]');
    if (!tab) {
      tab = document.createElement('div');
      tab.setAttribute('data-aftermove', '');
      tab.setAttribute('role', 'tab');
      tab.tabIndex = 0;
      tab.innerHTML = `<span aria-hidden="true" class="tabs-icon">${ICON}</span><span class="tabs-label">Aftermove</span>`;
      tab.addEventListener('click', () => ui.setDock(true));
      tab.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && ui.setDock(true));
      tabs.append(tab);
      tabs.addEventListener('click', (e) => {
        if ((e.target as Element).closest('.tabs-tab:not([data-aftermove])')) ui.setDock(false);
      });
    }
    const cls = `tabs-tab${ui.dockOpen ? ' tabs-active' : ''}`;
    if (tab.className !== cls) tab.className = cls;
    tab.setAttribute('aria-selected', String(ui.dockOpen));
    for (const t of tabs.querySelectorAll<HTMLElement>('.tabs-tab:not([data-aftermove])')) t.style.opacity = ui.dockOpen ? '.6' : '';
  }

  hasDockTab(): boolean {
    return !hidden(document.querySelector('.tabs-component [data-aftermove]'));
  }

  account(): string | null {
    return this.user;
  }

  step(by: 1 | -1): void {
    window.postMessage({ aftermove: 'step', by }, location.origin);
  }

  jump(ply: number): void {
    window.postMessage({ aftermove: 'jump', ply }, location.origin);
  }
}

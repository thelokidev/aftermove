import { buildLine, findPly, placement } from '../core/game';
import type { FromPanel, GameState, Theme, ToPanel } from '../core/types';
import { ChessComAdapter } from '../sites/chesscom';
import { Overlay } from './overlay';
import { readTheme, themeKey, withAssets } from './theme';

if (window.top === window) run(new ChessComAdapter());

function run(site: ChessComAdapter): void {
  let state: GameState | null = null;
  let port: chrome.runtime.Port | null = null;
  let told = '';
  let full = false;
  let open = true;
  let theme: Theme = readTheme();
  let worn = '';
  let accountKey: string | null | undefined;

  const ui = {
    openFull: () => setFull(true),
    setDock: (v: boolean) => {
      open = v;
      render();
    },
    get dockOpen() {
      return open && !full && watching();
    },
  };
  const overlay = new Overlay(site, { full: setFull, dock: ui.setDock });
  const watching = () => state?.role === 'spectating' || state?.role === 'finished';
  /** While playing, or when we can't tell, there is nothing to open. */
  const barred = () => state?.role === 'playing' || state?.role === 'unknown';
  const send = (m: ToPanel) => port?.postMessage(m);

  void chrome.runtime.sendMessage({ type: 'hello' }).catch(() => {});
  chrome.storage.local.get({ autoOpen: true }).then((s) => {
    open = !!s.autoOpen;
    render();
  });

  function setFull(v: boolean): void {
    full = v && !barred();
    render();
    send({ type: 'view', full });
    if (v && barred()) overlay.nudge();
  }

  function render(): void {
    if (barred()) full = false;
    if (full) overlay.show('full');
    else if (state?.role === 'playing') overlay.notice('Aftermove opens when your game ends');
    else if (state?.role === 'unknown') overlay.notice("Aftermove can't tell if you're only watching, so it stays off");
    else if (!watching()) overlay.hide();
    else if (open) overlay.show('page');
    else overlay.minimise();
    site.decorate(ui);
  }

  // The panel opens this port straight to its own tab, so tabs never see each other's games.
  chrome.runtime.onConnect.addListener((p) => {
    if (p.name !== 'aftermove-panel' || p.sender?.id !== chrome.runtime.id) return;
    port = p;
    p.onDisconnect.addListener(() => port === p && (port = null));
    p.onMessage.addListener((m: FromPanel) => {
      if (m.type === 'arrows') {
        if (watching() && !full) overlay.setMarks(m.arrows, m.badge, m.gauge, state?.flipped ?? false);
        else overlay.setMarks([], null, null, false);
      }
      else if (m.type === 'jump' && watching()) site.jump(m.ply);
      else if (m.type === 'step' && watching()) site.step(m.by);
      else if (m.type === 'view') setFull(m.full);
    });
    send({ type: 'theme', theme });
    send({ type: 'account', user: site.account() });
    send({ type: 'view', full });
    if (state) send({ type: 'state', state });
  });

  // In the full view the arrow keys belong to Aftermove, even after a click outside its frame.
  document.addEventListener('keydown', (e) => {
    const typing = e.target instanceof Element && e.target.closest(e.key === ' ' ? 'input, textarea, select, [contenteditable], a, button' : 'input, textarea, select, [contenteditable]');
    if (!full || typing || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', ' '].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    send({ type: 'key', key: e.key });
  }, true);

  chrome.runtime.onMessage.addListener((m, sender) => {
    if (sender.id === chrome.runtime.id && m?.type === 'toggle') setFull(!full);
  });

  /** Keeps up with the site: rebuilt menus, theme switches, signing in. */
  function follow(): void {
    site.decorate(ui);
    const now = readTheme();
    const key = themeKey(now);
    if (key !== worn) {
      worn = key;
      overlay.wear(now);
      theme = { ...theme, colors: now.colors };
      send({ type: 'theme', theme });
      void withAssets(now).then((t) => {
        if (key !== worn) return;
        theme = t;
        overlay.wear(t);
        send({ type: 'theme', theme });
      });
    }
    const user = site.account();
    if (user !== accountKey) {
      accountKey = user;
      send({ type: 'account', user });
    }
  }
  follow();
  setInterval(() => document.hidden || follow(), 1000);

  site.start((next) => {
    if (next.ply === null && next.variationFen) {
      try {
        const ply = findPly(buildLine(next.sans, next.initialFen).fens, placement(next.variationFen), next.sans.length);
        if (ply !== null) next = { ...next, ply, variationFen: undefined };
      } catch { /* leave it as a variation */ }
    }
    state = next;
    const playing = next.role === 'playing' && !!next.humanOpponent;
    const key = playing ? next.gameId : '';
    if (key !== told) {
      told = key;
      void chrome.runtime.sendMessage({ type: 'playing', playing, site: next.site, gameId: next.gameId }).catch(() => {});
    }
    render();
    send({ type: 'state', state });
  });
}

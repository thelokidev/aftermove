import type { ReportJob } from '../engine/report';
import type { PositionEval } from '../core/types';
import {
  annotatedPgn, buildReport, formatEval, lineWin, QUALITY, reviewMove, toSan, type MoveReview, type Quality, type Report, type ReviewCache, type Theme as ErrorTheme,
} from '../core/analysis';
import { engineAllowed, judge, type ActiveGame, type Verdict } from '../core/fairplay';
import { buildLine, type Line as GameLine } from '../core/game';
import { advice, peak, story, THEMES } from '../core/insights';
import { Sidelines, type Cursor, type SavedSidelines, type SideMove } from '../core/sidelines';
import { START_FEN, type Arrow, type Badge, type FromPanel, type GameState, type Gauge, type Theme, type ToPanel } from '../core/types';
import { Analyzer, QUICK_DEPTH } from '../engine/analyzer';
import { ENGINES, type EngineId } from '../engine/engines';
import { workerTransport } from '../engine/uci';
import { drawGauge } from '../content/overlay';
import { Board } from './board';
import { $, fill, h, svg } from './dom';
import { Archive, outcomeFor, stateFromApi, type ApiGame } from './games';

const DEPTHS = { quick: 12, standard: 16, deep: 20 } as const;
type Strength = keyof typeof DEPTHS;
const DEFAULTS = { engine: 'lite' as EngineId, strength: 'standard' as Strength, arrows: true, autoOpen: true };
type View = 'position' | 'report' | 'settings';

let settings = { ...DEFAULTS };
let state: GameState | null = null;
let active: ActiveGame[] = [];
let verdict: Verdict = judge(null, []);
let line: GameLine = buildLine([], START_FEN);
let report: Report | null = null;
let view: View = 'position';
let engineError = '';
let port: chrome.runtime.Port | null = null;

/** The game on the page, and the old game opened from the list, if any. The old one is shown first. */
let page: GameState | null = null;
let old: GameState | null = null;
let full = false;
/** Where the user has stepped to in the full view; null follows the page. */
let stepped: Cursor | null = null;
/** What is being looked at. `loose` is a position on the page's board that fits nowhere in the game. */
let cursor: Cursor = { ply: 0, side: null };
let loose: string | null = null;
let sides = new Sidelines(() => line);
let savedVersion = 0;
let grader: Worker | undefined;
let grading = false;
let fallback = false;
let lastGame: GameLine | undefined;
let lastTiming = '';
let reviews: ReviewCache = new Map();
const sent = new Map<string, PositionEval>();
let reportDirty = true;

function stopGrading(): void {
  grader?.terminate();
  grader = undefined;
  grading = false;
  sent.clear();
  lastGame = undefined;
  reportDirty = true;
}

// Keep one grading job in flight. Merge later results into the next request.
function updateReport(s: GameState): void {
  const timing = JSON.stringify([s.clocks, s.timeControl]);
  if (lastGame !== line || lastTiming !== timing || !report) {
    stopGrading();
    lastGame = line;
    lastTiming = timing;
    reviews.clear();
    report = buildReport(line, () => undefined);
  }
  if (!reportDirty || grading || document.hidden) return;
  reportDirty = false;
  if (!grader && !fallback) {
    try {
      const worker = grader = new Worker(chrome.runtime.getURL('report.js'));
      worker.onmessage = ({ data }: MessageEvent<Report>) => {
        if (worker !== grader) return;
        grading = false;
        report = data;
        schedule();
      };
      worker.onerror = () => {
        if (worker !== grader) return;
        stopGrading();
        fallback = true;
        schedule();
      };
    } catch { fallback = true; }
  }
  if (!grader) {
    report = buildReport(line, analyzer.evalOf, s.clocks, s.timeControl, reviews);
    return;
  }
  const job: ReportJob = { updates: [] };
  if (!sent.size) job.init = { line, clocks: s.clocks, timeControl: s.timeControl };
  for (const fen of line.fens) {
    const ev = analyzer.evalOf(fen);
    if (!ev || ev === sent.get(fen)) continue;
    sent.set(fen, ev);
    job.updates.push([fen, ev]);
  }
  if (!job.updates.length) return;
  grading = true;
  grader.postMessage(job);
}
let flip = false;
let theme: Theme | null = null;

let user = '';
let archive: Archive | null = null;
let listNote = '';
let loading = false;

const transport = () => {
  const { file } = ENGINES[settings.engine];
  return workerTransport(chrome.runtime.getURL(file), (e) => {
    engineError = e;
    schedule();
  });
};
const workers = () => ENGINES[settings.engine].workers(navigator.hardwareConcurrency || 2);
const analyzer = new Analyzer({ depth: DEPTHS.standard, workers: workers(), makeTransport: transport, onChange: () => { reportDirty = true; scheduleAnalysis(); } });

const board = new Board($('board'), (uci) => explore(cursor, [uci]));

const send = (m: FromPanel) => port?.postMessage(m);

/** Works out what to show from the page, the opened game and the stepping in the full view. */
function refresh(): void {
  const base = old ?? page;
  if (!base) {
    state = null;
    return apply();
  }
  const reset = !state || base.gameId !== state.gameId || base.initialFen !== state.initialFen || base.site !== state.site;
  state = base;
  apply(reset);
}

function apply(reset = false): void {
  verdict = judge(state, active, page?.role);
  if (engineAllowed(verdict) && state) {
    if (reset || state.sans.length !== line.plies.length || state.sans.some((san, i) => san !== line.plies[i].san)) {
      try {
        line = buildLine(state.sans, state.initialFen);
        if (reset) newGame();
        else {
          cursor = sides.settle(cursor);
          if (stepped) stepped = sides.settle(stepped);
        }
      } catch {
        verdict = { mode: 'locked', message: 'This starting position is not one the engine can read.' };
      }
    }
  }
  if (engineAllowed(verdict) && state) {
    place(state);
    analyzer.setGate(true);
    analyzer.setGame(line.fens, { reset, newestFirst: verdict.mode === 'live' });
    analyzer.focus(shownFen(), loose ? undefined : cursor.side?.before);
    void keepLines();
  } else {
    stopGrading();
    analyzer.setGate(false);
    if (reset) analyzer.setGame([], { reset: true, newestFirst: false });
  }
  schedule();
}

/** Sets the cursor: the user's own stepping in the full view, or else the page's board. */
function place(s: GameState): void {
  loose = null;
  if (stepped && full) cursor = stepped;
  else if (s.ply !== null || !s.variationFen) cursor = { ply: Math.min(s.ply ?? line.plies.length, line.plies.length), side: null };
  else {
    const at = sides.locate(s.variationFen, cursor);
    if (at) cursor = at;
    else loose = s.variationFen;
  }
}

const shownFen = (): string => loose ?? sides.fenAt(cursor);

// ---- The user's own lines, kept on this computer so that they are there next time.

const lineKey = (s: GameState) => /\d{5,}/.exec(s.gameId)?.[0] ?? s.gameId;
type Stored = Record<string, { at: number; lines: SavedSidelines }>;
let loaded: Promise<void> = Promise.resolve();

function newGame(): void {
  pause();
  const mine = (sides = new Sidelines(() => line));
  savedVersion = 0;
  reviews = new Map();
  cursor = { ply: 0, side: null };
  const key = lineKey(state!);
  loaded = chrome.storage.local.get({ sidelines: {} }).then((s) => {
    const was = (s.sidelines as Stored)[key];
    if (!was || mine !== sides) return;
    const before = mine.version;
    mine.load(was.lines);
    if (!before) savedVersion = mine.version;
    schedule();
  });
}

async function keepLines(): Promise<void> {
  if (sides.version === savedVersion) return;
  const mine = sides, key = lineKey(state!);
  await loaded;
  if (mine !== sides || mine.version === savedVersion) return;
  savedVersion = mine.version;
  const all = (await chrome.storage.local.get({ sidelines: {} })).sidelines as Stored;
  if (mine.roots.size) all[key] = { at: Date.now(), lines: mine.save() };
  else delete all[key];
  const recent = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 200);
  await chrome.storage.local.set({ sidelines: Object.fromEntries(recent) });
}

/** Goes to a place in the game or a side line, in the full view (the page's own board can't be sent into one). */
function go(to: Cursor): void {
  pause();
  stepped = to;
  if (!full) return send({ type: 'view', full: true });
  refresh();
}

/** Plays moves from a position as a side line, and shows the last of them. */
function explore(from: Cursor, ucis: string[], showFirst = false): void {
  let at: Cursor | null = from, first: Cursor | null = null;
  for (const u of ucis) {
    const next: Cursor | null = at && sides.play(at, u);
    if (!next) break;
    at = next;
    first ??= next;
  }
  if (first) go(showFirst ? first : at!);
}

let queued = false;
let pendingAnalysis: ReturnType<typeof setTimeout> | undefined;
function scheduleAnalysis(): void {
  if (queued || pendingAnalysis !== undefined) return;
  pendingAnalysis = setTimeout(schedule, 80);
}

function schedule(): void {
  clearTimeout(pendingAnalysis);
  pendingAnalysis = undefined;
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    render();
  });
}

function render(): void {
  document.body.className = full ? 'full' : 'docked';
  // The step buttons sit under the board when there is one, and at the foot of the side column otherwise.
  if (full && $('nav').parentElement !== $('stage')) $('under').before($('nav'));
  else if (!full && $('nav').parentElement !== $('panel')) $('panel').append($('nav'));
  if (full) renderGames();
  const ok = engineAllowed(verdict) && !!state;
  $('notice').hidden = ok;
  $('content').hidden = !ok;
  $('nav').hidden = $('under').hidden = !ok;
  if (!ok) pause();
  if (!ok || !state) {
    $('notice').textContent = verdict.message;
    report = null;
    gauge = EVEN;
    sendMarks([], null, null);
    // A locked game shows nothing, not even its position.
    renderStage(START_FEN, undefined, [], null);
    return;
  }
  updateReport(state);
  renderPlayers();
  renderLoader();
  renderTabs();
  renderNav();
  for (const v of ['position', 'report', 'settings'] as View[]) $(`view-${v}`).hidden = v !== view;
  renderPosition();
  if (view === 'report') renderReport();
  if (view === 'settings') renderSettings();
  renderFooter();
}

/** How far the analysis has got, in words and as a bar. */
function renderLoader(): void {
  const p = analyzer.progress;
  const done = p.part >= 1 && !report!.moves.includes(null);
  const live = verdict.mode === 'live';
  const percent = done ? 100 : Math.min(99, Math.floor(p.part * 100));
  fill($('loader'), [p, live, done, settings.engine, settings.strength, engineError], () => {
    if (engineError) return [h('p', { class: 'error' }, `The engine stopped: ${engineError}`)];
    const engine = ENGINES[settings.engine].name;
    if (done) return [h('div', { class: 'loaded' }, h('b', {}, '✓'), h('span', {}, live ? 'Up to date with the game' : 'Whole game analysed'), h('span', { class: 'muted' }, `${engine}, depth ${DEPTHS[settings.strength]}`))];
    const looking = p.quick < p.total;
    return [
      h('div', { class: 'loading' }, h('i', { class: 'spin' }), h('span', {}, looking ? 'Analysing the game' : 'Checking more deeply'), h('strong', {}, `${percent}%`)),
      h('div', { class: 'track', role: 'progressbar', 'aria-valuenow': percent, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Game analysed' }, h('i', { style: `width:${percent}%` })),
      h('div', { class: 'muted small' }, looking ? `Quick look: ${p.quick} of ${p.total} positions` : `${p.deep} of ${p.total} positions. The report is ready; grades may still change a little.`),
    ];
  });
}

function renderPlayers(): void {
  const s = state!, r = report!;
  fill($('players'), [s.players, s.result, r.opening, verdict.mode], () => {
    const [w, b] = s.result === '*' ? ['', ''] : s.result.split('-').map((x) => x.replace('1/2', '½'));
    const row = (c: 'w' | 'b', name: string, elo?: string) => h('div', { class: 'player' }, h('i', { class: `disc ${c}` }), h('span', { title: name }, name), h('span', { class: 'elo' }, elo));
    return [
      row('w', s.players.white, s.players.whiteElo),
      h('div', { class: verdict.mode === 'live' ? 'live' : 'score' }, verdict.mode === 'live' ? '● Live' : w),
      row('b', s.players.black, s.players.blackElo),
      h('div', { class: 'score' }, b),
      r.opening ? h('div', { class: 'opening' }, `${r.opening.eco} ${r.opening.name}`) : null,
    ];
  });
}

function renderTabs(): void {
  fill($('tabs'), view, () => (['position', 'report', 'settings'] as View[]).map((v) =>
    h('button', { role: 'tab', 'aria-selected': v === view ? 'true' : 'false', click: () => ((view = v), schedule()) },
      { position: 'Position', report: 'Game report', settings: 'Settings' }[v])));
}

const mark = (m: MoveReview | null | undefined, uci: string | undefined): Badge | null =>
  m && uci ? { square: uci.slice(2, 4), kind: m.quality, glyph: QUALITY[m.quality].glyph } : null;
const badge = (q: Quality) => h('span', { class: `q q-${q}`, title: QUALITY[q].label }, QUALITY[q].glyph);
const moveNo = (m: { ply: number; color: 'w' | 'b' }) => {
  const first = Number(line.initialFen.split(' ')[5]) || 1;
  const offset = line.initialFen.split(' ')[1] === 'b' ? 1 : 0;
  return `${first + Math.floor((m.ply - 1 + offset) / 2)}${m.color === 'w' ? '.' : '…'}`;
};

/** The grade of a move the user tried, once the engine has seen both sides of it. */
function reviewSide(m: SideMove): MoveReview | null {
  const a = analyzer.evalOf(m.before), b = analyzer.evalOf(m.after);
  if (!a || !b) return null;
  const to = sides.lineTo(m);
  return reviewMove(to, to.plies.length - 1, a, b, null);
}

function renderPosition(): void {
  const r = report!;
  const fen = shownFen();
  const { ply, side } = cursor;
  const here = loose ? null : cursor;
  const ev = analyzer.current();
  const top = ev?.lines[0];
  // While the engine starts on a new position, the bar stays where it was.
  if (top) gauge = { white: lineWin(top), text: top.mated ? '#' : top.mate !== undefined ? `M${Math.abs(top.mate)}` : Math.abs((top.cp ?? 0) / 100).toFixed(1) };
  fill($('evalrow'), [top?.cp, top?.mate, ev?.depth], () => [
    h('strong', {}, formatEval(top)),
    h('span', { class: 'depth' }, ev ? (ev.depth >= 99 ? 'final' : `depth ${ev.depth}`) : 'thinking…'),
  ]);
  fill($('lines'), [fen, ev?.lines, side?.id, ply], () => (ev?.lines ?? []).filter((l) => l.pv.length).slice(0, 3).map((l) =>
    h('div', { class: 'pv' }, h('b', { class: lineWin(l) >= 50 ? 'plus' : 'minus' }, formatEval(l)), h('span', {}, ...toSan(fen, l.pv, 10).map((san, i) =>
      here ? h('button', { title: 'Play this line on the board', click: () => explore(here, l.pv.slice(0, i + 1)) }, san) : h('i', {}, san))))));

  const played = loose ? undefined : side ?? line.plies[ply - 1];
  const m = loose ? null : side ? reviewSide(side) : ply ? r.moves[ply - 1] : null;
  fill($('insight'), [ply, side?.id, m, loose, line.plies.length], () => {
    if (loose) return [h('div', { class: 'head' }, 'Another position'), h('p', {}, 'This is not from the game. The engine follows the board.')];
    if (!played) return [h('div', { class: 'head' }, 'Starting position'), h('p', {}, full ? 'Step through the moves, or move a piece to try your own idea.' : 'Step through the moves to see what each one did.')];
    const tag = side ? h('span', { class: 'mine-tag' }, 'Your line') : null;
    const name = `${moveNo({ ply, color: played.color })} ${played.san}`;
    if (!m) return [h('div', { class: 'head' }, name, tag), h('p', {}, 'Looking at this move…')];
    const t = m.seconds !== undefined ? ` · ${m.seconds < 10 ? m.seconds.toFixed(1) : Math.round(m.seconds)}s` : '';
    const best = m.theme && analyzer.evalOf(played.before)?.lines[0].pv;
    const from: Cursor = { ply: ply - 1, side: side?.parent ?? null };
    return [
      h('div', { class: 'head' }, badge(m.quality), name, h('span', { class: 'muted', style: 'font-weight:400' }, `${QUALITY[m.quality].label}${t}`), tag),
      h('p', {}, m.comment),
      best?.length ? h('button', { class: 'link', click: () => explore(from, best.slice(0, 6), true) }, 'Show the best line') : null,
    ];
  });

  if (view === 'position') {
    drawGraph();
    renderMoves();
  }

  const arrows: Arrow[] = [];
  const arrowOf = (uci: string, kind: Arrow['kind']) => arrows.push({ from: uci.slice(0, 2), to: uci.slice(2, 4), kind });
  if (settings.arrows && ev && ev.depth >= 8) {
    if (ev.lines[1]?.pv[0] && Math.abs(lineWin(ev.lines[0]) - lineWin(ev.lines[1])) < 5) arrowOf(ev.lines[1].pv[0], 'alt');
    if (ev.lines[0].pv[0]) arrowOf(ev.lines[0].pv[0], 'best');
  }
  const kind = mark(m, played?.uci);
  sendMarks(arrows, kind, gauge);
  renderStage(fen, played?.uci, arrows, kind);
}

/** The game as a score sheet, with the user's lines set in under the moves they branch from. */
let cells: HTMLElement[] = [];
let selectedMove: HTMLElement | undefined;
function renderMoves(): void {
  const r = report!, box = $('moves');
  const rebuilt = fill(box, [state!.gameId, line.initialFen, line.plies.map((p) => p.san), sides.version,
    cursor.side?.id], () => {
    const out: Node[] = [];
    cells = [];
    const firstBlack = line.plies[0]?.color === 'b';
    const cell = (i: number) => {
      const el = h('button', { class: 'mv', click: () => jump(i + 1) });
      cells.push(el);
      return el;
    };
    for (let i = firstBlack ? -1 : 0; i < line.plies.length; i += 2) {
      out.push(h('div', { class: 'row' }, h('span', { class: 'n' }, parseInt(moveNo({ ply: Math.max(i, 0) + 1, color: 'w' }), 10)),
        i < 0 ? h('span', { class: 'mv' }, '…') : cell(i), i + 1 < line.plies.length ? cell(i + 1) : h('span', {})));
      for (const at of [i, i + 1]) for (const m of at < line.plies.length ? sides.roots.get(at) ?? [] : []) out.push(sideRow(m));
    }
    for (const m of sides.roots.get(line.plies.length) ?? []) out.push(sideRow(m));
    return out;
  });
  // Keep buttons and focus intact as the engine grades individual positions.
  for (let i = 0; i < cells.length; i++) {
    const el = cells[i], m = r.moves[i], p = line.plies[i];
    const score = m ? formatEval(analyzer.evalOf(p.after)?.lines[0]) : '';
    fill(el, [m?.quality, score, m?.seconds], () => {
      el.className = 'mv' + (m ? ' q-' + m.quality : '') +
        (m && /brilliant|great|inaccuracy|mistake|blunder/.test(m.quality) ? ' loud' : '');
      el.title = m ? QUALITY[m.quality].label : '';
      return [m ? badge(m.quality) : h('span', { class: 'q wait' }), h('b', {}, p.san),
        h('span', { class: 'meta' }, h('span', { class: 'ev' }, score),
          m?.seconds !== undefined ? h('time', {}, (m.seconds < 10 ? m.seconds.toFixed(1) : Math.round(m.seconds)) + 's') : null)];
    });
  }
  const cur = loose ? undefined : cursor.side ? box.querySelector<HTMLElement>('.side [aria-current]') ?? undefined : cells[cursor.ply - 1];
  if (!rebuilt && cur === selectedMove) return;
  selectedMove?.removeAttribute('aria-current');
  selectedMove = cur;
  cur?.setAttribute('aria-current', 'true');
  if (cur) {
    const b = box.getBoundingClientRect(), c = cur.getBoundingClientRect();
    if (c.top < b.top + 36 || c.bottom > b.bottom - 36) box.scrollTop += c.top - b.top - b.height / 2 + c.height / 2;
  }
}

function sideRow(root: SideMove): HTMLElement {
  const tokens = ([m, ...others]: SideMove[], number: boolean): Node[] => {
    if (!m) return [];
    return [
      h('button', { 'aria-current': !loose && cursor.side === m ? 'true' : undefined, click: () => go({ ply: m.ply, side: m }) }, `${m.color === 'w' || number ? `${moveNo(m)} ` : ''}${m.san}`),
      ...others.flatMap((o) => [h('span', { class: 'muted' }, '('), ...tokens([o], true), h('span', { class: 'muted' }, ')')]),
      ...tokens(m.children, others.length > 0),
    ];
  };
  return h('div', { class: 'side' }, h('div', {}, ...tokens([root], true)), h('button', { class: 'del', 'aria-label': `Remove the line starting ${root.san}`, title: 'Remove this line', click: () => {
    const inside = cursor.side && sides.path(cursor.side)[0] === root;
    const back = sides.remove(root);
    if (inside && stepped) stepped = back;
    refresh();
  } }, '×'));
}

const EVEN: Gauge = { white: 50, text: '0.0' };
let gauge = EVEN;
let lastMarks = '';
function sendMarks(arrows: Arrow[], badge: Badge | null, gauge: Gauge | null): void {
  const key = JSON.stringify([arrows, badge, gauge, state?.flipped]);
  if (key === lastMarks) return;
  lastMarks = key;
  send({ type: 'arrows', arrows, badge, gauge });
}

function jump(ply: number): void {
  pause();
  const end = line.plies.length;
  const to = Math.max(0, Math.min(ply, end));
  if (!full) return send({ type: 'jump', ply: to });
  // Stepping to the end of the page's game picks up following it again.
  stepped = !old && to === end && page?.ply === end ? null : { ply: to, side: null };
  refresh();
}

function step(by: 1 | -1): void {
  pause();
  if (!full) return send({ type: 'step', by });
  const { ply, side } = cursor;
  if (!side) return jump(ply + by);
  if (by < 0) return go({ ply: ply - 1, side: side.parent });
  if (side.children[0]) go({ ply: ply + 1, side: side.children[0] });
}

function press(key: string): boolean {
  if (key === 'ArrowLeft') step(-1);
  else if (key === 'ArrowRight') step(1);
  else if (key === 'ArrowUp') jump(0);
  else if (key === 'ArrowDown') jump(Infinity);
  else if (key === ' ') togglePlay();
  else if (key === 'Escape' && full) send({ type: 'view', full: false });
  else return false;
  return true;
}

// ---- Playing the game through by itself.

/** Long enough to take in a move and its grade. */
const PLAY_EVERY = 2000;
let playing: ReturnType<typeof setInterval> | undefined;
/** Set while playback makes a move, so that it isn't taken for the user stepping in. */
let ticking = false;
let playedFrom = '';

const atEnd = () => !loose && (cursor.side ? full && !cursor.side.children.length : cursor.ply >= line.plies.length);

function pause(): void {
  if (ticking || playing === undefined) return;
  clearInterval(playing);
  playing = undefined;
  schedule();
}

function tick(): void {
  // Nothing moved since the last step: the end of a line on the page's own board, say.
  if (atEnd() || shownFen() === playedFrom) return pause();
  playedFrom = shownFen();
  ticking = true;
  step(1);
  ticking = false;
}

function togglePlay(): void {
  if (playing !== undefined) return pause();
  playedFrom = '';
  if (atEnd()) jump(0);
  else tick();
  playing = setInterval(tick, PLAY_EVERY);
  schedule();
}

function renderNav(): void {
  const icon = (d: string) => svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d }));
  const key = (label: string, d: string, click: () => void, off = false, cls?: string) => h('button', { class: cls, 'aria-label': label, title: label, disabled: off, click }, icon(d));
  const start = !loose && !cursor.side && cursor.ply === 0;
  const end = atEnd();
  const on = playing !== undefined;
  const nav = $('nav');
  const focused = [...nav.children].indexOf(document.activeElement as Element);
  const rebuilt = fill(nav, [start, end, on, !cursor.side], () => [
    key('First move', 'M6 5h2.5v14H6zM19 5v14l-10-7z', () => jump(0), start),
    key('Previous move', 'M15.5 5.5 14 4l-8 8 8 8 1.5-1.5L9 12z', () => step(-1), start),
    key(on ? 'Pause' : 'Play the game', on ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M7.5 4v16L19 12z', togglePlay, !line.plies.length, 'play'),
    key('Next move', 'M8.5 5.5 10 4l8 8-8 8-1.5-1.5L15 12z', () => step(1), end),
    key('Last move', 'M15.5 5H18v14h-2.5zM5 5v14l10-7z', () => jump(Infinity), !cursor.side && end),
  ]);
  if (rebuilt && focused >= 0) (nav.children[focused] as HTMLElement).focus();
  fill($('under'), 'flip', () => [h('button', { click: () => { flip = !flip; schedule(); } }, icon('M8 3 3.5 8H7v12h2V8h3.5zM16 21l4.5-5H17V4h-2v12h-3.5z'), 'Flip board')]);
}

function renderStage(fen: string, last: string | undefined, arrows: Arrow[], badge: Badge | null): void {
  if (!full) return;
  const flipped = !!state?.flipped !== flip;
  board.draw({ fen, last, arrows, badge, flipped, theme });
  drawGauge($('gauge'), gauge, flipped);
  const s = engineAllowed(verdict) ? state : null;
  const name = (c: 'white' | 'black') => (s ? [h('b', {}, s.players[c]), h('span', { class: 'muted' }, s.players[`${c}Elo`] ? ` (${s.players[`${c}Elo`]})` : ''), clockOf(c)] : [h('b', {}, '\u00a0')]);
  const clockOf = (c: 'white' | 'black') => {
    const i = cursor.ply - (cursor.side ? sides.path(cursor.side).length : 0) - 1;
    const at = i >= 0 && line.plies[i]?.color !== c[0] ? i - 1 : i;
    const t = s?.clocks?.[at];
    return t === undefined ? null : h('time', {}, `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`);
  };
  fill($('top'), [s?.players, cursor.ply, cursor.side?.id, flipped, s?.clocks?.length], () => name(flipped ? 'white' : 'black'));
  fill($('bottom'), [s?.players, cursor.ply, cursor.side?.id, flipped, s?.clocks?.length], () => name(flipped ? 'black' : 'white'));
}

async function loadGames(): Promise<void> {
  if (!user || loading) return;
  if (archive?.user !== user) archive = new Archive(user);
  const mine = archive;
  loading = true;
  listNote = '';
  schedule();
  try {
    await mine.load();
    if (!mine.games.length) listNote = 'No finished games yet.';
  } catch (e) {
    if (mine === archive) listNote = (e as Error).message;
  }
  loading = false;
  if (mine !== archive) void loadGames();
  schedule();
}

function setUser(name: string): void {
  if (!name || name.toLowerCase() === user.toLowerCase()) return;
  user = name;
  archive = null;
  if (full) void loadGames();
  schedule();
}

function openOld(g: ApiGame | null): void {
  try {
    old = g ? stateFromApi(g, user) : null;
    stepped = g ? { ply: 0, side: null } : null;
    flip = false;
    listNote = '';
    refresh();
  } catch (e) {
    listNote = (e as Error).message;
    schedule();
  }
}

function renderGames(): void {
  const onPage = page && (page.role === 'finished' || page.role === 'spectating') ? page : null;
  fill($('games'), [user, archive?.games.length, archive?.more, listNote, loading, old?.gameId, onPage?.gameId, onPage?.role], () => {
    const out: Node[] = [];
    if (onPage) {
      out.push(h('h2', {}, 'On this page'), h('button', { class: 'game', 'aria-current': old ? undefined : 'true', click: () => openOld(null) },
        h('span', { class: 'who' }, `${onPage.players.white} vs ${onPage.players.black}`),
        h('span', { class: onPage.role === 'spectating' ? 'live' : 'muted' }, onPage.role === 'spectating' ? '● Live now' : onPage.result.replace(/1\/2/g, '½'))));
    }
    const input = h('input', { type: 'text', placeholder: 'Your Chess.com username', 'aria-label': 'Chess.com username', value: user }) as HTMLInputElement;
    const form = h('form', { submit: (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      setUser(name);
      void chrome.storage.local.set({ user: name });
    } }, input, h('button', { class: 'primary' }, 'Show'));
    out.push(h('h2', {}, 'Your games'), form);
    for (const g of archive?.games ?? []) {
      const me = g.white.username.toLowerCase() === user.toLowerCase();
      const them = me ? g.black : g.white;
      const won = outcomeFor(g, user);
      out.push(h('button', { class: 'game', 'aria-current': old?.gameId === g.url ? 'true' : undefined, click: () => openOld(g) },
        h('i', { class: `res ${won}`, title: { win: 'Won', loss: 'Lost', draw: 'Drawn' }[won] }, { win: '+', loss: '−', draw: '=' }[won]),
        h('span', { class: 'who' }, h('i', { class: `disc ${me ? 'w' : 'b'}`, title: me ? 'You had White' : 'You had Black' }), `${them.username} (${them.rating})`),
        h('span', { class: 'muted' }, `${g.time_class[0].toUpperCase()}${g.time_class.slice(1)} · ${new Date(g.end_time * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`)));
    }
    if (loading) out.push(h('p', { class: 'muted', role: 'status' }, 'Loading games…'));
    else if (listNote) out.push(h('p', { class: 'error', role: 'status' }, listNote));
    if (archive?.games.length && archive.more && !loading) out.push(h('button', { class: 'more', click: () => void loadGames() }, 'Load older games'));
    return out;
  });
}

function wear(t: Theme): void {
  theme = t;
  for (const [k, v] of Object.entries(t.colors)) document.documentElement.style.setProperty(`--${k}`, v);
  if (t.headingFont && ![...document.fonts].some((f) => f.family.includes('Chess Sans'))) {
    const f = new FontFace('Chess Sans', `url("${t.headingFont}")`, { weight: '600 900' });
    document.fonts.add(f);
    void f.load().catch(() => {});
  }
  schedule();
}

/** White's winning chances as a white field on black, with a mark for every move. */
function drawGraph(): void {
  const r = report!;
  const evs = line.fens.map((f) => analyzer.evalOf(f));
  const wins = evs.map((e) => (e ? lineWin(e.lines[0]) : null));
  const at = loose ? null : cursor.ply - (cursor.side ? sides.path(cursor.side).length : 0);
  fill($('graph'), [state!.gameId, full, wins, r.moves.map((m) => m?.quality)], () => {
    const n = Math.max(1, wins.length - 1);
    const x = (i: number) => (i / n) * 100;
    const y = (w: number) => 100 - Math.max(3, Math.min(97, w));
    let d = '', last = 50;
    const still = (a: number, b: number) => svg('rect', { x: x(a), y: 0, width: x(b) - x(a), height: 100, fill: '#808080' });
    const gaps: SVGElement[] = [];
    wins.forEach((w, i) => {
      last = w ?? last;
      d += `L${x(i).toFixed(2)},${y(last).toFixed(1)}`;
      if (w === null) gaps.push(still(Math.max(0, i - 0.5), Math.min(n, i + 0.5)));
    });
    const plot = h('div', { class: 'plot', style: `--dot:${Math.max(4, Math.min(8, (full ? 340 : 250) / n)).toFixed(1)}px` });
    plot.append(svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', role: 'img', 'aria-label': "White's winning chances through the game" },
      svg('path', { d: `M0,100${d}L100,100Z`, fill: '#fff' }), ...gaps,
      svg('line', { x1: 0, x2: 100, y1: 50, y2: 50, stroke: '#808080', 'stroke-width': 1, 'stroke-dasharray': '4 4', 'vector-effect': 'non-scaling-stroke' })));
    plot.append(h('i', { class: 'now' }));
    for (const m of r.moves) {
      if (!m) continue;
      const loud = /brilliant|great|inaccuracy|mistake|blunder/.test(m.quality);
      plot.append(h('i', { 'data-ply': m.ply, class: `dot q-${m.quality}${loud ? ' loud' : ''}${m.ply === at ? ' here' : ''}`, style: `left:${x(m.ply)}%;top:${y(wins[m.ply] ?? 50)}%` }));
    }
    const tip = h('div', { class: 'tip', hidden: true });
    const near = (e: Event) => {
      const b = plot.getBoundingClientRect();
      return Math.max(0, Math.min(line.plies.length, Math.round((((e as MouseEvent).clientX - b.left) / b.width) * n)));
    };
    plot.addEventListener('mousemove', (e) => {
      const i = near(e), p = line.plies[i - 1], m = r.moves[i - 1];
      tip.hidden = false;
      tip.style.left = `${Math.max(26, Math.min(74, x(i)))}%`;
      tip.replaceChildren(...[m && badge(m.quality), `${p ? `${moveNo({ ply: i, color: p.color })} ${p.san}` : 'Start'}  ${formatEval(evs[i]?.lines[0])}`].filter((c) => !!c) as (Node | string)[]);
    });
    plot.addEventListener('mouseleave', () => (tip.hidden = true));
    plot.addEventListener('click', (e) => jump(near(e)));
    return [plot, tip];
  });
  const graph = $('graph');
  const now = graph.querySelector<HTMLElement>('.now')!;
  now.hidden = at === null;
  if (at !== null) now.style.left = (100 * at / Math.max(1, wins.length - 1)) + '%';
  graph.querySelector('.here')?.classList.remove('here');
  if (at !== null) graph.querySelector('[data-ply="' + at + '"]')?.classList.add('here');
}

const pctText = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(1));
const PIECES = { p: 'Pawns', n: 'Knights', b: 'Bishops', r: 'Rooks', q: 'Queen', k: 'King' } as const;

function renderReport(): void {
  const s = state!, r = report!;
  const p = analyzer.progress;
  const waiting = p.quick < p.total || r.moves.includes(null);
  fill($('view-report'), [r.moves, waiting, verdict.mode, cursor.side ? -1 : cursor.ply, user], () => {
    const table = (rows: [Node | string, string | number, string | number][]) =>
      h('table', {}, h('tr', {}, h('th', {}), h('th', {}, 'White'), h('th', {}, 'Black')), ...rows.map((c) => h('tr', {}, ...c.map((x) => h('td', {}, x)))));
    const kinds: Quality[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'blunder'];
    const label = (q: Quality) => h('span', {}, badge(q), QUALITY[q].label);
    const both = <K extends string>(keys: K[], of: (k: K) => string, side: (c: 'white' | 'black') => Partial<Record<K, number>>, show: (v: number | undefined) => string | number) =>
      keys.filter((k) => side('white')[k] !== undefined || side('black')[k] !== undefined).map((k) => [of(k), show(side('white')[k]), show(side('black')[k])] as [string, string | number, string | number]);
    const timed = r.moves.filter((m): m is MoveReview => m?.seconds !== undefined);
    const time = (c: 'w' | 'b') => timed.filter((m) => m.color === c);
    const avg = (c: 'w' | 'b') => (time(c).length ? `${(time(c).reduce((a, m) => a + m.seconds!, 0) / time(c).length).toFixed(1)}s` : '–');
    const longest = (c: 'w' | 'b') => {
      const m = time(c).sort((a, b) => b.seconds! - a.seconds!)[0];
      return m ? `${m.san} ${Math.round(m.seconds!)}s` : '–';
    };
    const startClock = Number(/^(\d+)/.exec(s.timeControl ?? '')?.[1] ?? 0);
    const rushed = (c: 'w' | 'b') => time(c).filter((m) => startClock && s.clocks![m.ply - 1] < startClock * 0.1 && /mistake|blunder/.test(m.quality)).length;
    const percent = (v: number | null) => (v === null ? '–' : `${Math.round(v)}%`);
    const tale = waiting ? [] : story(r, line, analyzer.evalOf, s.result, (m) => `${moveNo(m)} ${m.san}`);
    const phases = both(['opening', 'middlegame', 'endgame'], (k) => k[0].toUpperCase() + k.slice(1), (c) => r[c].phases, pctText);
    const pieces = both(['p', 'n', 'b', 'r', 'q', 'k'], (k) => PIECES[k], (c) => r[c].pieces, pctText);
    const themes = both(Object.keys(THEMES) as ErrorTheme[], (k) => THEMES[k], (c) => r[c].themes, (v) => v ?? 0);
    const order = s.players.black.toLowerCase() === user.toLowerCase() ? (['b', 'w'] as const) : (['w', 'b'] as const);
    return [
      h('div', { class: 'acc' }, ...(['white', 'black'] as const).map((c) => h('div', {}, h('span', { class: 'muted' }, `${s.players[c]} accuracy`), h('strong', {}, pctText(r[c].accuracy))))),
      ...(tale.length ? [h('h2', {}, 'How the game went'), ...tale.map((t) => h('p', { class: 'tale' }, t))] : []),
      h('h2', {}, 'Key moments'),
      ...(r.keyMoments.length ? r.keyMoments.map((m) => h('button', { class: 'moment', 'aria-current': !cursor.side && cursor.ply === m.ply ? 'true' : undefined, click: () => jump(m.ply) }, badge(m.quality), h('span', {}, h('b', {}, `${moveNo(m)} ${m.san}`), h('span', { class: 'muted' }, ` ${QUALITY[m.quality].label}`)), h('p', {}, m.comment)))
        : [h('p', { class: 'muted' }, waiting ? 'Still looking…' : 'No big swings: a steady game from both sides.')]),
      h('h2', {}, 'Moves'), table(kinds.map((q) => [label(q), r.white.counts[q], r.black.counts[q]])),
      h('h2', {}, 'Precision'), table([
        ["Engine's first choice", percent(r.white.firstChoice), percent(r.black.firstChoice)],
        ['Centipawns lost per move', r.white.acpl === null ? '–' : Math.round(r.white.acpl), r.black.acpl === null ? '–' : Math.round(r.black.acpl)],
        ['Best winning chances', percent(peak(line, analyzer.evalOf, 'w')), percent(peak(line, analyzer.evalOf, 'b'))]]),
      ...(themes.length ? [h('h2', {}, 'What the errors were'), table(themes)] : []),
      ...(phases.length ? [h('h2', {}, 'Accuracy by phase'), table(phases)] : []),
      ...(pieces.length ? [h('h2', {}, 'Accuracy by piece'), table(pieces)] : []),
      ...(timed.length ? [h('h2', {}, 'Clock'), table([['Average per move', avg('w'), avg('b')], ['Longest think', longest('w'), longest('b')], ['Errors with under 10% of the clock', rushed('w'), rushed('b')]])] : []),
      ...(waiting ? [] : [h('h2', {}, 'What to work on'), ...order.map((c) => h('div', { class: 'advice' }, h('b', {}, s.players[c === 'w' ? 'white' : 'black']), h('ul', {}, ...advice(r, c, s.clocks, startClock).map((t) => h('li', {}, t)))))]),
    ];
  });
}

function renderSettings(): void {
  fill($('view-settings'), settings, () => {
    const select = <K extends string>(key: 'engine' | 'strength', ids: K[], text: (k: K) => string) =>
      h('select', { change: (e) => void save({ [key]: (e.target as HTMLSelectElement).value }) }, ...ids.map((k) => h('option', { value: k, selected: k === settings[key] }, text(k))));
    const box = (key: 'arrows' | 'autoOpen', text: string) => h('label', { class: 'set' }, text,
      h('input', { type: 'checkbox', checked: settings[key], change: (e) => void save({ [key]: (e.target as HTMLInputElement).checked }) }));
    return [
      h('label', { class: 'set' }, 'Engine', select('engine', Object.keys(ENGINES) as EngineId[], (k) => ENGINES[k].name)),
      h('p', { class: 'muted hint' }, ENGINES[settings.engine].note),
      h('label', { class: 'set' }, 'Depth', select('strength', Object.keys(DEPTHS) as Strength[], (k) => `${k[0].toUpperCase()}${k.slice(1)} (${DEPTHS[k]})`)),
      h('p', { class: 'muted hint' }, `Every move first gets a quick look at depth ${QUICK_DEPTH}, so the report is there early.`),
      box('arrows', "Draw the engine's move on the board"),
      box('autoOpen', 'Open by itself when a game can be analysed'),
      h('p', { class: 'muted' }, 'While you are playing, analysis is off in every tab. That is not a setting.'),
    ];
  });
}

async function save(change: Partial<typeof settings>): Promise<void> {
  const engine = change.engine && change.engine !== settings.engine;
  settings = { ...settings, ...change };
  if (engine) {
    engineError = '';
    stopGrading();
    analyzer.setEngine(transport, workers());
  }
  analyzer.setDepth(DEPTHS[settings.strength]);
  schedule();
  await chrome.storage.local.set(settings);
}

function renderFooter(): void {
  fill($('footer'), [verdict.mode], () => [
    h('span', {}, 'Export PGN'),
    h('span', {}, h('button', { class: 'link', click: (e) => void copyPgn(e.target as HTMLElement) }, 'Copy'), h('button', { class: 'link', click: downloadPgn }, 'Download')),
  ]);
}

function pgnText(): string {
  const s = state!;
  const tags: Record<string, string> = { Event: 'Analysed game', Site: old ? old.gameId : s.site, White: s.players.white, Black: s.players.black, Result: s.result };
  if (s.players.whiteElo) tags.WhiteElo = s.players.whiteElo;
  if (s.players.blackElo) tags.BlackElo = s.players.blackElo;
  if (report?.opening) Object.assign(tags, { ECO: report.opening.eco, Opening: report.opening.name });
  return annotatedPgn(tags, line, report!, analyzer.evalOf, sides.roots);
}

function downloadPgn(): void {
  const s = state!;
  const url = URL.createObjectURL(new Blob([pgnText()], { type: 'application/x-chess-pgn' }));
  h('a', { href: url, download: `${s.players.white}-${s.players.black}-${lineKey(s)}`.replace(/[^\w-]+/g, '_').slice(0, 80) + '.pgn' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function copyPgn(btn: HTMLElement): Promise<void> {
  const text = pgnText();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // The clipboard API can be blocked inside a frame; the older route still works on a click.
    const t = h('textarea', { style: 'position:fixed;opacity:0' }) as HTMLTextAreaElement;
    t.value = text;
    document.body.append(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  btn.textContent = 'Copied';
  setTimeout(() => (btn.textContent = 'Copy'), 1500);
}

async function start(): Promise<void> {
  settings = { ...DEFAULTS, ...((await chrome.storage.local.get(DEFAULTS)) as typeof DEFAULTS) };
  if (!(settings.engine in ENGINES)) settings.engine = 'lite';
  if (settings.engine !== 'lite') analyzer.setEngine(transport, workers());
  analyzer.setDepth(DEPTHS[settings.strength]);
  user = String((await chrome.storage.local.get({ user: '' })).user);
  active = ((await chrome.storage.session.get('active')) as { active?: ActiveGame[] }).active ?? [];
  chrome.storage.session.onChanged.addListener((c) => {
    if (!c.active) return;
    active = (c.active.newValue as ActiveGame[] | undefined) ?? [];
    apply();
  });
  const visible = () => {
    analyzer.setPaused(document.hidden);
    if (document.hidden) pause();
    else schedule();
  };
  document.addEventListener('visibilitychange', visible);
  visible();

  const tab = await chrome.tabs.getCurrent();
  if (tab?.id === undefined) return;
  port = chrome.tabs.connect(tab.id, { name: 'aftermove-panel', frameId: 0 });
  port.onMessage.addListener((m: ToPanel) => {
    if (m.type === 'state') {
      if (page && m.state.gameId !== page.gameId) stepped = old ? stepped : null;
      page = m.state;
      refresh();
    } else if (m.type === 'theme') wear(m.theme);
    else if (m.type === 'account') setUser(m.user ?? '');
    else if (m.type === 'key') press(m.key);
    else {
      full = m.full;
      if (!full) old = stepped = null;
      else if (user && !archive) void loadGames();
      document.body.className = full ? 'full' : 'docked';
      if (state || page) refresh();
      schedule();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (/INPUT|SELECT/.test((e.target as Element).tagName)) return;
    // The space bar presses a focused button, so it only plays and pauses elsewhere.
    if (e.key === ' ' && (e.target as Element).closest('button')) return;
    if (press(e.key)) e.preventDefault();
  });
  port.onDisconnect.addListener(() => {
    port = null;
    stopGrading();
    analyzer.setGate(false);
  });
}

void start();

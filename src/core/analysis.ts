import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { Line as GameLine } from './game';
import { identifyOpening, type Opening } from './openings';
import type { SideMove } from './sidelines';
import type { Line, PositionEval } from './types';

export type Quality =
  | 'book' | 'forced' | 'brilliant' | 'great' | 'best' | 'excellent' | 'good'
  | 'inaccuracy' | 'mistake' | 'blunder';

export const QUALITY: Record<Quality, { label: string; glyph: string; nag?: number }> = {
  brilliant: { label: 'Brilliant', glyph: '!!', nag: 3 },
  great: { label: 'Great', glyph: '!', nag: 1 },
  best: { label: 'Best', glyph: '★' },
  excellent: { label: 'Excellent', glyph: '✓' },
  good: { label: 'Good', glyph: '·' },
  book: { label: 'Book', glyph: '≡' },
  forced: { label: 'Forced', glyph: '→' },
  inaccuracy: { label: 'Inaccuracy', glyph: '?!', nag: 6 },
  mistake: { label: 'Mistake', glyph: '?', nag: 2 },
  blunder: { label: 'Blunder', glyph: '??', nag: 4 },
};

/** What an error was about, when the lines make it clear. */
export type Theme = 'mateAllowed' | 'mateMissed' | 'materialLost' | 'materialMissed' | 'position';

export type Phase = 'opening' | 'middlegame' | 'endgame';

export interface MoveReview {
  ply: number; // 1-based: the position after this move is fens[ply]
  san: string;
  color: Color;
  quality: Quality;
  winBefore: number; // mover's winning chances, 0-100
  winAfter: number;
  accuracy: number;
  cpLoss: number;
  bestSan?: string;
  bestLine: string[];
  comment: string;
  theme?: Theme;
  /** The engine's first choice was played. */
  first: boolean;
  piece: PieceSymbol;
  phase: Phase;
  seconds?: number;
}

export interface SideReport {
  accuracy: number | null;
  acpl: number | null;
  counts: Record<Quality, number>;
  phases: Partial<Record<Phase, number>>;
  /** Share of moves, outside theory, that were the engine's first choice (0-100). */
  firstChoice: number | null;
  /** Accuracy by the piece moved. */
  pieces: Partial<Record<PieceSymbol, number>>;
  themes: Partial<Record<Theme, number>>;
}

export interface Report {
  moves: (MoveReview | null)[]; // index = ply - 1; null until evaluated
  opening: Opening | null;
  white: SideReport;
  black: SideReport;
  keyMoments: MoveReview[];
  done: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Lichess's published centipawn to winning-chances curve. */
export const cpToWin = (cp: number): number => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(cp, -1000, 1000))) - 1);

/** White's winning chances for an engine line. */
export function lineWin(l: Line): number {
  if (l.mated) return l.mated === 'w' ? 0 : 100;
  if (l.mate !== undefined) return l.mate > 0 ? 100 : 0;
  return cpToWin(l.cp ?? 0);
}

const lineCp = (l: Line): number => {
  if (l.mated) return l.mated === 'w' ? -1000 : 1000;
  if (l.mate !== undefined) return l.mate > 0 ? 1000 : -1000;
  return clamp(l.cp ?? 0, -1000, 1000);
};

export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  return clamp(103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411 + 1, 0, 100);
}

/** Lichess's game accuracy: average of the volatility-weighted mean and the harmonic mean. */
export function gameAccuracy(wins: number[], entries: { index: number; accuracy: number }[]): number | null {
  if (!entries.length) return null;
  const size = clamp(Math.floor(wins.length / 10), 2, 8);
  const weight = (i: number) => {
    const start = clamp(i - size + 2, 0, Math.max(0, wins.length - size));
    const w = wins.slice(start, start + size);
    const mean = w.reduce((a, b) => a + b, 0) / w.length;
    return clamp(Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length), 0.5, 12);
  };
  let sum = 0, total = 0, inverse = 0;
  for (const e of entries) {
    const w = weight(e.index);
    sum += w * e.accuracy;
    total += w;
    inverse += 1 / Math.max(e.accuracy, 1);
  }
  return (sum / total + entries.length / inverse) / 2;
}

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export function material(fen: string, color: Color): number {
  let n = 0;
  for (const ch of fen.split(' ', 1)[0]) {
    const v = VALUE[ch.toLowerCase() as PieceSymbol];
    if (v) n += (ch === ch.toUpperCase()) === (color === 'w') ? v : -v;
  }
  return n;
}

function phaseOf(fen: string, ply: number, bookPlies: number): Phase {
  let pieces = 0;
  for (const ch of fen.split(' ', 1)[0]) if (/[nbrq]/i.test(ch)) pieces++;
  if (pieces <= 6) return 'endgame';
  if (ply <= Math.max(bookPlies, 16) && pieces >= 11) return 'opening';
  return 'middlegame';
}

/** Plays UCI moves and returns SAN, stopping at the first illegal one. */
export function toSan(fen: string, uci: string[], max = 8): string[] {
  const out: string[] = [];
  try {
    const c = new Chess(fen);
    for (const u of uci.slice(0, max)) {
      out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    }
  } catch {
    /* keep what was legal */
  }
  return out;
}

/** Material change for `color` once the captures at the start of a line have settled. */
function materialSwing(fen: string, uci: string[], color: Color, max = 8): { swing: number; lost?: PieceSymbol } {
  try {
    const c = new Chess(fen);
    const start = material(fen, color);
    let settled = 0;
    let lost: PieceSymbol | undefined;
    for (const [i, u] of uci.slice(0, max).entries()) {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (m.captured && m.color !== color && (!lost || VALUE[m.captured] > VALUE[lost])) lost = m.captured;
      const next = uci[i + 1];
      const recapture = next && m.captured && next.slice(2, 4) === m.to;
      if (!recapture) settled = material(c.fen(), color) - start;
    }
    return { swing: settled, lost };
  } catch {
    return { swing: 0 };
  }
}

/** Static exchange on one square: what the side to move wins by capturing there, at best. */
function exchangeGain(c: Chess, square: Square): number {
  if (!c.isAttacked(square, c.turn())) return 0;
  const caps = c.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!caps.length) return 0;
  caps.sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  const m = caps[0];
  c.move(m);
  const gain = VALUE[m.captured!] - exchangeGain(c, square);
  c.undo();
  return Math.max(0, gain);
}

/** The move gives up at least a minor piece's worth that the opponent can simply take. */
function isSacrifice(before: string, uci: string): boolean {
  const c = new Chess(before);
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (m.piece === 'p' || m.piece === 'k') return false;
  const gained = m.captured ? VALUE[m.captured] : 0;
  return exchangeGain(c, m.to) - gained >= 2;
}

/** Enemy pieces worth attacking that the piece on `sq` hits. */
function forkTargets(fen: string, sq: Square, by: Color): PieceSymbol[] {
  const c = new Chess(fen);
  const piece = c.get(sq);
  if (!piece) return [];
  const hits: PieceSymbol[] = [];
  for (const row of c.board()) {
    for (const p of row) {
      if (!p || p.color === by) continue;
      if (!c.attackers(p.square, by).includes(sq)) continue;
      const loose = c.attackers(p.square, p.color).length === 0 && p.type !== 'p';
      if (p.type === 'k' || VALUE[p.type] > VALUE[piece.type] || loose) hits.push(p.type);
    }
  }
  return hits;
}

const evalWords = (l: Line, color: Color): string => {
  const win = color === 'w' ? lineWin(l) : 100 - lineWin(l);
  if (win >= 90) return 'winning';
  if (win >= 70) return 'clearly better';
  if (win >= 58) return 'slightly better';
  if (win > 42) return 'about equal';
  if (win > 30) return 'slightly worse';
  if (win > 10) return 'clearly worse';
  return 'losing';
};

const mateFor = (l: Line | undefined, color: Color): number | null => {
  if (l?.mate === undefined || l.mated) return null;
  const m = color === 'w' ? l.mate : -l.mate;
  return m > 0 ? m : null;
};

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0]);

function explain(
  r: Omit<MoveReview, 'comment' | 'theme'>, before: string, after: string, played: string,
  best: Line, reply: Line, opening: Opening | null,
): { comment: string; theme?: Theme } {
  const say = (comment: string, theme?: Theme) => ({ comment, theme });
  const us = r.color;
  const them: Color = us === 'w' ? 'b' : 'w';
  const parts: string[] = [];
  if (reply.mated) return say('Checkmate.');
  if (r.quality === 'book') return say(opening ? `Theory: ${opening.name}.` : 'A known opening move.');
  if (r.quality === 'forced') return say('The only legal move.');

  const bad = r.quality === 'inaccuracy' || r.quality === 'mistake' || r.quality === 'blunder';
  if (bad) {
    const theirMate = mateFor(reply, them);
    const ourMate = mateFor(best, us);
    const loss = materialSwing(after, reply.pv, us);
    const replySan = toSan(after, reply.pv, 1)[0];
    const bestGain = materialSwing(before, best.pv, us);
    let theme: Theme = 'position';
    if (theirMate && !mateFor(best, them)) theme = 'mateAllowed', parts.push(`Allows mate in ${theirMate}${replySan ? `, starting with ${replySan}` : ''}.`);
    else if (ourMate) theme = 'mateMissed', parts.push(`Misses mate in ${ourMate}.`);
    else if (loss.swing <= -2 && loss.lost && bestGain.swing > loss.swing) {
      theme = 'materialLost';
      parts.push(`Loses material${replySan ? ` after ${replySan}` : ''}: a ${NAME[loss.lost]} goes in the main line.`);
    } else if (bestGain.swing >= 2) theme = 'materialMissed', parts.push('Misses a chance to win material.');
    else {
      const [was, now] = [evalWords(best, us), evalWords(reply, us)];
      parts.push(was === now ? `Still ${now}, but gives up ground: ${formatEval(best)} becomes ${formatEval(reply)}.` : `Goes from ${was} to ${now}.`);
    }
    if (r.bestSan) {
      let why = '';
      if (!ourMate && best.pv[0]) {
        const c = new Chess(before);
        try {
          const m = c.move({ from: best.pv[0].slice(0, 2), to: best.pv[0].slice(2, 4), promotion: best.pv[0][4] });
          const fork = forkTargets(c.fen(), m.to, us);
          if (fork.length >= 2) why = `, hitting the ${list(fork.map((p) => NAME[p]))} at once`;
        } catch { /* no extra reason */ }
      }
      parts.push(`${r.bestSan} was best${why}.`);
    }
    return say(parts.join(' '), theme);
  }
  if (r.quality === 'brilliant') return say(`Gives up material, and it works: ${us === 'w' ? 'White' : 'Black'} is ${evalWords(reply, us)}.`);
  if (r.quality === 'great') {
    return say(r.winAfter >= 70 ? 'The only move that keeps the advantage.' : r.winAfter >= 42 ? 'The only move that keeps the balance.' : 'The only move that keeps the game going.');
  }
  const m = mateFor(reply, us);
  if (m) return say(`Keeps a forced mate in ${m}.`);
  const fork = forkTargets(after, played.slice(2, 4) as Square, us);
  if (r.quality === 'best' && fork.length >= 2) return say(`Hits the ${list(fork.map((p) => NAME[p]))} at once.`);
  if (r.quality === 'best') return say(`The engine's first choice. ${us === 'w' ? 'White' : 'Black'} is ${evalWords(reply, us)}.`);
  return say(r.bestSan ? `Fine. ${r.bestSan} was slightly more precise.` : 'Fine.');
}

export function reviewMove(
  game: GameLine, i: number, evBefore: PositionEval, evAfter: PositionEval,
  opening: Opening | null, clocks?: number[], increment = 0,
): MoveReview {
  const p = game.plies[i];
  const sign = p.color === 'w' ? 1 : -1;
  const pov = (win: number) => (p.color === 'w' ? win : 100 - win);
  const best = evBefore.lines[0];
  const reply = evAfter.lines[0];
  const second = evBefore.lines[1];
  const isBest = best.pv[0] === p.uci;
  const winBefore = pov(lineWin(best));
  // Two searches of the same line can disagree a little; the engine's own move never loses ground.
  const winAfter = isBest && !reply.mated ? Math.max(pov(lineWin(reply)), winBefore) : pov(lineWin(reply));
  const drop = Math.max(0, winBefore - winAfter);
  const position = new Chess(p.before);
  const book = opening && i < opening.bookPlies && drop < 10;

  let quality: Quality;
  // Even named lines hold blunders (the fool's mate has a name), so theory only excuses small losses.
  if (book) quality = 'book';
  else if (position.moves().length === 1) quality = 'forced';
  else if (drop >= 20) quality = 'blunder';
  else if (drop >= 10) quality = 'mistake';
  else if (drop >= 5) quality = 'inaccuracy';
  else {
    quality = isBest ? 'best' : drop <= 2 ? 'excellent' : 'good';
    const secondWin = second ? pov(lineWin(second)) : winBefore;
    const recapture = i > 0 && game.plies[i - 1].uci.slice(2, 4) === p.uci.slice(2, 4);
    if (drop <= 2 && winAfter >= 45 && secondWin < 95 && isSacrifice(p.before, p.uci)) quality = 'brilliant';
    else if (isBest && !reply.mated && second && winBefore - secondWin >= 12 && !recapture && secondWin < 90) quality = 'great';
  }

  let seconds: number | undefined;
  if (clocks?.[i] !== undefined && clocks[i - 2] !== undefined) {
    seconds = Math.max(0, clocks[i - 2] - clocks[i] + increment);
  }
  const bestLine = toSan(p.before, best.pv);
  const base: Omit<MoveReview, 'comment' | 'theme'> = {
    ply: i + 1, san: p.san, color: p.color, quality, winBefore, winAfter,
    accuracy: moveAccuracy(winBefore, winAfter),
    cpLoss: isBest ? 0 : Math.max(0, sign * (lineCp(best) - lineCp(reply))),
    bestSan: isBest ? undefined : bestLine[0],
    bestLine,
    first: isBest,
    piece: position.get(p.uci.slice(0, 2) as Square)?.type ?? 'p',
    phase: phaseOf(p.before, i + 1, opening?.bookPlies ?? 0),
    seconds,
  };
  return { ...base, ...explain(base, p.before, p.after, p.uci, best, reply, opening) };
}

/** Reviews already worked out, by ply. They hold while both evaluations are the same objects. */
export type ReviewCache = Map<number, { a: PositionEval; b: PositionEval; m: MoveReview }>;

const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;

const emptyCounts = () => Object.fromEntries(Object.keys(QUALITY).map((q) => [q, 0])) as Record<Quality, number>;

export function buildReport(
  game: GameLine, evalOf: (fen: string) => PositionEval | undefined, clocks?: number[], timeControl?: string, cache?: ReviewCache,
): Report {
  const opening = game.initialFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR') ? identifyOpening(game.fens) : null;
  const increment = Number(/\+(\d+)$/.exec(timeControl ?? '')?.[1] ?? 0);
  const evals = game.fens.map(evalOf);
  const moves = game.plies.map((_, i) => {
    const a = evals[i], b = evals[i + 1];
    if (!a || !b) return null;
    const hit = cache?.get(i);
    if (hit?.a === a && hit.b === b) return hit.m;
    const m = reviewMove(game, i, a, b, opening, clocks, increment);
    cache?.set(i, { a, b, m });
    return m;
  });
  const wins = evals.map((e) => (e ? lineWin(e.lines[0]) : 50));

  const side = (color: Color): SideReport => {
    const mine = moves.filter((m): m is MoveReview => !!m && m.color === color);
    const counts = emptyCounts();
    for (const m of mine) counts[m.quality]++;
    const phases: Partial<Record<Phase, number>> = {};
    for (const ph of ['opening', 'middlegame', 'endgame'] as const) {
      const xs = mine.filter((m) => m.phase === ph);
      if (xs.length) phases[ph] = mean(xs.map((m) => m.accuracy));
    }
    const pieces: SideReport['pieces'] = {};
    for (const t of ['p', 'n', 'b', 'r', 'q', 'k'] as const) {
      const xs = mine.filter((m) => m.piece === t);
      if (xs.length) pieces[t] = mean(xs.map((m) => m.accuracy));
    }
    const themes: SideReport['themes'] = {};
    for (const m of mine) if (m.theme) themes[m.theme] = (themes[m.theme] ?? 0) + 1;
    const free = mine.filter((m) => m.quality !== 'book' && m.quality !== 'forced');
    return {
      accuracy: gameAccuracy(wins, mine.map((m) => ({ index: m.ply - 1, accuracy: m.accuracy }))),
      acpl: mine.length ? mine.reduce((a, m) => a + m.cpLoss, 0) / mine.length : null,
      counts, phases, pieces, themes,
      firstChoice: free.length ? (free.filter((m) => m.first).length / free.length) * 100 : null,
    };
  };

  const keyMoments = moves
    .filter((m): m is MoveReview => !!m && (m.winBefore - m.winAfter >= 10 || m.quality === 'brilliant' || m.quality === 'great'))
    .sort((a, b) => weightOf(b) - weightOf(a))
    .slice(0, 6)
    .sort((a, b) => a.ply - b.ply);

  return { moves, opening, white: side('w'), black: side('b'), keyMoments, done: evals.filter(Boolean).length };
}

const weightOf = (m: MoveReview) =>
  m.quality === 'brilliant' ? 60 : m.quality === 'great' ? 15 : m.winBefore - m.winAfter;

export function formatEval(l: Line | undefined): string {
  if (!l) return '–';
  if (l.mated) return '#';
  if (l.mate !== undefined) return l.mate > 0 ? `M${l.mate}` : `-M${-l.mate}`;
  const v = (l.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(Math.abs(v) >= 10 ? 1 : 2)}`;
}

const pgnEval = (l: Line | undefined): string =>
  !l || l.mated ? '' : l.mate !== undefined ? `[%eval #${l.mate}] ` : `[%eval ${((l.cp ?? 0) / 100).toFixed(2)}] `;

/** PGN with evaluations, NAGs and comments, readable by Lichess and most databases. */
export function annotatedPgn(headers: Record<string, string>, game: GameLine, report: Report, evalOf: (fen: string) => PositionEval | undefined, sidelines?: ReadonlyMap<number, SideMove[]>): string {
  const tags = { ...headers };
  if (game.initialFen !== game.fens[0] || !game.initialFen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq')) {
    tags.SetUp = '1';
    tags.FEN = game.initialFen;
  }
  const head = Object.entries(tags).map(([k, v]) => `[${k} "${v.replace(/["\\]/g, "'")}"]`).join('\n');
  const start = game.initialFen.split(' ');
  let number = Number(start[5]) || 1;
  const body: string[] = [];
  const no = (n: number, color: Color, first: boolean) => (color === 'w' ? [`${n}.`] : first ? [`${n}...`] : []);
  /** The user's lines, as PGN variations: an alternative goes right after the move it replaces. */
  const variations = (alts: SideMove[], n: number): string[] => alts.flatMap((m) => ['(', ...sideLine([m], n, true), ')']);
  const sideLine = ([m, ...others]: SideMove[], n: number, first: boolean): string[] => {
    if (!m) return [];
    const ev = pgnEval(evalOf(m.after)?.lines[0]);
    return [...no(n, m.color, first), m.san, ...(ev ? [`{ ${ev.trimEnd()} }`] : []), ...variations(others, n),
      ...sideLine(m.children, m.color === 'b' ? n + 1 : n, !!ev || others.length > 0)];
  };
  game.plies.forEach((p, i) => {
    body.push(p.color === 'w' ? `${number}.` : `${number}...`, p.san);
    const m = report.moves[i];
    const nag = m && QUALITY[m.quality].nag;
    if (nag) body.push(`$${nag}`);
    const l = evalOf(p.after)?.lines[0];
    const ev = pgnEval(l);
    const note = nag && m ? m.comment : '';
    if (ev || note) body.push(`{ ${ev}${note}`.trimEnd() + ' }');
    body.push(...variations(sidelines?.get(i) ?? [], number));
    if (p.color === 'b') number++;
  });
  // Lines that go on from the last move of the game have no move to stand beside. Repeating that
  // move inside the variation keeps them valid PGN.
  const after = sidelines?.get(game.plies.length) ?? [];
  const end = game.plies.at(-1);
  if (end) {
    const n = end.color === 'b' ? number - 1 : number;
    for (const m of after) body.push('(', ...no(n, end.color, true), end.san, ...sideLine([m], number, false), ')');
  }
  return `${head}\n\n${body.join(' ')} ${headers.Result ?? '*'}\n`;
}

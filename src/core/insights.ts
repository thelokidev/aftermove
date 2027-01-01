import { formatEval, lineWin, type MoveReview, type Report, type Theme } from './analysis';
import type { Line } from './game';
import type { PositionEval } from './types';

const SIDE = { w: 'White', b: 'Black' } as const;
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
const isError = (m: MoveReview | null): m is MoveReview => !!m && /^(inaccuracy|mistake|blunder)$/.test(m.quality);
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

export const THEMES: Record<Theme, string> = {
  mateAllowed: 'Allowed a forced mate', mateMissed: 'Missed a forced mate', materialLost: 'Lost material',
  materialMissed: 'Missed winning material', position: 'Gave up ground',
};

/** How the game went, in a few sentences. `name` turns a ply into something like "12. Nf3". */
export function story(r: Report, line: Line, evalOf: (fen: string) => PositionEval | undefined, result: string, name: (m: MoveReview) => string): string[] {
  const out: string[] = [];
  const wins = line.fens.map((f) => { const e = evalOf(f); return e ? lineWin(e.lines[0]) : null; });
  if (r.opening) {
    const left = r.moves[r.opening.bookPlies];
    out.push(`${r.opening.name}.${left ? ` The first move outside the opening book was ${name(left)}${isError(left) ? `, an error; ${left.bestSan ?? 'another move'} was best` : ''}.` : ''}`);
  }
  const swings = r.moves.filter(isError).sort((a, b) => (b.winBefore - b.winAfter) - (a.winBefore - a.winAfter));
  // The move after which one side was better and stayed better to the end.
  const last = wins.at(-1);
  if (last !== null && last !== undefined && Math.abs(last - 50) >= 20) {
    const good = (w: number | null) => w !== null && (last > 50 ? w >= 65 : w <= 35);
    let from = wins.length - 1;
    while (from > 0 && good(wins[from - 1])) from--;
    const m = r.moves[from - 1];
    if (m) out.push(`${SIDE[last > 50 ? 'w' : 'b']} was clearly better from ${name(m)} to the end.`);
  } else if (last !== null && last !== undefined && r.moves.length > 10) out.push('Neither side had a clear advantage at the end.');
  if (swings[0] && swings[0].winBefore - swings[0].winAfter >= 10) {
    const m = swings[0], ev = evalOf(line.fens[m.ply])?.lines[0];
    out.push(`The biggest swing was ${name(m)}: ${SIDE[m.color]}'s winning chances fell from ${Math.round(m.winBefore)}% to ${Math.round(m.winAfter)}%${ev ? ` (${formatEval(ev)})` : ''}.`);
  }
  for (const c of ['w', 'b'] as const) {
    const best = Math.max(...wins.map((w) => (w === null ? 0 : c === 'w' ? w : 100 - w)));
    const won = result === (c === 'w' ? '1-0' : '0-1');
    if (best >= 85 && !won && result !== '*') out.push(`${SIDE[c]} had a winning position (${Math.round(best)}% chances) and didn't win.`);
  }
  return out;
}

/** The highest winning chances a side had at any point, 0-100. */
export function peak(line: Line, evalOf: (fen: string) => PositionEval | undefined, c: 'w' | 'b'): number | null {
  const ws = line.fens.flatMap((f) => { const e = evalOf(f); return e ? [lineWin(e.lines[0])] : []; });
  return ws.length ? Math.max(...ws.map((w) => (c === 'w' ? w : 100 - w))) : null;
}

/** What one player could work on, from the pattern of their errors. */
export function advice(r: Report, c: 'w' | 'b', clocks?: number[], startClock = 0): string[] {
  const side = c === 'w' ? r.white : r.black;
  const errors = r.moves.filter(isError).filter((m) => m.color === c);
  const out: string[] = [];
  if (!errors.length) return ['No errors found in this game.'];
  const t = side.themes;
  if (t.mateAllowed) out.push(`Allowed a forced mate ${times(t.mateAllowed)}. Before each move, look at every check the opponent has.`);
  if (t.materialLost) out.push(`Left material to be taken ${times(t.materialLost)}. Check what the last move stopped defending.`);
  if (t.mateMissed) out.push(`Missed a forced mate ${times(t.mateMissed)}. Mate puzzles help here.`);
  if (t.materialMissed) out.push(`Missed a chance to win material ${times(t.materialMissed)}. Look at captures and forks first.`);
  const byPhase = (['opening', 'middlegame', 'endgame'] as const).map((p) => [p, errors.filter((m) => m.phase === p).length] as const).sort((a, b) => b[1] - a[1])[0];
  if (errors.length >= 3 && byPhase[1] / errors.length >= 0.6) out.push(`${byPhase[1]} of ${errors.length} errors came in the ${byPhase[0]}.`);
  const byPiece = Object.entries(PIECE).map(([k, n]) => [n, errors.filter((m) => m.piece === k).length] as const).sort((a, b) => b[1] - a[1])[0];
  if (errors.length >= 4 && byPiece[1] / errors.length >= 0.5) out.push(`${byPiece[1]} of ${errors.length} errors were ${byPiece[0]} moves.`);
  const quick = errors.filter((m) => m.seconds !== undefined && startClock >= 180 && m.seconds <= 3 && (clocks?.[m.ply - 1] ?? 0) > startClock * 0.3).length;
  if (quick >= 2) out.push(`${quick} errors were played in 3 seconds or less with plenty of time left.`);
  if (!out.length) out.push('The errors were small ones of position, with no single pattern.');
  return out;
}

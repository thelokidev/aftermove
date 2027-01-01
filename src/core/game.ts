import { Chess } from 'chess.js';
import { START_FEN } from './types';

export interface Ply {
  san: string;
  uci: string;
  color: 'w' | 'b';
  before: string;
  after: string;
}

export interface Line {
  initialFen: string;
  plies: Ply[];
  /** fens[i] is the position after i plies. */
  fens: string[];
  /** The SAN at this index could not be played; everything before it is valid. */
  brokenAt?: number;
}

export const placement = (fen: string): string => fen.split(' ', 1)[0];

export function buildLine(sans: string[], initialFen: string = START_FEN): Line {
  const c = new Chess(initialFen);
  const line: Line = { initialFen, plies: [], fens: [c.fen()] };
  for (let i = 0; i < sans.length; i++) {
    try {
      const m = c.move(sans[i]);
      line.plies.push({ san: m.san, uci: m.lan, color: m.color, before: m.before, after: m.after });
      line.fens.push(m.after);
    } catch {
      line.brokenAt = i;
      break;
    }
  }
  return line;
}

/**
 * Finds which main-line ply a board shows from piece placement alone. Repeated positions resolve
 * to the one closest to `near`, and to the later one on a tie (playing forward is the usual case).
 */
export function findPly(fens: string[], shown: string, near: number): number | null {
  let best: number | null = null;
  for (let i = 0; i < fens.length; i++) {
    if (placement(fens[i]) !== shown) continue;
    if (best === null || Math.abs(i - near) <= Math.abs(best - near)) best = i;
  }
  return best;
}

export function parseClocks(pgn: string): number[] {
  return [...pgn.matchAll(/\[%clk\s+(\d+):(\d+):([\d.]+)\]/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3]);
}

export interface ImportedGame {
  headers: Record<string, string>;
  sans: string[];
  initialFen: string;
  clocks: number[];
}

export function importPgn(pgn: string): ImportedGame {
  const c = new Chess();
  c.loadPgn(pgn.trim(), { strict: false });
  const headers = Object.fromEntries(
    Object.entries(c.getHeaders()).filter((e): e is [string, string] => typeof e[1] === 'string'),
  );
  return { headers, sans: c.history(), initialFen: headers.FEN || START_FEN, clocks: parseClocks(pgn) };
}

const STANDARD = /^(standard|chess|from position|fromposition|rated|casual)?$/i;
export const variantProblem = (name: string | undefined): string | undefined =>
  name && !STANDARD.test(name.trim()) ? name : undefined;

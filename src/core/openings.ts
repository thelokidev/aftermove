import data from '../data/openings.json';

const table = data as Record<string, string>;
const key = (fen: string) => fen.split(' ').slice(0, 2).join(' ');

export interface Opening {
  eco: string;
  name: string;
  /** Plies up to and including the last named position. */
  bookPlies: number;
}

export function identifyOpening(fens: string[]): Opening | null {
  for (let i = Math.min(fens.length - 1, 40); i > 0; i--) {
    const hit = table[key(fens[i])];
    if (hit) return { eco: hit.slice(0, 3), name: hit.slice(4), bookPlies: i };
  }
  return null;
}

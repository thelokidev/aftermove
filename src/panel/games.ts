import { importPgn, variantProblem } from '../core/game';
import { isFinalResult } from '../core/fairplay';
import type { GameState } from '../core/types';
import { emptyState } from '../sites/chesscom';

/** A game as Chess.com's public API lists it. Only finished games are ever in there. */
export interface ApiGame {
  url: string;
  pgn?: string;
  rules: string;
  time_class: string;
  time_control: string;
  end_time: number;
  white: { username: string; rating: number; result: string };
  black: { username: string; rating: number; result: string };
}

async function get<T>(url: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url);
  } catch {
    throw new Error("Couldn't reach Chess.com. Check your connection and try again.");
  }
  if (r.status === 404) throw new Error('Chess.com has no player with that name.');
  if (r.status === 429) throw new Error('Chess.com asked us to slow down. Try again in a minute.');
  if (!r.ok) throw new Error(`Chess.com answered with an error (${r.status}).`);
  return r.json() as Promise<T>;
}

/** A player's finished games, newest first, a month at a time. */
export class Archive {
  games: ApiGame[] = [];
  private months: string[] | null = null;

  constructor(readonly user: string) {}

  get more(): boolean {
    return this.months === null || this.months.length > 0;
  }

  /** Loads older months until there is something new to show. */
  async load(): Promise<void> {
    this.months ??= (await get<{ archives: string[] }>(`https://api.chess.com/pub/player/${encodeURIComponent(this.user.toLowerCase())}/games/archives`)).archives ?? [];
    for (let found = 0; found < 10 && this.months.length; ) {
      const month = this.months.at(-1)!;
      if (!month.startsWith('https://api.chess.com/')) throw new Error('Unexpected answer from Chess.com.');
      const { games } = await get<{ games: ApiGame[] }>(month);
      this.months.pop();
      const fresh = games.filter((g) => g.rules === 'chess' && g.pgn).reverse();
      this.games.push(...fresh);
      found += fresh.length;
    }
  }
}

export function outcomeFor(g: ApiGame, user: string): 'win' | 'loss' | 'draw' {
  const me = g.white.username.toLowerCase() === user.toLowerCase() ? g.white : g.black;
  const them = me === g.white ? g.black : g.white;
  return me.result === 'win' ? 'win' : them.result === 'win' ? 'loss' : 'draw';
}

export function stateFromApi(g: ApiGame, user: string): GameState {
  const { headers: t, sans, initialFen, clocks } = importPgn(g.pgn ?? '');
  if (!isFinalResult(t.Result)) throw new Error('That game has no final result yet.');
  if (!sans.length) throw new Error('That game ended before a move was played.');
  return {
    ...emptyState(), role: 'finished', gameId: g.url,
    players: { white: g.white.username, black: g.black.username, whiteElo: String(g.white.rating), blackElo: String(g.black.rating) },
    result: t.Result, termination: t.Termination, timeControl: g.time_control, unsupportedVariant: variantProblem(t.Variant),
    initialFen, sans, clocks, ply: 0, flipped: g.black.username.toLowerCase() === user.toLowerCase(),
  };
}

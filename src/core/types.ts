/** What the person in front of this tab is doing, as reported by a site adapter. */
export type Role =
  | 'none' // no game on this page
  | 'unknown' // a board we cannot vouch for: treated as playing
  | 'playing' // the user is a player and the game is not over
  | 'spectating' // someone else's game, still running
  | 'finished'; // the game is over

export interface Players {
  white: string;
  black: string;
  whiteElo?: string;
  blackElo?: string;
}

export interface GameState {
  site: string;
  role: Role;
  /** True when the unfinished game is against a person, so the lock covers the whole browser. */
  humanOpponent?: boolean;
  gameId: string;
  players: Players;
  result: string;
  termination?: string;
  timeControl?: string;
  /** Set when the rules are not standard chess; analysis is not offered. */
  unsupportedVariant?: string;
  initialFen: string;
  /** Main line, SAN. */
  sans: string[];
  /** Seconds left after each main-line move, when the site exposes them. */
  clocks?: number[];
  /** Main-line ply shown on the page's board, or null when it shows something else. */
  ply: number | null;
  /** Full FEN on the board when it is off the main line. */
  variationFen?: string;
  flipped: boolean;
}

export interface Arrow {
  from: string;
  to: string;
  kind: 'best' | 'alt' | 'played';
}

/** The kind of move just played, shown on the corner of the piece that made it. */
export interface Badge {
  square: string;
  kind: string;
  glyph: string;
}

/** The evaluation bar beside the board. */
export interface Gauge {
  /** White's share, 0-100. */
  white: number;
  text: string;
}

/** The look of the host page, for the panel to wear. Images and the font are data URLs. */
export interface Theme {
  colors: Record<string, string>;
  board?: string;
  pieces: Record<string, string>;
  headingFont?: string;
}

export type ToPanel =
  | { type: 'state'; state: GameState }
  | { type: 'view'; full: boolean }
  | { type: 'theme'; theme: Theme }
  | { type: 'account'; user: string | null }
  /** An arrow key pressed while the page, not the panel, had the focus. */
  | { type: 'key'; key: string };
export type FromPanel =
  | { type: 'arrows'; arrows: Arrow[]; badge: Badge | null; gauge: Gauge | null }
  | { type: 'jump'; ply: number }
  /** One move on or back from wherever the page's board is, side lines included. */
  | { type: 'step'; by: 1 | -1 }
  | { type: 'view'; full: boolean };

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface Line {
  /** Centipawns from White's point of view. */
  cp?: number;
  /** Moves to mate; positive when White mates. 0 with `mated` set means checkmate on the board. */
  mate?: number;
  mated?: 'w' | 'b';
  pv: string[];
}

export interface PositionEval {
  depth: number;
  lines: Line[];
}

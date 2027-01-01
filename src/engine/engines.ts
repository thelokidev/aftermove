/** The engines in the package. All speak UCI and run in web workers on the user's computer. */
export interface EngineInfo {
  name: string;
  file: string;
  note: string;
  /** How many may work through a game at once. */
  workers(cores: number): number;
}

export const ENGINES = {
  lite: {
    name: 'Stockfish 19 Lite', file: 'engine/stockfish-lite.js', note: 'Fastest. Far stronger than any person.',
    workers: (n) => Math.max(1, Math.min(6, n - 2)),
  },
  full: {
    name: 'Stockfish 19 Full', file: 'engine/stockfish-full.js', note: 'The strongest, with the full-size network. About half the speed, and it needs more memory.',
    workers: (n) => Math.max(1, Math.min(3, n - 2)),
  },
} satisfies Record<string, EngineInfo>;

export type EngineId = keyof typeof ENGINES;

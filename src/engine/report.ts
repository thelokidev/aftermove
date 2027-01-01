import { buildReport, type ReviewCache } from '../core/analysis';
import type { Line } from '../core/game';
import type { PositionEval } from '../core/types';

export interface ReportJob {
  init?: { line: Line; clocks?: number[]; timeControl?: string };
  updates: [string, PositionEval][];
}

let game: ReportJob['init'];
const evals = new Map<string, PositionEval>();
const cache: ReviewCache = new Map();

// Preserve unchanged evaluations by identity so cached moves need no further grading.
self.onmessage = ({ data }: MessageEvent<ReportJob>) => {
  if (data.init) {
    game = data.init;
    evals.clear();
    cache.clear();
  }
  if (!game) return;
  for (const [fen, ev] of data.updates) evals.set(fen, ev);
  self.postMessage(buildReport(game.line, (fen) => evals.get(fen), game.clocks, game.timeControl, cache));
};

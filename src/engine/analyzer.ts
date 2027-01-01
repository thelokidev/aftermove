import { Chess } from 'chess.js';
import { lineWin } from '../core/analysis';
import type { PositionEval } from '../core/types';
import { Engine, type Transport } from './uci';

/** Every position gets this first, so that a whole report is there within a second or two. */
export const QUICK_DEPTH = 10;
/** A deep search costs roughly this many quick ones; used to weigh the progress shown. */
const DEEP_COST = 5;
/** No single position may hold up the rest for longer than this. */
const DEEP_TIME = 6_000;

export interface Progress {
  /** 0 to 1, over both passes. */
  part: number;
  quick: number;
  deep: number;
  total: number;
}

export interface AnalyzerOptions {
  depth: number;
  workers: number;
  makeTransport: () => Transport;
  onChange: () => void;
}

const FOCUS_LINES = 3;
const FOCUS_DEPTH = 24;
const FOCUS_TIME = 20_000;

/**
 * A second line makes a search about three times as long, and it only matters for grading where one
 * move may stand out from the rest. The quick look tells where that is.
 */
const standsOut = (ev: PositionEval | undefined): boolean => {
  if (!ev) return true;
  const [a, b] = ev.lines;
  return !!a && !!b && Math.abs(lineWin(a) - lineWin(b)) >= 6;
};

/** A deeper single line, with the best alternative the quick look had found. */
export function withAlternative(ev: PositionEval, quick: PositionEval | undefined): PositionEval {
  const other = ev.lines.length < 2 && quick?.lines.find((l) => l.pv[0] !== ev.lines[0]?.pv[0]);
  return other ? { ...ev, lines: [...ev.lines, other] } : ev;
}

interface Slot { engine: Engine; busy: boolean; at: number }

/** Checkmate and drawn-by-rule positions need no engine. */
export function terminalEval(fen: string): PositionEval | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { depth: 99, lines: [{ mated: c.turn(), mate: 0, pv: [] }] };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { depth: 99, lines: [{ cp: 0, pv: [] }] };
  return null;
}

/**
 * Evaluates every position of a game in the background while keeping one engine on the position
 * being looked at. Nothing runs, and nothing can be read back, while the gate is shut.
 */
export class Analyzer {
  private evals = new Map<string, PositionEval>();
  /** The depth asked for when a position was last searched. A solved one can stop short of it. */
  private searched = new Map<string, number>();
  private game: string[] = [];
  private sidePair: string[] = [];
  private focusFen: string | null = null;
  private focusEval: { fen: string; ev: PositionEval } | null = null;
  private open = false;
  private paused = false;
  private epoch = 0;
  private focusEpoch = 0;
  private focusTimer?: ReturnType<typeof setTimeout>;
  private focusEngine: Engine | null = null;
  private batch: Slot[] = [];
  private inFlight = new Set<string>();
  private newestFirst = false;

  constructor(private o: AnalyzerOptions) {}

  setGate(open: boolean): void {
    if (open === this.open) return;
    this.open = open;
    if (!open) this.shutdown();
    else this.resume();
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) this.shutdown();
    else this.resume();
  }

  setDepth(depth: number): void {
    if (depth === this.o.depth) return;
    this.o.depth = depth;
    if (this.running) this.pump();
  }

  /** Another engine starts over: its numbers don't mix with the last one's. */
  setEngine(makeTransport: () => Transport, workers: number): void {
    this.o.makeTransport = makeTransport;
    this.o.workers = workers;
    this.forget();
    this.resume();
  }

  /** A different game starts from nothing; more moves in the same one keep what is known. */
  setGame(fens: string[], opts: { reset: boolean; newestFirst: boolean }): void {
    if (!opts.reset && this.game === fens && this.newestFirst === opts.newestFirst) return;
    if (opts.reset) {
      this.sidePair = [];
      this.focusFen = null;
      this.forget();
    }
    this.newestFirst = opts.newestFirst;
    this.game = fens;
    this.pump();
  }

  focus(fen: string | null, before?: string): void {
    // A quick drag can skip a side position before its focused search starts.
    // Grade both ends with batch workers without altering main-line progress.
    this.sidePair = before && fen ? [before, fen] : [];
    if (this.sidePair.length) this.pump();
    if (fen === this.focusFen) return;
    const moving = this.focusFen !== null;
    this.focusFen = fen;
    clearTimeout(this.focusTimer);
    if (!moving || !this.running) return this.startFocus();
    // Show any cached score immediately; skip deep searches on positions passed in a scrub.
    this.focusEpoch++;
    this.focusEngine?.stop();
    this.focusTimer = setTimeout(() => this.startFocus(), 65);
  }

  evalOf = (fen: string): PositionEval | undefined => (this.open ? this.evals.get(fen) : undefined);

  /** Best known analysis of the position being looked at, with several lines. */
  current(): PositionEval | undefined {
    if (!this.open || !this.focusFen) return undefined;
    if (this.focusEval?.fen === this.focusFen) return this.focusEval.ev;
    return this.evals.get(this.focusFen);
  }

  get progress(): Progress {
    const total = this.game.length;
    const quick = this.game.filter((f) => this.reached(f, QUICK_DEPTH)).length;
    const deep = this.game.filter((f) => this.reached(f, this.o.depth)).length;
    return { quick, deep, total, part: total ? (quick + deep * DEEP_COST) / (total * (1 + DEEP_COST)) : 1 };
  }

  dispose(): void {
    this.open = false;
    this.shutdown();
  }

  private get running(): boolean {
    return this.open && !this.paused;
  }

  private reached(fen: string, depth: number): boolean {
    return (this.searched.get(fen) ?? 0) >= depth;
  }

  private forget(): void {
    this.evals.clear();
    this.searched.clear();
    this.focusEval = null;
    this.shutdown();
  }

  private shutdown(): void {
    clearTimeout(this.focusTimer);
    this.epoch++;
    this.focusEpoch++;
    this.focusEngine?.close();
    this.focusEngine = null;
    this.batch.forEach((b) => b.engine.close());
    this.batch = [];
    this.inFlight.clear();
  }

  private resume(): void {
    if (!this.running) return;
    this.startFocus();
    this.pump();
  }

  private store(fen: string, ev: PositionEval, asked = ev.depth): void {
    const old = this.evals.get(fen);
    if (!old || ev.depth >= old.depth) this.evals.set(fen, ev);
    if (asked > (this.searched.get(fen) ?? 0)) this.searched.set(fen, asked);
  }

  private startFocus(): void {
    const token = ++this.focusEpoch;
    this.focusEngine?.stop();
    const fen = this.focusFen;
    if (!this.running || !fen) return;
    const done = terminalEval(fen);
    if (done) {
      this.store(fen, done);
      this.focusEval = { fen, ev: done };
      this.o.onChange();
      return;
    }
    if (this.focusEval?.fen === fen && this.focusEval.ev.depth >= FOCUS_DEPTH) return;
    this.focusEngine ??= new Engine(this.o.makeTransport(), 64);
    const known = this.evals.get(fen);
    void this.focusEngine
      .search(fen, { depth: FOCUS_DEPTH, multipv: FOCUS_LINES, movetime: FOCUS_TIME }, () => token !== this.focusEpoch, (ev) => {
        if (token !== this.focusEpoch) return;
        // Don't replace a finished evaluation with the first shallow iterations.
        if (known && ev.depth < Math.min(known.depth, 12)) return;
        this.focusEval = { fen, ev };
        if (ev.depth >= QUICK_DEPTH && ev.lines.length > 1) this.store(fen, ev);
        this.o.onChange();
      });
  }

  /**
   * The next position for an engine: first a quick look at them all, then the deep pass. Each
   * engine keeps to its own stretch of the game, because neighbouring positions share most of
   * what it has already worked out.
   */
  private next(slot?: Slot): { fen: string; depth: number } | null {
    for (const fen of this.sidePair) {
      if (!this.reached(fen, QUICK_DEPTH) && !this.inFlight.has(fen)) return { fen, depth: QUICK_DEPTH };
    }
    const n = this.game.length;
    for (const depth of [Math.min(QUICK_DEPTH, this.o.depth), this.o.depth]) {
      let best = -1;
      for (let i = 0; i < n; i++) {
        const fen = this.game[i];
        if (this.reached(fen, depth) || this.inFlight.has(fen)) continue;
        if (this.newestFirst) best = i;
        else if (best < 0 || (slot && Math.abs(i - slot.at) < Math.abs(best - slot.at))) best = i;
      }
      if (best >= 0) {
        if (slot) slot.at = best;
        return { fen: this.game[best], depth };
      }
    }
    return null;
  }

  private pump(): void {
    if (!this.running) return;
    // Only the final position of a legal main line can be terminal.
    for (const fen of this.sidePair) {
      if (!this.evals.has(fen)) {
        const t = terminalEval(fen);
        if (t) this.store(fen, t);
      }
    }
    const last = this.game.at(-1);
    if (last && !this.evals.has(last)) {
      const t = terminalEval(last);
      if (t) this.store(last, t);
    }
    while (this.batch.length < this.o.workers && this.next()) {
      if (this.batch.some((b) => !b.busy)) break;
      const at = Math.floor((this.batch.length / this.o.workers) * this.game.length);
      this.batch.push({ engine: new Engine(this.o.makeTransport(), 16), busy: false, at });
      void this.work(this.batch.at(-1)!);
    }
    for (const b of this.batch) if (!b.busy) void this.work(b);
  }

  private async work(slot: Slot): Promise<void> {
    if (slot.busy) return;
    slot.busy = true;
    const epoch = this.epoch;
    for (let job = this.next(slot); job && epoch === this.epoch; job = this.next(slot)) {
      const { fen, depth } = job;
      this.inFlight.add(fen);
      const known = this.evals.get(fen);
      const found = await slot.engine.search(fen, { depth, multipv: standsOut(known) ? 2 : 1, movetime: DEEP_TIME }, () => epoch !== this.epoch);
      const ev = found && withAlternative(found, known);
      if (epoch !== this.epoch) return;
      this.inFlight.delete(fen);
      this.store(fen, ev ?? { depth, lines: [{ cp: 0, pv: [] }] }, depth);
      this.o.onChange();
    }
    slot.busy = false;
  }
}

import type { Line, PositionEval } from '../core/types';

export interface SearchOptions {
  depth: number;
  multipv: number;
  movetime?: number;
}

export interface Transport {
  send(cmd: string): void;
  onLine(cb: (line: string) => void): void;
  close(): void;
}

export function workerTransport(url: string, onError: (e: string) => void): Transport {
  const w = new Worker(url);
  w.onerror = (e) => onError(e.message || 'The engine could not start.');
  return {
    send: (cmd) => w.postMessage(cmd),
    onLine: (cb) => {
      w.onmessage = (e) => typeof e.data === 'string' && cb(e.data);
    },
    close: () => w.terminate(),
  };
}

/** Parses an "info ... pv ..." line, converting the score to White's point of view. */
export function parseInfo(text: string, whiteToMove: boolean): { depth: number; index: number; line: Line } | null {
  if (!text.startsWith('info ') || /\b(lowerbound|upperbound)\b/.test(text)) return null;
  const depth = /\bdepth (\d+)/.exec(text);
  const score = /\bscore (cp|mate) (-?\d+)/.exec(text);
  const pv = /\bpv (.+)$/.exec(text);
  if (!depth || !score || !pv) return null;
  const n = Number(score[2]) * (whiteToMove ? 1 : -1);
  return {
    depth: Number(depth[1]),
    index: Number(/\bmultipv (\d+)/.exec(text)?.[1] ?? 1) - 1,
    line: { ...(score[1] === 'cp' ? { cp: n || 0 } : { mate: n }), pv: pv[1].trim().split(/\s+/) },
  };
}

/** One Stockfish process. Searches run one at a time; `stop()` ends the current one early. */
export class Engine {
  private listeners: ((line: string) => void)[] = [];
  private tail: Promise<unknown>;
  private searching = false;

  constructor(private io: Transport, hash = 32) {
    io.onLine((l) => this.listeners.slice().forEach((f) => f(l)));
    this.tail = this.command('uci', 'uciok').then(() => {
      io.send(`setoption name Hash value ${hash}`);
      return this.command('isready', 'readyok');
    });
  }

  private command(cmd: string, until: string): Promise<void> {
    return new Promise((resolve) => {
      const f = (l: string) => {
        if (!l.startsWith(until)) return;
        this.listeners = this.listeners.filter((x) => x !== f);
        resolve();
      };
      this.listeners.push(f);
      this.io.send(cmd);
    });
  }

  /** Resolves with the deepest result reached, or null when cancelled before any. */
  search(fen: string, o: SearchOptions, cancelled: () => boolean, onInfo?: (e: PositionEval) => void): Promise<PositionEval | null> {
    const run = this.tail.then(async () => {
      if (cancelled()) return null;
      const white = fen.split(' ')[1] === 'w';
      const lines: Line[] = [];
      let depth = 0;
      let result: PositionEval | null = null;
      const f = (text: string) => {
        const info = parseInfo(text, white);
        if (!info) return;
        if (info.index === 0) depth = info.depth;
        lines[info.index] = info.line;
        result = { depth, lines: lines.filter(Boolean) };
        onInfo?.(result);
      };
      this.listeners.push(f);
      this.io.send(`setoption name MultiPV value ${o.multipv}`);
      this.io.send(`position fen ${fen}`);
      this.searching = true;
      await this.command(`go depth ${o.depth}${o.movetime ? ` movetime ${o.movetime}` : ''}`, 'bestmove');
      this.searching = false;
      this.listeners = this.listeners.filter((x) => x !== f);
      return result as PositionEval | null;
    });
    this.tail = run.catch(() => undefined);
    return run;
  }

  stop(): void {
    if (this.searching) this.io.send('stop');
  }

  close(): void {
    this.io.close();
  }
}

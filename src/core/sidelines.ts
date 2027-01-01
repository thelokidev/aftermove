import { Chess } from 'chess.js';
import type { Line, Ply } from './game';

/** A move the user tried that is not in the game. `ply` counts from the start of the game. */
export interface SideMove extends Ply {
  id: number;
  ply: number;
  parent: SideMove | null;
  children: SideMove[];
}

/** Where the user is: a ply of the game, or a move in a side line. */
export interface Cursor {
  ply: number;
  side: SideMove | null;
}

/** [uci, children] */
type Saved = [string, Saved[]];
export type SavedSidelines = Record<number, Saved[]>;

const sameSpot = (a: string, b: string) => a.split(' ', 2).join(' ') === b.split(' ', 2).join(' ');

/** The user's own lines, kept beside the game. Nothing here ever changes the game itself. */
export class Sidelines {
  /** Lines by the ply of the game they branch off from. */
  readonly roots = new Map<number, SideMove[]>();
  private nextId = 1;
  /** Goes up on every change. */
  version = 0;

  constructor(private game: () => Line) {}

  fenAt(c: Cursor): string {
    const { fens } = this.game();
    return c.side ? c.side.after : fens[Math.min(c.ply, fens.length - 1)];
  }

  /** Plays a move and returns where it leads, or null if it is not legal. */
  play(from: Cursor, uci: string): Cursor | null {
    const g = this.game();
    if (!from.side && g.plies[from.ply]?.uci === uci) return { ply: from.ply + 1, side: null };
    const siblings = from.side ? from.side.children : this.roots.get(from.ply) ?? [];
    let side = siblings.find((m) => m.uci === uci);
    if (!side) {
      try {
        const m = new Chess(this.fenAt(from)).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        side = { id: this.nextId++, ply: from.ply + 1, san: m.san, uci: m.lan, color: m.color, before: m.before, after: m.after, parent: from.side, children: [] };
      } catch {
        return null;
      }
      siblings.push(side);
      if (!from.side) this.roots.set(from.ply, siblings);
      this.version++;
    }
    return { ply: side.ply, side };
  }

  /** Removes a move and everything after it. Returns the position before it. */
  remove(m: SideMove): Cursor {
    if (m.parent) m.parent.children = m.parent.children.filter((x) => x !== m);
    else {
      const left = (this.roots.get(m.ply - 1) ?? []).filter((x) => x !== m);
      if (left.length) this.roots.set(m.ply - 1, left);
      else this.roots.delete(m.ply - 1);
    }
    this.version++;
    return { ply: m.ply - 1, side: m.parent };
  }

  /** A live game can go on to play a move the user had tried. It stops being a side line then. */
  settle(c: Cursor): Cursor {
    this.game().plies.forEach((p, i) => {
      const played = this.roots.get(i)?.find((m) => m.uci === p.uci);
      if (!played) return;
      this.remove(played);
      const next = this.roots.get(i + 1) ?? [];
      for (const m of played.children) {
        m.parent = null;
        next.push(m);
      }
      if (next.length) this.roots.set(i + 1, next);
      if (c.side === played) c = { ply: i + 1, side: null };
    });
    return c;
  }

  /** The moves from the branching point up to `m`. */
  path(m: SideMove): SideMove[] {
    const out: SideMove[] = [];
    for (let x: SideMove | null = m; x; x = x.parent) out.unshift(x);
    return out;
  }

  /** The game up to the branching point, then the side line up to `m`, as one line. */
  lineTo(m: SideMove): Line {
    const g = this.game();
    const path = this.path(m);
    const at = path[0].ply - 1;
    return { initialFen: g.initialFen, plies: [...g.plies.slice(0, at), ...path], fens: [...g.fens.slice(0, at + 1), ...path.map((p) => p.after)] };
  }

  /**
   * Makes sense of a position the site's own board shows that is not in the game: a known side
   * line, or one legal move on from where the user was, or from somewhere in the game.
   */
  locate(fen: string, last: Cursor): Cursor | null {
    const known: SideMove[] = [];
    const walk = (ms: SideMove[]) => ms.forEach((m) => (sameSpot(m.after, fen) && known.push(m), walk(m.children)));
    this.roots.forEach(walk);
    const near = known.find((m) => m.parent === last.side) ?? known[0];
    if (near) return { ply: near.ply, side: near };
    const n = this.game().fens.length;
    const plies = [...Array(n).keys()].sort((a, b) => Math.abs(a - last.ply) - Math.abs(b - last.ply));
    for (const from of [last, ...plies.map((ply) => ({ ply, side: null }))]) {
      const start = this.fenAt(from);
      if (start.split(' ')[1] === fen.split(' ')[1]) continue;
      const m = new Chess(start).moves({ verbose: true }).find((x) => sameSpot(x.after, fen));
      if (m) return this.play(from, m.lan);
    }
    return null;
  }

  save(): SavedSidelines {
    const pack = (ms: SideMove[]): Saved[] => ms.map((m) => [m.uci, pack(m.children)]);
    return Object.fromEntries([...this.roots].map(([ply, ms]) => [ply, pack(ms)]));
  }

  load(saved: SavedSidelines): void {
    const unpack = (from: Cursor, ms: Saved[]) => ms.forEach(([uci, rest]) => {
      const to = this.play(from, uci);
      if (to?.side) unpack(to, rest);
    });
    for (const [ply, ms] of Object.entries(saved)) if (Number(ply) < this.game().fens.length) unpack({ ply: Number(ply), side: null }, ms);
  }
}

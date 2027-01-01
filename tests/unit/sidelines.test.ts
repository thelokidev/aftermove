import { expect, test } from 'vitest';
import { annotatedPgn, buildReport } from '../../src/core/analysis';
import { buildLine, importPgn } from '../../src/core/game';
import { advice } from '../../src/core/insights';
import { withAlternative } from '../../src/engine/analyzer';
import { Sidelines, type Cursor } from '../../src/core/sidelines';

const at = (ply: number): Cursor => ({ ply, side: null });
const setup = (sans: string[]) => {
  const g = { line: buildLine(sans) };
  return { g, s: new Sidelines(() => g.line) };
};
const pgn = (g: { line: ReturnType<typeof buildLine> }, s: Sidelines) =>
  annotatedPgn({ Result: '*' }, g.line, buildReport(g.line, () => undefined), () => undefined, s.roots).split('\n\n')[1].trim();

test('the game never changes, and playing its own move is not a side line', () => {
  const { g, s } = setup(['e4', 'e5', 'Nf3']);
  expect(s.play(at(1), 'e7e5')).toEqual(at(2));
  expect(s.play(at(1), 'c7c5')!.side!.san).toBe('c5');
  expect(s.play(at(1), 'e7e4')).toBeNull();
  expect(g.line.plies.map((p) => p.san)).toEqual(['e4', 'e5', 'Nf3']);
});

test('exports nested lines in PGN order, and other programs can read it', () => {
  const { g, s } = setup(['e4', 'e5', 'Nf3']);
  const c5 = s.play(at(1), 'c7c5')!;
  const nf3 = s.play(c5, 'g1f3')!;
  s.play(nf3, 'd7d6');
  s.play(c5, 'b1c3');
  s.play(at(3), 'b8c6');
  const text = pgn(g, s);
  expect(text).toBe('1. e4 1... e5 ( 1... c5 2. Nf3 ( 2. Nc3 ) 2... d6 ) 2. Nf3 ( 2. Nf3 Nc6 ) *');
  expect(importPgn(text).sans).toEqual(['e4', 'e5', 'Nf3']);
});

test('finds where a position on the site\'s board belongs', () => {
  const { s } = setup(['e4', 'e5', 'Nf3']);
  const fen = buildLine(['e4', 'c5']).fens[2];
  const found = s.locate(fen, at(3))!;
  expect([found.ply, found.side!.san]).toEqual([2, 'c5']);
  expect(s.locate(fen, at(0))!.side).toBe(found.side);
  expect(s.locate('8/8/8/8/8/8/8/K1k5 w - - 0 1', at(0))).toBeNull();
});

test('a tried move that is then played in a live game joins the game', () => {
  const { g, s } = setup(['e4']);
  const e5 = s.play(at(1), 'e7e5')!;
  const f4 = s.play(e5, 'f2f4')!;
  g.line = buildLine(['e4', 'e5']);
  expect(s.settle(e5)).toEqual(at(2));
  expect(s.settle(f4)).toEqual(f4);
  expect(s.roots.get(1)).toBeUndefined();
  expect(s.roots.get(2)!.map((m) => [m.san, m.parent])).toEqual([['f4', null]]);
});

test('survives saving, and removal goes back to the branching point', () => {
  const { g, s } = setup(['e4', 'e5']);
  s.play(s.play(at(1), 'c7c5')!, 'g1f3');
  const copy = new Sidelines(() => g.line);
  copy.load(JSON.parse(JSON.stringify(s.save())));
  expect(copy.save()).toEqual(s.save());
  expect(copy.remove(copy.roots.get(1)![0])).toEqual(at(1));
  expect(copy.roots.size).toBe(0);
});

test('advice comes from the pattern of errors', () => {
  const line = buildLine(['f3', 'e5', 'g4', 'Qh4#']);
  const evals = [{ cp: 20 }, { cp: -60 }, { cp: -60 }, { mate: -1 }, { mated: 'w' as const, mate: 0 }];
  const pv = [['e2e4'], ['e7e5'], ['d2d4'], ['d8h4'], []];
  const r = buildReport(line, (f) => { const i = line.fens.indexOf(f); return { depth: 12, lines: [{ ...evals[i], pv: pv[i] }] }; });
  expect(r.moves[2]).toMatchObject({ quality: 'blunder', theme: 'mateAllowed' });
  expect(advice(r, 'w')[0]).toContain('Allowed a forced mate once');
  expect(advice(r, 'b')).toEqual(['No errors found in this game.']);
});

test('a deep single line keeps the alternative from the quick look', () => {
  const quick = { depth: 10, lines: [{ cp: 20, pv: ['e2e4'] }, { cp: 10, pv: ['d2d4'] }] };
  expect(withAlternative({ depth: 16, lines: [{ cp: 30, pv: ['d2d4'] }] }, quick).lines.map((l) => l.pv[0])).toEqual(['d2d4', 'e2e4']);
  expect(withAlternative({ depth: 16, lines: [{ cp: 30, pv: ['e2e4'] }] }, undefined).lines).toHaveLength(1);
});

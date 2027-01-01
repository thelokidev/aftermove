import { describe, expect, it } from 'vitest';
import { annotatedPgn, buildReport, cpToWin, gameAccuracy, moveAccuracy, reviewMove } from '../../src/core/analysis';
import { buildLine, findPly, importPgn, parseClocks, placement } from '../../src/core/game';
import { identifyOpening } from '../../src/core/openings';
import type { PositionEval } from '../../src/core/types';
import { parseInfo } from '../../src/engine/uci';
import { terminalEval } from '../../src/engine/analyzer';
import { outcomeFor, stateFromApi, type ApiGame } from '../../src/panel/games';
import { OPERA, OPERA_PGN } from '../fixtures/opera';

const game = buildLine(OPERA);
const ev = (cp: number, ...pvs: string[][]): PositionEval => ({ depth: 16, lines: pvs.map((pv, i) => ({ cp: cp - i * 5, pv })) });

describe('game model', () => {
  it('replays a full game', () => {
    expect(game.brokenAt).toBeUndefined();
    expect(game.fens).toHaveLength(34);
    expect(buildLine(['e4', 'e4']).brokenAt).toBe(1);
  });
  it('finds the ply from the board, resolving repetitions by closeness', () => {
    expect(findPly(game.fens, placement(game.fens[12]), 0)).toBe(12);
    const rep = buildLine(['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3']);
    const start = placement(rep.fens[0]);
    expect(findPly(rep.fens, start, 0)).toBe(0);
    expect(findPly(rep.fens, start, 3)).toBe(4);
    expect(findPly(rep.fens, start, 2)).toBe(4);
    expect(findPly(rep.fens, 'nonsense', 0)).toBeNull();
  });
  it('imports PGN', () => {
    expect(importPgn(OPERA_PGN)).toMatchObject({ sans: OPERA, headers: { Result: '1-0' } });
    expect(parseClocks('1. e4 { [%clk 0:02:59.9] } e5 { [%clk 1:00:01] }')).toEqual([179.9, 3601]);
  });
  it('names openings', () => {
    expect(identifyOpening(game.fens)).toMatchObject({ eco: 'C41' });
  });
});

describe('games from the Chess.com API', () => {
  const api: ApiGame = {
    url: 'https://www.chess.com/game/live/9', pgn: OPERA_PGN, rules: 'chess', time_class: 'blitz', time_control: '180+2', end_time: 1,
    white: { username: 'Morphy', rating: 2690, result: 'win' }, black: { username: 'Duke', rating: 2100, result: 'checkmated' },
  };
  it("opens from the user's side of the board", () => {
    expect(stateFromApi(api, 'duke')).toMatchObject({ role: 'finished', flipped: true, sans: OPERA, result: '1-0', gameId: api.url });
    expect(stateFromApi(api, 'morphy').flipped).toBe(false);
    expect(() => stateFromApi({ ...api, pgn: OPERA_PGN.replaceAll('1-0', '*') }, 'duke')).toThrow('no final result');
  });
  it('tells wins, losses and draws apart', () => {
    expect(outcomeFor(api, 'MORPHY')).toBe('win');
    expect(outcomeFor(api, 'duke')).toBe('loss');
    expect(outcomeFor({ ...api, white: { ...api.white, result: 'agreed' }, black: { ...api.black, result: 'agreed' } }, 'duke')).toBe('draw');
  });
});

describe('scoring', () => {
  it('follows the published curves', () => {
    expect(cpToWin(0)).toBe(50);
    expect(cpToWin(100)).toBeCloseTo(59.1, 1);
    expect(moveAccuracy(50, 60)).toBe(100);
    expect(moveAccuracy(80, 40)).toBeLessThan(20);
    expect(gameAccuracy([50, 50, 50], [{ index: 0, accuracy: 100 }, { index: 1, accuracy: 100 }])).toBeCloseTo(100);
  });
  it('flags a blunder and says what it costs', () => {
    const g = buildLine(['e4', 'e5', 'Qh5', 'Ke7']);
    const m = reviewMove(g, 3, ev(20, ['b8c6'], ['d8e7']), { depth: 16, lines: [{ mate: 1, pv: ['h5e5'] }] }, null);
    expect(m.quality).toBe('blunder');
    expect(m.comment).toContain('Allows mate in 1, starting with Qxe5#');
    expect(m.bestSan).toBe('Nc6');
  });
  it('spots a sound sacrifice', () => {
    // 16. Qb8+ gives the queen for mate; a quieter win is close enough to matter.
    const m = reviewMove(game, 30, { depth: 16, lines: [{ mate: 2, pv: ['b3b8'] }, { cp: 300, pv: ['b3b4'] }] }, { depth: 16, lines: [{ mate: 1, pv: ['d7b8', 'd1d8'] }] }, null);
    expect(m.san).toBe('Qb8+');
    expect(m.quality).toBe('brilliant');
  });
  it('never charges the engine move for search noise', () => {
    const m = reviewMove(game, 20, ev(200, ['c4b5']), ev(120, ['b8d7']), null);
    expect(m).toMatchObject({ quality: 'best', cpLoss: 0, accuracy: 100 });
  });
  it('handles partial evaluations and mate on the board', () => {
    const r = buildReport(game, () => undefined);
    expect(r.white.accuracy).toBeNull();
    expect(terminalEval(game.fens.at(-1)!)?.lines[0].mated).toBe('b');
  });
  it('exports PGN that reads back to the same moves', () => {
    const evalOf = (f: string) => terminalEval(f) ?? ev(30, ['a1a1']);
    const text = annotatedPgn({ White: 'A "x"', Black: 'B', Result: '1-0' }, game, buildReport(game, evalOf), evalOf);
    expect(importPgn(text).sans).toEqual(OPERA);
    expect(text).toContain('[%eval 0.30]');
  });
});

describe('UCI', () => {
  it("converts scores to White's view", () => {
    expect(parseInfo('info depth 10 seldepth 12 multipv 2 score cp 35 nodes 1 pv e7e5 g1f3', false)).toEqual({ depth: 10, index: 1, line: { cp: -35, pv: ['e7e5', 'g1f3'] } });
    expect(parseInfo('info depth 10 score mate -3 pv e7e5', true)?.line.mate).toBe(-3);
    expect(parseInfo('info depth 10 score cp 35 lowerbound pv e2e4', true)).toBeNull();
  });
});

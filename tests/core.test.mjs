import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseGame,
  readScore,
  stats,
  annotated,
  archiveUrl,
  display,
  variation,
  rate,
  limit,
} from '../src/core.ts'
import sample from '../src/sample.json' with { type: 'json' }
import scores from '../src/scores.json' with { type: 'json' }
import manifest from '../static/manifest.json' with { type: 'json' }
import { gameKey, validRequest } from '../src/routes.ts'

const mate =
  '[Event "Live Chess"]\n[Site "Chess.com"]\n[White "Cat"]\n[Black "Dog"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
const game = parseGame(sample)
test('current and legacy URLs resolve to the same game while unrelated routes are ignored', () => {
  for (const path of [
    '/game/123',
    '/game/live/123',
    '/analysis/game/123/analysis',
    '/analysis/game/live/123/review?move=1',
  ])
    assert.equal(gameKey('https://www.chess.com' + path), 'live.123')
  assert.equal(gameKey('https://www.chess.com/game/daily/123'), 'daily.123')
  for (const path of [
    'https://www.chess.com.fake.com/game/123',
    'https://www.chess.com/game/computer/123',
    'http://www.chess.com/game/123',
    'https://www.chess.com/game/123abc',
  ])
    assert.equal(gameKey(path), '')
  assert.equal(validRequest({ game: 'live.123', player: '../Cat', month: '' }), false)
})
test('only top-level Chess.com game routes launch reviews, no general browser permissions', () => {
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual(manifest.host_permissions, ['https://api.chess.com/*'])
  for (const key of ['permissions', 'externally_connectable', 'web_accessible_resources'])
    assert.equal(manifest[key], undefined)
  const [script] = manifest.content_scripts
  assert.equal(script.all_frames, false)
  assert.deepEqual(script.js, ['button.js'])
  assert.ok(
    script.matches.every((rule) =>
      /^https:\/\/www\.chess\.com\/(?:analysis\/game\/|game\/|daily\/game\/|play\/online)/.test(rule),
    ),
  )
})
test('single finished game boundary', () => {
  for (const input of [
    '',
    sample.replace('Chess.com', 'Chess.com.example'),
    sample.replaceAll('1-0', '*'),
    sample.replace('1-0', '0-1'),
    sample.replace('1. e4', '1. e6'),
    sample + '\n\n' + mate,
    '[Variant "Chess960"]\n' + sample,
    '[FEN "empty"]\n' + sample,
    ' '.repeat(limit + 1),
    mate.replaceAll('0-1', '1-0'),
    mate.replace('1. f3', '1. --'),
  ])
    assert.throws(() => parseGame(input))
})
test('handles clocks, castling, en passant and promotions', () => {
  assert.equal(game.clocks[42], '0:05:34')
  assert.equal(game.moves[10].san, 'O-O')
  const moves = (m) => parseGame(mate.split('1. f3')[0] + m + ' 0-1').moves
  assert.equal(moves('1. e4 a6 2. e5 d5 3. exd6').at(-1).captured, 'p')
  assert.equal(moves('1. a4 h5 2. a5 h4 3. a6 h3 4. axb7 hxg2 5. bxa8=Q').at(-1).promotion, 'q')
})
test('result and terminal positions', () => {
  assert.deepEqual(parseGame(mate).terminal, { cp: -10000, mate: 0, pv: [] })
  assert.equal(
    parseGame(
      mate
        .replaceAll('0-1', '1/2-1/2')
        .replace('1. f3 e5 2. g4 Qh4#', '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8'),
    ).terminal.cp,
    0,
  )
  assert.equal(game.terminal, undefined)
})
test('UCI scores are White-relative, bounded estimates are ignored', () => {
  assert.deepEqual(readScore('info depth 10 score cp 123 nodes 80 pv e7e5 g1f3', 1), {
    cp: -123,
    pv: ['e7e5', 'g1f3'],
  })
  assert.equal(display(readScore('info depth 9 score mate -4 nodes 70 pv f2f3', 1)), 'M4')
  assert.equal(readScore('info depth 11 score cp 313 lowerbound nodes 9 pv h2h3', 0), undefined)
})
test('mistakes on either side, matches, and mate', () => {
  const losing = { cp: -950, pv: [] },
    even = { cp: 0, pv: [] }
  assert.equal(rate(game.moves[0], even, losing).grade, 5)
  assert.equal(rate(game.moves[1], losing, even).grade, 5)
  assert.equal(rate(game.moves[0], { cp: 0, pv: ['e2e4'] }, losing).grade, 0)
  assert.equal(rate(parseGame(mate).moves.at(-1), even, losing).grade, 0)
})
test('sample has a full, legal engine line for each played move', () => {
  assert.equal(game.moves.length + 1, scores.length)
  game.moves.forEach((m, i) => assert.equal(variation(m.before, scores[i]).length, scores[i].pv.length))
  const summary = stats(game, scores)
  assert.ok(summary.keys.includes(43))
  assert.ok(summary.accuracy.every((a) => +a >= 0 && +a <= 100))
  assert.deepEqual(stats(game, []).keys, [])
})
test('annotated PGN round trip', () => {
  const output = annotated(game, scores)
  assert.match(output, /Best: Nxe5/)
  assert.equal(parseGame(output).moves.at(-1).after, game.moves.at(-1).after)
})
test('archive lookup fixes the host and validates the path', () => {
  assert.equal(archiveUrl(' Cat_1 ', '2026-01'), 'https://api.chess.com/pub/player/cat_1/games/2026/01')
  for (const s of ['a/b', 'a?b', '../', 'https://bad.com', ''])
    assert.throws(() => archiveUrl(s, '2026-01'))
  assert.throws(() => archiveUrl('cat', '2025-14'))
})

test('book lines, exceptional moves and missed chances use consistent export labels', () => {
  const at = (cp, pv = [], second) => ({ cp, pv, second })
  assert.equal(stats(game, [at(0), at(0)]).grades[1], 8)
  const g = parseGame(mate)
  assert.equal(stats(g, [at(250), at(0)]).grades[1], 9)
  const line = parseGame(mate.replace('1. f3 e5 2. g4 Qh4#', '1. a4 e5 2. Nf3 Nc6 3. Nxe5'))
  const values = [at(0), at(0), at(0), at(0), at(100, ['f3e5'], -100), at(80, ['c6e5', 'd2d4'])]
  assert.equal(stats(line, values).grades[5], 6)
  assert.match(annotated(line, values), /Brilliant/)
  values[5] = at(80)
  assert.equal(stats(line, values).grades[5], 7)
  values[4].second = 99
  assert.equal(stats(line, values).grades[5], 0)
})

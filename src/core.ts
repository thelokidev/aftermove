import openings from './openings.json' with { type: 'json' }
import { Chess, DEFAULT_POSITION, type Move } from 'chess.js'

export type Score = {
  second?: number
  cp: number
  mate?: number
  pv: string[]
}
export type Game = {
  headers: Record<string, string>
  moves: Move[]
  clocks: (string | undefined)[]
  terminal?: Score
}
export const limit = 256 * 1024
export function parseGame(input: string): Game {
  const pgn = input.trim()
  if (input.length > limit || new TextEncoder().encode(input).length > limit)
    throw Error('Choose a single game smaller than 256 KB.')
  if (!pgn) throw Error('Paste a finished Chess.com game first.')
  const tag = (key: string) => pgn.match(new RegExp('^\\[' + key + '\\s+"([^"]*)"\\s*\\]', 'mi'))?.[1]
  if (!/^(https?:\/\/)?(www\.)?chess\.com(\/.*)?$/i.test(tag('Site') ?? ''))
    throw Error('Use a Chess.com export with its original Site header.')
  const result = tag('Result')
  if (
    !result ||
    !['1-0', '0-1', '1/2-1/2'].includes(result) ||
    pgn.split(/\s+/).at(-1) !== result ||
    /in progress|unterminated|abandon(?:ed)? before/i.test(tag('Termination') ?? '')
  )
    throw Error('Only finished games with a matching final result can be reviewed.')
  if ((pgn.match(/^\[Result\s/gim) ?? []).length !== 1) throw Error('Import just one game at a time.')
  if (
    (tag('FEN') && tag('FEN') !== DEFAULT_POSITION) ||
    !/^(standard|chess|normal)$/i.test(tag('Variant') ?? 'standard')
  )
    throw Error('Only standard chess from the initial position is supported.')
  const chess = new Chess()
  try {
    chess.loadPgn(pgn)
  } catch {
    throw Error(
      'The moves could not be read. Export a single original PGN without analysis and try again.',
    )
  }
  const headers = chess.getHeaders()
  if (
    !['White', 'Black', 'Site', 'Result'].every((k) => headers[k] === tag(k)) ||
    ['White', 'Black'].some((k) => !headers[k]?.trim() || headers[k] === '?' || headers[k].length > 80)
  )
    throw Error('Use the original Chess.com headers including both player names.')
  const moves = chess.history({ verbose: true })
  if (
    !moves.length ||
    moves.length > 1000 ||
    moves[0].before !== DEFAULT_POSITION ||
    moves.some((m) => m.san === '--') ||
    headers.Result !== result ||
    !headers.White ||
    !headers.Black
  )
    throw Error('Expected one standard game with player names and 1 to 1,000 half-moves.')
  const checkmate = chess.isCheckmate()
  if (
    (checkmate && (chess.turn() === 'w' ? '0-1' : '1-0') !== result) ||
    ((chess.isStalemate() || chess.isInsufficientMaterial()) && result !== '1/2-1/2')
  )
    throw Error('The result does not match the final position.')
  const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]))
  const clocks = moves.map(
    (m) => comments.get(m.after)?.match(/\[%clk (\d+:\d\d:\d\d)(?:\.\d+)?\]/)?.[1],
  )
  const terminal = checkmate
    ? { cp: chess.turn() === 'w' ? -10000 : 10000, mate: 0, pv: [] }
    : chess.isDraw() && result === '1/2-1/2'
      ? { cp: 0, pv: [] }
      : undefined
  return { headers, moves, clocks, terminal }
}

export function archiveUrl(name: string, month: string) {
  if (!/^[a-z0-9_-]{1,50}$/i.test(name.trim()) || !/^\d{4}-(0[1-9]|1[012])$/.test(month))
    throw Error('Enter a Chess.com username and a valid month.')
  return (
    'https://api.chess.com/pub/player/' + name.trim().toLowerCase() + '/games/' + month.replace('-', '/')
  )
}
export type Archive = {
  url: string
  pgn: string
  rules: string
  end_time: number
  time_class: string
  white: { username: string; result: string }
  black: { username: string; result: string }
}
export async function fetchGames(name: string, month: string, signal: AbortSignal): Promise<Archive[]> {
  const url = archiveUrl(name, month)
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (response.status === 429)
    throw Error('Chess.com is rate limiting requests. Wait a few minutes or import a PGN.')
  if (response.status === 404 || response.status === 410)
    throw Error('No archive found. Check the username and month.')
  if (!response.ok || !response.headers.get('content-type')?.includes('json'))
    throw Error('The archive is unavailable. Try again later or use a downloaded PGN.')
  const data = await response.json()
  if (!Array.isArray(data?.games)) throw Error('Unexpected archive format. Try the PGN option.')
  return data.games
    .filter(
      (g: Archive) =>
        g?.rules === 'chess' &&
        typeof g.pgn === 'string' &&
        Number.isFinite(g.end_time) &&
        g.end_time > 0 &&
        g.end_time <= Date.now() / 1000 &&
        typeof g.white?.username === 'string' &&
        typeof g.black?.username === 'string' &&
        typeof g.time_class === 'string' &&
        g.white.result &&
        g.black.result &&
        ![g.white.result, g.black.result].includes('in_progress'),
    )
    .sort((a: Archive, b: Archive) => b.end_time - a.end_time)
}
export function readScore(line: string, ply: number): Score | undefined {
  const parts = line.match(/\bscore (cp|mate) (-?\d+) .*?\bpv ((?:[a-h][1-8][a-h][1-8][nbrq]?\s*)+)/)
  if (!parts || /upperbound|lowerbound/.test(line)) return
  const n = Number(parts[2]) * (ply % 2 ? -1 : 1)
  const pv = parts[3].trim().split(/\s+/).slice(0, 8)
  return parts[1] === 'cp' ? { cp: n, pv } : { cp: Math.sign(n) * 10000, mate: n, pv }
}
export function display(e?: Score) {
  if (!e) return '—'
  if (e.mate === 0) return '#'
  if (e.mate) return (e.mate < 0 ? '−' : '') + 'M' + Math.abs(e.mate)
  return (e.cp > 0 ? '+' : '') + (e.cp / 100).toFixed(2)
}
export const chance = (cp: number) => 1 / (1 + Math.exp(-cp / 275))
export const labels = [
  'Best',
  'Excellent',
  'Good',
  'Inaccuracy',
  'Mistake',
  'Blunder',
  'Brilliant',
  'Great',
  'Book',
  'Miss',
] as const
export const negative = (grade: number) => (grade >= 3 && grade <= 5) || grade === 9
const book = new Set<string>()
for (const line of openings) {
  let prefix = ''
  for (const san of line.split(' ')) {
    prefix = prefix ? prefix + ' ' + san : san
    book.add(prefix)
  }
}
const material = { k: 0, q: 9, r: 5, b: 3, n: 3, p: 1 }
function exceptional(m: Move, a: Score, b: Score) {
  const dir = m.color === 'w' ? 1 : -1
  const gap = a.second === undefined ? 0 : dir * (chance(a.cp) - chance(a.second))
  if (gap < 0.1 || dir * b.cp < -60 || m.san.endsWith('#')) return 0
  // Require a concrete sacrifice in the engine reply and exclude immediate material recovery.
  if (material[m.piece] >= 3 && b.pv[0]?.slice(2, 4) === m.to && dir * a.cp < 500) {
    const [take, reply] = variation(m.after, b)
    const cost =
      material[m.piece] -
      (m.captured ? material[m.captured] : 0) -
      (reply?.captured ? material[reply.captured] : 0)
    if (take?.captured === m.piece && reply && cost >= 2) return 6
  }
  return 7
}
export function rate(m: Move, before: Score, after: Score) {
  if (before.pv[0] === m.lan || m.san.endsWith('#')) return { grade: 0, loss: 0 }
  const loss = Math.max(0, (chance(before.cp) - chance(after.cp)) * (m.color === 'w' ? 1 : -1))
  return {
    grade: loss >= 0.23 ? 5 : loss >= 0.12 ? 4 : loss >= 0.055 ? 3 : loss >= 0.021 ? 2 : 1,
    loss,
  }
}
export function stats(game: Game, scores: Score[]) {
  const totals = [0, 0],
    counts = [0, 0],
    keys: number[] = []
  const grades: number[] = []
  let opening = ''
  game.moves.slice(0, Math.max(0, scores.length - 1)).forEach((m, i) => {
    const { grade, loss } = rate(m, scores[i], scores[i + 1])
    totals[i % 2] += 100 * Math.exp(-5 * loss)
    counts[i % 2]++
    if (i < 24) opening += (i ? ' ' : '') + m.san
    const dir = m.color === 'w' ? 1 : -1
    const before = scores[i],
      after = scores[i + 1]
    const miss = grade >= 4 && before.cp * dir >= 180 && after.cp * dir <= 60 && after.cp * dir >= -100
    grades[i + 1] =
      i < 24 && grade < 3 && book.has(opening)
        ? 8
        : grade === 0
          ? exceptional(m, before, after)
          : miss
            ? 9
            : grade
    if (negative(grades[i + 1])) keys.push(i + 1)
  })
  return {
    grades,
    keys,
    accuracy: counts.map((n, i) => (n ? (totals[i] / n).toFixed(1) : '—')),
  }
}
export function variation(fen: string, score?: Score) {
  const board = new Chess(fen)
  const line: Move[] = []
  for (const uci of score?.pv ?? []) {
    try {
      line.push(board.move(uci))
    } catch {
      break
    }
  }
  return line
}
export const prefix = (ply: number) => Math.ceil(ply / 2) + (ply % 2 ? '.' : '...')
export function annotated(game: Game, scores: Score[]) {
  const c = new Chess()
  for (const [key, value] of Object.entries(game.headers)) {
    if (/^[a-zA-Z]\w*$/.test(key) && !['FEN', 'SetUp'].includes(key))
      c.setHeader(key, value.replace(/["\\\r\n]/g, ''))
  }
  c.setHeader('Annotator', 'Aftermove with Stockfish 19 Lite')
  const { grades } = stats(game, scores)
  game.moves.forEach((m, i) => {
    c.move(m.san)
    const score = scores[i + 1]
    if (!score) return
    const grade = grades[i + 1]
    const best = scores[i].pv[0] !== m.lan ? variation(m.before, scores[i])[0]?.san : null
    const clock = game.clocks[i]
    const evaluation = score.mate !== undefined ? '#' + score.mate : (score.cp / 100).toFixed(2)
    c.setComment(
      (clock ? '[%clk ' + clock + '] ' : '') +
        '[%eval ' +
        evaluation +
        '] ' +
        labels[grade] +
        (best ? '. Best: ' + best : ''),
    )
  })
  return c.pgn({ maxWidth: 90 })
}

import { readScore, type Game, type Score } from './core.ts'

export const engineFile = 'stockfish-19-lite-single.js'
export function analyze(
  game: Game,
  depth: number,
  existing: Score[],
  worker: Worker,
  report: (scores: Score[]) => void,
  failed: () => void,
) {
  const scores = existing.slice()
  let latest: Score | undefined
  let timer: ReturnType<typeof setTimeout>
  let closed = false
  function stop() {
    closed = true
    clearTimeout(timer)
    worker.terminate()
  }
  function fail() {
    if (!closed) {
      stop()
      failed()
    }
  }
  function reset() {
    clearTimeout(timer)
    timer = setTimeout(fail, 60000)
  }
  function send(text: string) {
    worker.postMessage(text)
  }
  function next() {
    latest = undefined
    if (scores.length === game.moves.length && game.terminal) scores.push(game.terminal)
    report(scores.slice())
    if (scores.length > game.moves.length) {
      stop()
      return
    }
    reset()
    const moves = game.moves
      .slice(0, scores.length)
      .map((m) => m.lan)
      .join(' ')
    send('position startpos' + (moves ? ' moves ' + moves : ''))
    send('go depth ' + depth)
  }
  worker.onerror = fail
  worker.onmessage = ({ data }) => {
    if (closed || typeof data !== 'string') return
    if (data === 'uciok') {
      send('setoption name MultiPV value 2')
      send('ucinewgame')
      send('isready')
    } else if (data === 'readyok') next()
    else if (data.startsWith('info depth')) {
      const score = readScore(data, scores.length)
      if (score && data.includes(' multipv 2 ')) {
        if (latest) latest.second = score.cp
      } else if (score) latest = score
    } else if (data.startsWith('bestmove ')) {
      if (!latest) {
        fail()
        return
      }
      scores.push(latest)
      next()
    }
  }
  reset()
  send('uci')
  return stop
}

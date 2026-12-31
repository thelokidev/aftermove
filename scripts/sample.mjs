import { Chess } from 'chess.js'
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
const c = new Chess()
c.loadPgn(
  '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 6. O-O O-O 7. Re1 a6 8. Bb3 Ba7 9. h3 h6 10. Nbd2 Be6 11. Bc2 d5 12. exd5 Qxd5',
)
const moves = c.history({ verbose: true }).map((x) => x.lan)
let lines = []
const require = createRequire(import.meta.url)
const sf = require('stockfish')('lite-single', (line) => {
  if (line.startsWith('info depth') && line.includes(' pv ')) {
    const match = line.match(/multipv (\d+) score (cp|mate) (-?\d+).* pv (\w+)/)
    if (match)
      lines[match[1] - 1] = [match[4], match[2] == 'mate' ? Math.sign(+match[3]) * 10000 : +match[3]]
  }
  if (line.startsWith('bestmove')) {
    let n = moves.length
    const idx = { 25: 4, 28: 3, 33: 5, 37: 3, 41: 6, 42: 6, 45: 5, 49: 4, 53: 5, 61: 6 }[n] || 0
    const [mv, val] = lines[idx] || lines[0]
    const m = c.move(mv)
    console.log(n + 1, m.san, lines[0][1], val)
    moves.push(m.lan)
    if (c.isGameOver() || n >= 69 || (n > 42 && Math.abs(val) > 500)) {
      let result = (c.turn() === 'w' ? -val : val) > 0 ? '1-0' : '0-1'
      if (c.isDraw()) result = '1/2-1/2'
      let time = [600, 600]
      let pgn =
        '[Event "Aftermove sample"]\n[Site "Chess.com"]\n[Date "2026.02.14"]\n[White "KingsideKai"]\n[Black "NightRook"]\n[Result "' +
        result +
        '"]\n[WhiteElo "1842"]\n[BlackElo "1816"]\n[TimeControl "600"]\n[Opening "Italian Game"]\n[Termination "' +
        (c.isCheckmate() ? 'Checkmate' : 'Resignation') +
        '"]\n\n'
      pgn +=
        c
          .history()
          .map((san, i) => {
            time[i % 2] -= i < 11 ? 1 + (i % 4) : 4 + ((i * 31) % 23)
            const t = time[i % 2]
            return (
              (i % 2 ? '' : i / 2 + 1 + '. ') +
              san +
              ' {[%clk 0:' +
              String(Math.floor(t / 60)).padStart(2, '0') +
              ':' +
              String(t % 60).padStart(2, '0') +
              ']}'
            )
          })
          .join(' ') +
        ' ' +
        result
      writeFileSync('src/sample.json', JSON.stringify(pgn))
      process.exit()
    }
    go()
  }
})
function go() {
  lines = []
  sf.processCommand('position startpos moves ' + moves.join(' '))
  sf.processCommand('go depth 7')
}
sf.processCommand('setoption name MultiPV value 7')
go()

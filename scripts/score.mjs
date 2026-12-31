import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { writeFileSync } from 'node:fs'
import { parseGame, stats, display, variation } from '../src/core.ts'
import { analyze, engineFile } from '../src/engine.ts'
import sample from '../src/sample.json' with { type: 'json' }
const game = parseGame(sample)
const child = spawn(process.execPath, ['node_modules/stockfish/bin/' + engineFile])
const worker = {
  postMessage(line) {
    child.stdin.write(line + '\n')
  },
  terminate() {
    child.kill()
  },
}
createInterface({ input: child.stdout }).on('line', (data) => worker.onmessage({ data }))
analyze(
  game,
  12,
  [],
  worker,
  (scores) => {
    if (scores.length <= game.moves.length) return
    const { grades, keys, accuracy } = stats(game, scores)
    console.log(accuracy, keys)
    console.log(
      game.moves
        .map((m, i) =>
          [
            i + 1,
            m.san,
            grades[i + 1],
            display(scores[i + 1]),
            variation(m.before, scores[i])[0]?.san,
          ].join(' '),
        )
        .join('\n'),
    )
    writeFileSync('src/scores.json', JSON.stringify(scores))
  },
  () => {
    throw Error('Engine failed')
  },
)

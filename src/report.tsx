import { useState, useRef, useEffect } from 'react'
import {
  Copy,
  Check,
  AlertCircle,
  Star,
  BookOpen,
  ChevronRight,
  ChevronLeft,
  Download,
  Timer,
  X,
  ChartNoAxesCombined,
} from 'lucide-react'
import { type Game, type Score, display, negative, labels, prefix, stats, variation } from './core.ts'
import { Badge, IconButton } from './board.tsx'
type Props = {
  game: Game
  scores: Score[]
  ply: number
  go: (i: number) => void
  summary: ReturnType<typeof stats>
}
function Graph({ game, scores, ply, go, summary }: Props) {
  const [hover, setHover] = useState<number>()
  const len = game.moves.length
  const x = (i: number) => (i * 400) / len
  const y = (i: number) => 50 - 45 * Math.tanh((scores[i]?.cp ?? 0) / 320)
  const path = scores.map((_, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(i)).join(' ')
  const cursor = hover ?? ply
  return (
    <div className="graph">
      <svg preserveAspectRatio="none" viewBox="0 0 400 100" aria-hidden="true">
        {scores.length > 0 && (
          <>
            <path d={path + ' V0 H0Z'} fill="#151619" />
            <path d={path + ' V100 H0Z'} fill="#f9fafb" />
          </>
        )}
        {[1, 2, 3, 4].map((i) => (
          <path key={i} d={'M' + i * 80 + ' 0v100'} className="gridline" />
        ))}
        <path d="M0 50H400" className="zero" />
        {scores.length > 0 && (
          <>
            <path d={path} className="curve" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      {summary.keys.map((i) => (
        <span
          key={i}
          className={'dot g' + summary.grades[i]}
          style={{ left: x(i) / 4 + '%', top: y(i) + '%' }}
        />
      ))}
      <div className="cursor" style={{ left: x(cursor) / 4 + '%' }}>
        {scores[cursor] && <i style={{ top: y(cursor) + '%' }} />}
      </div>
      {hover !== undefined && (
        <div className="tooltip" style={{ left: Math.min(84, Math.max(16, x(hover) / 4)) + '%' }}>
          {hover ? prefix(hover) + game.moves[hover - 1].san : 'Start'} · {display(scores[hover])}
        </div>
      )}
      <input
        aria-label="Jump to position"
        type="range"
        min="0"
        max={len}
        value={ply}
        onChange={(e) => go(+e.target.value)}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          setHover(Math.max(0, Math.min(len, Math.round(((e.clientX - rect.left) / rect.width) * len))))
        }}
        onPointerLeave={() => setHover(undefined)}
      />
    </div>
  )
}
function opening(game: Game) {
  const h = game.headers
  const book = h.ECOUrl?.split('/openings/')[1]?.replace(/-/g, ' ').split(/\s+\d/)[0]
  return h.Opening || book || h.ECO || 'Standard chess'
}
export function Summary(
  props: Props & {
    pgn: string
    sample: boolean
    download: () => void
    about: (player: number) => void
  },
) {
  const { game, summary, sample, download, about } = props
  const [copy, setCopy] = useState(0)
  const h = game.headers
  const [base, inc] = h.TimeControl?.replace(/^1\//, '').split('+') ?? []
  return (
    <section className="card summary">
      <div className="row title">
        <h1>Game summary</h1>
        {sample && <small className="chip">Sample game</small>}
        <div className="grow" />
        <IconButton
          label={['Copy original PGN', 'PGN copied', 'Copy blocked • retry'][copy]}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(props.pgn)
              setCopy(1)
            } catch {
              setCopy(2)
            }
            setTimeout(() => setCopy(0), 2000)
          }}
        >
          {copy === 1 ? <Check /> : copy === 2 ? <AlertCircle /> : <Copy />}
        </IconButton>
        <IconButton
          label="Export annotated PGN"
          disabled={props.scores.length <= game.moves.length}
          onClick={download}
        >
          <Download />
        </IconButton>
      </div>
      <div className="meta row">
        <BookOpen />
        <span title={opening(game)}>{opening(game)}</span>
        <i />
        {+base > 0 && (
          <>
            <Timer />
            {+base >= 86400
              ? +base / 86400 + 'd'
              : (+base / 60).toFixed(+base % 60 ? 1 : 0) + '+' + (inc ?? '0')}
            <i />
          </>
        )}
        <b title={h.Termination}>{h.Result === '1/2-1/2' ? '½ – ½' : h.Result.replace('-', ' – ')}</b>
      </div>
      <div className="accuracy">
        {['White', 'Black'].map((side, i) => (
          <button onClick={() => about(i)} key={side} title="View move breakdown">
            <div className="row">
              <span className={'swatch ' + side} />
              <strong>{h[side]}</strong>
            </div>
            <div className="row">
              <b>{summary.accuracy[i]}</b> <span>Accuracy</span>
            </div>
          </button>
        ))}
      </div>
      <Graph {...props} />
      <div className="scale row">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i}>{i ? Math.ceil((game.moves.length * i) / 10) : 'Start'}</span>
        ))}
      </div>
    </section>
  )
}

const names: Record<string, string> = {
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn',
  k: 'king',
}
export function MovePanel({
  game,
  summary,
  scores,
  ply,
  go,
  preview,
  setPreview,
}: Props & {
  preview: number
  setPreview: (n: number) => void
}) {
  const [keysOnly, setKeysOnly] = useState(false)
  const current = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!list.current) return
    if (!ply) list.current.scrollTop = 0
    else if (current.current)
      list.current.scrollTop = current.current.offsetTop - list.current.clientHeight / 2 + 17
  }, [ply, keysOnly, game, summary.keys.length, preview])
  const m = game.moves[ply - 1]
  const prev = scores[ply - 1],
    score = scores[ply],
    grade = summary.grades[ply]
  const line = m ? variation(m.before, prev) : []
  const best = line[0]
  const alt = best && best.lan !== m.lan
  const response = score && m ? variation(m.after, score)[0] : null
  const color = m?.color === 'w' ? 'Black' : 'White'
  const note = !ply
    ? 'Select a move or play through the game to begin.'
    : !score
      ? 'This move has not been evaluated yet.'
      : m.san.endsWith('#')
        ? 'Checkmate. The king has no escape.'
        : grade === 8
          ? 'This move follows a known opening line.'
          : grade === 6
            ? 'A sound sacrifice. The engine gives up material to preserve the position.'
            : grade === 7
              ? 'The strongest move stands out clearly from the next choice.'
              : grade === 9
                ? 'A winning opportunity slipped away. Compare the engine line.'
                : response && negative(grade) && response.san.endsWith('#')
                  ? color + ' can deliver mate with ' + response.san + '.'
                  : negative(grade) && score.mate && Math.sign(score.mate) === (m.color === 'w' ? -1 : 1)
                    ? color + ' can force mate in ' + Math.abs(score.mate) + '.'
                    : negative(grade) && prev.mate && Math.sign(prev.mate) === (m.color === 'w' ? 1 : -1)
                      ? 'The forced mate slips away.'
                      : negative(grade) && response?.captured
                        ? color +
                          ' can now take the ' +
                          names[response.captured] +
                          ' on ' +
                          response.to +
                          '.'
                        : negative(grade) && best?.captured
                          ? 'The ' +
                            names[best.piece] +
                            ' could have taken the ' +
                            names[best.captured] +
                            ' on ' +
                            best.to +
                            '.'
                          : negative(grade) && response
                            ? color + ' can respond with ' + response.san + ' to improve the position.'
                            : grade === 0
                              ? 'This matches the engine’s first choice.'
                              : grade === 1
                                ? 'A strong alternative to the engine’s first choice.'
                                : 'A playable move, with a slightly stronger option.'
  function cell(i: number) {
    const move = game.moves[i - 1]
    if (!move) return <div />
    return (
      <button
        key={i}
        ref={i === ply ? current : null}
        className={'cell' + (ply === i ? ' selected' : '')}
        onClick={() => go(i)}
        aria-current={ply === i ? 'step' : undefined}
      >
        {keysOnly && <span>{prefix(i)}</span>}
        <b>{move.san}</b>
        <Badge value={summary.grades[i]} />
        <span className="grow" />
        <span>{display(scores[i])}</span>
      </button>
    )
  }
  return (
    <section className="card moves">
      <div className="tabs row">
        <button aria-pressed={!keysOnly} onClick={() => setKeysOnly(false)}>
          Moves
        </button>
        <button aria-pressed={keysOnly} onClick={() => setKeysOnly(true)}>
          Key moments <small>{summary.keys.length}</small>
        </button>
        <div className="grow" />
        <span className="counter">
          {ply} / {game.moves.length}
        </span>
      </div>
      <div className="feedback" aria-live="polite">
        {preview >= 0 ? (
          <>
            <div className="row">
              <ChartNoAxesCombined className="purple" size={18} />
              <strong>Engine line</strong>
              <div className="grow" />
              <IconButton label="Return to game" onClick={() => setPreview(-1)}>
                <X />
              </IconButton>
            </div>
            <div className="line row">
              <IconButton
                label="Previous in line"
                disabled={!preview}
                onClick={() => setPreview(preview - 1)}
              >
                <ChevronLeft />
              </IconButton>
              <div>
                {line.map((v, i) => (
                  <button aria-pressed={preview === i} key={i} onClick={() => setPreview(i)}>
                    {v.san}
                  </button>
                ))}
              </div>
              <IconButton
                label="Next in line"
                disabled={preview === line.length - 1}
                onClick={() => setPreview(preview + 1)}
              >
                <ChevronRight />
              </IconButton>
            </div>
          </>
        ) : (
          <>
            <div className="row verdict">
              {ply > 0 && <Badge value={grade} />}
              <strong>{ply ? prefix(ply) + ' ' + m.san : 'Starting position'}</strong>
              <b className={'tone g' + grade}>{labels[grade]}</b>
              <div className="grow" />
              {prev && score && (
                <span>
                  {display(prev)} <span>→</span> <b>{display(score)}</b>
                </span>
              )}
            </div>
            <p>{note}</p>
            {!ply && (
              <button className="link" onClick={() => go(summary.keys[0] ?? 1)}>
                {summary.keys.length ? 'First key moment' : 'View first move'} <ChevronRight size={15} />
              </button>
            )}
            {best && score && (
              <div className="row suggestion">
                {alt ? (
                  <>
                    <Star size={14} fill="currentColor" />
                    Best move <strong>{best.san}</strong>
                  </>
                ) : (
                  <span>Stockfish 19 Lite</span>
                )}
                <div className="grow" />
                <button onClick={() => setPreview(0)}>
                  Show line <ChevronRight size={15} />
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <div className="list" ref={list}>
        {keysOnly ? (
          summary.keys.length ? (
            summary.keys.map(cell)
          ) : (
            <p className="empty">No major swings found so far.</p>
          )
        ) : (
          game.moves.map((_, i) =>
            i % 2 ? null : (
              <div className="pair" key={i}>
                <span>{i / 2 + 1}.</span>
                {cell(i + 1)}
                {cell(i + 2)}
              </div>
            ),
          )
        )}
      </div>
    </section>
  )
}

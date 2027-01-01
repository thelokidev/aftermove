import { Chess, type Move, type Color } from 'chess.js'
import { useMemo, type ReactNode } from 'react'
import { BookOpen, X, Check, Star, ThumbsUp, CircleDashed, Clock3 } from 'lucide-react'
import { chance, display, type Score, type Game, labels } from './core.ts'

export function IconButton({
  label,
  children,
  onClick,
  disabled = false,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="icon"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export function Piece({ name }: { name: string }) {
  return (
    <svg className="piece" viewBox="0 0 40 40" aria-hidden="true">
      <use href={'pieces.svg#' + name} />
    </svg>
  )
}
export function Badge({ value }: { value?: number }) {
  if (value === undefined) return <CircleDashed className="muted" size={14} />
  return (
    <span role="img" className={'badge g' + value} title={labels[value]} aria-label={labels[value]}>
      {
        [
          <Star fill="currentColor" />,
          <Check strokeWidth={3} />,
          <ThumbsUp fill="currentColor" />,
          '?!',
          '?',
          '??',
          '!!',
          '!',
          <BookOpen fill="currentColor" strokeWidth={1.6} />,
          <X strokeWidth={4} />,
        ][value]
      }
    </span>
  )
}
export function Player({
  game,
  side,
  ply,
  branch = [],
}: {
  game: Game
  side: Color
  ply: number
  branch?: Move[]
}) {
  const field = side === 'w' ? 'White' : 'Black'
  const h = game.headers
  const taken: string[] = []
  const weights: Record<string, number> = { p: 1, b: 3, n: 3, r: 5, q: 9 }
  let diff = 0
  let time: string | undefined
  game.moves
    .slice(0, ply)
    .concat(branch)
    .forEach((m, i) => {
      if (m.color === side && i < ply) time = game.clocks[i]
      if (m.captured && m.color === side) taken.push(m.captured)
      diff +=
        ((m.captured ? weights[m.captured] : 0) + (m.promotion ? weights[m.promotion] - 1 : 0)) *
        (m.color === side ? 1 : -1)
    })
  const initial = Number(h.TimeControl?.split('+')[0])
  if (
    !time &&
    ply < (side === 'w' ? 1 : 2) &&
    initial > 0 &&
    initial < 86400 &&
    game.clocks.some(Boolean)
  )
    time = new Date(initial * 1000).toISOString().slice(11, 19)
  return (
    <div className="player">
      <div className={'avatar ' + side}>
        <Piece name={side + 'k'} />
      </div>
      <strong>{h[field]}</strong>
      {h[field + 'Elo'] && <span className="rating">{h[field + 'Elo']}</span>}
      <div className="taken" role="img" aria-label={'Captured pieces ' + (taken.join(' ') || 'none')}>
        {taken
          .sort((a, b) => weights[a] - weights[b])
          .map((p, i) => (
            <Piece key={i} name={(side === 'w' ? 'b' : 'w') + p} />
          ))}
        {diff > 0 && <small>+{diff}</small>}
      </div>
      {time && !branch.length && (
        <span className="clock">
          <Clock3 size={15} />
          {time.replace(/^0+:/, '')}
        </span>
      )}
    </div>
  )
}
export function Board({
  fen,
  move,
  flipped,
  score,
  grade,
}: {
  fen: string
  move?: Move
  flipped: boolean
  score?: Score
  grade?: number
}) {
  const squares = useMemo(() => new Chess(fen).board().flat(), [fen])
  const pct = score ? Math.max(3, Math.min(97, 100 * chance(score.cp * 1.65))) : 50
  const pieces = squares
    .filter((p) => p)
    .map((p) => p!.color + p!.type + ' ' + p!.square)
    .join(', ')
  return (
    <div className="position">
      <div
        className={'meter' + (flipped ? ' reverse' : '')}
        title={'White evaluation ' + display(score)}
      >
        <div style={{ height: pct + '%' }} />
        <b className={score && score.cp < 0 ? 'dark' : ''}>
          {display(score)
            .replace(/^[+−-]/, '')
            .replace(/(\.\d)\d$/, '$1')}
        </b>
      </div>
      <div className="board" role="img" aria-label={'Chess position. ' + pieces}>
        {squares.map((_, i) => {
          const n = flipped ? 63 - i : i
          const id = 'abcdefgh'[n % 8] + (8 - Math.floor(n / 8))
          const piece = squares[n]
          return (
            <div
              key={i}
              style={
                {
                  '--wood-pos': ((i % 8) * 100) / 7 + '% ' + (Math.floor(i / 8) * 100) / 7 + '%',
                } as React.CSSProperties
              }
              className={
                'square ' +
                ((n + Math.floor(n / 8)) % 2 ? 'blue' : 'ice') +
                (move && (move.from === id || move.to === id) ? ' marked' : '')
              }
            >
              {i % 8 === 0 && <span className="rank">{id[1]}</span>}
              {i >= 56 && <span className="file">{id[0]}</span>}
              {piece && <Piece name={piece.color + piece.type} />}
              {move?.to === id && grade !== undefined && <Badge value={grade} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

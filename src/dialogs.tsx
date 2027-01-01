import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, CircleAlert, FileUp, Search, Trash2, X } from 'lucide-react'
import {
  fetchGames,
  limit,
  parseGame,
  labels,
  prefix,
  stats,
  type Archive,
  type Game,
  type Score,
} from './core.ts'
import { Badge, IconButton } from './board.tsx'

export type Saved = {
  pgn: string
  depth: number
  scores: Score[]
  ply: number
  flipped?: boolean
  gameId?: string
}
export type Modal =
  'Import game' | 'Recent reviews' | 'Keyboard shortcuts' | 'Review settings' | 'Move breakdown' | null
export function Dialog({
  title,
  close,
  children,
}: {
  title: Modal
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-labelledby="title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inside">
        <div className="row title">
          <h2 id="title">{title}</h2>
          <div className="grow" />
          <IconButton label="Close" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Importer({
  open,
  pgnOnly = false,
}: {
  open: (pgn: string, game: Game, flip: boolean) => void
  pgnOnly?: boolean
}) {
  const [tab, setTab] = useState(1)
  const [text, setText] = useState('')
  const [username, setUsername] = useState('')
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [filter, setFilter] = useState('')
  const [games, setGames] = useState<Archive[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  function load(pgn: string) {
    try {
      const game = parseGame(pgn)
      open(pgn, game, !tab && username.trim().toLowerCase() === game.headers.Black.toLowerCase())
    } catch (e) {
      setError((e as Error).message)
    }
  }
  async function lookup() {
    setBusy(true)
    setError('')
    setGames(undefined)
    setFilter('')
    const controller = new AbortController()
    request.current = controller
    const timeout = setTimeout(() => controller.abort(), 20000)
    try {
      const found = await fetchGames(username, month, controller.signal)
      setGames(found)
      if (!found.length) setError('No finished standard games found for this month.')
    } catch (e) {
      setError(
        controller.signal.aborted
          ? 'The archive timed out. Try a PGN instead.'
          : e instanceof TypeError
            ? 'Cannot connect to Chess.com. Check your network or use a PGN.'
            : (e as Error).message,
      )
    } finally {
      clearTimeout(timeout)
      setBusy(false)
    }
  }
  const filtered = games?.filter((g) =>
    (g.white.username + ' ' + g.black.username).toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const [page, setPage] = useState(1)
  return (
    <>
      {!pgnOnly && (
        <div className="tabs row">
          {[1, 0].map((i) => (
            <button
              key={i}
              aria-pressed={i === tab}
              onClick={() => {
                setTab(i)
                setError('')
              }}
            >
              {i ? 'Paste or upload PGN' : 'Chess.com archive'}
            </button>
          ))}
        </div>
      )}
      {!tab ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setPage(1)
            lookup()
          }}
        >
          <p>
            Find finished games by username and month (UTC). New games may take time to appear in the
            public archive.
          </p>
          <div className="fields">
            <label>
              Username
              <input
                placeholder="Chess.com username"
                required
                maxLength={50}
                value={username}
                disabled={busy}
                onChange={(e) => {
                  setUsername(e.target.value)
                  setGames(undefined)
                }}
              />
            </label>
            <label>
              Month
              <input
                type="month"
                required
                min="2007-01"
                max={new Date().toISOString().slice(0, 7)}
                value={month}
                disabled={busy}
                onChange={(e) => {
                  setMonth(e.target.value)
                  setGames(undefined)
                }}
              />
            </label>
          </div>
          <button className="primary full" disabled={busy}>
            <Search />
            {busy ? 'Searching…' : 'Find games'}
          </button>
        </form>
      ) : (
        <>
          <p>
            In a finished game on Chess.com, choose Share → PGN. Copy one standard game with its headers
            or select the exported file.
          </p>
          <textarea
            spellCheck={false}
            placeholder={'[Event "Live Chess"]\n[Site "Chess.com"]\n…'}
            aria-label="Game PGN"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setError('')
            }}
          />
          <div className="row actions">
            <label className="upload">
              <FileUp size={17} />
              Choose PGN
              <input
                type="file"
                accept=".pgn,.txt"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  e.target.value = ''
                  if (file.size > limit) {
                    setError('File too large. Select one game under 256 KB.')
                    return
                  }
                  try {
                    setError('')
                    setText(await file.text())
                  } catch {
                    setError('Could not read the selected file.')
                  }
                }}
              />
            </label>
            <div className="grow" />
            <button className="primary" onClick={() => load(text)}>
              Review game <ArrowRight />
            </button>
          </div>
        </>
      )}
      {error && (
        <div role="alert">
          <CircleAlert size={18} />
          {error}
        </div>
      )}
      {!tab && !!games?.length && (
        <>
          <input
            type="search"
            placeholder="Filter by player"
            aria-label="Filter by player"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setPage(1)
            }}
          />
          <div className="results">
            {filtered?.slice(0, page * 40).map((g, i) => (
              <button className="entry" key={i} onClick={() => load(g.pgn)}>
                <span>
                  <strong>
                    {g.white.username} · {g.black.username}
                  </strong>
                  <small>
                    {new Date(g.end_time * 1000).toLocaleString()} · {g.time_class}
                  </small>
                </span>
                <b>{g.white.result === 'win' ? '1–0' : g.black.result === 'win' ? '0–1' : '½–½'}</b>
              </button>
            ))}
            {!filtered?.length && <p>No matches for this player.</p>}
            {(filtered?.length ?? 0) > page * 40 && (
              <button className="full" onClick={() => setPage(page + 1)}>
                More games
              </button>
            )}
          </div>
        </>
      )}
      <p className="privacy">
        PGN and analysis stay on this device. Archive lookups send the username and month to Chess.com.
        Aftermove is independent and is not affiliated with Chess.com.
      </p>
    </>
  )
}
export function History({
  items,
  load,
  remove,
}: {
  items: Saved[]
  load: (item?: Saved) => void
  remove: (item?: Saved) => void
}) {
  const [confirm, setConfirm] = useState(false)
  return (
    <>
      <p>Your last 12 reviews are stored locally in this browser.</p>
      <div className="history">
        {items.map((item, i) => {
          const h = parseGame(item.pgn).headers
          return (
            <div key={i} className="row">
              <button className="entry" onClick={() => load(item)}>
                <span>
                  <strong>
                    {h.White} · {h.Black}
                  </strong>
                  <small>
                    {h.Date} · {h.Result} · Depth {item.depth}
                  </small>
                </span>
              </button>
              <IconButton label={'Delete review ' + (i + 1)} onClick={() => remove(item)}>
                <Trash2 />
              </IconButton>
            </div>
          )
        })}
        <button className="entry" onClick={() => load()}>
          <span>
            <strong>KingsideKai · NightRook</strong>
            <small>Sample game · Italian Game</small>
          </span>
          <ArrowRight size={17} />
        </button>
      </div>
      {!!items.length && (
        <button className="danger full" onClick={() => (confirm ? remove() : setConfirm(true))}>
          {confirm ? 'Confirm deletion of all reviews' : 'Clear history'}
        </button>
      )}
    </>
  )
}
export function Breakdown({
  game,
  summary,
  go,
  side,
}: {
  game: Game
  summary: ReturnType<typeof stats>
  go: (index: number) => void
  side: number
}) {
  const [player, choose] = useState(side)
  const h = game.headers
  const outcome = h.Result === '1-0' ? h.White + ' won' : h.Result === '0-1' ? h.Black + ' won' : 'Draw'
  return (
    <>
      <p>
        {outcome}
        {h.Termination ? ' · ' + h.Termination : ''}
      </p>
      <div className="tabs row">
        {[h.White, h.Black].map((name, i) => (
          <button key={i} aria-pressed={player === i} onClick={() => choose(i)}>
            {name}
          </button>
        ))}
      </div>
      <p>
        {summary.accuracy[player]} accuracy · {player ? 'Black' : 'White'} · {h.Date}
      </p>
      {labels.map((label, grade) => {
        const matches = summary.grades.flatMap((g, i) =>
          g === grade && (i - 1) % 2 === player ? [i] : [],
        )
        return (
          <details key={grade} className="category">
            <summary>
              <Badge value={grade} />
              {label}
              <b>{matches.length}</b>
            </summary>
            {matches.length ? (
              matches.map((i) => (
                <button key={i} onClick={() => go(i)}>
                  {prefix(i)} {game.moves[i - 1].san}
                </button>
              ))
            ) : (
              <small>No moves in this category.</small>
            )}
          </details>
        )
      })}
      <p className="privacy">
        Expand a category to jump to a move. Only analyzed moves count toward the score. Review settings
        explain how accuracy is estimated.
      </p>
    </>
  )
}
export function Shortcuts() {
  return (
    <div className="shortcuts">
      {[
        ['Previous / next move', '←  →'],
        ['First / last position', 'Home  End'],
        ['Play / pause', 'Space'],
        ['Flip board', 'F'],
        ['Previous / next key moment', '[  ]'],
        ['Return from engine line', 'Esc'],
        ['Import game', 'I'],
        ['Keyboard shortcuts', '?'],
      ].map(([a, b]) => (
        <div className="row" key={a}>
          {a}
          <kbd>{b}</kbd>
        </div>
      ))}
    </div>
  )
}
export function Settings({ depth, start }: { depth: number; start: (depth: number) => void }) {
  const [selected, setSelected] = useState(depth)
  return (
    <>
      <h3>Stockfish 19 Lite</h3>
      <p>
        Choose the target search depth for this review. A deeper search takes longer and can change the
        evaluations.
      </p>
      <div className="depth">
        {[10, 12, 16].map((n, i) => (
          <button key={n} aria-pressed={selected === n} onClick={() => setSelected(n)}>
            {['Quick', 'Standard', 'Deep'][i]}
            <small>Depth {n}</small>
          </button>
        ))}
      </div>
      <button className="primary full" onClick={() => start(selected)}>
        Reanalyze game
      </button>
      <h3>How to read the review</h3>
      <p>
        Positive scores favor White, negative scores favor Black. M means forced mate. The graph shows
        White’s share below the curve and Black’s above. Large scores are compressed.
      </p>
      <p>
        Accuracy is Aftermove’s estimate from 0 to 100. It averages how well each move preserves the
        player’s estimated chances. Moves that lose at least 5.5 percentage points are key moments.
      </p>
      <p>
        Book follows a known opening. Great (!) marks a clear engine standout. Brilliant (!!) also
        requires a material sacrifice. Miss marks a lost winning chance. These estimates are independent
        of Chess.com’s scores. Short searches can miss tactics. Check the engine line before drawing
        conclusions.
      </p>
      <p className="privacy">
        Aftermove 1.2 · Independent and not affiliated with Chess.com.{' '}
        <a href="credits.txt" target="_blank" rel="noreferrer">
          Open-source credits
        </a>
      </p>
    </>
  )
}

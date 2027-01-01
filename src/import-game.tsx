import { useEffect, useRef, useState } from 'react'
import { FileUp, LoaderCircle, RotateCw } from 'lucide-react'
import { fetchGames, parseGame } from './core.ts'
import { Dialog, Importer, type Saved } from './dialogs.tsx'
import { gameKey, validRequest, type RequestGame } from './routes.ts'

export function requestedGame() {
  const request = Object.fromEntries(new URLSearchParams(location.hash.slice(1)))
  return validRequest(request) ? request : null
}

export function cacheKey(saved: Saved) {
  return saved.gameId || gameKey(parseGame(saved.pgn).headers.Link)
}

export function FromSite({
  request,
  cached,
  onReady,
}: {
  cached?: Saved
  request: RequestGame
  onReady: (review: Saved, source?: string) => void
}) {
  const [player, name] = useState(request.player)
  const [month, date] = useState(request.month || new Date().toISOString().slice(0, 7))
  const [loading, busy] = useState(Boolean(player || request.ticket || cached))
  const [error, fail] = useState('')
  const [manual, show] = useState(false)
  const task = useRef<AbortController | null>(null)
  const [kind, id] = request.game.split('.')
  function accept(pgn: string, source?: string) {
    const { headers } = parseGame(pgn)
    if (headers.Link && gameKey(headers.Link) !== request.game)
      throw Error(
        'The PGN link does not match this game. Select the original export for game ' + id + '.',
      )
    const black = headers.Black.toLowerCase() === player.trim().toLowerCase()
    if (source && player && !black && headers.White.toLowerCase() !== player.trim().toLowerCase())
      throw Error('The archived players do not match this lookup.')
    onReady(
      {
        pgn,
        ply: 0,
        depth: 12,
        scores: [],
        flipped: black,
        gameId: source ? request.game : undefined,
      },
      source,
    )
  }
  async function search() {
    task.current?.abort()
    const controller = new AbortController()
    task.current = controller
    const timeout = setTimeout(() => controller.abort(), 20000)
    busy(true)
    fail('')
    try {
      const results = await fetchGames(player, month, controller.signal)
      if (controller !== task.current) return
      const selected = results.find((g) => gameKey(g.url) === request.game)
      if (!selected)
        throw Error(
          'This finished game isn’t in that month’s public archive. Newly finished games may take time to appear. Check the month or use the original PGN.',
        )
      accept(selected.pgn, 'Archive')
    } catch (e) {
      if (controller === task.current)
        fail(
          controller.signal.aborted
            ? 'The archive timed out. Try again or use the original PGN.'
            : e instanceof TypeError
              ? 'Couldn’t reach Chess.com. Check your connection or use the original PGN.'
              : (e as Error).message,
        )
    } finally {
      clearTimeout(timeout)
      if (controller === task.current) busy(false)
    }
  }
  const cancelled = useRef(false)
  useEffect(() => {
    async function start() {
      if (request.ticket) {
        try {
          const pgn = await chrome.runtime.sendMessage({
            type: 'after:claim',
            ticket: request.ticket,
          })
          if (cancelled.current) return
          if (typeof pgn === 'string') {
            const h = parseGame(pgn).headers
            if (!h.Link && !player) throw Error('Missing game identity')
            if (cached?.pgn === pgn) {
              onReady(cached, 'History')
              return
            }
            accept(pgn, 'Share')
            return
          }
        } catch {
          /* A stale or incomplete export must never override a verified archive game. */
        }
      }
      if (cancelled.current) return
      if (cached) {
        onReady(cached, 'History')
      } else if (request.player) void search()
      else busy(false)
    }
    void start()
    return () => {
      cancelled.current = true
      task.current?.abort()
      task.current = null
    }
  }, [])
  return (
    <main className="arrival">
      <section className="card inside">
        <div className="brand row">
          <img src="mark.svg" alt="" />
          Aftermove
        </div>
        <p>
          {kind === 'live' ? 'Live' : 'Daily'} game · #{id}
        </p>
        {loading ? (
          <>
            <h1 className="row">
              <LoaderCircle size={21} className="spinner" />
              Finding your game…
            </h1>
            <p role="status">Validating the finished game. Analysis will begin automatically.</p>
            <button
              className="link"
              onClick={() => {
                cancelled.current = true
                task.current?.abort()
                task.current = null
                busy(false)
              }}
            >
              Cancel lookup
            </button>
          </>
        ) : (
          <>
            <h1>Find this finished game</h1>
            {error ? (
              <p role="alert">{error}</p>
            ) : (
              <p>
                Enter either player and the month the game ended. Only the exact game shown above will
                open automatically.
              </p>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void search()
              }}
            >
              <div className="fields">
                <label>
                  Player
                  <input
                    required
                    maxLength={50}
                    placeholder="Chess.com username"
                    value={player}
                    onChange={(e) => name(e.target.value)}
                  />
                </label>
                <label>
                  Month (UTC)
                  <input
                    type="month"
                    required
                    min="2007-01"
                    max={new Date().toISOString().slice(0, 7)}
                    value={month}
                    onChange={(e) => date(e.target.value)}
                  />
                </label>
              </div>
              <button className="primary full">
                <RotateCw size={17} />
                {error ? 'Retry lookup' : 'Find game'}
              </button>
            </form>
            <button className="full" onClick={() => show(true)}>
              <FileUp size={17} />
              Paste or upload PGN
            </button>
            <p className="privacy">
              For immediate review, select Share → PGN on the finished game and import the export here.
              Analysis runs on this device.
            </p>
          </>
        )}
      </section>
      {manual && (
        <Dialog title="Import game" close={() => show(false)}>
          <Importer pgnOnly open={(pgn) => accept(pgn)} />
        </Dialog>
      )}
    </main>
  )
}

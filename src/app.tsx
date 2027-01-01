import { useEffect, useMemo, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDownUp,
  Keyboard,
  History as HistoryIcon,
  Settings2,
  ChevronFirst,
  ChevronLeft,
  Play,
  Pause,
  ChevronRight,
  ChevronLast,
  Plus,
  Cpu,
  Check,
  CircleAlert,
  Palette,
} from 'lucide-react'
import { parseGame, stats, variation, annotated, type Game, type Score } from './core.ts'
import { analyze, engineFile } from './engine.ts'
import { Board, Player, IconButton } from './board.tsx'
import { Summary, MovePanel } from './report.tsx'
import {
  Breakdown,
  Dialog,
  Importer,
  History,
  Settings,
  Shortcuts,
  type Modal,
  type Saved,
} from './dialogs.tsx'
import sample from './sample.json'
import demoScores from './scores.json'
import { FromSite, cacheKey, requestedGame } from './import-game.tsx'

const demo: Saved = { pgn: sample, depth: 12, scores: demoScores, ply: 43 }
const key = 'aftermove.v1'
function readHistory(): Saved[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]')
    return saved.slice(0, 12).filter((s: Saved) => {
      try {
        const g = parseGame(s.pgn)
        return (
          [10, 12, 16].includes(s.depth) &&
          s.ply >= 0 &&
          s.ply <= g.moves.length &&
          Array.isArray(s.scores) &&
          s.scores.every((v) => Number.isFinite(v.cp) && Array.isArray(v.pv))
        )
      } catch {
        return false
      }
    })
  } catch {
    return []
  }
}
const initial = readHistory()
const themeKey = 'aftermove.theme'
function theme() {
  try {
    return localStorage.getItem(themeKey) === 'slate' ? 'slate' : 'walnut'
  } catch {
    return 'walnut'
  }
}
document.documentElement.dataset.theme = theme()
const request = requestedGame()
function Entry() {
  const [game, setGame] = useState<Saved | undefined>(() => (request ? undefined : (initial[0] ?? demo)))
  useEffect(() => {
    if (game && location.hash) window.history.replaceState(null, '', location.pathname)
  }, [game])
  const [notice, setNotice] = useState('')
  function imported(saved: Saved, source?: string) {
    setGame(saved)
    if (!source) return
    const status = (message: string) => {
      setNotice(source + ' · ' + message)
      setTimeout(() => setNotice(''), 4500)
    }
    navigator.clipboard.writeText(saved.pgn).then(
      () => status('PGN copied'),
      () => status('Clipboard blocked. Use Copy original PGN.'),
    )
  }
  if (!game && request)
    return (
      <FromSite
        cached={initial.find((x) => cacheKey(x) === request.game)}
        request={request}
        onReady={imported}
      />
    )
  return (
    <>
      <App first={game ?? demo} />
      {notice && (
        <div className="copy-notice" role="status">
          {notice}
        </div>
      )}
    </>
  )
}
function App({ first }: { first: Saved }) {
  const [palette, chooseTheme] = useState(theme)
  function changeTheme() {
    const next = palette === 'walnut' ? 'slate' : 'walnut'
    document.documentElement.dataset.theme = next
    chooseTheme(next)
    try {
      localStorage.setItem(themeKey, next)
    } catch {
      warn(true)
    }
  }
  const [history, setHistory] = useState<Saved[]>(initial)
  const [item, setItem] = useState<Saved>(first)
  const [scores, setScores] = useState<Score[]>(item.scores)
  const [ply, setPly] = useState(item.ply)
  const [flipped, flip] = useState(item.flipped ?? false)
  const [side, selectSide] = useState(0)
  const [playing, play] = useState(false)
  const [preview, setPreview] = useState(-1)
  const [modal, setModal] = useState<Modal>(null)
  const [error, setError] = useState(false)
  const [paused, pause] = useState(false)
  const [warning, warn] = useState(false)
  const game = useMemo(() => parseGame(item.pgn), [item])
  const total = game.moves.length
  const done = scores.length > total
  const isDemo = item.pgn === sample
  const summary = useMemo(() => stats(game, scores), [game, scores])
  const move = game.moves[ply - 1]
  const line = useMemo(
    () => (move && preview >= 0 ? variation(move.before, scores[ply - 1]) : []),
    [move, preview, ply, scores],
  )
  const branch = line[preview]
  const visible = {
    game,
    ply: branch ? ply - 1 : ply,
    branch: line.slice(0, preview + 1),
  }
  const refs = useRef(scores)
  refs.current = scores
  useEffect(() => {
    if (paused || refs.current.length > game.moves.length) return
    try {
      const worker = new Worker(engineFile)
      return analyze(game, item.depth, refs.current, worker, setScores, () => {
        setError(true)
        pause(true)
      })
    } catch {
      setError(true)
      pause(true)
    }
  }, [game, item.depth, paused])
  function save(items: Saved[]) {
    setHistory(items)
    try {
      localStorage.setItem(key, JSON.stringify(items))
      warn(false)
    } catch {
      warn(true)
    }
  }
  useEffect(() => {
    if (isDemo) return
    save([{ ...item, ply, scores, flipped }, ...history.filter((x) => x.pgn !== item.pgn)].slice(0, 12))
  }, [item, ply, done, paused, flipped, Math.floor(scores.length / 10)])
  useEffect(() => {
    function changed(event: StorageEvent) {
      if (event.key !== key) return
      const latest = readHistory()
      setHistory(latest)
      if (!isDemo && !latest.some((entry) => entry.pgn === item.pgn)) open(demo)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [item, isDemo])
  function go(i: number) {
    play(false)
    setPreview(-1)
    setPly(Math.max(0, Math.min(total, i)))
  }
  function open(value: Saved = demo, reverse = value.flipped ?? false) {
    setModal(null)
    play(false)
    setPreview(-1)
    flip(reverse)
    pause(false)
    setError(false)
    setItem(value)
    setScores(value.scores)
    setPly(value.ply)
  }
  function load(pgn: string, _game: Game, reverse: boolean) {
    open(
      history.find((s) => s.pgn === pgn) ?? {
        pgn,
        ply: 0,
        depth: 12,
        scores: [],
      },
      reverse,
    )
  }
  function remove(value?: Saved) {
    const rest = value ? history.filter((x) => x !== value) : []
    save(rest)
    if (!value || value.pgn === item.pgn) open(demo)
  }
  function toggle() {
    setPreview(-1)
    if (ply === total) setPly(0)
    play(!playing)
  }
  function show(value: Modal) {
    play(false)
    setModal(value)
  }
  useEffect(() => {
    if (!playing) return
    if (ply === total) {
      play(false)
      return
    }
    const id = setTimeout(() => setPly((i) => i + 1), 1100)
    return () => clearTimeout(id)
  }, [playing, ply, total])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (modal || e.ctrlKey || e.altKey || e.metaKey) return
      if (e.target instanceof HTMLInputElement && e.key !== 'Escape') return
      const actions: Record<string, () => void> = {
        arrowleft: () => (branch ? setPreview(Math.max(0, preview - 1)) : go(ply - 1)),
        arrowright: () => (branch ? setPreview(Math.min(preview + 1, line.length - 1)) : go(ply + 1)),
        home: () => go(0),
        end: () => go(total),
        ' ': toggle,
        f: () => flip(!flipped),
        '?': () => show('Keyboard shortcuts'),
        i: () => show('Import game'),
        '[': () => go(summary.keys.findLast((i) => i < ply) ?? 0),
        ']': () => go(summary.keys.find((i) => i > ply) ?? total),
        escape: () => setPreview(-1),
      }
      const action = actions[e.key.toLowerCase()]
      if (action && !(e.key === ' ' && e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        action()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([annotated(game, scores)], { type: 'application/x-chess-pgn' }),
    )
    a.download =
      ('Aftermove-' + game.headers.White + '-' + game.headers.Black).replace(/[^\w-]/g, '_') + '.pgn'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const props = { game, ply, scores, summary, go }
  return (
    <>
      <header>
        <div className="shell row">
          <div className="brand row">
            <img src="mark.svg" alt="" />
            Aftermove
          </div>
          <div className="grow" />
          <IconButton label="Keyboard shortcuts" onClick={() => show('Keyboard shortcuts')}>
            <Keyboard />
          </IconButton>
          <IconButton
            label={palette === 'walnut' ? 'Switch to slate' : 'Switch to walnut'}
            onClick={changeTheme}
          >
            <Palette />
          </IconButton>
          <IconButton label="Review settings" onClick={() => show('Review settings')}>
            <Settings2 />
          </IconButton>
          <i className="divider" />
          <button className="historyBtn" onClick={() => show('Recent reviews')} aria-label="History">
            <HistoryIcon />
            <span>History</span>
          </button>
          <button className="primary" onClick={() => show('Import game')}>
            <Plus />
            Import game
          </button>
        </div>
      </header>
      {warning && <div role="alert">Storage is full or unavailable. This review may not be saved.</div>}
      <main className="shell">
        <div className={branch ? 'left preview' : 'left'}>
          <Player {...visible} side={flipped ? 'w' : 'b'} />
          <Board
            fen={branch?.after ?? move?.after ?? game.moves[0].before}
            move={branch ?? move}
            flipped={flipped}
            score={scores[branch ? ply - 1 : ply]}
            grade={branch ? undefined : summary.grades[ply]}
          />
          <Player {...visible} side={flipped ? 'b' : 'w'} />
          <div className="controls row">
            <IconButton label="Flip board (F)" onClick={() => flip(!flipped)}>
              <ArrowDownUp />
            </IconButton>
            <div className="row transport">
              <IconButton label="First position (Home)" disabled={!ply} onClick={() => go(0)}>
                <ChevronFirst />
              </IconButton>
              <IconButton label="Previous move (←)" disabled={!ply} onClick={() => go(ply - 1)}>
                <ChevronLeft />
              </IconButton>
              <button className="play" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
                {playing ? <Pause /> : <Play />}
              </button>
              <IconButton label="Next move (→)" disabled={ply === total} onClick={() => go(ply + 1)}>
                <ChevronRight />
              </IconButton>
              <IconButton label="Last position (End)" disabled={ply === total} onClick={() => go(total)}>
                <ChevronLast />
              </IconButton>
            </div>
            <span>
              {Math.ceil(ply / 2)} / {Math.ceil(total / 2)}
            </span>
          </div>
        </div>
        <aside>
          <Summary
            {...props}
            pgn={item.pgn}
            sample={isDemo}
            download={download}
            about={(i) => {
              selectSide(i)
              show('Move breakdown')
            }}
          />
          <MovePanel
            key={item.pgn}
            {...props}
            preview={preview}
            setPreview={(i) => {
              play(false)
              setPreview(i)
            }}
          />
          <div className="status row">
            <button onClick={() => show('Review settings')}>
              <Cpu size={15} />
              Stockfish 19 Lite <i /> Depth {item.depth}
            </button>
            <div className="grow" />
            {done ? (
              <span>
                <Check size={15} />
                Analysis complete
              </span>
            ) : (
              <>
                {error ? (
                  <span title="Engine unavailable. Replay still works.">
                    <CircleAlert size={15} />
                    Engine stopped
                  </span>
                ) : (
                  <span>{Math.floor((100 * scores.length) / (total + 1))}%</span>
                )}
                <button
                  className="link"
                  onClick={() => {
                    setError(false)
                    pause(!paused)
                  }}
                >
                  {error ? 'Retry' : paused ? 'Resume' : 'Pause'}
                </button>
              </>
            )}
          </div>
          {!done && <progress value={scores.length} max={total + 1} aria-label="Analysis progress" />}
        </aside>
      </main>
      {modal && (
        <Dialog title={modal} close={() => setModal(null)}>
          {modal === 'Import game' ? (
            <Importer open={load} />
          ) : modal === 'Recent reviews' ? (
            <History items={history} load={open} remove={remove} />
          ) : modal === 'Move breakdown' ? (
            <Breakdown
              game={game}
              summary={summary}
              go={(i) => {
                go(i)
                show(null)
              }}
              side={side}
            />
          ) : modal === 'Keyboard shortcuts' ? (
            <Shortcuts />
          ) : (
            <Settings
              depth={item.depth}
              start={(depth) => open({ ...item, depth, ply, scores: [] }, flipped)}
            />
          )}
        </Dialog>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Entry />)

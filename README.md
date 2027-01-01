# Aftermove

**A local chess analysis workbench for completed Chess.com games.** Aftermove opens a dedicated review tab from a finished game's controls and uses the bundled Stockfish 19 Lite engine to analyze each position. It is an independent project.

![Aftermove's walnut theme showing a sample game's evaluation graph and move analysis](docs/images/review.png)

## Features

- One-click Share → PGN import, automatic clipboard copy and local analysis in a separate tab.
- Manual PGN file and text import, plus optional monthly archive search.
- Local Stockfish 19 Lite WebAssembly engine with depth 10, 12 and 16 searches, progress, pause, resume and retry.
- Move classifications, per-player accuracy estimates, interactive evaluation chart, key moments and legal engine continuation previews.
- Chessboard replay, captures, available clock times, orientation and keyboard shortcuts.
- Annotated PGN downloads and up to 12 recent reviews in the browser profile.
- Responsive walnut and slate themes.

## Requirements

- A desktop Chromium browser supporting Manifest V3, such as Chrome 120 or newer or a current Brave release.
- Node.js 24 and npm to build from source.
- Internet access for an initial dependency install and optional Chess.com public archive lookups. PGN analysis runs locally.

## Install locally

Clone and build the repository.

```sh
git clone https://github.com/thelokidev/aftermove.git
cd aftermove
npm ci
npm run build
```

The build creates the unpacked extension in `dist/` and a versioned ZIP in the repository root.

1. Open `chrome://extensions` or `brave://extensions`.
2. Enable **Developer mode**, choose **Load unpacked** and select the generated **dist** folder. If using the ZIP, extract it first and select the extracted folder containing `manifest.json`.
3. Pin Aftermove to the toolbar and click the knight icon. A fictional Italian Game opens on a missed capture so you can try the controls.

Keep the unpacked folder in place while the extension is installed. To update an earlier version using this workspace, click Reload on the existing Aftermove card in chrome://extensions or brave://extensions. Version 1.2 uses the same permissions as 1.1. Refresh the finished game page after updating. Wait until any game in progress is over.

## Review a game

1. Open a completed game on www.chess.com. Look for the gold **Aftermove Review** button above the site's review or rematch controls. It stays hidden during normal play. The button depends on the visible post-game layout.
2. Click once. Aftermove opens the visible Share dialog, selects PGN and passes the completed export to a separate review tab. This **replaces your clipboard** with the validated PGN if your browser permits it. Use the copy icon beside Game summary to retry. When the export is unavailable, Aftermove checks local history and then the monthly public archive for the exact game ID. The selected game opens at the initial position and Stockfish starts automatically.
3. If a player name is missing, enter either player. When no game date is visible the search defaults to the current UTC month. For older games, select the correct month. If the service is delayed or unavailable, retry later or use the original PGN. Aftermove never selects the most recent game as a substitute.
4. The default walnut theme places navigation below the move list on desktop. The palette icon switches between walnut and slate.

![Aftermove launcher above the normal review controls on a simulated post-game panel](docs/images/launcher.png)

*Launcher placement shown on the automated browser test fixture.*

### Other ways to import

- **Local PGN.** Open a finished game, use Chess.com’s [PGN export](https://support.chess.com/en/articles/8705305-how-do-i-get-a-pgn-of-my-game), and choose **Import game** in Aftermove. Select the file or paste the entire PGN including its headers and final result. Use the original export if an annotated copy fails to parse.
- **Public archive.** In **Import game**, select **Chess.com archive**. Enter a player and month in UTC, search and select the game. The selected player starts at the bottom. The service can delay game listings, block requests or rate limit a network. If that happens, use the PGN option. No Chess.com login is required.
- **Review.** Click the graph or a move to jump. See the evaluation from White’s perspective and check the alternative with **Show line**. Green squares indicate an engine continuation. Press Escape to return to the recorded game. Open **Key moments** for the largest swings. Click a player’s accuracy to inspect the categories and jump to individual moves.
- **Analyze.** Review settings offers depths 10, 12 and 16. Depth 12 is the default. Keep the tab open for the full run. Pause to save processor time. Reanalysis replaces the existing scores for that game. A failed analysis can be retried while replay remains available.
- **Export.** The download button becomes available when analysis finishes. The PGN contains the main line, clock data when available, move labels, White-relative evaluations and engine alternatives. Original side variations and arbitrary comments are omitted. Keep the source PGN if those matter.
- **Manage.** History stores up to 12 imported reviews locally. Remove a single game or use **Clear history**. Files you downloaded remain on disk. The built-in sample stays available.

| Shortcut | Action |
| --- | --- |
| Left / Right | Step through the game or engine line |
| Home / End | First / final game position |
| Space | Play or pause when focus is outside controls |
| F | Flip the board |
| [ / ] | Previous / next key moment |
| Escape | Close a dialog or leave the engine line |
| I / ? | Import / shortcuts |

## Scope and limits

This is for post-game study only. The on-site script locates the finished-game controls and adds a launcher. It does not inspect the board or move list, click gameplay controls, suggest moves on the site, or use undocumented endpoints. Use Aftermove only after play ends. The importer checks the site, both player names, final result, initial position, legal main line and any definitive terminal result. Manual exports are user-provided text. Their provenance and actual end time cannot be independently verified offline. A single export must be at most 256 KiB and 1,000 half-moves. Chess variants, custom starting positions and unfinished games are unsupported.

The engine runs in a local worker using the single-threaded Stockfish 19 Lite build. The archive uses [Chess.com’s published data service](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it). See [Chess.com’s fair play guidance](https://support.chess.com/en/articles/8568369-what-do-i-need-to-know-about-fair-play-on-chess-com). Aftermove does not access paid reports or reproduce official scores.

## Scoring

Scores measure the board position. Positive favors White. Negative favors Black. M indicates forced mate. A player may lose on time or resign even with a favorable board. White fills the area below the curve and Black fills the area above it. The graph compresses large evaluations using a hyperbolic tangent.

For centipawns x the White chance estimate is 1 / (1 + exp(−x / 275)). Black uses the complement. This is a scoring heuristic, not a calibrated prediction. The loss L is the mover’s chance before the move minus the chance after, floored at zero. An engine first choice or checkmating move has zero loss. The per-player accuracy estimate is the arithmetic mean of 100 × exp(−5L) over analyzed moves. Early scores are provisional.

| Category | Rule |
| --- | --- |
| Book | Opening prefix from the [Lichess CC0 opening collection](https://github.com/lichess-org/chess-openings/tree/468fab651fdf9d85683f1536b60a90c069b45c32), up to 24 half-moves, loss below 5.5 points |
| Brilliant (!!) | Great move offering a non-pawn piece with at least two points of net material given up through the next two engine plies, starting below +5 for the mover |
| Great (!) | First choice beating the second by at least 10 chance points, leaving at least −0.60 for the mover |
| Miss (×) | Loss of 12 points or more dropping from at least +1.80 to between −1.00 and +0.60 for the mover |
| Best | Engine first choice or checkmate |
| Excellent | Other moves losing less than 2.1 percentage points |
| Good | At least 2.1 and below 5.5 |
| Inaccuracy | At least 5.5 and below 12 |
| Mistake | At least 12 and below 23 |
| Blunder | At least 23 |

Inaccuracies, mistakes, misses and blunders are key moments. Special categories take precedence over ordinary ones. New analyses use two Stockfish lines. Reanalyze older saved games to enable Great and Brilliant detection. Explanations use tactical facts from the move and engine lines, with no remote language model. Deeper searches may change classifications. Resuming starts with a fresh engine hash table and can lead to small score differences.

## Architecture

```mermaid
flowchart LR
    A["Finished game page"] -->|Click Aftermove Review| B["MV3 service worker"]
    B -->|One-use PGN transfer and lookup hints| C["Aftermove review tab"]
    C -->|Valid Share export| F
    C -->|No usable export| D{"Game in local history?"}
    D -->|Yes| G["Review interface"]
    D -->|No| E["Public monthly archive lookup"]
    E -->|Exact finished-game match| F["PGN validation and legal replay"]
    E -->|Unavailable| H["PGN import or retry"]
    H --> F
    F --> I["Local Stockfish worker"]
    I --> G
    G --> J["Local history and PGN export"]
```

| Component | Responsibility |
| --- | --- |
| [static/manifest.json](static/manifest.json) | Manifest V3 configuration, host access and extension CSP |
| [src/button.ts](src/button.ts) | Post-game control detection, launcher placement and route changes |
| [src/routes.ts](src/routes.ts) | Current and legacy game URL normalization and request validation |
| [src/launch.ts](src/launch.ts) | Service worker, message validation and review tab creation |
| [src/import-game.tsx](src/import-game.tsx) | Share export, cache, exact-game archive import and PGN fallback |
| [src/core.ts](src/core.ts) | PGN parsing with chess.js, archive fetching, scoring and annotated export |
| [src/engine.ts](src/engine.ts) | Sequential UCI communication, cancellation, timeouts and score reporting |
| [src/app.tsx](src/app.tsx) | Review state, navigation, history and theme preference |
| [src/board.tsx](src/board.tsx), [src/report.tsx](src/report.tsx) | Board, players, move list, chart and review explanations |
| [src/dialogs.tsx](src/dialogs.tsx) | Import, review settings, breakdown and history dialogs |
| [scripts/build.mjs](scripts/build.mjs) | esbuild bundling, local assets, third-party notices and release ZIP |
| [tests/](tests/) | Unit tests, Chromium integration tests and visual regression captures |

### Data and permissions

The extension passes game IDs and available player/date hints to the review tab after a user clicks the post-game launcher. Monthly archive requests go to `api.chess.com`. PGNs, engine results and theme preferences are stored locally in the extension's browser profile. The engine, fonts, pieces and app bundle ship with the extension. See the [privacy notes](PRIVACY.md) for the complete permission and data-handling description.

### Troubleshooting

| Symptom | Resolution |
| --- | --- |
| Aftermove button is absent | Ensure the extension is enabled, reload its card, open a finished standard game and refresh the page. The launcher depends on the supported routes and visible post-game controls. |
| Game does not appear automatically | Check the player and UTC month, retry the archive lookup or import the original PGN. Public archive updates may be delayed. |
| HTTP 403, 429 or connection failure | Use the PGN import option or retry the API later. |
| PGN fails validation | Export a single completed standard game with its original player, site and result headers. |
| Analysis takes too long | Select Quick (depth 10), pause the current run or keep the review tab open until the search completes. |

## Engineering

Use Node.js 24 and npm. From this directory run the following.

```sh
npm ci
npx playwright install chromium
npm run release
node tests/visual.mjs
npm audit
```

The release command runs TypeScript checks, unit tests, a local production bundle and two unpacked Chromium workflows with real Stockfish. Public API responses and the post-game panel are simulated in the repeatable suite. The visual script saves example layouts in `artifacts/`. The release contains a manifest at the root, icons, local fonts and pieces, the UI, a launcher, engine binaries and credits.

| Command | Purpose |
| --- | --- |
| `npm run check` | Strict TypeScript checking |
| `npm test` | Node.js unit tests for game rules, scoring and routes |
| `npm run build` | Production extension and ZIP |
| `npm run e2e` | Browser testing with Stockfish, fixtures and accessibility checks |
| `npm run release` | Complete local verification and packaging workflow |

### Current status (v1.2.0)

Eleven unit tests and both Chromium workflows passed. The automated browser suite exercises real WebAssembly analysis, replay, export, storage, launcher navigation, simulated Share dialog and clipboard transfer, exact ID matching, failed archive requests and PGN recovery. Live Chess.com requests returned HTTP 403 in the test environment. Actual placement on a completed Chess.com page and successful live automatic retrieval still need verification. The browser extension is available for local installation.

- [Implementation plan](PLAN.md) and [privacy notes](PRIVACY.md)
- [Verification and outstanding checks](VERIFICATION.md)
- [License](LICENSE). Third-party credits are generated as `dist/credits.txt` by the build.
- [Stockfish.js 19.0.2 engine source and build instructions](https://github.com/nmrugg/stockfish.js/tree/v19.0.2)

The application source is GPL-3.0-or-later. The engine, Inter, piece artwork and other dependencies retain their own licenses. The included sample is synthetic. Its script and precomputed analysis are included under scripts and src. For a public release, keep matching source available alongside the package and review the distribution requirements for each component.

# Aftermove implementation and release plan

## Product contract

One job, reviewing finished standard chess games in a separate Chrome tab. A toolbar click opens the last local review or a worked sample. A click on the Chess.com post-game button targets that specific finished game. No board overlays, play automation, generic position input, free play, puzzles, ads or analytics. A user chooses every import.

## Version 1.1 integration

1. Attach a single launcher next to visible review actions. Recheck after navigation and rerenders. Suppress the launcher when live controls are present.
2. Validate the message source and game URL, and open a fixed local review tab. Pass only a game key and public archive lookup hints. Keep Stockfish and game data out of the site script.
3. Prefer a local hit. Otherwise match the exact live or daily key against a completed standard game in the monthly archive. Validate the PGN and its link when present. Handle an unavailable or delayed archive with a targeted retry or PGN import.
4. Apply an original wood texture and a dark sidebar, keep the slate theme available, and test desktop and mobile layouts.
5. Exercise the launcher using simulated routes and real Chromium extension messaging. Validate live deployment separately on an accessible finished game.

## Milestones and acceptance checks

1. **Boundary and permissions.** Package a Manifest V3 toolbar action and an independent extension page. Restrict remote connections to the published Chess.com API. Keep JavaScript, fonts, icons, pieces and WebAssembly local. Check the built manifest for site access, content scripts and unnecessary permissions.
2. **Game selection.** Provide player and UTC month lookup, latest first with opponent filtering. Request one archive at a time. Handle unavailable months, bad usernames, timeouts, rate limits, unavailable networks and challenge pages. Accept a single local Chess.com export by paste or file. Reject blank, oversized, unsupported, unfinished, contradictory and illegal games before analysis. Treat all external strings as text.
3. **Replay.** Parse the main line with chess.js. Derive positions, captures, clock snapshots and material differences. Keep one selected half-move across board, list and chart. Support first, prior, next and last, autoplay, flip, keyboard shortcuts and focus-safe dialogs. Verify castling, promotion, en passant, draws and mate.
4. **Local analysis.** Drive a single Stockfish 19 Lite worker through UCI. Send move history, normalize every score to White, treat terminal positions explicitly and keep forced mate separate. Show progress, allow cancellation, resume incomplete reviews and offer a deeper pass. Terminate old jobs on replacement and time out stalled engines. Keep replay usable during analysis.
5. **Learning loop.** Show a per-player accuracy estimate and move evaluations. Explain losses with the played move, best alternative and a legal continuation. Distinguish engine matches, small losses and critical swings. Filter to key moments, jump via the chart, and preview the alternative without changing the recorded game. Export annotated PGN for offline study.
6. **Persistence and control.** Keep at most 12 completed game records including analysis and cursor in extension-local storage. Provide removal and clearing. Do not upload pasted PGN, results or settings. Keep the example separate from user history.
7. **Release checks.** Type check, unit test rules and scoring, build with pinned dependencies, run an unpacked Chromium smoke test with real WebAssembly and controlled archive responses, inspect desktop and narrow screenshots, audit dependencies and check ZIP structure. Document installation, assumptions, data flow, scoring, attribution, reproducible build and remaining manual checks.

## Before a public store release

Verify a live archive request from an ordinary Chrome profile on the target network. Check current Chess.com guidance and independence disclosure, third-party redistribution and corresponding-source availability, store privacy declarations and keyboard/screen-reader navigation. Test slow machines, long games and multiple Chrome versions. Publishing and account changes are separate from building the local package.

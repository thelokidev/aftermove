# Verification for local release 1.1.0

## Automated checks

- TypeScript strict type checking and ten Node tests cover game URLs, the manifest boundary, invalid PGNs, legal replay, castling, promotion, en passant, clocks, mate and repetition, engine scores, both colors, sample line legality, export round trip and archive path validation.
- A simulated Chess.com post-game panel exercises the real content script, service worker, extension tabs, cached and uncached routing, numeric and legacy URLs, game changes, public archive matching, unavailable responses, mismatched PGN rejection and recovery. The fixture screenshot is a test page.
- The browser suite loads the unpacked extension in a disposable Chromium profile. It runs the real bundled WebAssembly worker, exercises the sample, move breakdown, alternative line, key moments, autoplay, orientation, PGN text and file import, export, history restoration, depth changes, pause and resume, and deletion.
- The archive suite simulates HTTP 429 and a mixed monthly response with unsupported and incomplete records. The test verifies the requested URL, filtering and orientation. A network error logged for this simulated 429 is expected.
- Automated axe checks cover the main view, alternative line and import dialog. They do not replace manual assistive technology testing.
- Screenshots at widths of 390, 1024, 1280, 1440 and 1920 pixels are produced by the visual test. The build checks an 18-file allowlist. The browser suite reads the packed ZIP and checks the manifest and WASM.
- npm audit reported zero known vulnerabilities in the installed dependency tree at the time of this local build.

## Remaining checks before public distribution

A real monthly archive request and a public game page returned HTTP 403 in the test environment. The current numeric game URL format was observed in Brave. Actual placement on a real completed game and successful import from a live archive remain unverified. No workaround for the challenge is included. PGN import and engine analysis work without this service.

The browser suite uses Playwright Chromium on Windows. Test ordinary desktop Chrome profiles, the toolbar click, slow hardware, keyboard and screen-reader use and a live archive request on the intended network before public release. Review the then-current Chess.com terms, licenses, corresponding source distribution and store declarations. No public listing or signed installation was created.

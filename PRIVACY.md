# Aftermove data handling

This privacy policy applies to Aftermove 1.1.0 and 1.2.0.

Aftermove has one purpose, reviewing finished chess games. A content script checks supported Chess.com game pages for post-game controls and adds a button. It does not collect credentials, read the clipboard, inspect the position or move list, or send analytics. Analysis runs only in a separate extension tab.

When you click Aftermove Review, the script passes the game ID and any available player and month hints from the game page to the review tab in a local URL fragment. The tab clears the fragment when the review opens. The game ID can be saved with its local history entry. The theme preference is stored separately.

Starting with version 1.2, clicking Aftermove Review requests the completed game through the visible Share and PGN controls. The extension sends the export to its review tab through a one-use local message. The pending copy expires after 25 seconds or when the worker stops. The URL contains a random transfer ID. After validation, the extension attempts to **replace the system clipboard** with the original PGN. Clipboard managers, synced clipboards and other apps may retain it separately. You can also copy the PGN from the review tab. Aftermove never posts the game to another service.

## Local review

PGN imports are processed locally. Game text may include usernames, dates, ratings, links, comments and clock times. The latest 12 imported PGNs, cursor positions, orientation, engine depth and scores are kept in this browser profile’s extension local storage. The extension does not sync these records. Anyone with access to that browser profile may be able to see them. The engine uses locally packaged files.

Use History to remove a game or clear all saved games. The built-in example contains fictional data. Downloaded PGNs are separate files that you control. They may include identifying headers. Review them before sharing.

## Optional public lookup

Clicking Aftermove Review for an uncached game without a usable Share export, retrying a lookup, or selecting Find games sends an HTTPS GET request for a player name and month to api.chess.com. The request includes normal network details such as IP address. The extension omits credentials and referrer. The browser may cache the response. Only selected games enter review history. The service is operated by Chess.com and subject to its own policies.

## Chrome access

The archive host permission covers api.chess.com. The content script runs only on top-level www.chess.com game, daily game, game analysis and online play routes listed in the manifest. Chrome may describe this as permission to read and change data on www.chess.com. The script observes local page changes so the launcher can appear after a game ends, without network polling. The launcher uses Chrome’s tab API to open its own page. WebAssembly is enabled for the bundled Stockfish worker. The extension downloads no executable code.

## Data use and contact

Aftermove uses game information solely to provide the requested post-game review. Aftermove's handling of user data complies with the Chrome Web Store User Data Policy, including the Limited Use requirements. Aftermove does not sell user data or use it for advertising or creditworthiness decisions.

Privacy questions and requests can be submitted through the [Aftermove GitHub repository](https://github.com/thelokidev/aftermove/issues). Avoid including private game comments or other personal information in public issues.

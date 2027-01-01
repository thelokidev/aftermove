# Store listing

Text to paste into the Chrome Web Store dashboard. The name and summary come from the manifest.

## Store listing tab

**Description**

> Aftermove analyses chess games with Stockfish, right on the page.
>
> • Your finished games: open Aftermove from the Chess.com menu, pick a game, and get accuracy, a grade for every move, the key moments explained in words, and clock use.
> • Your own ideas: try moves on the board during a review. They are kept as side lines, graded, and included in the PGN you export.
> • Two engines: Stockfish 19 Lite, or the full-size Stockfish 19.
> • Games you are watching: the evaluation and best lines follow the board on your screen.
> • While you are playing another person: Aftermove is off, in every tab, until your game ends. There is no setting to change that.
>
> The engine runs on your own computer. There is no Aftermove account and no tracking.
>
> Standard chess only. Aftermove is an independent, open-source project. It is not affiliated with or endorsed by Chess.com.

**Category:** Games (or the closest one offered). **Language:** English

**Images:** the icon is `static/icons/128.png`; the 1280x800 screenshots are in this folder.

## Privacy tab

**Single purpose**

> Analyse chess games with a chess engine on Chess.com pages.

**Why `storage` is needed**

> Keeps the user's settings, username and saved side lines on the device, and notes which tab has a running game so that analysis stays off in all tabs while the user plays.

**Why host access is needed**

> www.chess.com: to read the game on the page and show the analysis there. api.chess.com: to list the user's finished games from Chess.com's public API.

**Remote code:** No. Stockfish (WebAssembly) is inside the package.

**Data usage:** the username goes only to Chess.com's own API, and nothing goes to the developer. The cautious answer is to tick "Personally identifiable information" (username) and "Website content" (games).

**Privacy policy:** https://github.com/thelokidev/aftermove/blob/main/PRIVACY.md

// Regenerates src/data/openings.json from the lichess-org/chess-openings TSV files (CC0).
// Usage: node scripts/build-openings.mjs a.tsv b.tsv c.tsv d.tsv e.tsv
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
const out = {};
for (const file of process.argv.slice(2)) {
  for (const line of readFileSync(file, 'utf8').trim().split('\n').slice(1)) {
    const [eco, name, pgn] = line.split('\t');
    const c = new Chess();
    c.loadPgn(pgn);
    // Key: placement + side to move. Enough to identify a named opening position.
    out[c.fen().split(' ').slice(0, 2).join(' ')] = `${eco} ${name}`;
  }
}
writeFileSync(new URL('../src/data/openings.json', import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, 'openings');

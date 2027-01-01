import { context, build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/engine', { recursive: true });
for (const f of ['panel.html', 'panel.css', 'icons']) cpSync(`static/${f}`, `dist/${f}`, { recursive: true });

// package.json holds the version, so `npm version minor` is all a release needs.
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
writeFileSync('dist/manifest.json', JSON.stringify({ ...json('static/manifest.json'), version: json('package.json').version }, null, 2));

// Single-threaded builds: the panel sits in a frame on Chess.com, where threads are not available.
// Each looks for the .wasm with its own base name.
const sf = 'node_modules/stockfish/';
for (const [from, to] of [['lite-single', 'lite'], ['single', 'full']]) {
  for (const ext of ['js', 'wasm']) cpSync(`${sf}bin/stockfish-19-${from}.${ext}`, `dist/engine/stockfish-${to}.${ext}`);
}
cpSync(`${sf}Copying.txt`, 'dist/engine/COPYING.txt');
cpSync('THIRD_PARTY.md', 'dist/THIRD_PARTY.md');
cpSync('LICENSE', 'dist/LICENSE');
cpSync('node_modules/chess.js/LICENSE', 'dist/chess-js-LICENSE.txt');

const options = {
  entryPoints: { report: 'src/engine/report.ts', background: 'src/background.ts', content: 'src/content/main.ts', bridge: 'src/content/bridge.ts', panel: 'src/panel/panel.ts' },
  outdir: 'dist', bundle: true, format: 'iife', target: 'chrome116', charset: 'utf8', logLevel: 'info',
};
if (process.argv.includes('--watch')) await (await context(options)).watch();
else await build(options);

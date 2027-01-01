import { build } from 'esbuild'
import sharp from 'sharp'
import { wood } from './wood.mjs'
import { zipSync } from 'fflate'
import { readFile, writeFile, cp, mkdir, readdir, copyFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await cp('static', 'dist', { recursive: true })
await wood('dist/wood.webp')
await build({
  entryPoints: ['src/app.tsx', 'src/button.ts', 'src/launch.ts'],
  outdir: 'dist',
  bundle: true,
  target: 'chrome120',
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  legalComments: 'inline',
})
for (const size of [16, 32, 48, 128]) {
  await sharp('static/mark.svg', { density: 384 })
    .resize(size)
    .png()
    .toFile('dist/' + size + '.png')
}
const files = {
  'cm-chessboard/assets/pieces/standard.svg': 'pieces.svg',
  '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2': 'inter.woff2',
}
for (const ext of ['js', 'wasm']) {
  const name = 'stockfish-19-lite-single.' + ext
  files['stockfish/bin/' + name] = name
}
for (const [file, name] of Object.entries(files)) await copyFile('node_modules/' + file, 'dist/' + name)
let credits =
  'Aftermove 1.2.0 — GPL-3.0-or-later\nIndependent software. Not affiliated with or endorsed by Chess.com.\n\n'
credits +=
  'Aftermove application source and build instructions: https://github.com/thelokidev/aftermove/tree/v1.2.0\n\n'
credits +=
  'Stockfish 19 Lite single-threaded from stockfish.js 19.0.2, GPLv3.\nEngine sources and build instructions: https://github.com/nmrugg/stockfish.js/tree/v19.0.2\n'
credits +=
  'Opening lines from lichess-org/chess-openings (CC0), https://github.com/lichess-org/chess-openings/tree/468fab651fdf9d85683f1536b60a90c069b45c32\n'
credits += (await readFile('dist/pieces.svg', 'utf8')).split('<!--')[1].split('-->')[0]
for (const name of [
  'chess.js',
  'lucide-react',
  'react',
  'react-dom',
  'scheduler',
  '@fontsource-variable/inter',
  'stockfish',
]) {
  credits +=
    '\n\n' +
    name +
    '\n' +
    (await readFile(
      'node_modules/' + name + '/' + (name === 'stockfish' ? 'Copying.txt' : 'LICENSE'),
      'utf8',
    ))
}
await writeFile('dist/credits.txt', credits)
const content = {}
const allowed = [
  'review.html',
  'style.css',
  'wood.webp',
  'walnut.css',
  'launch.js',
  'button.js',
  'manifest.json',
  'mark.svg',
  'app.js',
  'credits.txt',
  '16.png',
  '32.png',
  '48.png',
  '128.png',
  ...Object.values(files),
]
for (const name of await readdir('dist')) {
  if (!allowed.includes(name)) throw Error('Unexpected extension file: ' + name)
  content[name] = new Uint8Array(await readFile('dist/' + name))
}
if (Object.keys(content).length !== allowed.length) throw Error('Incomplete package')
await writeFile('Aftermove-1.2.0.zip', zipSync(content, { mtime: new Date(2026, 0, 1) }))
console.log('Built', Object.keys(content).length, 'files.')

import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
mkdirSync('release', { recursive: true });
const out = `../release/aftermove-${version}.zip`;
rmSync(`release/aftermove-${version}.zip`, { force: true });
if (process.platform === 'win32') execFileSync('tar.exe', ['-a', '-cf', out, ...readdirSync('dist')], { cwd: 'dist' });
else execFileSync('zip', ['-qr', out, '.'], { cwd: 'dist' });
console.log(`release/aftermove-${version}.zip`);

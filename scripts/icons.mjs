// Renders static/icon.svg to the PNG sizes Chrome wants. Run after changing the icon.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: process.env.CHROMIUM });
const p = await b.newPage();
for (const s of [16, 48, 128]) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:${s}px;height:${s}px}</style>${readFileSync('static/icon.svg', 'utf8')}`);
  await p.screenshot({ path: `static/icons/${s}.png`, omitBackground: true });
}
await b.close();

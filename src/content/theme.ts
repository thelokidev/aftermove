import type { Theme } from '../core/types';

/**
 * Aftermove borrows its look from Chess.com: colours, font, board and pieces are read from the page
 * as the user has set it up, so custom themes carry over. Images and fonts are fetched from the
 * site at run time; none are bundled.
 *
 * Each colour is a CSS expression resolved in the page, then a fallback for when its variable is gone.
 */
const COLORS: Record<string, [string, string]> = {
  page: ['var(--theme-background-color)', '#302e2b'], bg: ['var(--color-bg-opaque)', '#262421'], raised: ['var(--color-bg-container-light)', 'rgb(255 255 255 / .08)'],
  line: ['color-mix(in srgb, var(--color-icon-subtle) 25%, transparent)', 'rgb(255 255 255 / .1)'], ink: ['var(--color-icon-boldest)', 'rgb(255 255 255 / .85)'], muted: ['var(--color-icon-default)', 'rgb(255 255 255 / .5)'],
  accent: ['var(--color-icon-boldest)', '#ffffff'], link: ['var(--color-text-link)', '#009fd9'], button: ['var(--color-icon-win)', '#81b64c'], buttonInk: ['#ffffff', '#ffffff'],
  selected: ['color-mix(in srgb, var(--color-icon-boldest) 17%, transparent)', 'rgb(255 255 255 / .14)'],
  whiteSide: ['#ffffff', '#ffffff'], blackSide: ['#403d39', '#403d39'], lastMove: ['rgb(255 255 51 / .5)', 'rgb(255 255 51 / .5)'],
};
const PIECES = ['p', 'n', 'b', 'r', 'q', 'k'];
const WEBFONT = 'Chess Sans';

const urlIn = (css: string): string | null => /url\(["']?(.+?)["']?\)/.exec(css)?.[1] ?? null;
const cssVar = (name: string) => getComputedStyle(document.body).getPropertyValue(name).trim();
const boardUrl = () => urlIn(cssVar('--theme-board-style-image'));
const pieceUrl = (color: string, type: string) => urlIn(cssVar(`--theme-piece-set-${color}${type}`));

const files = new Map<string, Promise<string | null>>();
function asData(url: string): Promise<string | null> {
  const abs = new URL(url, location.href).href;
  let p = files.get(abs);
  if (!p) {
    p = fetch(abs)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => b && b.size < 1_500_000 ? new Promise<string>((done) => {
        const f = new FileReader();
        f.onload = () => done(String(f.result));
        f.readAsDataURL(b);
      }) : null)
      .catch(() => null);
    files.set(abs, p);
  }
  return p;
}

/** Finds the Latin file of a font the page has declared in a stylesheet we may read. */
function fontUrl(family: string): string | null {
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        const s = rule.style;
        if (s.getPropertyValue('font-family').replace(/["']/g, '') !== family || s.getPropertyValue('font-style') === 'italic') continue;
        const range = s.getPropertyValue('unicode-range');
        const url = urlIn(s.getPropertyValue('src'));
        if (url && (!range || /U\+0{0,4}-/i.test(range))) return new URL(url, sheet.href ?? location.href).href;
      }
    } catch { /* another origin's stylesheet */ }
  }
  return null;
}

function resolveColors(): Record<string, string> {
  const probe = document.createElement('i');
  probe.style.display = 'none';
  document.body.append(probe);
  const out: Record<string, string> = {};
  for (const [name, [wanted, fallback]] of Object.entries(COLORS)) {
    const missing = [...wanted.matchAll(/var\((--[\w-]+)\)/g)].some((m) => !cssVar(m[1]));
    probe.style.color = missing ? fallback : wanted;
    out[name] = getComputedStyle(probe).color || fallback;
  }
  probe.remove();
  return out;
}

/** The look right now, without images. Cheap enough to compare every second. */
const variables = [...new Set(Object.values(COLORS).flatMap(([expr]) =>
  [...expr.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])))];
let lastColors: Theme | undefined, colorKey = '';
export function readTheme(): Theme {
  const style = getComputedStyle(document.body);
  const key = JSON.stringify(variables.map((v) => style.getPropertyValue(v)));
  if (!lastColors || key !== colorKey) {
    lastColors = { colors: resolveColors(), pieces: {} };
    colorKey = key;
  }
  return lastColors;
}

export const themeKey = (t: Theme): string => JSON.stringify([t.colors, boardUrl(), pieceUrl('w', 'k'), pieceUrl('b', 'p')]);

export async function withAssets(t: Theme): Promise<Theme> {
  const load = (u: string | null) => (u ? asData(u) : Promise.resolve(null));
  const pieces: Record<string, string> = {};
  const [board, font] = await Promise.all([
    load(boardUrl()), load(fontUrl(WEBFONT)),
    ...['w', 'b'].flatMap((c) => PIECES.map(async (p) => {
      const d = await load(pieceUrl(c, p));
      if (d) pieces[c + p] = d;
      return null;
    })),
  ]);
  return { ...t, board: board ?? undefined, headingFont: font ?? undefined, pieces: Object.keys(pieces).length === 12 ? pieces : {} };
}

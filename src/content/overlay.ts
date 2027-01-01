import type { Arrow, Badge, Gauge, Theme } from '../core/types';
import type { ChessComAdapter } from '../sites/chesscom';

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.win, .pill { font: 14px/1.4 system-ui, 'Segoe UI', Helvetica, Arial, sans-serif; color: var(--ink, #ddd); }
.win { display: flex; flex-direction: column; background: var(--bg, #222); overflow: hidden; z-index: 90; }
.win.dock { position: absolute; border-radius: 5px; }
.win.float { position: fixed; z-index: 2147483000; width: 372px; height: min(680px, 88vh); right: 12px; top: 64px; border: 1px solid var(--line, #444);
  border-radius: 5px; box-shadow: 0 12px 40px rgb(0 0 0 / .45); resize: both; min-width: 300px; min-height: 260px; max-width: 96vw; max-height: 96vh; }
.win.full { position: fixed; right: 0; bottom: 0; z-index: 100; background: var(--page, #222); }
.bar { display: flex; align-items: center; gap: 4px; height: 36px; padding: 0 6px 0 12px; user-select: none; flex: none; border-bottom: 1px solid var(--line, #444); }
.float .bar { cursor: move; touch-action: none; }
.full .bar { background: var(--bg, #222); height: 42px; padding: 0 16px; }
.bar b { font: 700 15px 'Chess Sans', system-ui, sans-serif; flex: 1; }
button { all: unset; cursor: pointer; padding: 3px 9px; border-radius: 4px; color: var(--muted, #aaa); font-size: 13px; }
button:hover { color: var(--ink, #fff); background: var(--raised, #333); }
button:focus-visible { outline: 2px solid var(--link, #6fb1ff); }
iframe { flex: 1; width: 100%; border: 0; min-height: 0; color-scheme: normal; }
.dragging iframe { pointer-events: none; }
.pill { position: fixed; z-index: 2147483000; right: 16px; bottom: 16px; max-width: 300px; padding: 9px 15px; background: var(--bg, #222); color: var(--ink, #ddd); border: 1px solid var(--line, #444);
  border-radius: 5px; box-shadow: 0 4px 16px rgb(0 0 0 / .35); }
.pill.still { cursor: default; }
.pill.nudge { animation: nudge .4s; }
@keyframes nudge { 30% { transform: translateY(-8px); } }
svg { position: fixed; z-index: 80; pointer-events: none; }
.gauge { position: fixed; z-index: 80; pointer-events: none; border-radius: 3px; overflow: hidden; background: var(--blackSide, #403d39); }
.gauge i { position: absolute; left: 0; right: 0; bottom: 0; background: var(--whiteSide, #fff); transition: height .3s; }
.gauge.flipped i { bottom: auto; top: 0; }
.gauge span { position: absolute; left: 0; right: 0; text-align: center; font: 700 10px/1 system-ui, 'Segoe UI', sans-serif; }
[hidden] { display: none !important; }
`;

const COLOR: Record<Arrow['kind'], string> = { best: '#2f9e6e', alt: '#4a8fd6', played: '#d2583f' };
type Place = 'dock' | 'float' | 'full';

/**
 * Everything the extension adds over a page. One frame holds the panel, and it moves between the
 * site's side column, a floating window (when there is no column) and a full view under the
 * site's own menu. Moving restyles the same element, so the panel and its engine keep running.
 */
export class Overlay {
  private host = document.createElement('div');
  private root = this.host.attachShadow({ mode: 'closed' });
  private win = document.createElement('div');
  private pill = document.createElement('button');
  private expand = document.createElement('button');
  private close = document.createElement('button');
  private svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private frame: HTMLIFrameElement | null = null;
  private wanted: 'page' | 'full' | null = null;
  private place: Place | null = null;
  private arrows: Arrow[] = [];
  private badge: Badge | null = null;
  private gauge: Gauge | null = null;
  private bar = document.createElement('div');
  private flipped = false;
  private drawn = '';

  constructor(private site: ChessComAdapter, on: { full(v: boolean): void; dock(v: boolean): void }) {
    const style = document.createElement('style');
    style.textContent = CSS;
    this.win.setAttribute('role', 'complementary');
    this.win.setAttribute('aria-label', 'Aftermove analysis');
    const bar = document.createElement('div');
    bar.className = 'bar';
    const title = document.createElement('b');
    title.textContent = 'Aftermove';
    this.expand.onclick = () => on.full(this.wanted !== 'full');
    this.close.textContent = 'Hide';
    this.close.onclick = () => on.dock(false);
    bar.append(title, this.expand, this.close);
    this.win.append(bar);
    this.pill.className = 'pill';
    this.pill.onclick = () => !this.pill.classList.contains('still') && on.dock(true);
    this.win.hidden = this.pill.hidden = true;
    this.bar.hidden = true;
    this.root.append(style, this.svg, this.bar, this.win, this.pill);
    this.makeDraggable(bar);
    document.documentElement.append(this.host);
    setInterval(() => {
      if (document.hidden || !this.wanted) return;
      this.arrange();
      this.draw();
    }, 100);
  }

  wear(t: Theme): void {
    for (const [k, v] of Object.entries(t.colors)) this.host.style.setProperty(`--${k}`, v);
  }

  hide(): void {
    this.closePanel();
    this.pill.hidden = true;
  }

  /** A notice with no panel behind it: the engine is not even loaded. */
  notice(text: string): void {
    this.closePanel();
    this.pill.hidden = false;
    this.pill.classList.add('still');
    this.pill.textContent = text;
  }

  nudge(): void {
    this.pill.classList.remove('nudge');
    void this.pill.offsetWidth;
    this.pill.classList.add('nudge');
  }

  show(where: 'page' | 'full'): void {
    if (!this.frame) {
      this.frame = document.createElement('iframe');
      this.frame.src = chrome.runtime.getURL('panel.html');
      this.frame.title = 'Aftermove analysis';
      this.frame.allow = 'clipboard-write';
      this.win.append(this.frame);
    }
    const opening = where === 'full' && this.wanted !== 'full';
    this.wanted = where;
    this.win.hidden = false;
    // So that the arrow keys work straight away.
    if (opening) this.frame.focus();
    this.pill.hidden = true;
    this.arrange();
  }

  /** Closed by the user. The panel is dropped, so nothing runs behind their back. */
  minimise(): void {
    this.closePanel();
    this.pill.hidden = this.site.hasDockTab();
    this.pill.classList.remove('still');
    this.pill.textContent = 'Analyse with Aftermove';
  }

  setMarks(arrows: Arrow[], badge: Badge | null, gauge: Gauge | null, flipped: boolean): void {
    this.arrows = arrows;
    this.badge = badge;
    this.gauge = gauge;
    this.flipped = flipped;
    this.draw();
  }

  private closePanel(): void {
    this.frame?.remove();
    this.frame = null;
    this.wanted = this.place = null;
    this.win.hidden = true;
    this.arrows = [];
    this.badge = this.gauge = null;
    this.draw();
  }

  private arrange(): void {
    if (!this.wanted) return;
    const dock = this.wanted === 'page' ? this.site.dock() : null;
    const place: Place = this.wanted === 'full' ? 'full' : dock ? 'dock' : 'float';
    if (place !== this.place) {
      this.place = place;
      this.win.style.cssText = '';
      this.win.className = `win ${place}`;
      this.expand.textContent = place === 'full' ? 'Back to the page' : 'Full view';
      this.close.hidden = place === 'full';
    }
    if (dock) this.set({ left: dock.left + scrollX, top: dock.top + scrollY, width: dock.width, height: dock.height });
    if (place === 'full') this.set(this.site.stage());
  }

  private set(box: Record<string, number>): void {
    for (const [k, v] of Object.entries(box)) {
      const px = `${Math.round(v)}px`;
      if (this.win.style.getPropertyValue(k) !== px) this.win.style.setProperty(k, px);
    }
  }

  private draw(): void {
    const at = this.gauge && this.wanted === 'page' ? this.site.gauge() : null;
    this.bar.hidden = !at;
    if (at) {
      Object.assign(this.bar.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px` });
      drawGauge(this.bar, this.gauge!, this.flipped, at.width >= 16);
    }
    this.drawMarks();
  }

  private drawMarks(): void {
    const el = (this.arrows.length || this.badge) && this.wanted === 'page' ? this.site.board() : null;
    if (!el) {
      if (this.drawn) this.svg.replaceChildren();
      this.drawn = '';
      return;
    }
    const r = el.getBoundingClientRect();
    const key = JSON.stringify([r.left, r.top, r.width, this.flipped, this.arrows, this.badge]);
    if (key === this.drawn) return;
    this.drawn = key;
    Object.assign(this.svg.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.width}px` });
    this.svg.setAttribute('viewBox', '0 0 8 8');
    this.svg.replaceChildren(...this.arrows.map((a) => arrow(a, this.flipped)), ...(this.badge ? [badge(this.badge, this.flipped)] : []));
  }

  private makeDraggable(bar: HTMLElement): void {
    bar.addEventListener('pointerdown', (e) => {
      if (this.place !== 'float' || (e.target as Element).closest('button')) return;
      const r = this.win.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      bar.setPointerCapture(e.pointerId);
      this.win.classList.add('dragging');
      const move = (m: PointerEvent) => {
        const x = Math.min(Math.max(m.clientX - dx, 60 - r.width), innerWidth - 60);
        const y = Math.min(Math.max(m.clientY - dy, 0), innerHeight - 34);
        Object.assign(this.win.style, { left: `${x}px`, top: `${y}px`, right: 'auto' });
      };
      const up = () => {
        bar.removeEventListener('pointermove', move);
        this.win.classList.remove('dragging');
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up, { once: true });
      bar.addEventListener('pointercancel', up, { once: true });
    });
  }
}

/** White's share as a column beside the board, with the evaluation at the end of the side that is ahead. */
const gauges = new WeakMap<HTMLElement, string>();
export function drawGauge(el: HTMLElement, g: Gauge, flipped: boolean, label = true): void {
  const key = JSON.stringify([g, flipped, label]);
  if (gauges.get(el) === key) return;
  gauges.set(el, key);
  el.className = `gauge${flipped ? ' flipped' : ''}`;
  if (!el.firstElementChild) el.append(document.createElement('i'), document.createElement('span'));
  const [fill, text] = el.children as unknown as [HTMLElement, HTMLElement];
  const ahead = g.white >= 50;
  fill.style.height = `${g.white}%`;
  if (text.textContent !== g.text) text.textContent = g.text;
  text.hidden = !label;
  text.style.cssText = `${ahead !== flipped ? 'bottom' : 'top'}:5px;color:${ahead ? '#2b2926' : '#fff'}`;
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `Evaluation ${ahead ? '' : '-'}${g.text}`);
}

const SVG = 'http://www.w3.org/2000/svg';
export const KIND_COLOR: Record<string, string> = {
  brilliant: '#26c2a3', great: '#5b8bd0', best: '#81b64c', excellent: '#96bc4b', good: '#77915f', book: '#a88865', forced: '#7d8a93',
  inaccuracy: '#f7c631', mistake: '#ff7f2a', blunder: '#fa412d',
};

/** A round mark on the top right corner of a square, like a sticker on the piece. */
export function badge(b: Badge, flipped: boolean): SVGElement {
  const f = b.square.charCodeAt(0) - 97, r = Number(b.square[1]) - 1;
  const [x, y] = flipped ? [7 - f, r] : [f, 7 - r];
  const R = 0.21;
  const cx = Math.min(x + 0.93, 8 - R - 0.02), cy = Math.max(y + 0.07, R + 0.02);
  const el = (tag: string, attrs: Record<string, string | number>) => {
    const n = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };
  const text = el('text', { x: cx, y: cy, fill: '#fff', 'font-size': b.glyph.length > 1 ? 0.25 : 0.29, 'font-weight': 800, 'font-family': 'system-ui, "Segoe UI", sans-serif', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
  text.textContent = b.glyph;
  const g = el('g', { 'data-badge': b.kind });
  g.append(el('circle', { cx, cy: cy + 0.02, r: R, fill: 'rgb(0 0 0 / .35)' }), el('circle', { cx, cy, r: R, fill: KIND_COLOR[b.kind] ?? '#777' }), text);
  return g;
}

export function arrow(a: Arrow, flipped: boolean): SVGElement {
  const at = (sq: string): [number, number] => {
    const f = sq.charCodeAt(0) - 97, r = Number(sq[1]) - 1;
    return flipped ? [7.5 - f, r + 0.5] : [f + 0.5, 7.5 - r];
  };
  const [x1, y1] = at(a.from), [x2, y2] = at(a.to);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const w = a.kind === 'best' ? 0.085 : 0.06, head = 0.34, wing = 0.2;
  const bx = x2 - ux * head, by = y2 - uy * head;
  const pts = [
    [x1 + ux * 0.3 - uy * w, y1 + uy * 0.3 + ux * w], [bx - uy * w, by + ux * w], [bx - uy * wing, by + ux * wing],
    [x2, y2], [bx + uy * wing, by - ux * wing], [bx + uy * w, by - ux * w], [x1 + ux * 0.3 + uy * w, y1 + uy * 0.3 - ux * w],
  ];
  const p = document.createElementNS(SVG, 'polygon');
  p.setAttribute('points', pts.map((q) => q.map((n) => n.toFixed(3)).join(',')).join(' '));
  p.setAttribute('fill', COLOR[a.kind]);
  p.setAttribute('opacity', a.kind === 'alt' ? '0.55' : '0.85');
  return p;
}

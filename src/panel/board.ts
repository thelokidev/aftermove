import { Chess } from 'chess.js';
import { arrow, badge } from '../content/overlay';
import type { Arrow, Badge, Theme } from '../core/types';
import { fill, h, svg } from './dom';

const GLYPH: Record<string, string> = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };

interface Shown { fen: string; last?: string; arrows: Arrow[]; badge: Badge | null; flipped: boolean; theme: Theme | null }

/** The full view's own board, drawn with the user's Chess.com board and pieces. Moves can be made on it. */
export class Board {
  // Preserve squares and piece images while engine arrows change or the user drags.
  private readonly cells = Array.from({ length: 64 }, () => h('div'));
  private readonly marks = svg('svg', { viewBox: '0 0 8 8' });
  private themeVersion = 0;
  private shown: Shown | null = null;
  private from: string | null = null;
  private targets: { to: string; promotion?: string }[] = [];
  private choosing: string | null = null;
  private drag: { el: HTMLElement; x: number; y: number; moved: boolean; again: boolean } | null = null;

  constructor(private el: HTMLElement, private onMove: (uci: string) => void) {
    el.append(...this.cells, this.marks);
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', () => this.pick(null));
  }

  draw(o: Shown): void {
    if (o.fen !== this.shown?.fen) this.from = this.choosing = this.drag = null, this.targets = [];
    const prev = this.shown;
    this.shown = o;
    const changedTheme = o.theme !== prev?.theme || !prev;
    if (changedTheme) this.themeVersion++;
    fill(this.marks, [o.arrows, o.badge, o.flipped], () =>
      [...o.arrows.map((a) => arrow(a, o.flipped)), ...(o.badge ? [badge(o.badge, o.flipped)] : [])]);
    const { el } = this;
    const image = (ch: string) => {
      const white = ch === ch.toUpperCase();
      const src = o.theme?.pieces[(white ? 'w' : 'b') + ch.toLowerCase()];
      return src ? h('img', { src, alt: '', draggable: 'false' }) : h('span', { class: white ? 'pw' : 'pb' }, GLYPH[ch.toLowerCase()] + '\uFE0E');
    };
    if (changedTheme) {
      const board = o.theme?.board;
      el.style.backgroundImage = board ? `url("${board}")` : '';
      el.classList.toggle('plain', !board);
    }
    if (prev !== o && !changedTheme && prev?.fen === o.fen && prev.last === o.last && prev.flipped === o.flipped) return;
    const rows = o.fen.split(' ')[0].split('/').map((r) => [...r.replace(/\d/g, (d) => ' '.repeat(+d))]);
    const turn = o.fen.split(' ')[1];
    this.cells.forEach((cell, i) => {
      const [r, f] = o.flipped ? [7 - (i >> 3), 7 - (i & 7)] : [i >> 3, i & 7];
      const ch = rows[r][f];
      const sq = 'abcdefgh'[f] + (8 - r);
      const cls = [(r + f) % 2 ? 'dark' : 'light'];
      if (sq === this.from || o.last?.startsWith(sq) || o.last?.slice(2, 4) === sq) cls.push('last');
      if (this.targets.some((t) => t.to === sq)) cls.push(ch === ' ' ? 'to' : 'take');
      if (ch !== ' ' && (ch === ch.toUpperCase() ? 'w' : 'b') === turn) cls.push('mine');
      const style = cls.join(' ');
      if (cell.className !== style) cell.className = style;
      if (cell.dataset.sq !== sq) cell.dataset.sq = sq;
      fill(cell, [sq, ch, this.themeVersion], () => [
        i % 8 === 0 ? h('small', { class: 'rank' }, 8 - r) : null,
        i >= 56 ? h('small', { class: 'file' }, 'abcdefgh'[f]) : null,
        ch === ' ' ? null : image(ch),
      ]);
    });
    el.querySelector('.promote')?.remove();
    const chooser = this.choosing ? h('div', { class: 'promote', role: 'group', 'aria-label': 'Promote to' }, ...['q', 'r', 'b', 'n'].map((p) =>
      h('button', { 'data-promote': p, 'aria-label': { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p] }, image(turn === 'w' ? p.toUpperCase() : p)))) : null;
    if (chooser) el.append(chooser);
    if (prev?.fen !== o.fen) el.setAttribute('aria-label', `Board: ${o.fen}`);
  }

  private redraw = () => this.shown && this.draw(this.shown);

  private pick(sq: string | null): void {
    this.from = sq;
    this.choosing = this.drag = null;
    this.targets = [];
    if (sq && this.shown) {
      try {
        this.targets = new Chess(this.shown.fen).moves({ verbose: true }).filter((m) => m.from === sq).map((m) => ({ to: m.to, promotion: m.promotion }));
      } catch { /* not a position moves can be made in */ }
    }
    this.redraw();
  }

  private at(e: PointerEvent): string | null {
    const b = this.el.getBoundingClientRect();
    const x = Math.floor(((e.clientX - b.left) / b.width) * 8), y = Math.floor(((e.clientY - b.top) / b.height) * 8);
    if (x < 0 || y < 0 || x > 7 || y > 7) return null;
    return this.shown?.flipped ? 'hgfedcba'[x] + (y + 1) : 'abcdefgh'[x] + (8 - y);
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0 || !this.shown) return;
    const chosen = (e.target as Element).closest('[data-promote]')?.getAttribute('data-promote');
    if (chosen) return this.finish(this.choosing! + chosen);
    if (this.choosing) return this.pick(null);
    const sq = this.at(e);
    if (!sq) return;
    if (this.from && this.targets.some((t) => t.to === sq)) return this.go(sq);
    if (!this.el.querySelector(`[data-sq=${sq}].mine`)) return this.pick(null);
    const again = this.from === sq;
    this.pick(sq);
    const el = this.el.querySelector<HTMLElement>(`[data-sq=${sq}] > :is(img, span)`);
    if (!el) return;
    this.drag = { el, x: e.clientX, y: e.clientY, moved: false, again };
    this.el.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    d.el.classList.add('held');
    d.el.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.moved) return d.again ? this.pick(null) : undefined;
    d.el.classList.remove('held');
    d.el.style.transform = '';
    const sq = this.at(e);
    if (sq && this.targets.some((t) => t.to === sq)) this.go(sq);
    else this.pick(null);
  }

  private go(to: string): void {
    const uci = this.from! + to;
    if (this.targets.some((t) => t.to === to && t.promotion)) {
      this.choosing = uci;
      this.redraw();
    } else this.finish(uci);
  }

  private finish(uci: string): void {
    this.pick(null);
    this.onMove(uci);
  }
}

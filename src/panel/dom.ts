type Child = Node | string | number | null | undefined | false;
type Props = Record<string, string | boolean | number | ((e: Event) => void) | undefined>;

/** Builds an element. Text is always set as text, never parsed as HTML. */
export function h(tag: string, props: Props = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k, v);
    else if (k === 'style') el.style.cssText = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

export function svg(tag: string, attrs: Record<string, string | number>, ...children: Node[]): SVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

const keys = new WeakMap<Element, string>();

/** Rebuilds a section only when what it shows has changed. Returns whether it did. */
export function fill(el: Element, key: unknown, build: () => (Node | null)[]): boolean {
  const k = JSON.stringify(key);
  if (keys.get(el) === k) return false;
  keys.set(el, k);
  el.replaceChildren(...build().filter((n): n is Node => n !== null));
  return true;
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

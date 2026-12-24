/** A few helpers to build the interface without a framework. */
type Kid = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k || k === '') e.append(k); return e;
}

/** Element from SVG or HTML text (only for markup that is part of the program). */
export function markup<T extends Element = SVGSVGElement>(s: string): T { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild as T; }

/** A text that is only written when it changes. */
export class Txt {
  private last = ''; readonly node = document.createTextNode('');
  set(s: string) { if (s !== this.last) { this.last = s; this.node.data = s; } }
}

/** Class that is only switched when the state changes. */
export class Flag {
  private last = false;
  constructor(private el: Element, private cls: string) {}
  set(on: boolean) { if (on !== this.last) { this.last = on; this.el.classList.toggle(this.cls, on); } }
  get on() { return this.last; }
}

/**
 * An inline `svg` as the shapes, glyphs and text the PDF writer draws
 * (process/ACCESSIBLE_PDF_SVG.md). It covers what an engraved score uses; an
 * `svg` with anything else that draws is left out whole, and says what it was.
 *
 * Each part keeps its element's own units, with one matrix from there to page
 * points, so stroke widths, dashes and font sizes scale with it.
 */

/** `a b c d e f`, as SVG and PDF both write it. */
export type Matrix = [number, number, number, number, number, number];

export interface Paint {
  /** `#rrggbb`. */
  color: string;
  /** Below 1 for a translucent colour. */
  opacity?: number;
}

export interface PathPart {
  kind: 'path';
  matrix: Matrix;
  /** SVG path data. */
  d: string;
  fill?: Paint & { evenOdd?: true };
  stroke?: Paint & {
    width: number;
    cap: 'butt' | 'round' | 'square';
    join: 'miter' | 'round' | 'bevel';
    miterLimit: number;
    dash?: { lengths: number[]; offset: number };
  };
}

/** Characters of a music or icon font, drawn as outlines: the font isn't embedded. */
export interface GlyphsPart extends Paint {
  kind: 'glyphs';
  matrix: Matrix;
  font: number;
  size: number;
  /** Each character on its baseline. */
  glyphs: { char: string; x: number; y: number }[];
}

/** A run of text on one baseline, fitted to the width the browser gave it. */
export interface TextPart extends Paint {
  kind: 'text';
  matrix: Matrix;
  font: number;
  size: number;
  text: string;
  x: number;
  y: number;
  width: number;
}

export type DrawingPart = PathPart | GlyphsPart | TextPart;

/** A text run being read: the text node it's in, and where it ends so far. */
type OpenRun = TextPart & { node: number; end: number };

/** Elements that draw nothing where they stand. */
const NOT_DRAWN = new Set([
  'clipPath',
  'defs',
  'desc',
  'filter',
  'linearGradient',
  'marker',
  'mask',
  'metadata',
  'pattern',
  'radialGradient',
  'script',
  'style',
  'symbol',
  'title',
]);
const GROUPS = new Set(['g', 'a']);
/** Effects the writer doesn't draw, by their computed property. */
const EFFECTS = ['clip-path', 'mask-image', 'filter', 'marker-start', 'marker-mid', 'marker-end'];
const PRIVATE_USE = /\p{Co}/u;
const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}]/u;

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/** A computed colour, or null for `none` and a fully transparent one. */
export function paintOf(value: string, opacity: string): Paint | null {
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/.exec(value);
  if (!m) return null;
  const alpha = (m[4] === undefined ? 1 : Number(m[4])) * (opacity === '' ? 1 : Number(opacity));
  if (!(alpha > 0)) return null;
  const color = '#' + [m[1], m[2], m[3]].map(n => Number(n).toString(16).padStart(2, '0')).join('');
  return alpha < 1 ? { color, opacity: alpha } : { color };
}

/** The path data of a basic shape, from its lengths in user units. */
export function shapePath(name: string, value: (attribute: string) => number): string {
  const v = value;
  if (name === 'line') return `M${v('x1')} ${v('y1')}L${v('x2')} ${v('y2')}`;
  if (name === 'rect') {
    const [x, y, w, h] = [v('x'), v('y'), v('width'), v('height')];
    if (!(w > 0 && h > 0)) return '';
    // One radius given stands for both.
    const rx = Math.min(v('rx') || v('ry'), w / 2);
    const ry = Math.min(v('ry') || v('rx'), h / 2);
    if (!(rx > 0 && ry > 0)) return `M${x} ${y}h${w}v${h}h${-w}z`;
    const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
    return (
      `M${x + rx} ${y}h${w - 2 * rx}${arc(rx, ry)}v${h - 2 * ry}${arc(-rx, ry)}` +
      `h${2 * rx - w}${arc(-rx, -ry)}v${2 * ry - h}${arc(rx, -ry)}z`
    );
  }
  const rx = name === 'circle' ? v('r') : v('rx');
  const ry = name === 'circle' ? v('r') : v('ry');
  if (!(rx > 0 && ry > 0)) return '';
  const half = (dx: number) => `a${rx} ${ry} 0 1 0 ${dx} 0`;
  return `M${v('cx') - rx} ${v('cy')}${half(2 * rx)}${half(-2 * rx)}z`;
}

/**
 * The characters of a `text` element that have a position, in order: all of
 * them where white space is kept, otherwise as SVG collapses it.
 */
export function addressable(nodes: { data: string; keepsSpace: boolean }[]): {
  node: number;
  char: string;
}[] {
  const out: { node: number; char: string; collapsible: boolean }[] = [];
  nodes.forEach(({ data, keepsSpace }, node) => {
    for (const unit of data.split('')) {
      const collapsible = !keepsSpace && /[ \t\r\n]/.test(unit);
      const last = out[out.length - 1];
      if (collapsible && (!last || last.collapsible)) continue;
      out.push({ node, char: collapsible ? ' ' : unit, collapsible });
    }
  });
  if (out[out.length - 1]?.collapsible) out.pop();
  return out.map(({ node, char }) => ({ node, char }));
}

/**
 * Put a copy of what each `use` refers to in its place, so the browser styles
 * and places it like any other element. Returns what puts them back.
 */
function expandUses(svg: SVGSVGElement): () => void {
  const doc = svg.ownerDocument;
  const undo: (() => void)[] = [];
  const svgNs = 'http://www.w3.org/2000/svg';
  // A copy may hold uses of its own; the limit stops one that refers to itself.
  for (let round = 0; round < 5; round++) {
    const uses = Array.from(svg.querySelectorAll('use')).filter(
      use => !use.closest('defs, symbol')
    );
    if (uses.length === 0) break;
    for (const use of uses) {
      const href = use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '';
      const target = href.startsWith('#') ? doc.getElementById(href.slice(1)) : null;
      // A symbol or svg with a view box is scaled into the use: not expanded.
      if (!target || target.localName === 'svg' || target.hasAttribute('viewBox')) continue;
      const group = doc.createElementNS(svgNs, 'g');
      for (const { name, value } of Array.from(use.attributes)) {
        if (!/^(x|y|width|height|id|href|xlink:href)$/.test(name)) group.setAttribute(name, value);
      }
      const { x, y } = use as SVGUseElement;
      const move = `translate(${x.baseVal.value} ${y.baseVal.value})`;
      group.setAttribute('transform', `${use.getAttribute('transform') ?? ''} ${move}`.trim());
      const copy = target.cloneNode(true) as Element;
      if (target.localName === 'symbol') group.append(...Array.from(copy.childNodes));
      else group.append(copy);
      use.replaceWith(group);
      undo.unshift(() => group.replaceWith(use));
    }
  }
  return () => undo.forEach(back => back());
}

/**
 * The parts of an `svg` in paint order, or what stops it being drawn.
 * `toPage` takes the CSS pixels of its content box to page points.
 */
export function describeSvg(
  svg: SVGSVGElement,
  toPage: Matrix,
  fontIndex: (style: CSSStyleDeclaration) => number
): { parts: DrawingPart[] } | { unsupported: string } {
  const win = svg.ownerDocument.defaultView as Window & typeof globalThis;
  const parts: DrawingPart[] = [];
  let unsupported: string | null = null;
  const matrixOf = (el: SVGGraphicsElement): Matrix | null => {
    const m = el.getCTM();
    return m && multiply(toPage, [m.a, m.b, m.c, m.d, m.e, m.f]);
  };

  const shape = (el: SVGGeometryElement, style: CSSStyleDeclaration) => {
    const name = el.localName;
    let d: string;
    if (name === 'path') d = el.getAttribute('d') ?? '';
    else if (name === 'polyline' || name === 'polygon') {
      const points = (el.getAttribute('points') ?? '').trim();
      d = points ? `M${points}${name === 'polygon' ? 'z' : ''}` : '';
    } else {
      d = shapePath(name, attribute => {
        const length = (el as unknown as Record<string, SVGAnimatedLength>)[attribute];
        return length?.baseVal.value ?? 0;
      });
    }
    const matrix = matrixOf(el);
    if (!d.trim() || !matrix) return;
    const fill = name === 'line' ? null : paintOf(style.fill, style.fillOpacity);
    const stroke = paintOf(style.stroke, style.strokeOpacity);
    const width = parseFloat(style.strokeWidth);
    const part: PathPart = { kind: 'path', matrix, d };
    if (fill) part.fill = { ...fill, ...(style.fillRule === 'evenodd' ? { evenOdd: true } : {}) };
    if (stroke && width > 0) {
      const lengths = (style.strokeDasharray.match(/[\d.]+/g) ?? []).map(Number);
      part.stroke = {
        ...stroke,
        width,
        cap: style.strokeLinecap as 'butt',
        join: /^(round|bevel)$/.test(style.strokeLinejoin)
          ? (style.strokeLinejoin as 'round')
          : 'miter',
        miterLimit: parseFloat(style.strokeMiterlimit) || 4,
        ...(lengths.some(n => n > 0)
          ? { dash: { lengths, offset: parseFloat(style.strokeDashoffset) || 0 } }
          : {}),
      };
    }
    if (part.fill || part.stroke) parts.push(part);
  };

  const text = (el: SVGTextElement) => {
    const nodes: { data: string; keepsSpace: boolean; style: CSSStyleDeclaration }[] = [];
    const collect = (parent: Element) => {
      const style = win.getComputedStyle(parent);
      if (style.display === 'none') return;
      for (const child of Array.from(parent.childNodes)) {
        if (child.nodeType === 3) {
          const keepsSpace = /^(pre|break-spaces)/.test(style.whiteSpace);
          nodes.push({ data: (child as Text).data, keepsSpace, style });
        } else if (child.nodeType === 1 && !NOT_DRAWN.has((child as Element).localName)) {
          const inner = child as Element;
          if (inner.localName === 'tspan' || inner.localName === 'a') collect(inner);
          else unsupported ??= `svg ${inner.localName}`;
        }
      }
    };
    collect(el);
    const chars = addressable(nodes);
    if (!chars.some(c => c.char.trim())) return;
    const matrix = matrixOf(el);
    if (!matrix) return;
    // A browser that counts them otherwise would put letters in the wrong places.
    if (chars.length !== el.getNumberOfChars() || chars.some(c => RIGHT_TO_LEFT.test(c.char))) {
      unsupported ??= 'svg text';
      return;
    }
    let run = null as OpenRun | null;
    let glyphs = null as { part: GlyphsPart; node: number } | null;
    const endRun = () => {
      if (run) {
        const { node: _node, end: _end, ...part } = run;
        parts.push({ ...part, text: part.text.trimEnd() });
      }
      run = null;
    };
    for (let i = 0; i < chars.length; i++) {
      const { node } = chars[i];
      let char = chars[i].char;
      const at = i;
      // The second half of a surrogate pair has no place of its own.
      if (/[\uD800-\uDBFF]/.test(char) && chars[i + 1]) char += chars[++i].char;
      const { style } = nodes[node];
      const paint = style.visibility === 'visible' ? paintOf(style.fill, style.fillOpacity) : null;
      if (!paint) {
        endRun();
        continue;
      }
      if (el.getRotationOfChar(at) !== 0) {
        unsupported ??= 'svg text';
        return;
      }
      const { x, y } = el.getStartPositionOfChar(at);
      const size = parseFloat(style.fontSize);
      if (PRIVATE_USE.test(char)) {
        endRun();
        if (glyphs?.node !== node) {
          const font = fontIndex(style);
          glyphs = { node, part: { kind: 'glyphs', matrix, ...paint, font, size, glyphs: [] } };
          parts.push(glyphs.part);
        }
        glyphs.part.glyphs.push({ char, x, y });
        continue;
      }
      // A character placed by itself (an x of its own, a dy) starts another run.
      const follows =
        run !== null &&
        run.node === node &&
        Math.abs(x - run.end) < size / 4 &&
        Math.abs(y - run.y) < 0.01;
      if (!follows) endRun();
      const blank = !char.trim();
      if (!run && blank) continue;
      run ??= {
        kind: 'text',
        matrix,
        ...paint,
        font: fontIndex(style),
        size,
        text: '',
        x,
        y,
        width: 0,
        node,
        end: x,
      };
      run.text += char;
      run.end = el.getEndPositionOfChar(i).x;
      // A space at the end draws nothing, so its width isn't the text's.
      if (!blank) run.width = run.end - run.x;
    }
    endRun();
  };

  const walk = (el: Element) => {
    if (unsupported || NOT_DRAWN.has(el.localName)) return;
    const style = win.getComputedStyle(el);
    if (style.display === 'none') return;
    for (const property of EFFECTS) {
      const value = style.getPropertyValue(property);
      if (value && value !== 'none') unsupported ??= `svg ${property}`;
    }
    if (parseFloat(style.opacity) < 1) unsupported ??= 'svg opacity';
    if (GROUPS.has(el.localName)) {
      for (const child of Array.from(el.children)) walk(child);
      return;
    }
    if (/^url\(/.test(style.fill) || /^url\(/.test(style.stroke)) {
      unsupported ??= 'svg gradient or pattern';
      return;
    }
    if (el.localName === 'text') text(el as SVGTextElement);
    else if (/^(path|line|rect|circle|ellipse|polyline|polygon)$/.test(el.localName)) {
      if (style.visibility === 'visible') shape(el as SVGGeometryElement, style);
    } else unsupported ??= `svg ${el.localName}`;
  };

  const restore = expandUses(svg);
  try {
    for (const child of Array.from(svg.children)) walk(child);
  } finally {
    restore();
  }
  return unsupported ? { unsupported } : { parts };
}

/**
 * Preview hot reload: plan how to turn one written preview document into the
 * next by replacing, inserting and removing whole elements, or say why the
 * whole document must be rewritten instead (process/PREVIEW_HOT_RELOAD.md).
 *
 * Compares two renders' OUTPUT, never the live DOM: reading-system scripts add
 * nodes the output never had, and only the author's change should count. The
 * plan's nodes belong to the two parsed documents; mapping them to the live
 * preview is the caller's job.
 *
 * Phase 0 uses this to measure real edits (how much changes, how often a
 * patch would be possible); nothing patches yet.
 */

/** Elements whose children are blocks: a change inside one recurses into it
 *  rather than replacing it whole. Anything else is replaced as a unit (the
 *  block floor: a changed `em` replaces its paragraph). */
const CONTAINERS = new Set([
  'body',
  'main',
  'section',
  'article',
  'aside',
  'nav',
  'header',
  'footer',
  'div',
  'blockquote',
  'ul',
  'ol',
  'dl',
  'figure',
  'table',
  'thead',
  'tbody',
  'tfoot',
]);

/** Elements a patch must never insert or remove: an inserted script does not
 *  reliably run. (Inserted `style` and `link` elements apply as usual, and
 *  every abc2svg SVG carries a `style` of its own.) */
const UNSAFE = 'script';

/** Above this many alignment cells (old × new children of one parent) the plan
 *  gives up rather than run a large LCS on every keystroke. */
const MAX_LCS_CELLS = 250_000;

export type FallbackReason =
  | 'parse' // a side has no head or body
  | 'root-attributes' // html or body attributes differ
  | 'head' // a head change other than a stylesheet href
  | 'loose-text' // text changed outside any block
  | 'unsafe-element' // a changed subtree holds a script
  | 'enhanced' // a changed element is, holds or sits in script-enhanced content
  | 'too-large' // alignment too big to compute
  | 'too-much'; // more than maxChangedShare of the body changed

export interface PatchOp {
  type: 'replace' | 'insert' | 'remove';
  /** The node in the previous output (replace, remove). */
  oldNode?: Node;
  /** The node in the new output (replace, insert). */
  newNode?: Node;
  /** replace and remove: the previous output's parent. insert: the previous
   *  output's parent to insert into, before `beforeOld` (null = append). */
  oldParent: Element;
  beforeOld?: Node | null;
}

export interface StylesheetSwap {
  oldLink: Element;
  newHref: string;
}

export interface PatchPlan {
  /** The two strings were identical: nothing to do. */
  identical: boolean;
  /** The new output as parsed (null when identical or unparsable): the next
   *  plan's baseline, so its nodes stay the keys of the caller's node map. */
  newDoc: Document | null;
  /** Elements left as they are, as (previous, new) pairs: whole unchanged
   *  subtrees (`same`), and containers recursed into (`container`, whose
   *  children are covered by their own pairs and ops). Lets the caller carry
   *  its node map over to the new output. */
  kept: Array<{ kind: 'same' | 'container'; oldNode: Element; newNode: Element }>;
  /** Why the whole document must be rewritten, or null if the plan applies. */
  fallback: FallbackReason | null;
  ops: PatchOp[];
  stylesheetSwaps: StylesheetSwap[];
  stats: {
    replaced: number;
    inserted: number;
    removed: number;
    /** Serialised length of everything replaced, inserted or removed. */
    changedChars: number;
    bodyChars: number;
  };
}

export interface PatchPlanOptions {
  /** Selector for content reading-system scripts enhance; a change that
   *  touches it falls back. Empty: nothing is enhanced. */
  enhances?: string;
  /** Share of the body (0–1) above which the plan falls back. */
  maxChangedShare?: number;
  /** Parser, for tests; defaults to a fresh DOMParser. */
  parse?: (html: string) => Document;
}

interface Walk {
  ops: PatchOp[];
  kept: PatchPlan['kept'];
  fallback: FallbackReason | null;
}

const emptyStats = (bodyChars = 0): PatchPlan['stats'] => ({
  replaced: 0,
  inserted: 0,
  removed: 0,
  changedChars: 0,
  bodyChars,
});

function serialise(node: Node): string {
  return node.nodeType === 1 ? (node as Element).outerHTML : (node.textContent ?? '');
}

function sameAttributes(a: Element, b: Element): boolean {
  if (a.attributes.length !== b.attributes.length) return false;
  for (const attr of Array.from(a.attributes)) {
    if (b.getAttributeNS(attr.namespaceURI, attr.localName) !== attr.value) return false;
  }
  return true;
}

/** Children that matter: elements and non-blank text. Comments and the
 *  whitespace between blocks are ignored. */
function significantChildren(parent: Element): Node[] {
  return Array.from(parent.childNodes).filter(
    n => n.nodeType === 1 || (n.nodeType === 3 && (n.textContent ?? '').trim() !== '')
  );
}

/** Pairs of matching indices (old, new) by serialised content: a two-ended
 *  trim, then an LCS over the middle. Null when the middle is too large. */
function alignChildren(oldKeys: string[], newKeys: string[]): Array<[number, number]> | null {
  const pairs: Array<[number, number]> = [];
  let start = 0;
  while (start < oldKeys.length && start < newKeys.length && oldKeys[start] === newKeys[start]) {
    pairs.push([start, start]);
    start++;
  }
  let oldEnd = oldKeys.length;
  let newEnd = newKeys.length;
  const tail: Array<[number, number]> = [];
  while (oldEnd > start && newEnd > start && oldKeys[oldEnd - 1] === newKeys[newEnd - 1]) {
    oldEnd--;
    newEnd--;
    tail.unshift([oldEnd, newEnd]);
  }
  const m = oldEnd - start;
  const n = newEnd - start;
  if (m > 0 && n > 0) {
    if (m * n > MAX_LCS_CELLS) return null;
    // lengths[i][j]: LCS length of old[start+i..oldEnd) and new[start+j..newEnd).
    const lengths: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        lengths[i][j] =
          oldKeys[start + i] === newKeys[start + j]
            ? lengths[i + 1][j + 1] + 1
            : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (oldKeys[start + i] === newKeys[start + j]) {
        pairs.push([start + i, start + j]);
        i++;
        j++;
      } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
        i++;
      } else {
        j++;
      }
    }
  }
  return pairs.concat(tail);
}

function canRecurse(a: Node, b: Node): boolean {
  if (a.nodeType !== 1 || b.nodeType !== 1) return false;
  const ea = a as Element;
  const eb = b as Element;
  return ea.localName === eb.localName && CONTAINERS.has(ea.localName) && sameAttributes(ea, eb);
}

/** Diff the children of two matching containers, adding ops to `walk`. */
function diffChildren(oldParent: Element, newParent: Element, walk: Walk): void {
  const oldKids = significantChildren(oldParent);
  const newKids = significantChildren(newParent);
  const pairs = alignChildren(oldKids.map(serialise), newKids.map(serialise));
  if (!pairs) {
    walk.fallback = 'too-large';
    return;
  }
  for (const [mo, mn] of pairs) {
    const o = oldKids[mo];
    const nw = newKids[mn];
    if (o.nodeType === 1 && nw.nodeType === 1)
      walk.kept.push({ kind: 'same', oldNode: o as Element, newNode: nw as Element });
  }
  // Walk the gaps between matched pairs; within a gap, pair old and new
  // children by position, recursing into matching containers.
  let oi = 0;
  let ni = 0;
  for (const [mo, mn] of [...pairs, [oldKids.length, newKids.length] as [number, number]]) {
    const gapOld = oldKids.slice(oi, mo);
    const gapNew = newKids.slice(ni, mn);
    const beforeOld = mo < oldKids.length ? oldKids[mo] : null;
    const shared = Math.min(gapOld.length, gapNew.length);
    for (let k = 0; k < shared; k++) {
      const o = gapOld[k];
      const nw = gapNew[k];
      if (o.nodeType === 3 || nw.nodeType === 3) {
        walk.fallback = 'loose-text';
        return;
      }
      if (canRecurse(o, nw)) {
        walk.kept.push({ kind: 'container', oldNode: o as Element, newNode: nw as Element });
        diffChildren(o as Element, nw as Element, walk);
        if (walk.fallback) return;
      } else {
        walk.ops.push({ type: 'replace', oldNode: o, newNode: nw, oldParent });
      }
    }
    for (const o of gapOld.slice(shared)) {
      if (o.nodeType === 3) {
        walk.fallback = 'loose-text';
        return;
      }
      walk.ops.push({ type: 'remove', oldNode: o, oldParent });
    }
    for (const nw of gapNew.slice(shared)) {
      if (nw.nodeType === 3) {
        walk.fallback = 'loose-text';
        return;
      }
      walk.ops.push({ type: 'insert', newNode: nw, oldParent, beforeOld });
    }
    oi = mo + 1;
    ni = mn + 1;
  }
}

/** Head: identical, or differing only in stylesheet hrefs. */
function diffHead(oldHead: Element, newHead: Element): StylesheetSwap[] | null {
  const oldKids = significantChildren(oldHead);
  const newKids = significantChildren(newHead);
  if (oldKids.length !== newKids.length) return null;
  const swaps: StylesheetSwap[] = [];
  for (let k = 0; k < oldKids.length; k++) {
    const o = oldKids[k];
    const nw = newKids[k];
    if (serialise(o) === serialise(nw)) continue;
    if (o.nodeType !== 1 || nw.nodeType !== 1) return null;
    const lo = o as Element;
    const ln = nw as Element;
    const isSheet = (e: Element) =>
      e.localName === 'link' && (e.getAttribute('rel') ?? '').toLowerCase().includes('stylesheet');
    if (!isSheet(lo) || !isSheet(ln)) return null;
    // Equal apart from href?
    const probe = lo.cloneNode(false) as Element;
    probe.setAttribute('href', ln.getAttribute('href') ?? '');
    if (probe.outerHTML !== ln.outerHTML) return null;
    swaps.push({ oldLink: lo, newHref: ln.getAttribute('href') ?? '' });
  }
  return swaps;
}

function touchesEnhanced(op: PatchOp, enhances: string): boolean {
  for (const node of [op.oldNode, op.newNode]) {
    if (!node || node.nodeType !== 1) continue;
    const el = node as Element;
    if (el.matches(enhances) || el.querySelector(enhances) || el.parentElement?.closest(enhances))
      return true;
  }
  // An insert lands inside oldParent: enhanced if that parent is.
  return op.type === 'insert' && !!op.oldParent.closest(enhances);
}

function holdsUnsafe(op: PatchOp): boolean {
  for (const node of [op.oldNode, op.newNode]) {
    if (!node || node.nodeType !== 1) continue;
    const el = node as Element;
    if (el.matches(UNSAFE) || el.querySelector(UNSAFE)) return true;
  }
  return false;
}

/**
 * Plan the patch from the previously written preview document to the next
 * one. Both are full documents as written into the preview iframe, parsed as
 * HTML, which is how `document.write` reads them. Pass the previous output
 * as the Document parsed last time when its nodes key a node map: the plan's
 * nodes are then that document's own.
 */
export function planPatch(
  previous: string | Document,
  newHtml: string,
  options: PatchPlanOptions = {}
): PatchPlan {
  const blank = { ops: [], stylesheetSwaps: [], kept: [] };
  if (previous === newHtml) {
    return { identical: true, newDoc: null, fallback: null, ...blank, stats: emptyStats() };
  }
  const parse =
    options.parse ?? ((html: string) => new DOMParser().parseFromString(html, 'text/html'));
  const oldDoc = typeof previous === 'string' ? parse(previous) : previous;
  const newDoc = parse(newHtml);
  const fail = (fallback: FallbackReason, bodyChars = 0): PatchPlan => ({
    identical: false,
    newDoc,
    fallback,
    ...blank,
    stats: emptyStats(bodyChars),
  });

  if (!oldDoc.head || !oldDoc.body || !newDoc.head || !newDoc.body) {
    return { ...fail('parse'), newDoc: null };
  }
  const bodyChars = newDoc.body.outerHTML.length;
  if (
    !sameAttributes(oldDoc.documentElement, newDoc.documentElement) ||
    !sameAttributes(oldDoc.body, newDoc.body)
  ) {
    return fail('root-attributes', bodyChars);
  }
  const stylesheetSwaps = diffHead(oldDoc.head, newDoc.head);
  if (!stylesheetSwaps) return fail('head', bodyChars);

  const walk: Walk = { ops: [], kept: [], fallback: null };
  diffChildren(oldDoc.body, newDoc.body, walk);

  const stats = emptyStats(bodyChars);
  for (const op of walk.ops) {
    if (op.type === 'replace') stats.replaced++;
    else if (op.type === 'insert') stats.inserted++;
    else stats.removed++;
    if (op.oldNode) stats.changedChars += serialise(op.oldNode).length;
    if (op.newNode) stats.changedChars += serialise(op.newNode).length;
  }
  if (walk.fallback) return { ...fail(walk.fallback, bodyChars), stats };

  let fallback: FallbackReason | null = null;
  if (walk.ops.some(holdsUnsafe)) fallback = 'unsafe-element';
  else if (options.enhances && walk.ops.some(op => touchesEnhanced(op, options.enhances!)))
    fallback = 'enhanced';
  else if (
    options.maxChangedShare !== undefined &&
    bodyChars > 0 &&
    stats.changedChars / bodyChars > options.maxChangedShare
  )
    fallback = 'too-much';

  if (fallback) return { ...fail(fallback, bodyChars), stats };
  return {
    identical: false,
    newDoc,
    fallback: null,
    ops: walk.ops,
    stylesheetSwaps,
    kept: [{ kind: 'container', oldNode: oldDoc.body, newNode: newDoc.body }, ...walk.kept],
    stats,
  };
}

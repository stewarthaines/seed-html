/**
 * axe findings that only exist because Paged.js split an element across pages.
 *
 * Paged.js lays a chapter out by cloning every element that crosses a page
 * break: the original keeps its place on the first page and each continuation
 * (`data-split-from`) opens the next. All the pieces share one `data-ref`. The
 * book has one `<main>`; the print preview has one per page it spans, and axe
 * reports a duplicate landmark the book does not have. The accessible PDF joins
 * the pieces back into one structure element by `data-ref`, so these findings
 * describe neither the book nor its PDF.
 *
 * Only the "one per document" rules are affected. A node is dropped when every
 * element the rule compares it with is a piece of the same split element; a
 * genuinely different second landmark (another `data-ref`, or none) keeps it.
 */

interface AxeNodeLike {
  target: unknown[];
}
interface AxeRuleLike {
  id: string;
  nodes: AxeNodeLike[];
}

/** The elements a "one per document" rule compares the flagged element with. */
function peersOf(ruleId: string, el: Element): Element[] | null {
  const doc = el.ownerDocument;
  switch (ruleId) {
    case 'landmark-no-duplicate-main':
      return Array.from(doc.querySelectorAll('main, [role="main"]'));
    case 'landmark-no-duplicate-banner':
      return Array.from(doc.querySelectorAll('header, [role="banner"]'));
    case 'landmark-no-duplicate-contentinfo':
      return Array.from(doc.querySelectorAll('footer, [role="contentinfo"]'));
    case 'landmark-unique': {
      const role = el.getAttribute('role');
      return Array.from(doc.getElementsByTagName(el.localName)).filter(
        other => other.getAttribute('role') === role
      );
    }
    case 'duplicate-id':
    case 'duplicate-id-aria':
    case 'duplicate-id-active':
      return el.id ? Array.from(doc.querySelectorAll(`[id="${CSS.escape(el.id)}"]`)) : null;
    default:
      return null;
  }
}

/** The element an axe node points at, when its target is a plain selector. */
function nodeElement(doc: Document, node: AxeNodeLike): Element | null {
  const selector = node.target.length === 1 ? node.target[0] : null;
  if (typeof selector !== 'string') return null;
  try {
    return doc.querySelector(selector);
  } catch {
    return null;
  }
}

/** True when the node only fires because its element was split across pages. */
function isSplitArtifact(doc: Document, ruleId: string, node: AxeNodeLike): boolean {
  const el = nodeElement(doc, node);
  const ref = el?.getAttribute('data-ref');
  if (!el || !ref) return false;
  const peers = peersOf(ruleId, el);
  if (!peers || peers.length < 2) return false;
  return peers.every(peer => peer.getAttribute('data-ref') === ref);
}

/**
 * The rule results without the nodes that are Paged.js split artifacts, and
 * without rules left with no nodes. Run it on results from a paged document
 * only; other documents have no split pieces.
 */
export function dropPagedSplitFindings<T extends AxeRuleLike>(doc: Document, rules: T[]): T[] {
  const kept: T[] = [];
  for (const rule of rules) {
    const nodes = rule.nodes.filter(node => !isSplitArtifact(doc, rule.id, node));
    if (nodes.length === rule.nodes.length) kept.push(rule);
    else if (nodes.length > 0) kept.push({ ...rule, nodes });
  }
  return kept;
}

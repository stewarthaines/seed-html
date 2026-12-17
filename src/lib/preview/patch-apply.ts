/**
 * Preview hot reload, phase 2 (process/PREVIEW_HOT_RELOAD.md): apply a
 * `planPatch` plan to the live preview document.
 *
 * The live document is found through a node map: right after a full write,
 * before any deferred script runs, the parsed output and the live document
 * have the same shape, and every output element is paired with its live
 * element. Scripts may later add nodes around them (a score's controls, a
 * Bricks canvas); the map still points at the right elements, because it never
 * looks the live document up by position again. Each patch carries the map
 * over to the new output, so the next patch can find its nodes too.
 */
import type { PatchPlan } from './patch-plan';

/** Parsed-output element → live element. */
export type NodeMap = WeakMap<Element, Element>;

function pairSubtree(parsed: Element, live: Element, map: NodeMap): boolean {
  if (parsed.localName !== live.localName) return false;
  map.set(parsed, live);
  const a = parsed.children;
  const b = live.children;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!pairSubtree(a[i], b[i], map)) return false;
  }
  return true;
}

/**
 * Pair every element of the parsed output's body with the live document's.
 * Call straight after the write, before scripts run. Null when the shapes
 * differ (an inline script changed the page while it was written, or the two
 * parsers disagreed): patching is then off for that document.
 */
export function mapWrittenDocument(parsed: Document, live: Document): NodeMap | null {
  if (!parsed.body || !live.body) return null;
  const map: NodeMap = new WeakMap();
  return pairSubtree(parsed.body, live.body, map) ? map : null;
}

/** Map a kept subtree of the new output through the previous map. */
function carrySubtree(oldNode: Element, newNode: Element, from: NodeMap, to: NodeMap): boolean {
  const live = from.get(oldNode);
  if (!live) return false;
  to.set(newNode, live);
  const a = oldNode.children;
  const b = newNode.children;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!carrySubtree(a[i], b[i], from, to)) return false;
  }
  return true;
}

/** Pause any media in a subtree about to leave the page: a detached playing
 *  element keeps playing with no control left (see pausePreviewMedia). */
function pauseMediaIn(el: Element): void {
  const media = [el, ...el.querySelectorAll('audio, video')].filter(
    (n): n is HTMLMediaElement => n.localName === 'audio' || n.localName === 'video'
  );
  for (const m of media) {
    try {
      m.pause();
    } catch {
      // A dead media element must not stop the patch.
    }
  }
}

const live = (map: NodeMap, node: Node | null | undefined): Element | null => {
  if (!node || node.nodeType !== 1) return null;
  const el = map.get(node as Element);
  return el && el.isConnected ? el : null;
};

/**
 * Apply the plan's element operations to `liveDoc`. Every live node is looked
 * up first; if any is missing or no longer in the page, nothing is changed and
 * null is returned, so the caller rewrites the page instead. Otherwise returns
 * the node map for the new output.
 */
export function applyPatch(plan: PatchPlan, map: NodeMap, liveDoc: Document): NodeMap | null {
  // Look everything up before touching the page.
  const steps: Array<() => void> = [];
  const next: NodeMap = new WeakMap();
  for (const op of plan.ops) {
    const parent = live(map, op.oldParent);
    if (!parent) return null;
    if (op.type === 'replace' || op.type === 'remove') {
      const target = live(map, op.oldNode);
      if (!target || target.parentNode !== parent) return null;
      if (op.type === 'remove') {
        steps.push(() => {
          pauseMediaIn(target);
          target.remove();
        });
      } else {
        const source = op.newNode as Element;
        steps.push(() => {
          pauseMediaIn(target);
          const fresh = liveDoc.importNode(source, true) as Element;
          target.replaceWith(fresh);
          pairSubtree(source, fresh, next);
        });
      }
    } else {
      const before = op.beforeOld ? live(map, op.beforeOld) : null;
      if (op.beforeOld && (!before || before.parentNode !== parent)) return null;
      const source = op.newNode as Element;
      steps.push(() => {
        const fresh = liveDoc.importNode(source, true) as Element;
        parent.insertBefore(fresh, before);
        pairSubtree(source, fresh, next);
      });
    }
  }
  for (const kept of plan.kept) {
    if (kept.kind === 'container') {
      const el = live(map, kept.oldNode);
      if (!el) return null;
      next.set(kept.newNode, el);
    } else if (!carrySubtree(kept.oldNode, kept.newNode, map, next)) {
      return null;
    }
  }
  for (const step of steps) step();
  return next;
}

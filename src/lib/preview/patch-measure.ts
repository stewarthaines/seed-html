/**
 * Phase 0 of preview hot reload (process/PREVIEW_HOT_RELOAD.md): in development
 * builds only, plan a patch for every built-in preview rewrite of the same
 * chapter and log what it would have done. Nothing is patched.
 *
 * Read the results from the console (filter "[hot-reload]") or from
 * `window.__seedPatchMeasure` in the app's window.
 */
import { planPatch, type FallbackReason } from './patch-plan';

/** Content the five shipped reading-system scripts enhance (phase 2 moves
 *  these into each extension's extension.json as `enhances`). */
export const PHASE0_ENHANCES = [
  // audio-clips
  'span.clip[data-src]',
  'audio',
  // score-player (it also reads the chapter's h1)
  'div.abc-play[data-play]',
  'p.score-start[data-notes]',
  'div.score-settings',
  'h1',
  // bricks
  '.bricks',
  '.bricks-library[data-src]',
  // puzzlescript
  '.puzzlescript',
  '.when-solved',
  // lcd
  '.lcd-game',
  // scintillascope
  '.scintillascope',
  // reader-choices
  '.rc-scope[data-rc-scope]',
  '.rc-choose',
  '[data-rc-when]',
].join(', ');

export interface PatchMeasure {
  chapterId: string;
  at: number;
  /** The chapter's first write: nothing to compare with. */
  first: boolean;
  identical: boolean;
  fallback: FallbackReason | null;
  replaced: number;
  inserted: number;
  removed: number;
  stylesheetSwaps: number;
  changedChars: number;
  bodyChars: number;
  planMs: number;
  /** FNV-1a of the written document, to compare renders of identical source. */
  hash: string;
}

declare global {
  interface Window {
    __seedPatchMeasure?: PatchMeasure[];
    /** The last few written documents, newest last, for comparing renders. */
    __seedPatchRecent?: string[];
  }
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

let baseline: { chapterId: string; html: string } | null = null;

/** Record one written document; compare with the previous one of the same chapter. */
export function measurePreviewWrite(chapterId: string | null | undefined, html: string): void {
  if (!chapterId) {
    baseline = null;
    return;
  }
  const recent = (window.__seedPatchRecent ??= []);
  recent.push(html);
  if (recent.length > 12) recent.shift();
  const previous = baseline?.chapterId === chapterId ? baseline.html : null;
  baseline = { chapterId, html };
  if (previous === null) {
    (window.__seedPatchMeasure ??= []).push({
      chapterId,
      at: Date.now(),
      first: true,
      identical: false,
      fallback: null,
      replaced: 0,
      inserted: 0,
      removed: 0,
      stylesheetSwaps: 0,
      changedChars: 0,
      bodyChars: 0,
      planMs: 0,
      hash: fnv1a(html),
    });
    return;
  }
  try {
    const t0 = performance.now();
    const plan = planPatch(previous, html, { enhances: PHASE0_ENHANCES, maxChangedShare: 0.5 });
    const planMs = Math.round((performance.now() - t0) * 10) / 10;
    const measure: PatchMeasure = {
      chapterId,
      at: Date.now(),
      first: false,
      identical: plan.identical,
      fallback: plan.fallback,
      ...plan.stats,
      stylesheetSwaps: plan.stylesheetSwaps.length,
      planMs,
      hash: fnv1a(html),
    };
    (window.__seedPatchMeasure ??= []).push(measure);
    // Development-only measurement output, read by the author in the console.
    // eslint-disable-next-line no-console
    console.info('[hot-reload]', measure);
  } catch (error) {
    console.warn('[hot-reload] plan failed', error);
  }
}

/**
 * Chapter search state for the Write sidebar (process/CHAPTER_SEARCH.md).
 *
 * One session-scoped instance: the query and open state survive tab switches
 * but not a reload, and everything resets when the open book changes. Chapter
 * text is read from storage (never from the editor's buffers) through an
 * injected reader and cached per chapter; the cache is invalidated by saves,
 * bridge writes and spine changes. A generation counter discards results
 * from runs that a newer run or a book switch overtook.
 */

import {
  searchChapters,
  normalizeLineEndings,
  isSearchableQuery,
  SEARCH_RESULT_LIMIT,
  type SearchResult,
} from './chapter-search';

/** Reads a chapter's plain-text source; resolves null when it has none. */
export type ChapterTextReader = (workspaceId: string, chapterId: string) => Promise<string | null>;

/** The hit last opened or focused in the results. */
export interface SearchHitRef {
  chapterId: string;
  /** Index of the hit among its chapter's listed matches. */
  ordinal: number;
}

/** What the editor needs to select a hit. */
export interface SearchHitTarget extends SearchHitRef {
  start: number;
  end: number;
  query: string;
}

/** A hit on its way to the editor through a chapter switch. */
export interface PendingEditorSelection {
  chapterId: string;
  start: number;
  end: number;
  query: string;
}

const RUN_DELAY_MS = 200;

/** Path of a chapter's plain-text source. */
export function chapterSourcePath(chapterId: string): string {
  return `SOURCE/text/${chapterId}.txt`;
}

/** The chapter id of a `SOURCE/text/{id}.txt` path, or null. */
function chapterIdOfPath(path: string): string | null {
  const match = /^SOURCE\/text\/([^/]+)\.txt$/.exec(path);
  return match ? match[1] : null;
}

export class ChapterSearchStore {
  open = $state(false);
  query = $state('');
  result = $state<SearchResult | null>(null);
  current = $state<SearchHitRef | null>(null);
  /** True while a run is reading chapters. */
  busy = $state(false);

  #workspaceId: string | null = null;
  #chapterIds: string[] = [];
  #reader: ChapterTextReader | null = null;
  #cache = new Map<string, string | null>();
  #generation = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Point the search at a book and its chapters in spine order. A different
   * book resets everything; a changed chapter list re-runs the search.
   */
  attach(workspaceId: string | null, chapterIds: readonly string[], reader: ChapterTextReader) {
    this.#reader = reader;
    if (workspaceId !== this.#workspaceId) {
      this.#workspaceId = workspaceId;
      this.#chapterIds = [...chapterIds];
      this.reset();
      return;
    }
    const changed =
      chapterIds.length !== this.#chapterIds.length ||
      chapterIds.some((id, i) => id !== this.#chapterIds[i]);
    if (!changed) return;
    // A chapter that left the book (or was renamed) takes its cached text
    // with it: new chapters reuse the lowest free id.
    const keep = new Set(chapterIds);
    for (const id of [...this.#cache.keys()]) {
      if (!keep.has(id)) this.#cache.delete(id);
    }
    this.#chapterIds = [...chapterIds];
    this.#schedule();
  }

  /** Forget everything: closed, empty, no cache. */
  reset() {
    this.#generation++;
    this.#clearTimer();
    this.#cache.clear();
    this.open = false;
    this.query = '';
    this.result = null;
    this.current = null;
    this.busy = false;
  }

  setOpen(open: boolean) {
    this.open = open;
    if (!open) this.clear();
  }

  setQuery(query: string) {
    this.query = query;
    if (!isSearchableQuery(query)) {
      this.#generation++;
      this.#clearTimer();
      this.result = null;
      this.current = null;
      this.busy = false;
      return;
    }
    this.#schedule();
  }

  clear() {
    this.setQuery('');
  }

  /** Files changed on disk; re-read any chapter sources among them. */
  invalidate(workspaceId: string | undefined, paths: readonly string[]) {
    if (workspaceId !== undefined && workspaceId !== this.#workspaceId) return;
    let touched = false;
    for (const path of paths) {
      const id = chapterIdOfPath(path);
      if (id !== null) {
        this.#cache.delete(id);
        touched = true;
      }
    }
    if (touched) this.#schedule();
  }

  /** Every listed hit, in order, flattened. */
  get hits(): SearchHitTarget[] {
    const out: SearchHitTarget[] = [];
    for (const group of this.result?.groups ?? []) {
      group.matches.forEach((m, ordinal) =>
        out.push({ chapterId: group.id, ordinal, start: m.start, end: m.end, query: this.query })
      );
    }
    return out;
  }

  /** The listed hit for a reference, or null when it is no longer listed. */
  hitFor(ref: SearchHitRef): SearchHitTarget | null {
    const group = this.result?.groups.find(g => g.id === ref.chapterId);
    const m = group?.matches[ref.ordinal];
    if (!m) return null;
    return { ...ref, start: m.start, end: m.end, query: this.query };
  }

  /**
   * The hit `step` places after (1) or before (-1) the current one, wrapping
   * at the ends; the first (or last) hit when none is current.
   */
  neighbour(step: 1 | -1): SearchHitTarget | null {
    const hits = this.hits;
    if (hits.length === 0) return null;
    const cur = this.current;
    const index = cur
      ? hits.findIndex(h => h.chapterId === cur.chapterId && h.ordinal === cur.ordinal)
      : -1;
    if (index === -1) return step === 1 ? hits[0] : hits[hits.length - 1];
    return hits[(index + step + hits.length) % hits.length];
  }

  /**
   * Make `hit` current and open it: the chapter is selected through the
   * app's usual `select-spine-item` event, carrying the range for the editor.
   */
  openHit(hit: SearchHitTarget) {
    this.current = { chapterId: hit.chapterId, ordinal: hit.ordinal };
    window.dispatchEvent(
      new CustomEvent('select-spine-item', {
        detail: {
          itemId: hit.chapterId,
          selection: { start: hit.start, end: hit.end, query: hit.query },
        },
      })
    );
  }

  #schedule() {
    if (!isSearchableQuery(this.query)) return;
    this.#clearTimer();
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.#run();
    }, RUN_DELAY_MS);
  }

  #clearTimer() {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  async #run() {
    const generation = ++this.#generation;
    const workspaceId = this.#workspaceId;
    const reader = this.#reader;
    const query = this.query;
    if (!workspaceId || !reader || !isSearchableQuery(query)) return;

    this.busy = true;
    const ids = this.#chapterIds;
    const missing = ids.filter(id => !this.#cache.has(id));
    const read = await Promise.all(
      missing.map(async id => {
        try {
          const text = await reader(workspaceId, id);
          return [id, text === null ? null : normalizeLineEndings(text)] as const;
        } catch {
          return [id, null] as const;
        }
      })
    );
    if (generation !== this.#generation) return;
    for (const [id, text] of read) this.#cache.set(id, text);

    const chapters = ids.flatMap(id => {
      const text = this.#cache.get(id);
      return typeof text === 'string' ? [{ id, text }] : [];
    });
    this.result = searchChapters(chapters, query, SEARCH_RESULT_LIMIT);
    this.busy = false;
    this.#clampCurrent();
  }

  /** Keep the current hit pointing at a listed hit after a re-run. */
  #clampCurrent() {
    const cur = this.current;
    if (!cur) return;
    const group = this.result?.groups.find(g => g.id === cur.chapterId);
    if (!group || group.matches.length === 0) {
      this.current = null;
    } else if (cur.ordinal >= group.matches.length) {
      this.current = { chapterId: cur.chapterId, ordinal: group.matches.length - 1 };
    }
  }
}

/** The app's one chapter search. */
export const chapterSearch = new ChapterSearchStore();

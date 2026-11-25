/**
 * Chapter search — literal, case-insensitive matching over chapter plain-text
 * sources, for the Write sidebar's search (process/CHAPTER_SEARCH.md).
 *
 * Offsets are into the text as a textarea holds it: callers pass sources
 * through `normalizeLineEndings` first, because a textarea's `value` turns
 * `\r\n` and `\r` into `\n`. Matching runs a `giu` RegExp over the original
 * string, so case folding never shifts an offset (`'İ'.toLowerCase()` is two
 * code units, which `toLowerCase().indexOf` would get wrong).
 */

/** One chapter's source, as searched. */
export interface SearchChapter {
  id: string;
  text: string;
}

/** One hit, with a line of context either side. */
export interface SearchMatch {
  start: number;
  end: number;
  /** Text before the match on its line, possibly shortened with a leading ellipsis. */
  before: string;
  match: string;
  /** Text after the match on its line, possibly shortened with a trailing ellipsis. */
  after: string;
}

/** The hits in one chapter. */
export interface SearchGroup {
  id: string;
  /** Every hit in the chapter, including any beyond the result limit. */
  count: number;
  /** The hits shown, in position order. */
  matches: SearchMatch[];
}

export interface SearchResult {
  groups: SearchGroup[];
  /** True when the limit stopped the search before every hit was listed. */
  truncated: boolean;
}

/** Characters of context kept before and after a hit. */
const CONTEXT_BEFORE = 40;
const CONTEXT_AFTER = 80;
const ELLIPSIS = '…';

/** The default cap on listed hits. */
export const SEARCH_RESULT_LIMIT = 100;

/** Line endings as a textarea's value has them. */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** True when the query has something to search for. */
export function isSearchableQuery(query: string): boolean {
  return query.trim().length > 0;
}

function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

/**
 * A global, case-insensitive matcher for `query`. It matches the query's
 * composed and decomposed Unicode forms, so a query typed one way finds
 * source text stored the other way (text pasted from macOS is often
 * decomposed) without normalising, and so re-offsetting, the source.
 */
function buildMatcher(query: string): RegExp {
  const forms = [...new Set([query, query.normalize('NFC'), query.normalize('NFD')])];
  return new RegExp(forms.map(escapeRegExp).join('|'), 'giu');
}

/** Hit ranges in `text`, non-overlapping, in order. */
function* matchRanges(text: string, matcher: RegExp): Generator<{ start: number; end: number }> {
  matcher.lastIndex = 0;
  for (const m of text.matchAll(matcher)) {
    yield { start: m.index, end: m.index + m[0].length };
  }
}

function contextFor(text: string, start: number, end: number): SearchMatch {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const lineEnd = newline === -1 ? text.length : newline;

  const beforeFrom = Math.max(lineStart, start - CONTEXT_BEFORE);
  let before = text.slice(beforeFrom, start);
  if (beforeFrom === lineStart) before = before.trimStart();
  else before = ELLIPSIS + before;

  const afterTo = Math.min(lineEnd, end + CONTEXT_AFTER);
  let after = text.slice(end, afterTo);
  if (afterTo === lineEnd) after = after.trimEnd();
  else after = after + ELLIPSIS;

  return { start, end, before, match: text.slice(start, end), after };
}

/**
 * Search chapters in the order given. Groups list chapters with at least one
 * hit; at most `limit` hits are listed in all. The chapter in which the limit
 * is reached still reports its full `count`; later chapters are left out and
 * the result is marked truncated.
 */
export function searchChapters(
  chapters: readonly SearchChapter[],
  query: string,
  limit = SEARCH_RESULT_LIMIT
): SearchResult {
  const groups: SearchGroup[] = [];
  if (!isSearchableQuery(query)) return { groups, truncated: false };

  const matcher = buildMatcher(query);
  let listed = 0;
  let truncated = false;

  for (const chapter of chapters) {
    if (truncated) break;
    const group: SearchGroup = { id: chapter.id, count: 0, matches: [] };
    for (const range of matchRanges(chapter.text, matcher)) {
      group.count++;
      if (listed < limit) {
        group.matches.push(contextFor(chapter.text, range.start, range.end));
        listed++;
      } else {
        truncated = true;
      }
    }
    if (group.count > 0) groups.push(group);
  }

  return { groups, truncated };
}

/**
 * The hit nearest `position` in `text`, or null when there is none. Used to
 * re-find a hit whose stored offsets went stale after an edit.
 */
export function nearestMatch(
  text: string,
  query: string,
  position: number
): { start: number; end: number } | null {
  if (!isSearchableQuery(query)) return null;
  let best: { start: number; end: number } | null = null;
  let bestDistance = Infinity;
  for (const range of matchRanges(text, buildMatcher(query))) {
    const distance = Math.abs(range.start - position);
    if (distance < bestDistance) {
      best = range;
      bestDistance = distance;
    } else if (range.start > position) {
      break;
    }
  }
  return best;
}

/** True when `text` holds a hit for `query` exactly at `start..end`. */
export function isMatchAt(text: string, query: string, start: number, end: number): boolean {
  if (!isSearchableQuery(query) || start < 0 || end > text.length || start >= end) return false;
  const matcher = new RegExp(`^(?:${buildMatcher(query).source})$`, 'iu');
  return matcher.test(text.slice(start, end));
}

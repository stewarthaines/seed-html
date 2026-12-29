/**
 * Finding and replacing one labelled code block in a chapter's text, for an
 * extension's own editor (process/PICKLETS_EXTENSION.md). A block is fenced
 * with backticks or tildes, not indented, and its label is the first word after
 * the fence:
 *
 *     ``` picklet
 *     torso 0,118
 *     ```
 */
import { splitFrontmatter } from '../source/frontmatter.js';

export interface FencedBlock {
  /** The lines between the fences, without the last line break. */
  text: string;
  /** Where the block begins and ends in the source, fences included. */
  start: number;
  end: number;
  /** Where the lines between the fences begin and end. */
  contentStart: number;
  contentEnd: number;
  /** The source's line number, from 1, of the first line between the fences. */
  firstLine: number;
}

const OPEN = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})[ \t]*(\S*)/;

/** Where the chapter's own text begins, after any frontmatter. */
function bodyStart(source: string): number {
  return source.length - splitFrontmatter(source).body.length;
}

/** Every closed code block that isn't inside another one, with its label. */
function blocksIn(source: string): (FencedBlock & { label: string; indent: string })[] {
  const found: (FencedBlock & { label: string; indent: string })[] = [];
  let open: { start: number; contentStart: number; line: number; match: RegExpExecArray } | null =
    null;
  let at = bodyStart(source);
  let line = source.slice(0, at).split('\n').length;
  while (at < source.length) {
    const lineBreak = source.indexOf('\n', at);
    const next = lineBreak === -1 ? source.length : lineBreak + 1;
    const text = source.slice(at, lineBreak === -1 ? next : lineBreak).replace(/\r$/, '');
    if (!open) {
      const match = OPEN.exec(text);
      if (match) open = { start: at, contentStart: next, line: line + 1, match };
    } else {
      const [, indent, fence, label] = open.match;
      const closing = text.trim();
      if (
        /^ {0,3}\S/.test(text) &&
        closing.length >= fence.length &&
        closing === fence[0].repeat(closing.length)
      ) {
        found.push({
          label,
          indent,
          text: source.slice(open.contentStart, at).replace(/\r\n/g, '\n').replace(/\n$/, ''),
          start: open.start,
          end: at + text.length,
          contentStart: open.contentStart,
          contentEnd: at,
          firstLine: open.line,
        });
        open = null;
      }
    }
    at = next;
    line += 1;
  }
  return found;
}

/** The chapter's first block with this label. */
export function findBlock(source: string, label: string): FencedBlock | undefined {
  // The label is almost always missing, and this runs as the author types.
  if (!source.includes(label)) return undefined;
  return blocksIn(source).find(block => block.label === label && block.indent === '');
}

/**
 * The source with the block's lines replaced, or undefined when that can't be
 * done without touching anything else: the block has gone, or the new text
 * would close it early.
 */
export function replaceBlock(source: string, label: string, text: string): string | undefined {
  const block = findBlock(source, label);
  if (!block) return undefined;
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const result =
    source.slice(0, block.contentStart) +
    (lines === '' ? '' : `${lines}\n`) +
    source.slice(block.contentEnd);
  const written = findBlock(result, label);
  const intact =
    written?.text === lines && result.length - written.end === source.length - block.end;
  return intact ? result : undefined;
}

/**
 * An empty block to insert at the cursor, as a paragraph of its own: after the
 * line the cursor is on, or after the code block or frontmatter it is in.
 */
export function newBlock(source: string, cursor: number, label: string) {
  let at = Math.max(cursor, bodyStart(source));
  const around = blocksIn(source).find(block => block.start < at && at < block.end);
  if (around) at = around.end;
  if (at > 0 && source[at - 1] !== '\n') {
    const lineBreak = source.indexOf('\n', at);
    at = lineBreak === -1 ? source.length : lineBreak;
  }
  const before = source.slice(0, at);
  const after = source.slice(at);
  const gapBefore = before === '' ? '' : '\n'.repeat(2 - /\n{0,2}$/.exec(before)![0].length);
  const gapAfter = after === '' ? '\n' : '\n'.repeat(2 - /^\n{0,2}/.exec(after)![0].length);
  return { at, text: `${gapBefore}\`\`\` ${label}\n\`\`\`${gapAfter}` };
}

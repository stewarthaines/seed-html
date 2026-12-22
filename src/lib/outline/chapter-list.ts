/**
 * The generated contents as source text: a linked list of chapters, written in
 * the book's own syntax, for an author to edit into a contents of their own.
 */

interface ChapterEntry {
  href: string;
  title: string;
}

/** Characters that would end a link in Markdown and its relatives. */
const plainHref = (href: string) =>
  href.replace(/[\s()]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const backslashed = (text: string, special: RegExp) => text.replace(special, '\\$&');
const entities = (text: string, special: RegExp) =>
  text.replace(special, c => `&#${c.charCodeAt(0)};`);

const bracketLink = ({ href, title }: ChapterEntry) =>
  `- [${backslashed(title, /[\\`*_[\]{}<>~^$]/g)}](${plainHref(href)})`;

/** One chapter's line, by the id of the extension that converts the book's text. */
const LINES: Record<string, (entry: ChapterEntry) => string> = {
  djot: bracketLink,
  'markdown-it': bracketLink,
  carve: bracketLink,
  textile: ({ href, title }) => `* "${entities(title, /["*_@%^~+?()[\]-]/g)}":${plainHref(href)}`,
  asciidoc: ({ href, title }) =>
    `* link:${plainHref(href)}[${entities(title, /[*_`#^~[\],="+]/g)}]`,
  org: ({ href, title }) => `- [[${plainHref(href)}][${title}]]`,
};

/**
 * Writes a chapter list for the book's text transform (`settings.text_transform`),
 * or null when its syntax has no linked lists or isn't known (the author's own script).
 */
export function chapterListWriter(
  textTransform: string | undefined
): ((entries: ChapterEntry[]) => string) | null {
  const id = textTransform?.match(/^SOURCE\/extensions\/([^/]+)\//)?.[1];
  const line = id !== undefined && Object.hasOwn(LINES, id) ? LINES[id] : null;
  return line && (entries => entries.map(line).join('\n') + '\n');
}

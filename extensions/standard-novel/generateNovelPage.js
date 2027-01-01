/**
 * Generator: the Djot source for one kind of page in a Standard Novel book, or
 * for a stanza of verse, with placeholder words to replace. The markup is
 * described in SYNTAX.md.
 *
 * @param {object} ctx - generator context (unused; fixed content)
 * @param {object} options - values from the invocation form; `page` picks the source
 * @returns {string} source text to insert at the caret
 */
function generateText(ctx, options) {
  const pages = {
    chapter: '# I\\\nChapter Title\n\nThe first paragraph.\n',
    titlepage: '{.titlepage}\n# Book Title\\\nSubtitle\n\nAuthor Name\n',
    halftitlepage: '{.halftitlepage}\n# Book Title\n',
    dedication: '{.dedication}\nFor someone\n',
    epigraph: '::: epigraph\n> The words quoted.\n\nWho said them\n:::\n',
    'copyright-page': '{.copyright-page}\n# Copyright\n\nCopyright © Year Author Name\n',
    verse: '{.verse}\n> The first line,\\\n> the second line.\n>\n> The next stanza.\n',
  };
  const source = pages[options.page];
  if (!source) throw new Error(`Novel page: unknown page "${options.page}"`);
  return source;
}

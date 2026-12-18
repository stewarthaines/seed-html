/**
 * The README packaging writes at SOURCE/README.txt: a few plain sentences for
 * someone who unzips the book and finds the folder. English always (author's
 * decision). It lists only the parts of the source the book actually has, so it
 * is generated on every package and never kept in the workspace.
 */

const PARTS: [prefix: string, text: string][] = [
  [
    'settings.json',
    'settings.json - the book settings, including which formats and transforms it uses.',
  ],
  ['text/', 'text/ - the text of each chapter, one plain-text file per chapter.'],
  ['scripts/', 'scripts/ - the transform scripts that turn the text into the pages of the book.'],
  [
    'extensions/',
    'extensions/ - extensions the book uses, each with its own scripts and an extension.json describing it.',
  ],
  ['data/', "data/ - data kept alongside the text, such as each chapter's front matter."],
  ['locale/', 'locale/ - translated editions of the text.'],
  ['generators/', 'generators/ - settings for content generated into chapters.'],
  ['preview/', 'preview/ - extra markup used when previewing the book.'],
  ['plugins/', "plugins/ - data kept by the editor's plugins."],
  ['main/', 'main/ - the text as it was before tracked changes, for reviewing them.'],
];

/** The README for a source made of these workspace paths (all under SOURCE/). */
export function sourceReadme(sourcePaths: readonly string[]): string {
  const relative = sourcePaths.map(path => path.replace(/^SOURCE\//, ''));
  const present = PARTS.filter(([prefix]) =>
    prefix.endsWith('/') ? relative.some(p => p.startsWith(prefix)) : relative.includes(prefix)
  ).map(([, text]) => `- ${text}`);

  return [
    'This folder holds the source of this book.',
    '',
    'The book was made with SEED.html (Simple EPUB Editor, https://readitinabook.com) from the plain-text files in this folder, and the scripts here turned them into the pages you read. Opening the book in SEED.html reads this folder back, so the book can be edited and made again.',
    '',
    ...(present.length ? ['What is here:', '', ...present, ''] : []),
    'An EPUB file is a ZIP archive: unzip the book to see this folder and the rest of its files.',
    '',
  ].join('\n');
}

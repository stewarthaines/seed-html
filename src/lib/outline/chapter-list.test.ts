import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { chapterListWriter } from './chapter-list.js';
import { OutlineGenerator } from './outline-generator.js';
import type { SpineTransformPipeline } from '$lib/transform/spine-transform-pipeline';

const ENTRIES = [
  { href: 'Text/chapter01.xhtml', title: 'A Georgian Table' },
  { href: 'Text/two (2).xhtml', title: 'He said “it’s *new*” & left_over [1]' },
  { href: 'Text/3.xhtml', title: 'ხარჩო: 5 - 6 "x"' },
];

/** The extension's real text transform. */
function converter(id: string): (text: string, idref: string) => string | Promise<string> {
  const dir = `extensions/${id}`;
  const manifest = JSON.parse(readFileSync(`${dir}/extension.json`, 'utf8'));
  const libs = manifest.scripts.map((file: string) => readFileSync(`${dir}/${file}`, 'utf8'));
  for (const lib of libs) (0, eval)(lib);
  return (0, eval)(
    `(() => { ${readFileSync(`${dir}/${manifest.textTransforms[0]}`, 'utf8')}; return transformText; })()`
  );
}

const path = (id: string) => `SOURCE/extensions/${id}/transform.js`;

describe('chapterListWriter', () => {
  it('writes a line a chapter, in the syntax of the book', () => {
    const one = [ENTRIES[0]];
    expect(chapterListWriter(path('djot'))!(one)).toBe(
      '- [A Georgian Table](Text/chapter01.xhtml)\n'
    );
    expect(chapterListWriter(path('textile'))!(one)).toBe(
      '* "A Georgian Table":Text/chapter01.xhtml\n'
    );
  });

  it.each(['djot', 'markdown-it', 'carve', 'textile', 'asciidoc', 'org'])(
    'round-trips through the %s converter into a valid contents list',
    async id => {
      const transformText = converter(id);
      const pipeline = {
        executeTransform: vi.fn(async (text: string) => ({
          html: await transformText(text, 'nav'),
        })),
      } as unknown as SpineTransformPipeline;
      // Org has no way to escape its markup, so it gets the plain titles only.
      const entries = id === 'org' ? [ENTRIES[0], { ...ENTRIES[1], title: 'Two' }] : ENTRIES;
      const nav = await OutlineGenerator.processUserContent(
        chapterListWriter(path(id))!(entries),
        pipeline,
        'ws'
      );
      const doc = new DOMParser().parseFromString(nav.xhtmlContent, 'text/html');
      const toc = doc.querySelector('nav')!;
      expect([...toc.children].map(el => el.localName)).toEqual(['ol']);
      const links = [...toc.querySelectorAll('li > a')];
      const curl = (text: string | null) => text!.replace(/["“”]/g, '"').replace(/[–—]/g, '-');
      expect(links.map(a => [decodeURI(a.getAttribute('href')!), curl(a.textContent)])).toEqual(
        entries.map(e => [e.href, curl(e.title)])
      );
    }
  );

  it('has nothing to write for a syntax without linked lists, or the book’s own script', () => {
    expect(chapterListWriter(path('fountain'))).toBeNull();
    expect(chapterListWriter(path('latex'))).toBeNull();
    expect(chapterListWriter('SOURCE/scripts/transformText.js')).toBeNull();
    expect(chapterListWriter(undefined)).toBeNull();
  });
});

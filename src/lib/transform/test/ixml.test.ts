/**
 * Tests for the ixml extension: labelled blocks read and drawn by grammars in the
 * book, over real Djot and markdown-it output and the bundled Grammix.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { insertByStage } from '../../settings/dom-transforms.js';

type Ctx = {
  idref: string;
  spine: { idref: string; linear: boolean }[];
  readSourceText: (path: string) => Promise<string>;
};
type DomTransform = (doc: Document, idref: string, ctx?: Ctx) => Promise<Document>;

const globals = globalThis as unknown as Record<string, unknown>;
const load = (file: string, name: string) =>
  new Function(`${readFileSync(file, 'utf8')}\nreturn ${name};`)();

globals.grammix = load('extensions/ixml/grammix.js', 'globalThis.grammix');
new Function(readFileSync('extensions/djot/djot.js', 'utf8')).call(globalThis);

const transform = load('extensions/ixml/transformIxml.js', 'transformDOM') as DomTransform;
const example = load('extensions/ixml/generateIxmlExample.js', 'generateText') as () => string;
const djotText = load('extensions/djot/transformDjot.js', 'transformText') as (t: string) => string;

const fence = (label: string, body: string) => `\`\`\` ${label}\n${body}\n\`\`\`\n`;
const READ_TIMES = `times: time++(-#a).
 time: label, -": ", value.
label: ~[":"; #a]+.
value: ~[#a]+.`;
const DRAW_TIMES = `times>dl: <times>, time+, </times>.
time>div: <time>, label, value, </time>.
label>dt: <label>, char+, </label>.
value>dd: <value>, char+, </value>.
   -char: ~[].`;
const TIMES = fence('ixml-times', READ_TIMES) + '\n' + fence('draw-times', DRAW_TIMES);
const BLOCK = fence('times', 'Prep: 20 min\nCook: 2 h');
const DRAWN =
  '<dl class="times"><div><dt>Prep</dt><dd>20 min</dd></div><div><dt>Cook</dt><dd>2 h</dd></div></dl>';

/** Render a chapter's Djot; `grammars` is the source of the book's grammars chapter. */
async function render(source: string, grammars?: string, idref = 'lobio'): Promise<Document> {
  const doc = new DOMParser().parseFromString(djotText(source), 'text/html');
  const ids = grammars === undefined ? ['lobio'] : ['lobio', 'grammars'];
  return transform(doc, idref, {
    idref,
    spine: ids.map(id => ({ idref: id, linear: true })),
    readSourceText: async path => {
      if (path !== 'SOURCE/text/grammars.txt' || grammars === undefined) throw new Error(path);
      return grammars;
    },
  });
}

const errors = (doc: Document) =>
  [...doc.querySelectorAll('.ixml-error')].map(each => each.textContent ?? '');

describe('ixml blocks', () => {
  it('reads and draws a block with the grammars chapter', async () => {
    const doc = await render(BLOCK, TIMES);
    expect(doc.body.innerHTML.trim()).toBe(DRAWN);
  });

  it('draws a block with grammars of its own chapter, ahead of the book’s', async () => {
    expect((await render(`${BLOCK}\n${TIMES}`)).querySelector('dl.times')).not.toBeNull();
    const own = fence('draw-times', DRAW_TIMES.replace('times>dl', 'times>section'));
    const doc = await render(`${BLOCK}\n${own}`, TIMES);
    expect(doc.querySelector('section.times')).not.toBeNull();
  });

  it('keeps the grammars readable in their chapter', async () => {
    const doc = await render(`${TIMES}\n${BLOCK}`, TIMES, 'grammars');
    expect(doc.querySelectorAll('pre > code')).toHaveLength(2);
    expect(doc.querySelector('dl.times')).not.toBeNull();
    expect(errors(doc)).toEqual([]);
  });

  it('draws the generator’s example as inserted after a line of text', async () => {
    const doc = await render(`Some text.${example()}`);
    expect(doc.querySelector('h2')?.textContent).toBe('Times');
    expect(doc.querySelector('dl.times')?.outerHTML).toBe(DRAWN);
    expect(errors(doc)).toEqual([]);
  });

  it('works on Markdown, from tilde fences too', async () => {
    const markdownit = load(
      'extensions/markdown-it/markdown-it.min.js',
      'globalThis.markdownit ?? window.markdownit'
    ) as () => { render: (t: string) => string };
    const doc = new DOMParser().parseFromString(markdownit().render(BLOCK), 'text/html');
    await transform(doc, 'lobio', {
      idref: 'lobio',
      spine: [{ idref: 'grammars', linear: false }],
      readSourceText: async () => `---\ntitle: x\n---\n${TIMES.replaceAll('```', '~~~')}`,
    });
    expect(doc.body.innerHTML.trim()).toBe(DRAWN);
  });

  it('leaves other code alone, with or without a grammars chapter or a context', async () => {
    const source = `${fence('js', 'let a;')}\n${BLOCK}`;
    const before = new DOMParser().parseFromString(djotText(source), 'text/html').body.innerHTML;
    expect((await render(source)).body.innerHTML).toBe(before);
    const bare = new DOMParser().parseFromString(djotText(source), 'text/html');
    expect((await transform(bare, 'lobio')).body.innerHTML).toBe(before);
  });

  it('ignores a grammar shown inside a longer fence', async () => {
    const shown = `\`\`\`\` text\n${TIMES}\`\`\`\`\n`;
    expect((await render(BLOCK, shown)).querySelector('pre > code.language-times')).not.toBeNull();
  });

  it('shows the XML of a block that has no draw grammar', async () => {
    const doc = await render(BLOCK, fence('ixml-times', READ_TIMES));
    expect(doc.querySelector('pre.ixml-result')?.textContent).toBe(
      '<times><time><label>Prep</label><value>20 min</value></time><time><label>Cook</label><value>2 h</value></time></times>'
    );
  });

  it('changes nothing when run again on its own output', async () => {
    const doc = await render(BLOCK, TIMES);
    const once = doc.body.innerHTML;
    const again = await transform(doc, 'lobio', {
      idref: 'lobio',
      spine: [{ idref: 'grammars', linear: true }],
      readSourceText: async () => TIMES,
    });
    expect(again.body.innerHTML).toBe(once);
  });
});

describe('ixml mistakes', () => {
  it('names the line of a block that does not fit, and keeps the block', async () => {
    const doc = await render(fence('times', 'Prep: 20 min\nCook 2 h\nTotal: 3 h'), TIMES);
    expect(doc.querySelector('pre > code.language-times')).not.toBeNull();
    expect(errors(doc)).toHaveLength(1);
    expect(errors(doc)[0]).toContain('This does not fit the ixml-times grammar. Line 2, column 9:');
  });

  it.each([
    [
      'a syntax mistake',
      READ_TIMES.replace('label, -', 'label -'),
      'This grammar has a mistake. Line 2',
    ],
    [
      'an undefined name',
      READ_TIMES.replace(', value.', ', valeu.'),
      'This grammar has no rule for: valeu',
    ],
    ['a range Grammix stops on', 'times: ["ა"-"ჰ"]+.', 'write their character numbers'],
  ])('reports %s under the grammar', async (_name, grammar, message) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const chapter = fence('ixml-times', grammar);
    expect(errors(await render(chapter, chapter, 'grammars')).join()).toContain(message);
    expect(errors(await render(BLOCK, chapter))).toEqual([
      'The ixml-times grammar has a mistake, shown under the grammar.',
    ]);
    warn.mockRestore();
  });

  it('reports a second grammar of the same name', async () => {
    const chapter = `${TIMES}\n${fence('ixml-times', READ_TIMES)}`;
    expect(errors(await render(chapter, chapter, 'grammars'))).toEqual([
      'There is already a grammar called ixml-times.',
    ]);
  });

  it('reports a grammar that reads a block in more than one way', async () => {
    const loose = fence('ixml-times', READ_TIMES.replace('~[":"; #a]+', '~[#a]+'));
    expect(errors(await render(fence('times', 'A: B: c'), loose))).toEqual([
      'The ixml-times grammar can read this in more than one way.',
    ]);
  });

  it('says where a draw grammar stops', async () => {
    const partial = DRAW_TIMES.replace('label, value,', 'label,');
    const grammars = `${fence('ixml-times', READ_TIMES)}\n${fence('draw-times', partial)}`;
    expect(errors(await render(BLOCK, grammars))[0]).toContain(
      'The draw-times grammar cannot draw this. It stopped at <value>'
    );
  });
});

describe('ixml pipeline order', () => {
  it('is placed ahead of block transforms already in the book', () => {
    const { stage } = JSON.parse(readFileSync('extensions/ixml/extension.json', 'utf8'));
    const list = ['SOURCE/scripts/transformDom.js', 'reader-choices.js', 'responsive.js'];
    const stages: Record<string, 'blocks' | 'layout'> = {
      'reader-choices.js': 'blocks',
      'responsive.js': 'layout',
    };
    expect(insertByStage(list, ['ixml.js'], stage, path => stages[path])).toEqual([
      'SOURCE/scripts/transformDom.js',
      'ixml.js',
      'reader-choices.js',
      'responsive.js',
    ]);
  });
});

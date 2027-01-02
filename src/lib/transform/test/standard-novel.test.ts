/**
 * Tests for the Standard Novel extension: each source its generator writes is
 * rendered through the real Djot transform and then the extension's own, so the
 * generator, SYNTAX.md's markup and the transform can't drift apart.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';

type DomTransform = (doc: Document, idref: string, ctx: unknown) => Document;
const load = (path: string, name: string) =>
  new Function(`${readFileSync(path, 'utf8')}\nreturn ${name};`)() as unknown;

const transform = load(
  'extensions/standard-novel/transformStandardNovel.js',
  'transformDOM'
) as DomTransform;
const generate = load('extensions/standard-novel/generateNovelPage.js', 'generateText') as (
  ctx: unknown,
  options: { page: string }
) => string;

const globals = globalThis as unknown as Record<string, unknown>;
new Function(readFileSync('extensions/djot/djot.js', 'utf8')).call(globalThis);
const djotText = new Function(
  'djot',
  `${readFileSync('extensions/djot/transformDjot.js', 'utf8')}\nreturn transformText;`
)(globals.djot) as (text: string) => string;

const render = (html: string) =>
  transform(new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html'), 'ch1', {});
const page = (name: string) => render(djotText(generate({}, { page: name })));

describe('Standard Novel', () => {
  it.each(['titlepage', 'halftitlepage', 'dedication', 'epigraph', 'copyright-page'])(
    'puts the generated %s page in a section of that type',
    name => {
      const { body } = page(name);
      expect(body.children).toHaveLength(1);
      const section = body.firstElementChild!;
      expect(section.localName).toBe('section');
      expect(section.className).toBe(name);
      expect(section.getAttribute('epub:type')).toBe(name);
    }
  );

  it('leaves a chapter unmarked, with an epigraph under its heading', () => {
    const html = djotText('# I\n\n::: epigraph\n> Quoted.\n:::\n\nText.\n');
    expect(render(html).querySelector('[epub\\:type], section.epigraph')).toBeNull();
  });

  it('marks a page without the section Djot adds, and one with no content', () => {
    const { body } = render('<h1 class="dedication">For Authors</h1><p>All of them.</p>');
    expect(body.querySelector('section.dedication > h1 + p')).not.toBeNull();
    expect(render('').body.innerHTML).toBe('');
  });

  it('wraps the second line of a heading and keeps a space between the two', () => {
    const h1 = render(djotText('# I\\\nThe _Séance_\n')).querySelector('h1')!;
    expect(h1.querySelector('.heading-second em')!.textContent).toBe('Séance');
    expect(h1.textContent).toMatch(/^I\s+The Séance$/);
  });

  it('leaves a heading on one line alone', () => {
    expect(render(djotText('# The Séance\n')).querySelector('h1')!.innerHTML).toBe('The Séance');
  });

  it('wraps each line of verse, with its inline markup, stanza by stanza', () => {
    const doc = render(djotText('{.verse}\n> One _and_ more,\\\n> two.\n>\n> Three.\n'));
    const stanzas = [...doc.querySelectorAll('.verse p')].map(p =>
      [...p.children].filter(el => el.localName === 'span').map(line => line.textContent!.trim())
    );
    expect(stanzas).toEqual([['One and more,', 'two.'], ['Three.']]);
    expect(doc.querySelector('.verse span em')).not.toBeNull();
  });

  it('leaves the lines of an ordinary quotation alone', () => {
    expect(render(djotText('> One,\\\n> two.\n')).querySelector('span')).toBeNull();
  });

  it('refuses a page it does not know', () => {
    expect(() => generate({}, { page: 'imprint' })).toThrow('imprint');
  });
});

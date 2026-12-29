/**
 * Tests for the Picklets extension: the notation, which the transform and the
 * editor share, and the page the transform draws (process/PICKLETS_EXTENSION.md).
 * The scripts are loaded from the extension, as the transform frame loads them.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';

type Place = { x: number; y: number; turn?: number };
type Layer = {
  image: string;
  start: Place;
  end?: Place;
  pivot?: { x: number; y: number };
  faded?: number;
  words?: string;
};
type Notation = {
  read: (source: string) => { line: number; text: string; layer?: Layer; error?: string }[];
  write: (layer: Layer) => string;
  find: (name: string, hrefs: string[]) => string[];
  nameOf: (href: string, hrefs: string[]) => string | undefined;
};
type Ctx = {
  viewport: { width: number; height: number } | null;
  spine: { idref: string; linear: boolean }[];
  manifest: { id: string; href: string; mediaType: string; properties?: string }[];
};

const file = (name: string) => readFileSync(`extensions/picklets/${name}`, 'utf8');
const notation = new Function(
  `${file('picklet-notation.js')}\nreturn pickletNotation;`
)() as Notation;
const transformDOM = new Function(
  `${file('picklet-notation.js')}\n${file('transformPicklets.js')}\nreturn transformDOM;`
)() as (doc: Document, idref: string, ctx?: Ctx) => Document;
const generateText = new Function(`${file('picklet-sample.js')}\nreturn generateText;`)() as (
  ctx: Ctx,
  options?: { format?: string }
) => string;

const image = (href: string) => ({ id: href, href, mediaType: 'image/png' });
const page = (id: string, href = `Text/${id}.xhtml`) => ({
  id,
  href,
  mediaType: 'application/xhtml+xml',
});
const CTX: Ctx = {
  viewport: { width: 400, height: 600 },
  spine: ['one', 'aside', 'two'].map(idref => ({ idref, linear: idref !== 'aside' })),
  manifest: [
    page('one'),
    page('aside'),
    page('two'),
    image('Images/background.png'),
    image('Images/face-2.png'),
  ],
};

function draw(lines: string, ctx: Ctx = CTX, idref = 'one') {
  const doc = new DOMParser().parseFromString('<body><pre><code></code></pre></body>', 'text/html');
  const code = doc.querySelector('code')!;
  code.className = 'language-picklet';
  code.textContent = lines;
  return transformDOM(doc, idref, ctx).querySelector('.picklet')!;
}
const notes = (picklet: Element) =>
  [...picklet.querySelectorAll('.picklet-notes p')].map(p => p.textContent);

describe('picklet notation', () => {
  it('reads every part of a line', () => {
    const [{ layer }] = notation.read(
      'face-2 90,-11 turn 7.91 > 86,9 turn 0 pivot 72,131 faded 0.58 "It’s, like > this."\n'
    );
    expect(layer).toEqual({
      image: 'face-2',
      start: { x: 90, y: -11, turn: 7.91 },
      end: { x: 86, y: 9, turn: 0 },
      pivot: { x: 72, y: 131 },
      faded: 0.58,
      words: 'It’s, like > this.',
    });
  });

  it.each([
    'background 0,-28',
    'hat-back-1 175,95 turn 0 > 111,145 turn 60 pivot 74,59',
    'shadow 161,306 turn 10.38 > 101,329 turn 10.38 faded 0.58',
    'curtain -86,8 > -256,8',
    'text-1 39,419 "slide to read"',
    'Images/Old_Hat.png 1.5,2',
    'turn 0,0 turn 5',
  ])('writes back what it read: %s', line => {
    expect(notation.write(notation.read(line)[0].layer!)).toBe(line);
  });

  it.each([
    ['face-2', 'expected a place such as 120,40 after the picture'],
    ['face-2 90 -11', 'expected a place such as 120,40 after the picture, not "90 -11"'],
    ['face-2 90,-11 >', 'expected a place such as 120,40 after ">"'],
    ['face-2 90,-11 turn left', 'expected degrees after "turn", not "left"'],
    ['face-2 90,-11 faded 58', '"faded" goes from 0 to 1'],
    ['face-2 90,-11 "words', '""words" is not expected here'],
    ['face-2 90,-11 pivot 1,2 > 3,4', '"> 3,4" is not expected here'],
  ])('says what is wrong with: %s', (line, error) => {
    expect(notation.read(line)[0]).toEqual({ line: 1, text: line, error });
  });

  it('keeps line numbers and the text of lines it can’t read', () => {
    const lines = notation.read('a 1,2\r\n\r\n  what?\nb 3,4\n');
    expect(lines.map(({ line, text }) => [line, text])).toEqual([
      [1, 'a 1,2'],
      [2, ''],
      [3, '  what?'],
      [4, 'b 3,4'],
    ]);
    expect(lines.map(l => (l.layer ? 'layer' : l.error ? 'error' : 'blank'))).toEqual([
      'layer',
      'blank',
      'error',
      'layer',
    ]);
  });

  it('keeps a written line whole, whatever the words', () => {
    const text = notation.write({
      image: 'a',
      start: { x: 0.1 + 0.2, y: -0.001 },
      words: 'Say "hi"\nto me',
    });
    expect(text).toBe('a 0.3,0 "Say ”hi” to me"');
    expect(notation.read(text)).toHaveLength(1);
    expect(notation.read(text)[0].error).toBeUndefined();
  });
});

describe('transformPicklets', () => {
  it('draws the layers back to front at the size of the page', () => {
    const picklet = draw('background 0,-28\nface-2 90,-11 turn 7.91 > 86,9 pivot 72,131 "Hello"\n');
    expect(picklet.getAttribute('style')).toBe('width:400px;height:600px');
    const [back, face] = picklet.querySelectorAll('img');
    expect(back.getAttribute('src')).toBe('../Images/background.png');
    expect(back.getAttribute('alt')).toBe('');
    expect(back.getAttribute('style')).toBe('--x0:0;--y0:-28');
    expect(face.getAttribute('alt')).toBe('Hello');
    expect(face.getAttribute('style')).toBe(
      '--x0:90;--y0:-11;--r0:7.91;--x1:86;--y1:9;--px:72px;--py:131px'
    );
    expect(notes(picklet)).toEqual([]);
  });

  it('links to the next page in reading order, and to none from the last', () => {
    const link = draw('background 0,0').querySelector('a.picklet-next')!;
    expect(link.getAttribute('href')).toBe('two.xhtml');
    expect(link.hasAttribute('hidden')).toBe(true);
    expect(draw('background 0,0', CTX, 'two').querySelector('a')).toBeNull();
  });

  it('names files as seen from the chapter', () => {
    const ctx = {
      ...CTX,
      manifest: [
        page('one', 'one.xhtml'),
        page('two', 'Text/two.xhtml'),
        image('Images/b%20.png'),
        image('a.png'),
      ],
    };
    const picklet = draw('a 0,0', ctx);
    expect(picklet.querySelector('img')!.getAttribute('src')).toBe('a.png');
    expect(picklet.querySelector('a')!.getAttribute('href')).toBe('Text/two.xhtml');
  });

  it('lists what it can’t draw, and draws the rest', () => {
    const picklet = draw('background 0,0\nface-2 here\nhat 1,2\nface-2 3,4');
    expect(picklet.querySelectorAll('img')).toHaveLength(2);
    expect(notes(picklet)).toEqual([
      'Line 2: expected a place such as 120,40 after the picture, not "here".',
      'Line 3: the book has no picture called hat.',
    ]);
  });

  it('asks which, when two pictures share a name, and takes an ending or a path', () => {
    const ctx = {
      ...CTX,
      manifest: [
        ...CTX.manifest,
        image('Images/old/hat.png'),
        image('Images/hat.png'),
        image('Images/hat.svg'),
      ],
    };
    expect(notes(draw('hat 0,0', ctx))).toEqual([
      'Line 1: Images/old/hat.png and Images/hat.png and Images/hat.svg share the name hat.',
    ]);
    const src = (name: string) =>
      draw(`${name} 0,0`, ctx).querySelector('img')!.getAttribute('src');
    expect(src('hat.svg')).toBe('../Images/hat.svg');
    expect(src('hat.png')).toBe('../Images/hat.png');
    expect(src('old/hat.png')).toBe('../Images/old/hat.png');
  });

  it('draws a Textile block, and leaves other code alone', () => {
    const doc = new DOMParser().parseFromString(
      '<body><pre class="picklet">background 0,0</pre><pre><code class="language-js">x</code></pre></body>',
      'text/html'
    );
    transformDOM(doc, 'one', CTX);
    expect(doc.querySelectorAll('.picklet img')).toHaveLength(1);
    expect(doc.querySelectorAll('pre')).toHaveLength(1);
  });
});

describe('picklet sample', () => {
  it('makes a page from the book’s pictures that draws without notes', () => {
    const ctx = { ...CTX, manifest: [...CTX.manifest, image('Images/thumb.png')] };
    const lines = generateText(ctx).replace(/^``` picklet\n|```\n$/g, '');
    const picklet = draw(lines, ctx);
    expect(picklet.querySelectorAll('img')).toHaveLength(3);
    expect(notes(picklet)).toEqual([]);
    expect(lines).toContain('thumb 310,510 > 110,510');
  });

  it('writes a Textile block', () => {
    expect(generateText(CTX, { format: 'textile' })).toMatch(/^bc\(picklet\)\. background 0,0\n/);
  });
});

describe('the names of pictures', () => {
  const hrefs = [
    'Images/a.png',
    'Images/b.png',
    'Images/b.jpg',
    'Images/x/c.png',
    'c.png',
    'Images/my%20cat.png',
  ];

  it.each([
    ['Images/a.png', 'a'],
    ['Images/b.png', 'b.png'],
    ['Images/x/c.png', 'x/c.png'],
    ['c.png', 'c.png'],
    ['Images/my%20cat.png', undefined],
  ])('%s is written %s', (href, name) => {
    expect(notation.nameOf(href, hrefs)).toBe(name);
    if (name) expect(notation.find(name, hrefs)).toEqual([href]);
  });
});

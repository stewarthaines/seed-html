// @vitest-environment jsdom
/**
 * The lcd extension's page: what the transform writes from a block and a
 * drawing, and its reading-system script playing the game on that markup.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compare, load, read, source } from './fixtures/lcd/lcd-support';

type Transform = (doc: Document, idref: string, ctx: object) => Promise<Document>;
const transform = new Function(`${source('transformLcd.js')}\nreturn transformDOM;`)() as Transform;
const DRAWING = source('peak-load.svg');
const PEAK_LOAD = read('peak-load');

async function render(
  {
    block = PEAK_LOAD,
    drawing = DRAWING,
    viewport = { width: 669, height: 951 } as object | null,
  } = {},
  extra = ''
) {
  const doc = new DOMParser().parseFromString('<body><h1>Peak Load</h1></body>', 'text/html');
  const pre = doc.createElement('pre');
  pre.innerHTML = '<code class="language-lcd"></code>';
  (pre.firstChild as HTMLElement).textContent = block;
  doc.body.append(pre);
  doc.body.insertAdjacentHTML('beforeend', extra);
  return transform(doc, 'game', {
    viewport,
    identifier: 'urn:uuid:test-book',
    readManifestText: async (href: string) => {
      if (href !== 'Images/peak-load.svg') throw new Error('not in the manifest');
      return drawing;
    },
  });
}
const listed = (doc: Document) =>
  [...doc.querySelectorAll('.lcd-problems li')].map(li => li.textContent);
const edited = (from: string, to: string) => {
  expect(DRAWING).toContain(from);
  return DRAWING.replace(from, to);
};

describe('the page', () => {
  it('holds the drawing with the opening lit, and the rules', async () => {
    const doc = await render();
    expect(listed(doc)).toEqual([]);
    expect(doc.querySelector('pre')).toBeNull();
    expect(doc.body.classList.contains('lcd-page')).toBe(true);
    const svg = doc.querySelector('.lcd-game > svg') as Element;
    expect(svg.getAttribute('aria-label')).toBe('Peak Load');
    expect(svg.hasAttribute('width')).toBe(false);
    const lit = [...svg.querySelectorAll('.lcd > .on')].map(el => el.getAttribute('data-seg'));
    expect(lit).toContain('worker-a1');
    expect(lit).toHaveLength(17);
    const data = JSON.parse(doc.querySelector('.lcd-data')?.textContent ?? '');
    expect(data).toMatchObject({ book: 'urn:uuid:test-book', game: 'game', digits: 4 });
    expect(data.turns.city).toBe(4);
    expect(data.def).toEqual(load('peak-load'));
    expect((await render()).body.innerHTML).toBe(doc.body.innerHTML);
  });

  it('keeps the drawing’s copies pointing at their originals', async () => {
    const doc = await render();
    const uses = [...doc.querySelectorAll('use')];
    expect(uses.length).toBeGreaterThan(100);
    for (const use of uses) {
      const to = use.getAttribute('xlink:href') ?? '';
      expect(to).toMatch(/^#lcd-/);
      expect(doc.getElementById(to.slice(1))).not.toBeNull();
    }
  });

  it('lists every mistake in place of the game', async () => {
    const block = PEAK_LOAD.replace('add cell', 'add sell').replace('a6-a1', 'a6-b1');
    const doc = await render({ block });
    expect(listed(doc)).toEqual([expect.stringMatching(/^Line \d+: "a6-b1" joins two rows/)]);
    expect(doc.querySelector('.lcd-game')).toBeNull();
    expect(listed(await render({ viewport: null }))).toEqual([
      'An LCD game needs a fixed-layout book.',
    ]);
    expect(listed(await render({ block: read('windfall') }))).toEqual([
      'There is no picture Images/windfall.svg in the book.',
    ]);
  });

  it('names what the drawing gets wrong', async () => {
    const renamed = edited(
      'id="robot-a3" inkscape:label="robot-a3"',
      'id="robot-a3" inkscape:label="robto-a3"'
    );
    expect(listed(await render({ drawing: renamed }))).toEqual([
      'The drawing is missing these shapes: robot-a3.',
      'The drawing has shapes the game never uses: robto-a3.',
    ]);
    const twice = edited('inkscape:label="robot-a3"', 'inkscape:label="robot-a2"');
    expect(listed(await render({ drawing: twice }))[0]).toBe('Two shapes are called "robot-a2".');
    expect(listed(await render({ drawing: '<svg' }))).toEqual([
      'The drawing is not well-formed SVG.',
    ]);
    expect(listed(await render({ drawing: edited('viewBox=', 'data-box=') }))[0]).toMatch(
      /viewBox/
    );
    expect(compare(load('peak-load'), []).missing.length).toBeGreaterThan(110);
  });

  it('leaves out anything in a drawing that could run or load something', async () => {
    const doc = await render({
      drawing: edited(
        '<title>Peak Load</title>',
        '<title onclick="x()">Peak Load</title><script>x()</script><foreignObject><p xmlns="http://www.w3.org/1999/xhtml">x</p></foreignObject><a xlink:href="javascript:x()"><rect onload="x()" width="1" height="1"/></a><style>#hinge { fill: url(#hinge) } .a { fill: #abc }</style>'
      ),
    });
    expect(listed(doc)).toEqual([]);
    const html = doc.querySelector('.lcd-game > svg')?.outerHTML ?? '';
    expect(html).not.toMatch(/onclick|onload|<script|foreignObject|javascript:/i);
    expect(html).toContain('#lcd-hinge { fill: url(#lcd-hinge) } .a { fill: #abc }');
    const outside = edited('<title>', '<image href="https://example.com/a.png"/><title>');
    expect(listed(await render({ drawing: outside }))).toEqual([
      expect.stringMatching(/something outside itself \(https:\/\/example\.com\/a\.png\)/),
    ]);
  });

  it('holds one game; a second block stays as code', async () => {
    const doc = await render({}, '<pre class="lcd">another</pre>');
    expect(doc.querySelectorAll('.lcd-game')).toHaveLength(1);
    expect(doc.querySelector('.lcd-note')).not.toBeNull();
    expect(doc.querySelector('pre.lcd')?.textContent).toBe('another');
  });
});

it('has no property EPUB stylesheets forbid', () => {
  expect(source('lcd.css')).not.toMatch(/[{;]\s*(direction|unicode-bidi)\s*:/);
});

describe('the sample', () => {
  const generate = new Function(`${source('lcd-sample.js')}\nreturn generateText;`)() as (
    ctx: object,
    options: object
  ) => string;
  it('is Peak Load, in either wrapper', async () => {
    expect(generate({}, { format: 'markdown' })).toBe('``` lcd\n' + PEAK_LOAD.trim() + '\n```\n');
    const textile = generate({}, { format: 'textile' });
    expect(textile).toMatch(/^bc\(lcd\)\.\n---\n/);
    expect(textile.trimEnd()).not.toContain('\n\n');
    expect(listed(await render({ block: textile.replace('bc(lcd).', '') }))).toEqual([]);
  });
});

describe('the player', () => {
  let frames: FrameRequestCallback[] = [];
  let now = 0;
  const pass = (ms: number) => {
    for (const end = now + ms; now < end; ) {
      now += 20;
      for (const frame of frames.splice(0)) frame(now);
    }
  };
  const button = (name: string) =>
    document.querySelector(`.lcd-deck button[aria-label="${name}"]`) as HTMLButtonElement;
  const lit = () =>
    [...document.querySelectorAll('.lcd > .on')].map(el => el.getAttribute('data-seg'));

  beforeEach(async () => {
    frames = [];
    now = 0;
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('indexedDB', undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.innerHTML = (await render()).body.innerHTML;
    (0, eval)(source('player.js'));
  });
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('changes nothing until a press, then plays', () => {
    const before = lit();
    expect(before).toContain('robot-a4');
    pass(2000);
    expect(lit()).toEqual(before);
    button('Start').click();
    expect(lit()).toContain('worker-a0');
    expect(lit()).not.toContain('robot-a4');
    button('Right').click();
    expect(lit()).toContain('worker-a1');
    pass(20000);
    expect(lit().some(name => name?.startsWith('robot-'))).toBe(true);
  });

  it('leaves the arrows to the reading app until a game begins', () => {
    const arrow = () => new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
    const first = arrow();
    dispatchEvent(first);
    expect(first.defaultPrevented).toBe(false);
    button('Start').click();
    const second = arrow();
    dispatchEvent(second);
    expect(second.defaultPrevented).toBe(true);
    expect(lit()).toContain('worker-a1');
  });

  it('stops when its page is replaced', () => {
    button('Start').click();
    pass(100);
    expect(frames).toHaveLength(1);
    document.body.innerHTML = '';
    pass(100);
    expect(frames).toHaveLength(0);
  });
});

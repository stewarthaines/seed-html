/**
 * Tests for the Picklets extension: the notation, which the transform and the
 * editor share, and the page the transform draws (process/PICKLETS_EXTENSION.md).
 * The scripts are loaded from the extension, as the transform frame loads them.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';

type Place = { x: number; y: number; turn?: number };
type Layer = {
  image: string;
  on?: string;
  start: Place;
  through?: Place[];
  end?: Place;
  pivot?: { x: number; y: number };
  faded?: number;
  words?: string;
};
type Line = { line: number; text: string; layer?: Layer; frames?: number; error?: string };
type Chain = { poses: number[][]; pivot: number[] | null }[];
type Notation = {
  read: (source: string) => Line[];
  attach: (lines: Line[]) => Map<Line, { chain?: Chain; error?: string }>;
  transformAt: (chain: Chain, t: number) => string;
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
    'head on torso 30,-95 turn 0 > 30,-95 turn 8 > 30,-95 turn 0 pivot 40,90 "Oh"',
    'on on frames 1,2',
    'thumb 500,690 > 0,690 faded 0.5 drag "Pull"',
    'road 0,600 > -300,600 faded 0.5 onward "A road"',
    'onward 1,2 > 3,2 onward',
    'drag 1,2 > 3,4 drag',
    'frames 1,2',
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
    ['head on 3,4', 'expected the name of a picture after "on", not "3,4"'],
    ['head on torso', 'expected a place such as 120,40 after the picture'],
    ['head 1,2 on torso', '"on torso" is not expected here'],
    ['frames twelve', '"frames" is a whole number from 1 to 99'],
    ['frames 0', '"frames" is a whole number from 1 to 99'],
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

describe('puppets', () => {
  const ctx = {
    ...CTX,
    manifest: [...CTX.manifest, ...['torso', 'arm', 'hand'].map(n => image(`Images/${n}.png`))],
  };
  const PUPPET = `frames 4
arm on torso 10,20 turn 0 > 10,20 turn 90 > 10,20 pivot 5,5
torso 100,200 > 120,200 turn 40 pivot 30,60
hand on arm 40,0 turn 12`;
  const [arm, torso, hand] = notation.read(PUPPET).slice(1);

  /** Where a transform puts a point of the picture, for one whose pins are in pixels. */
  function landing(transform: string, x: number, y: number) {
    return [...transform.matchAll(/(translate|rotate)\(([^)]*)\)/g)].reverse().reduce(
      ([px, py], [, kind, values]) => {
        const [a, b] = values.split(',').map(parseFloat);
        if (kind === 'translate') return [px + a, py + b];
        const angle = (a * Math.PI) / 180;
        return [
          px * Math.cos(angle) - py * Math.sin(angle),
          px * Math.sin(angle) + py * Math.cos(angle),
        ];
      },
      [x, y]
    );
  }

  it('reads poses in order, each keeping the turn before it', () => {
    expect(arm.layer).toMatchObject({ on: 'torso', through: [{ x: 10, y: 20, turn: 90 }] });
    const chain = notation.attach([arm, torso]).get(arm)!.chain!;
    expect(chain.map(link => link.poses.map(pose => pose[2]))).toEqual([
      [0, 40],
      [0, 90, 90],
    ]);
  });

  it('keeps a pin over the same point of the picture it is on', () => {
    const chains = notation.attach([arm, torso, hand]);
    for (const t of [0, 0.2, 0.5, 0.9, 1]) {
      // The arm's pin, at 5,5 in the arm, is at 15,25 in the torso.
      const [ax, ay] = landing(notation.transformAt(chains.get(arm)!.chain!, t), 5, 5);
      const [tx, ty] = landing(notation.transformAt(chains.get(torso)!.chain!, t), 15, 25);
      expect(ax).toBeCloseTo(tx, 1);
      expect(ay).toBeCloseTo(ty, 1);
    }
    expect(landing(notation.transformAt(chains.get(torso)!.chain!, 0.5), 30, 60)).toEqual([
      140, 260,
    ]);
  });

  it('says why a layer can’t be attached', () => {
    const errors = (text: string) => {
      const lines = notation.read(text);
      return [...notation.attach(lines).values()].map(found => found.error);
    };
    expect(errors('a on b 0,0')).toEqual(['no layer here is called b']);
    expect(errors('a on b 0,0\nb 0,0\nb 9,9')[0]).toBe('more than one layer here is called b');
    expect(errors('a on b 0,0\nb on a 0,0')).toEqual([
      'a ends up on itself',
      'b ends up on itself',
    ]);
    expect(errors('a on b 0,0\nb 0,0 turn 9')).toEqual([
      'b turns with pictures on it, so it needs a pivot',
      undefined,
    ]);
  });

  it('draws the opening pose without scripts, in the order of the lines', () => {
    const picklet = draw(PUPPET, ctx);
    expect(notes(picklet)).toEqual([]);
    expect(picklet.getAttribute('data-frames')).toBe('4');
    const [first, second] = picklet.querySelectorAll('img');
    expect(first.getAttribute('src')).toBe('../Images/arm.png');
    expect(first.getAttribute('style')).toBe(
      'transform-origin:0 0;transform:translate(100px,200px) translate(30px,60px) rotate(0deg) translate(-30px,-60px) translate(10px,20px) translate(5px,5px) rotate(0deg) translate(-5px,-5px)'
    );
    // A loose picture with two poses is drawn as it always was.
    expect(second.hasAttribute('data-chain')).toBe(false);
    expect(notes(draw('frames 3\nframes 4\nhand on foot 1,1', ctx))).toEqual([
      'Line 2: "frames" is here twice.',
      'Line 3: no layer here is called foot.',
    ]);
  });

  it('moves on the page as the notation says, in steps', () => {
    document.body.replaceChildren(document.importNode(draw(PUPPET, ctx), true));
    new Function(file('picklets.js'))();
    const picklet = document.querySelector<HTMLElement>('.picklet')!;
    const thumb = picklet.querySelector('.picklet-thumb')!;
    const img = picklet.querySelector('img')!;
    const chain = JSON.parse(img.getAttribute('data-chain')!) as Chain;
    const squash = (text: string) => text.replace(/\s/g, '');
    const seen = [];
    for (let i = 0; i < 4; i++) {
      thumb.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
      const t = Number(picklet.style.getPropertyValue('--t'));
      seen.push(t);
      expect(squash(img.style.transform)).toBe(squash(notation.transformAt(chain, t)));
    }
    expect(seen).toEqual([0, 0.25, 0.25, 0.5]);
    expect(thumb.getAttribute('aria-valuenow')).toBe('40');
  });
});

describe('the picture to drag', () => {
  it('is marked with its way and where it starts', () => {
    const picklet = draw('background 0,0\nface-2 300,500 > 0,450 drag');
    const [back, face] = picklet.querySelectorAll('img');
    expect(back.hasAttribute('data-way')).toBe(false);
    expect(face.getAttribute('data-way')).toBe('-300,-50,300,500');
    expect(notes(picklet)).toEqual([]);
  });

  it('waits for the script, with the pictures on it', () => {
    const held = (lines: string) =>
      [...draw(lines).querySelectorAll('img')].map(img => img.className === 'picklet-held');
    const ctx = {
      ...CTX,
      manifest: [...CTX.manifest, image('Images/a.png'), image('Images/b.png')],
    };
    const picklet = draw(
      'background 0,0\nb on a 1,1\na on face-2 2,2\nface-2 100,300 > 0,300 faded 0.5 drag',
      ctx
    );
    expect([...picklet.querySelectorAll('img')].map(img => img.className)).toEqual([
      '',
      'picklet-held',
      'picklet-held',
      'picklet-held',
    ]);
    // Nothing is hidden for a thumb that can't be dragged.
    expect(held('background 0,0\nface-2 9,9 drag')).toEqual([false, false]);
    expect(held('background 0,0\nface-2 0,0 > 9,9')).toEqual([false, false]);

    document.body.replaceChildren(document.importNode(picklet, true));
    const live = document.querySelector('.picklet')!;
    expect(live.classList.contains('picklet-ready')).toBe(false);
    new Function(file('picklets.js'))();
    expect(live.classList.contains('picklet-ready')).toBe(true);
  });

  it('says why a picture can’t be the one', () => {
    expect(notes(draw('background 0,0 drag'))).toEqual([
      'Line 1: the picture to drag needs a different place after ">".',
    ]);
    expect(notes(draw('background 0,0\nface-2 on background 0,0 > 9,9 drag'))).toEqual([
      'Line 2: a picture that is on another can’t be the one to drag.',
    ]);
    expect(notes(draw('background 0,0 > 5,5 drag\nface-2 0,0 > 9,9 drag'))).toEqual([
      'Line 2: another picture is already the one to drag.',
    ]);
  });

  it('is measured again when a page that loaded hidden is shown', () => {
    const shown: (() => void)[] = [];
    class Observer {
      constructor(tell: () => void) {
        shown.push(tell);
      }
      observe = vi.fn();
    }
    vi.stubGlobal('ResizeObserver', Observer);
    document.body.replaceChildren(document.importNode(draw('face-2 100,300 > 0,300 drag'), true));
    let size = 0;
    Object.defineProperties(document.querySelector('img')!, {
      offsetWidth: { get: () => size },
      offsetHeight: { get: () => size },
    });
    new Function(file('picklets.js'))();
    const thumb = document.querySelector<HTMLElement>('.picklet-thumb')!;
    expect(thumb.style.width).toBe('44px');
    size = 150;
    shown.forEach(tell => tell());
    expect([thumb.style.width, thumb.style.left]).toEqual(['150px', '100px']);
    vi.unstubAllGlobals();
  });

  it.each([
    ['left', '300,100 > 0,100 drag', [-150, 40], 'ArrowLeft'],
    ['right', '0,100 > 300,100 drag', [150, 40], 'ArrowRight'],
    ['down', '50,0 > 50,400 drag', [40, 200], 'ArrowDown'],
    ['up', '50,400 > 50,0 drag', [40, -200], 'ArrowUp'],
    ['the corner, 200 to the left', '0,0 > 9,9', [-100, 40], 'ArrowLeft'],
  ])('is dragged %s', (_, places, [dx, dy], key) => {
    document.body.replaceChildren(document.importNode(draw(`face-2 ${places}`), true));
    new Function(file('picklets.js'))();
    const picklet = document.querySelector<HTMLElement>('.picklet')!;
    const thumb = picklet.querySelector('.picklet-thumb')!;
    const t = () => Number(picklet.style.getPropertyValue('--t'));
    const mouse = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, button: 0 });
      Object.defineProperties(event, { pageX: { value: x }, pageY: { value: y } });
      (type === 'mousedown' ? thumb : window).dispatchEvent(event);
    };
    mouse('mousedown', 350, 350);
    mouse('mousemove', 350 + dx, 350 + dy);
    expect(t()).toBeCloseTo(0.5, 5);
    mouse('mouseup', 0, 0);
    expect(t()).toBe(0);
    thumb.dispatchEvent(new KeyboardEvent('keydown', { key }));
    expect(t()).toBeCloseTo(0.1, 5);
  });
});

describe('a picture that goes onward', () => {
  it('is marked with how far it goes and where it starts', () => {
    const picklet = draw('background 10,-90 > 10,10 onward\nface-2 0,0');
    expect(picklet.querySelector('img')!.getAttribute('data-onward')).toBe('0,100,10,-90');
    expect(notes(picklet)).toEqual([]);
  });

  it('says why a picture can’t', () => {
    const straight =
      'to go onward, a picture needs one place after ">", straight across or straight up or down';
    const why = (lines: string) => notes(draw(lines));
    expect(why('background 0,0 onward')).toEqual([`Line 1: ${straight}.`]);
    expect(why('background 0,0 > 5,5 onward')).toEqual([`Line 1: ${straight}.`]);
    expect(why('background 0,0 > 5,0 > 9,0 onward')).toEqual([`Line 1: ${straight}.`]);
    expect(why('background 0,0 > 5,0 turn 9 onward')).toEqual([
      'Line 1: a picture that goes onward can’t turn.',
    ]);
    expect(why('background 0,0 > 5,0 onward drag')).toEqual([
      'Line 1: the picture the reader drags can’t go onward.',
    ]);
    expect(why('background 0,0 > 5,0 onward\nface-2 on background 1,1')).toEqual([
      'Line 2: background goes onward, so nothing can be on it.',
    ]);
  });

  function play(lines: string) {
    document.body.replaceChildren(document.importNode(draw(lines), true));
    const picklet = document.querySelector<HTMLElement>('.picklet')!;
    for (const img of picklet.querySelectorAll('img')) {
      Object.defineProperties(img, { offsetWidth: { value: 200 }, offsetHeight: { value: 250 } });
    }
    let turned = 0;
    picklet.querySelector('a.picklet-next')!.addEventListener('click', event => {
      event.preventDefault();
      turned++;
    });
    new Function(file('picklets.js'))();
    const thumb = picklet.querySelector('.picklet-thumb')!;
    const strip = picklet.querySelector<HTMLElement>('.picklet-onward');
    const mouse = (type: string, x: number) => {
      const event = new MouseEvent(type, { bubbles: true, button: 0 });
      Object.defineProperties(event, { pageX: { value: x }, pageY: { value: 0 } });
      (type === 'mousedown' ? thumb : window).dispatchEvent(event);
    };
    return {
      strip,
      t: () => Number(picklet.style.getPropertyValue('--t')),
      at: () => strip!.style.transform.replace(/\s/g, ''),
      drag: (...to: number[]) => {
        mouse('mousedown', 300);
        for (const x of to) mouse('mousemove', x);
      },
      drop: () => mouse('mouseup', 0),
      turned: () => turned,
    };
  }

  it('goes on with each drag, never back, and repeats', () => {
    const { strip, at, drag, drop, t, turned } = play('background 0,50 > -80,50 faded 0.5 onward');
    // The page's 400 and one more picture, so there is always enough.
    expect([strip!.style.width, strip!.style.height]).toEqual(['600px', '250px']);
    expect(strip!.style.opacity).toBe('0.5');
    drag(200);
    expect(at()).toBe('translate(-40px,50px)');
    drag(200, 260);
    expect(at()).toBe('translate(-80px,50px)');
    drop();
    expect(t()).toBe(0);
    expect(at()).toBe('translate(-80px,50px)');
    drag(0);
    expect(at()).toBe('translate(-160px,50px)');
    drop();
    // Finished, and the page stays.
    expect([t(), turned()]).toEqual([0, 0]);
    drag(100);
    // 240 along is 40 into the second picture.
    expect(at()).toBe('translate(-40px,50px)');
    drop();
  });

  it('measures again when a page that loaded hidden is shown', () => {
    const shown: (() => void)[] = [];
    class Observer {
      constructor(tell: () => void) {
        shown.push(tell);
      }
      observe = vi.fn();
    }
    vi.stubGlobal('ResizeObserver', Observer);
    const lines = 'background 0,50 > -80,50 onward\nface-2 100,300 > 0,300 drag';
    document.body.replaceChildren(document.importNode(draw(lines), true));
    let size = 0;
    for (const img of document.querySelectorAll('img')) {
      Object.defineProperties(img, {
        offsetWidth: { get: () => size },
        offsetHeight: { get: () => size },
      });
    }
    new Function(file('picklets.js'))();
    const strip = document.querySelector<HTMLElement>('.picklet-onward')!;
    const thumb = document.querySelector<HTMLElement>('.picklet-thumb')!;
    expect(strip.style.width).toBe('');
    size = 150;
    shown.forEach(tell => tell());
    expect(strip.style.width).toBe('550px');
    expect([thumb.style.width, thumb.style.left]).toEqual(['150px', '100px']);
    vi.unstubAllGlobals();
  });

  it('leaves other pages to turn at the end', () => {
    const { strip, drag, drop, turned } = play('background 0,50 > -80,50');
    expect(strip).toBeNull();
    drag(0);
    drop();
    expect(turned()).toBe(1);
  });
});

describe('picklet sample', () => {
  it('makes a page from the book’s pictures that draws without notes', () => {
    const ctx = { ...CTX, manifest: [...CTX.manifest, image('Images/thumb.png')] };
    const lines = generateText(ctx).replace(/^``` picklet\n|```\n$/g, '');
    const picklet = draw(lines, ctx);
    expect(picklet.querySelectorAll('img')).toHaveLength(3);
    expect(notes(picklet)).toEqual([]);
    expect(lines).toContain('thumb 310,510 > 10,510 drag');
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

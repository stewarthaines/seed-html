// @vitest-environment jsdom
/**
 * Tests for the abc2svg extension's DOM transform, run over real Djot output
 * with the extension's own abc2svg and js-yaml loaded as globals, as the
 * transform sandbox loads them.
 *
 * jsdom, not the app's happy-dom: happy-dom's `:scope > svg` finds nothing in
 * the engraved markup, and the transform relies on it to place repeat-link
 * targets.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';

const DIR = 'extensions/abc2svg+jsyaml';
const globals = globalThis as unknown as Record<string, unknown>;

// The extension's scripts[] declare top-level globals (abc2svg, jsyaml).
// Indirect eval runs them in global scope, as a classic <script> would.
// Loaded in the order extension.json lists them.
const meta = JSON.parse(readFileSync(`${DIR}/extension.json`, 'utf8')) as { scripts: string[] };
for (const script of meta.scripts) (0, eval)(readFileSync(`${DIR}/${script}`, 'utf8'));

type DomTransform = (doc: Document, idref: string, ctx?: unknown) => Document;
const transform = new Function(
  `${readFileSync(`${DIR}/transformABC.js`, 'utf8')}\nreturn transformDOM;`
)() as DomTransform;

new Function(readFileSync('extensions/djot/djot.js', 'utf8')).call(globalThis);
const djotText = new Function(
  'djot',
  `${readFileSync('extensions/djot/transformDjot.js', 'utf8')}\nreturn transformText;`
)(globals.djot) as (text: string) => string;

/** A ctx for a book with the score player installed. */
const WITH_PLAYER = { manifest: [{ id: 'sp', href: 'Scripts/score-player.js' }] };

function render(source: string, ctx?: unknown): Document {
  const html = djotText(source);
  const doc = new DOMParser().parseFromString(`<html><body>${html}</body></html>`, 'text/html');
  return transform(doc, 'song', ctx);
}

/** A fenced abc2svg block with the given frontmatter lines and ABC body. */
function block(frontmatter: string, abc: string): string {
  return ['``` abc2svg', '---', frontmatter, '---', abc.trim(), '```', ''].join('\n');
}

type PlayData = { v: string[]; n: [number, number, number, number, number][] };
function playData(doc: Document, index = 0): PlayData {
  const el = doc.querySelectorAll('div.abc-play')[index];
  return JSON.parse(el?.getAttribute('data-play') ?? 'null') as PlayData;
}

const TUNE = `\`\`\` abc2svg
---
scales: { narrow: 0.9, wide: 0.7 }
---
T:Test
M:4/4
L:1/4
K:C
|: C D E F | G A B c :|
w: la la la la la la la la
\`\`\`
`;

describe('abc2svg transform', () => {
  it('runs the real engraver under the unit-test DOM', () => {
    expect(globals.abc2svg).toBeTruthy();
    expect(globals.jsyaml).toBeTruthy();
    const doc = render(TUNE);
    const container = doc.querySelector('div.abc2svg-container');
    expect(container).not.toBeNull();
    expect(doc.querySelector('pre')).toBeNull();
    const variants = [...doc.querySelectorAll('div.abc2svg-variant')].map(v => v.classList[1]);
    expect(variants).toEqual(['narrow', 'wide']);
    for (const v of doc.querySelectorAll('div.abc2svg-variant')) {
      expect(v.querySelectorAll(':scope > svg').length).toBeGreaterThan(0);
    }
  });

  it('engraves the same source the same way every time', () => {
    // The preview compares consecutive renders to patch only what changed
    // (process/PREVIEW_HOT_RELOAD.md): an unchanged score must not differ.
    const first = render(TUNE + TUNE).body.innerHTML;
    const doc = render(TUNE + TUNE);
    expect(doc.body.innerHTML).toBe(first);
    // Starting the font table afresh must leave every font class defined in
    // the SVG that uses it.
    for (const svg of doc.querySelectorAll('svg')) {
      const defined = new Set(
        [...(svg.querySelector('style')?.textContent ?? '').matchAll(/\.(f\d+\w*)\{/g)].map(
          m => m[1]
        )
      );
      for (const el of svg.querySelectorAll('[class]')) {
        for (const cls of el.getAttribute('class')!.split(/\s+/)) {
          if (/^f\d/.test(cls)) expect(defined).toContain(cls);
        }
      }
    }
  });

  it('links each end repeat to the line where the repeat starts', () => {
    const doc = render(TUNE);
    const links = [...doc.querySelectorAll('a.abc-repeat-link')];
    // One per variant: a single end repeat, engraved at two scales.
    expect(links).toHaveLength(2);
    for (const link of links) {
      const href = link.getAttribute('xlink:href') ?? '';
      expect(href).toMatch(/^#abc1v\ds\d+-line$/);
      expect(doc.getElementById(href.slice(1))?.tagName.toLowerCase()).toBe('svg');
    }
  });

  it('leaves repeat links out when the block turns them off', () => {
    const doc = render(TUNE.replace('scales:', 'repeat_links: false\nscales:'));
    expect(doc.querySelectorAll('a.abc-repeat-link')).toHaveLength(0);
    expect(doc.querySelectorAll('svg[id$="-line"]')).toHaveLength(0);
  });

  it('ignores a scale too large to engrave, with a warning', () => {
    // At scale 21.9 a line is narrower than one note, and abc2svg's line
    // breaking never ends when the note carries lyrics.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = render(
      block(
        'scales: { narrow: 21.9, wide: 1.15 }',
        'M:4/4\nL:1/4\nK:C\nC2D/E/F|GABc|]\nw:a-ba-de-lo'
      )
    );
    expect([...doc.querySelectorAll('.abc2svg-variant')].map(v => v.classList[1])).toEqual([
      'wide',
    ]);
    expect(warn.mock.calls.join(' ')).toMatch(/narrow: 21.9.*above 5/);
    warn.mockRestore();
  }, 10000);

  it('ignores a scale too large to engrave set in the ABC itself', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tune = 'M:4/4\nL:1/4\nK:C\nC2D/E/F|GABc|]\nw:a-ba-de-lo';
    for (const directive of ['%%scale 12', 'I:scale 12']) {
      const doc = render(block('scales: { narrow: 1.9 }', `${directive}\n${tune}`));
      expect(doc.querySelectorAll('.abc2svg-variant svg').length).toBeGreaterThan(0);
    }
    const inline = render(
      block('scales: { narrow: 1.9 }', tune.replace('K:C', 'K:C\n[I:scale 12]'))
    );
    expect(inline.querySelectorAll('.abc2svg-variant svg').length).toBeGreaterThan(0);
    expect(warn.mock.calls.filter(c => /sets scale 12 in its ABC/.test(String(c[0])))).toHaveLength(
      3
    );
    // A scale within the limit is left alone.
    render(block('scales: { narrow: 1.9 }', `%%scale 2\n${tune}`));
    expect(warn.mock.calls.filter(c => /sets scale 2 /.test(String(c[0])))).toHaveLength(0);
    warn.mockRestore();
  }, 10000);
});

const REPEATS = `T:Repeats
M:4/4
L:1/4
Q:1/4=60
K:C
|: C D E F |1 G2 G2 :|2 c4 |]`;

const TWO_LINES = `T:Lines
M:4/4
L:1/4
Q:1/4=60
K:C
|: C D E F | G A B c |
d c B A | G F E D :|`;

describe('abc2svg playing data', () => {
  it('plays repeats and endings in order, at the written tempo', () => {
    const doc = render(block('play: true', REPEATS), WITH_PLAYER);
    const { v, n } = playData(doc);
    expect(v).toHaveLength(1);
    expect(n.map(x => x[2])).toEqual([60, 62, 64, 65, 67, 67, 60, 62, 64, 65, 72]);
    expect(n.map(x => x[1])).toEqual([0, 1, 2, 3, 4, 6, 8, 9, 10, 11, 12]);
    expect(n[4][3]).toBe(2);
  });

  it('knows tempo words', () => {
    const doc = render(block('play: true', REPEATS.replace('Q:1/4=60', 'Q:"Adagio"')), WITH_PLAYER);
    // Adagio is 66 to the quarter.
    expect(playData(doc).n[1][1]).toBeCloseTo(60 / 66, 3);
  });

  it('draws the same score with and without playing data', () => {
    const tune = `${REPEATS}\nw: la la {A}la la la la`;
    // abc2svg numbers its font classes (f0false, f1false, …) across every
    // engraving in the session, so number them by first use before comparing.
    const normal = (svg: string) => {
      const seen = new Map<string, number>();
      return svg.replace(/\bf(\d+)false\b/g, (m: string) => {
        if (!seen.has(m)) seen.set(m, seen.size);
        return `f${seen.get(m)}false`;
      });
    };
    const svgs = (doc: Document) =>
      [...doc.querySelectorAll('.abc2svg-variant svg')].map(svg => normal(svg.innerHTML));
    const plain = render(block('scales: { narrow: 1.2, wide: 0.8 }', tune), WITH_PLAYER);
    const played = render(
      block('play: true\nscales: { narrow: 1.2, wide: 0.8 }', tune),
      WITH_PLAYER
    );
    expect(playData(played).n.length).toBeGreaterThan(0);
    expect(svgs(played)).toEqual(svgs(plain));
  });

  it('marks each line of music with the times playing reaches it', () => {
    const doc = render(
      block('play: true\nscales: { narrow: 1.2, wide: 0.8 }', TWO_LINES),
      WITH_PLAYER
    );
    for (const variant of doc.querySelectorAll('.abc2svg-variant')) {
      const lines = [...variant.querySelectorAll(':scope > div.abc-line')];
      expect(lines.length).toBeGreaterThan(0);
      // The first line is reached on both passes of the repeat.
      expect(lines[0].getAttribute('data-starts')).toBe('0 16');
      for (const line of lines)
        expect(line.querySelector(':scope > svg[role="img"]')).not.toBeNull();
    }
    // The title is drawn on its own and is not a line of music.
    expect(doc.querySelector('.abc2svg-variant > svg[aria-hidden="true"]')).not.toBeNull();
    expect(doc.querySelector('.abc2svg-container')?.getAttribute('role')).toBe('group');
  });

  it('starts a line where it is drawn, even on a held note or a rest', () => {
    const tune = `T:Held
M:2/4
L:1/4
Q:1/4=60
K:C
C D- |
D E |
z2 |`;
    const doc = render(block('play: true', tune), WITH_PLAYER);
    const starts = [...doc.querySelectorAll('div.abc-line')].map(l =>
      l.getAttribute('data-starts')
    );
    expect(starts).toEqual(['0', '2', '4']);
    // The tie sounds as one note.
    expect(playData(doc).n.map(x => [x[2], x[1], x[3]])).toEqual([
      [60, 0, 1],
      [62, 1, 2],
      [64, 3, 1],
    ]);
  });

  it('gives a score without scales its lines too', () => {
    const doc = render(block('play: true', TWO_LINES), WITH_PLAYER);
    expect(doc.querySelectorAll('.abc2svg-variant.default div.abc-line').length).toBeGreaterThan(0);
  });

  it('keeps repeat links working with playing on', () => {
    const doc = render(block('play: true', TWO_LINES), WITH_PLAYER);
    const link = doc.querySelector('a.abc-repeat-link');
    const target = doc.getElementById((link?.getAttribute('xlink:href') ?? '#').slice(1));
    expect(target?.parentElement?.classList.contains('abc-line')).toBe(true);
  });

  it('folds notes written with & into their own voice and drops silent voices', () => {
    const tune = `T:Parts
M:2/4
L:1/4
Q:1/4=60
%%score [T (B X)]
K:C
V:T
c d |
V:B clef=bass
C, D, & E, F, |
V:X clef=bass
x2 |`;
    const { v, n } = playData(render(block('play: true', tune), WITH_PLAYER));
    expect(v).toEqual(['T', 'B']);
    expect(n.filter(x => x[0] === 1).map(x => x[2])).toEqual([48, 52, 50, 53]);
  });

  it('sings the vowel of each verse on each pass', () => {
    const tune = `T:Verses
M:2/4
L:1/4
Q:1/4=60
K:C
|: C D :|
w: ma ni
w: lo su`;
    const { n } = playData(render(block('play: true', tune), WITH_PLAYER));
    expect(n.map(x => 'aeiou'[x[4]])).toEqual(['a', 'i', 'o', 'u']);
  });

  it('passes part names on', () => {
    const doc = render(block('play: true\nparts: { T: Top }', REPEATS), WITH_PLAYER);
    expect(JSON.parse(doc.querySelector('.abc-play')?.getAttribute('data-parts') ?? '{}')).toEqual({
      T: 'Top',
    });
  });

  it('prepares each playing score in a chapter', () => {
    const doc = render(
      block('play: true', REPEATS) + '\n' + block('play: true', TWO_LINES),
      WITH_PLAYER
    );
    expect(doc.querySelectorAll('.abc2svg-container > .abc-play')).toHaveLength(2);
    expect(playData(doc, 1).n[0][2]).toBe(60);
  });

  it('warns and plays nothing without the score player', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = render(block('play: true', REPEATS), { manifest: [] });
    expect(doc.querySelector('.abc-play, .abc-line')).toBeNull();
    expect(doc.querySelector('.abc2svg-container')?.getAttribute('role')).toBe('img');
    expect(warn.mock.calls.join(' ')).toMatch(/Score player/);
    warn.mockRestore();
  });

  it('plays nothing, quietly, when the host passes no ctx', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = render(block('play: true', REPEATS));
    expect(doc.querySelector('.abc-play')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

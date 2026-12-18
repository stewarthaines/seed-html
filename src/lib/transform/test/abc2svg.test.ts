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
import { spawnSync } from 'child_process';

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

  it('namespaces ids and their references, but not text that reads like them', () => {
    const doc = render(
      block(
        'scales: { narrow: 1.9, wide: 1.15 }',
        'T:Says id="x" and url(#y)\nM:4/4\nL:1/4\nK:C\nCDEF | GABc |]\nw: href="#z" la la la la la la la'
      )
    );
    const text = doc.body.textContent ?? '';
    expect(text).toContain('Says id="x" and url(#y)');
    expect(text).toContain('href="#z"');
    const ids = Array.from(doc.querySelectorAll('[id]'), el => el.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^abc1v\d+s\d+-/);
    for (const el of doc.querySelectorAll('use')) {
      const ref = (el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '').slice(1);
      expect(el.closest('svg')!.querySelector(`[id="${ref}"]`), ref).not.toBeNull();
    }
  });

  it("leaves the next score's markup alone when one score changes", () => {
    const second = block('', 'T:Second\nM:4/4\nL:1/4\nK:G\nGABc | d4 |]');
    const before = render(TUNE + second).querySelectorAll('.abc2svg-container')[1].outerHTML;
    const edited = TUNE.replace('w: la la', 'T:New title\nw: la la');
    const after = render(edited + second).querySelectorAll('.abc2svg-container')[1].outerHTML;
    expect(after).toBe(before);
  });

  it("keeps abc2svg's style rules to scores", () => {
    const doc = render(TUNE);
    const styles = [...doc.querySelectorAll('svg style')].map(st => st.textContent ?? '');
    expect(styles.length).toBeGreaterThan(0);
    for (const css of styles) {
      for (const [, selectors] of css.matchAll(/(?:^|\})\s*([^{}@]+)\{/g)) {
        for (const sel of selectors.split(',')) {
          const trimmed = sel.trim();
          // A class rule names the score's own classes; any other is confined.
          if (trimmed.startsWith('.abc2svg-container ')) {
            expect(trimmed.slice('.abc2svg-container '.length)).not.toMatch(/\./);
          } else {
            const names = [...trimmed.matchAll(/\.([\w-]+)/g)].map(m => m[1]);
            expect(names.length).toBeGreaterThan(0);
            for (const name of names) expect(name).toMatch(/^abc1-/);
          }
        }
      }
    }
  });

  it('styles what a line draws through <use>, such as its staff lines', () => {
    // A <use> copy has no ancestors, so a rule that names one would not reach
    // it: the lines after the first lost their staff lines that way.
    const long = 'M:4/4\nL:1/4\nK:C\n' + 'CDEF | GABc | '.repeat(12) + '|]';
    const doc = render(block('scales: { narrow: 1.9 }', long));
    const used = [...doc.querySelectorAll('defs [class]')];
    expect(used.length).toBeGreaterThan(0);
    for (const el of used) {
      const rules = el.closest('svg')!.querySelector('style')!.textContent ?? '';
      for (const cls of el.getAttribute('class')!.split(/\s+/)) {
        expect(cls).toMatch(/^abc1-/);
        expect(rules).toMatch(new RegExp(`(^|[}\\s])\\.${cls}\\{`));
      }
    }
  });

  it('names each score by its title, or by its place when it has none', () => {
    const untitled = block('', 'M:4/4\nL:1/4\nK:C\nCDEF |]');
    const labels = (doc: Document) =>
      [...doc.querySelectorAll('.abc2svg-container')].map(c => c.getAttribute('aria-label'));
    expect(labels(render(TUNE + untitled))).toEqual([
      'Musical score: Test',
      'Musical score 2 of 2',
    ]);
    expect(labels(render(untitled))).toEqual(['Musical score']);
    expect(
      labels(render(block('play: true', 'T:Played\nM:4/4\nL:1/4\nK:C\nCDEF |]'), WITH_PLAYER))
    ).toEqual(['Musical score: Played']);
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

  it('ignores scales too large to engrave, in the frontmatter or the ABC', () => {
    // Without the cap, each block in this fixture sends abc2svg's line
    // breaking into a loop that eats memory until the process dies, so it
    // runs in a child process with a time limit rather than in this one.
    const r = spawnSync(
      process.execPath,
      [
        'scripts/abc2svg-golden.mjs',
        'render',
        'src/lib/transform/test/fixtures/abc2svg/scales-capped.txt',
        'player',
      ],
      { encoding: 'utf8', timeout: 60_000 }
    );
    expect(r.error, 'the render did not finish').toBeUndefined();
    expect(r.status, r.stderr).toBe(0);
    const { html, console: messages } = JSON.parse(r.stdout)['scales-capped.player'];
    expect(html.match(/<svg/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(messages).toMatch(/narrow: 21\.9; scales above 5 are ignored/);
    expect(messages.match(/sets scale 12 in its ABC/g)).toHaveLength(3);
  }, 90_000);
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

  it('keeps voices whose names differ by a final o apart', () => {
    const tune = `T:Names
M:2/4
L:1/4
Q:1/4=60
K:C
V:S
c d |
V:So
C D |`;
    const { v, n } = playData(render(block('play: true', tune), WITH_PLAYER));
    expect(v).toEqual(['S', 'So']);
    expect(n.map(x => [x[0], x[2]])).toEqual([
      [0, 72],
      [1, 60],
      [0, 74],
      [1, 62],
    ]);
  });

  it('folds two & in a bar into their part', () => {
    const tune = `T:Overlays
M:2/4
L:1/4
Q:1/4=60
K:C
V:S
c d & e f & g a |
V:B clef=bass
C, D, |`;
    const { v, n } = playData(render(block('play: true', tune), WITH_PLAYER));
    expect(v).toEqual(['S', 'B']);
    expect(
      n
        .filter(x => x[0] === 0)
        .map(x => x[2])
        .sort()
    ).toEqual([72, 74, 76, 77, 79, 81]);
  });

  it('starts a repeated line on time when the repeat opens on a rest', () => {
    const tune = `T:Rest first
M:2/4
L:1/4
Q:1/4=60
K:C
|: z D | E F |
G A :|`;
    const doc = render(block('play: true', tune), WITH_PLAYER);
    const starts = [...doc.querySelectorAll('div.abc-line')].map(l =>
      l.getAttribute('data-starts')
    );
    expect(starts).toEqual(['0 6', '4 10']);
  });

  it('warns that only the last of several tunes in a block plays', () => {
    const tune = `T:One
K:C
CDEF|]

X:2
T:Two
K:G
GABc|]`;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = render(block('play: true', tune), WITH_PLAYER);
    expect(warn.mock.calls.join(' ')).toMatch(/holds 2 tunes, and only the last one plays/);
    warn.mockRestore();
    expect(playData(doc).n.map(x => x[2])).toEqual([67, 69, 71, 72]);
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

describe('abc2svg messages', () => {
  function messages(source: string, ctx?: unknown): { doc: Document; said: string[] } {
    const said: string[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(m => said.push(`warn ${m}`));
    const error = vi.spyOn(console, 'error').mockImplementation(m => said.push(`error ${m}`));
    try {
      return { doc: render(source, ctx), said };
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  }

  it("places abc2svg's messages by line in the block, once for all scales", () => {
    const { said } = messages(
      block(
        'scales: { narrow: 1.9, wide: 1.15 }',
        'M:4/4\nL:1/4\nK:C\nC D3- | C4 |]\nw: a b c d e f g h'
      )
    );
    expect(said).toEqual([
      'error abc2svg: score 1 in song, line 7: Bad tie',
      'error abc2svg: score 1 in song, line 8: Too many words in lyric line',
    ]);
  });

  it('says what in the frontmatter is ignored', () => {
    const { said } = messages(
      block(
        'play: yes\nrepeat_links: no\ncolour: red\nscales: { narrow: 1.9, wide: 0, full: [1] }',
        'K:C\nCDEF|]'
      )
    );
    expect(said).toEqual([
      'warn abc2svg: score 1 in song: "colour" is not a frontmatter option, so it is ignored',
      'warn abc2svg: score 1 in song: repeat_links should be true or false, not "no", so it is ignored',
      'warn abc2svg: score 1 in song: play should be true or false, not "yes", so it is ignored',
      'warn abc2svg: score 1 in song: scale wide should be a number above 0, not 0, so it is ignored',
      'warn abc2svg: score 1 in song: scale full should be a number above 0, not [1], so it is ignored',
    ]);
  });

  it('reports frontmatter that cannot be read', () => {
    const fence = (body: string) => ['``` abc2svg', body, '```', ''].join('\n');
    const { doc, said } = messages(
      [
        fence('---\n---\nK:C\nCDEF|]'),
        fence('---\nplay: [unclosed\n---\nK:C\nCDEF|]'),
        fence('---\n- a list\n---\nK:C\nCDEF|]'),
        fence('---\nK:C\nCDEF|]'),
      ].join('\n')
    );
    expect(doc.querySelectorAll('.abc2svg-container')).toHaveLength(4);
    expect(said[0]).toMatch(
      /^warn abc2svg: score 2 in song: its frontmatter is not valid YAML, so it is ignored: /
    );
    expect(said.slice(1)).toEqual([
      'warn abc2svg: score 3 in song: its frontmatter should be "name: value" lines, so it is ignored',
      'warn abc2svg: score 4 in song: its frontmatter has no closing --- line, so the whole block is read as ABC',
    ]);
  });

  it('leaves a score abc2svg fails on as written, and engraves the rest', () => {
    // abc2svg gives each instance its own tosvg, so wrap the constructor.
    const engine = globals.abc2svg as {
      Abc: new (user: unknown) => { tosvg: (n: unknown, t: unknown) => unknown };
    };
    const Real = engine.Abc;
    function Failing(user: unknown) {
      const abc = new Real(user);
      const tosvg = abc.tosvg;
      abc.tosvg = (name, text) => {
        if (String(text).includes('T:Broken')) throw new Error('internal failure');
        return tosvg.call(abc, name, text);
      };
      return abc;
    }
    Failing.prototype = Real.prototype;
    engine.Abc = Failing as unknown as typeof Real;
    try {
      const { doc, said } = messages(
        block('', 'T:Broken\nK:C\nCDEF|]') + '\n' + block('', 'T:Fine\nK:C\nCDEF|]')
      );
      expect(doc.querySelectorAll('.abc2svg-container')).toHaveLength(1);
      expect(doc.querySelector('pre code')?.textContent).toContain('T:Broken');
      expect(said).toEqual([
        'error abc2svg: score 1 in song could not be engraved, so its ABC is shown as written: internal failure',
      ]);
    } finally {
      engine.Abc = Real;
    }
  });
});

describe('abc2svg internals', () => {
  // The transform's list of what it relies on inside abc2svg (the comment
  // above resetFonts in transformABC.js). When an abc2svg upgrade fails here,
  // that list says what to look at.
  type Sym = Record<string, unknown> & { ts_next?: Sym };
  const inner = new Function(
    `${readFileSync(`${DIR}/transformABC.js`, 'utf8')}\nreturn { engrave, canPlay, playedNotes };`
  )() as {
    engrave: (
      name: string,
      text: string,
      user: object,
      started?: (abc: unknown) => void
    ) => unknown;
    canPlay: () => boolean;
    playedNotes: (tune: unknown) => { t: number; midi: number }[];
  };
  const abc2svg = globals.abc2svg as {
    Abc: { prototype: Record<string, unknown> };
    C: Record<string, number>;
    font_tb: unknown;
  };

  it('still offers what the transform uses', () => {
    for (const name of ['sx', 'sy', 'sh', 'out_svg']) {
      expect(typeof abc2svg.Abc.prototype[name], `Abc.prototype.${name}`).toBe('function');
    }
    expect(typeof abc2svg.C.NOTE, 'abc2svg.C.NOTE').toBe('number');
    expect(typeof abc2svg.C.REST, 'abc2svg.C.REST').toBe('number');
    expect(Array.isArray(abc2svg.font_tb), 'abc2svg.font_tb').toBe(true);
    expect(inner.canPlay(), 'ToAudio and abc2svg.play_next').toBe(true);

    const annos: unknown[][] = [];
    const errors: unknown[][] = [];
    let svgs = 0;
    let started: unknown = null;
    const tunes = inner.engrave(
      'probe',
      'X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n!nosuchdeco!C D |: E F :|\nw: la la la la\n\n',
      {
        img_out: () => (svgs += 1),
        errmsg: (...args: unknown[]) => errors.push(args),
        anno_start: (...args: unknown[]) => annos.push(args),
      },
      abc => (started = abc)
    ) as [Sym, { id: unknown }[], unknown, unknown][];
    const tune = tunes[tunes.length - 1];

    expect(started, 'the Abc instance before engraving').toBeTruthy();
    expect(svgs, 'img_out once per line').toBeGreaterThan(0);
    expect(typeof errors[0]?.[0], 'errmsg(message, …)').toBe('string');

    const note = annos.find(a => a[0] === 'note');
    expect(note, 'anno_start for notes').toBeTruthy();
    expect(typeof note![1], 'anno_start istart').toBe('number');
    expect(
      note!.slice(3, 7).every(n => typeof n === 'number'),
      'anno_start x, y, w, h'
    ).toBe(true);
    const bars = annos.filter(a => a[0] === 'bar').map(a => (a[7] as Sym).bar_type);
    expect(
      bars.some(t => String(t).endsWith(':')) && bars.some(t => String(t).startsWith(':')),
      'anno_start symbol bar_type, repeats marked by a colon at either end'
    ).toBe(true);

    expect(Array.isArray(tune), 'abc.tunes holds [first, voices, , format]').toBe(true);
    expect(typeof tune[1][0].id, 'voice table entry id').toBe('string');
    const syms: Sym[] = [];
    for (let s: Sym | undefined = tune[0]; s; s = s.ts_next) syms.push(s);
    const first = syms.find(s => s.type === abc2svg.C.NOTE)!;
    for (const key of ['istart', 'time', 'v']) {
      expect(typeof first[key], `symbol ${key}`).toBe('number');
    }
    expect(Array.isArray(first.a_ly), 'symbol a_ly').toBe(true);

    const notes = inner.playedNotes(tune);
    expect(typeof first.ptim, 'symbol ptim after ToAudio').toBe('number');
    expect(notes[0], 'the first note plays at 0 s (play_next 0.3 s offset)').toMatchObject({
      t: 0,
      midi: 60,
    });
    expect(notes.length, 'repeats unrolled').toBe(6);
  });
});

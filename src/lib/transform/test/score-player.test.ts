// @vitest-environment jsdom
/**
 * Tests for the score player extension: its DOM transform (start notes from
 * chapter frontmatter, the settings chapter, what it writes on <body>), and
 * its reading-system script building controls on markup from that transform
 * and the abc2svg extension's (`play: true`). jsdom, as for abc2svg.test.ts;
 * there is no Web Audio here, so nothing sounds.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';

const ABC = 'extensions/abc2svg+jsyaml';
const SP = 'extensions/score-player';
const globals = globalThis as unknown as Record<string, unknown>;

const meta = JSON.parse(readFileSync(`${ABC}/extension.json`, 'utf8')) as { scripts: string[] };
for (const script of meta.scripts) (0, eval)(readFileSync(`${ABC}/${script}`, 'utf8'));

type DomTransform = (doc: Document, idref: string, ctx?: unknown) => Document;
const abcTransform = new Function(
  `${readFileSync(`${ABC}/transformABC.js`, 'utf8')}\nreturn transformDOM;`
)() as DomTransform;
const spTransform = new Function(
  `${readFileSync(`${SP}/transformScorePlayer.js`, 'utf8')}\nreturn transformDOM;`
)() as DomTransform;
const runtime = readFileSync(`${SP}/score-player.js`, 'utf8');

new Function(readFileSync('extensions/djot/djot.js', 'utf8')).call(globalThis);
const djotText = new Function(
  'djot',
  `${readFileSync('extensions/djot/transformDjot.js', 'utf8')}\nreturn transformText;`
)(globals.djot) as (text: string) => string;

const MANIFEST = [
  { id: 'kolkhuri', href: 'Text/kolkhuri.xhtml' },
  { id: 'score-settings', href: 'Text/score-settings.xhtml' },
  { id: 'sp', href: 'Scripts/score-player.js' },
  { id: 'icons', href: 'Images/score-player-icons.svg' },
];

function ctxFor(idref: string, frontmatter: unknown = null, manifest = MANIFEST) {
  return { manifest, identifier: 'urn:uuid:test-book', frontmatter, language: 'en' };
}

/** Djot source through the app's order: text, then the block-stage DOM transforms. */
function render(
  source: string,
  idref = 'kolkhuri',
  frontmatter: unknown = null,
  manifest = MANIFEST
) {
  const doc = new DOMParser().parseFromString(
    `<html><body>${djotText(source)}</body></html>`,
    'text/html'
  );
  const ctx = ctxFor(idref, frontmatter, manifest);
  abcTransform(doc, idref, ctx);
  spTransform(doc, idref, ctx);
  return doc;
}

const SONG = `# Kolkhuri

## A work song

\`\`\` abc2svg
---
play: true
parts: { T: Top, B: Bass }
scales: { narrow: 1.2, wide: 0.8 }
---
T:Kolkhuri
M:4/4
L:1/4
Q:1/4=60
%%score [T B]
K:C
V:T
|: e d c d | e4 :|
w: o ri ra se da
V:B clef=bass
|: C, G,, C, G,, | C,4 :|
\`\`\`
`;

describe('score player transform', () => {
  it('writes the book, icons, settings chapter and words on body', () => {
    const body = render(SONG).body;
    expect(body.getAttribute('data-sp-book')).toBe('urn:uuid:test-book');
    expect(body.getAttribute('data-sp-icons')).toBe('../Images/score-player-icons.svg');
    expect(body.getAttribute('data-sp-settings')).toBe('score-settings.xhtml');
    expect(JSON.parse(body.getAttribute('data-sp-words') ?? '{}').all).toBe('All');
  });

  it('leaves the settings link off when the book has no settings chapter', () => {
    const body = render(
      SONG,
      'kolkhuri',
      null,
      MANIFEST.filter(i => i.id !== 'score-settings')
    ).body;
    expect(body.hasAttribute('data-sp-settings')).toBe(false);
  });

  it('puts the start notes just before the first score', () => {
    const doc = render(SONG, 'kolkhuri', { score: { start: 'E4 B3 Eb3' } });
    const p = doc.querySelector('p.score-start');
    expect(p?.getAttribute('data-notes')).toBe('E4 B3 Eb3');
    expect(p?.textContent).toBe('Start: E–B–E♭');
    // After the subtitle, before the score.
    expect(p?.previousElementSibling?.textContent).toBe('A work song');
    expect(p?.nextElementSibling?.classList.contains('abc2svg-container')).toBe(true);
  });

  it('puts the start notes after the heading in a song without a score', () => {
    const doc = render('# Nana\n\nA lullaby.\n', 'nana', { score: { start: ['A3'] } });
    expect(doc.querySelector('h1 + p.score-start')?.textContent).toBe('Start: A');
  });

  it('warns about pitches it cannot read and writes no paragraph', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = render(SONG, 'kolkhuri', { score: { start: 'E4 H3' } });
    expect(doc.querySelector('p.score-start')).toBeNull();
    expect(warn.mock.calls.join(' ')).toMatch(/H3/);
    warn.mockRestore();
  });

  it('gives the score-settings chapter a place for the settings', () => {
    const doc = render('# Settings\n\nHow the buttons sound.\n', 'score-settings');
    expect(doc.querySelectorAll('div.score-settings')).toHaveLength(1);
    expect(doc.querySelector('p')?.textContent).toBe('How the buttons sound.');
    expect(render('# Other\n', 'other').querySelector('div.score-settings')).toBeNull();
  });

  it('writes nothing without a ctx', () => {
    const doc = new DOMParser().parseFromString('<html><body><p>x</p></body></html>', 'text/html');
    spTransform(doc, 'kolkhuri');
    expect(doc.body.attributes).toHaveLength(0);
  });
});

describe('score player script', () => {
  beforeEach(() => {
    document.documentElement.className = '';
  });

  /** Put a rendered chapter's body into the test document and run the script. */
  function run(doc: Document) {
    for (const a of [...document.body.attributes]) document.body.removeAttribute(a.name);
    for (const a of doc.body.attributes) document.body.setAttribute(a.name, a.value);
    document.body.innerHTML = doc.body.innerHTML;
    new Function(runtime)();
  }

  it('adds start-note buttons, a semitone shift and the settings link', () => {
    run(render(SONG, 'kolkhuri', { score: { start: 'E4 B3 E3' } }));
    const row = document.querySelector('p.score-start + div.start-pitch');
    expect([...(row?.querySelectorAll('button.sp-note') ?? [])].map(b => b.textContent)).toEqual([
      'E',
      'B',
      'E',
    ]);
    expect(row?.querySelectorAll('.sp-jog button')).toHaveLength(2);
    expect(row?.querySelector('a.sp-gear')?.getAttribute('href')).toBe('score-settings.xhtml');
    expect(document.documentElement.classList.contains('sp-on')).toBe(true);
  });

  it('adds part buttons, named by the score, and a ▶ on each line', () => {
    run(render(SONG));
    expect([...document.querySelectorAll('.sp-parts button')].map(b => b.textContent)).toEqual([
      'All',
      'Top',
      'Bass',
    ]);
    for (const variant of document.querySelectorAll('.abc2svg-variant')) {
      const lines = variant.querySelectorAll('div.abc-line');
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        const button = line.querySelector(':scope > .sp-gutter > button.sp-line');
        expect(button?.getAttribute('aria-label')).toMatch(/^Play from line \d+$/);
        // The icon comes from the book's icons file.
        expect(button?.querySelector('use')?.getAttribute('href')).toBe(
          '../Images/score-player-icons.svg#play'
        );
      }
    }
  });

  it('draws text glyphs when the book has no icons file', () => {
    run(
      render(
        SONG,
        'kolkhuri',
        null,
        MANIFEST.filter(i => i.id !== 'icons')
      )
    );
    expect(document.querySelector('button.sp-line .sp-icon')?.textContent).toBe('▶');
  });

  it('fills the settings chapter', () => {
    run(render('# Settings\n', 'score-settings'));
    const form = document.querySelector('div.score-settings > .sp-form');
    expect([...(form?.querySelectorAll('h2.sp-section') ?? [])].map(h => h.textContent)).toEqual([
      'Start notes',
      'Score playback',
    ]);
    expect(form?.querySelectorAll('.sp-group')).toHaveLength(5);
  });

  it('ignores the old songbook markup', () => {
    document.body.innerHTML =
      '<p class="start-notes" data-notes="E4">Start: E</p><div class="score-play" data-play="{}"></div><p class="sp-settings">x</p>';
    new Function(runtime)();
    expect(document.querySelector('button')).toBeNull();
    expect(document.documentElement.classList.contains('sp-on')).toBe(false);
  });
});

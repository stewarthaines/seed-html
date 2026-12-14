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
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';

const DIR = 'extensions/abc2svg+jsyaml';
const globals = globalThis as unknown as Record<string, unknown>;

// The extension's scripts[] declare top-level globals (abc2svg, jsyaml).
// Indirect eval runs them in global scope, as a classic <script> would.
(0, eval)(readFileSync(`${DIR}/abc2svg-1.js`, 'utf8'));
(0, eval)(readFileSync(`${DIR}/js-yaml.min.js`, 'utf8'));

type DomTransform = (doc: Document, idref: string, ctx?: unknown) => Document;
const transform = new Function(
  `${readFileSync(`${DIR}/transformABC.js`, 'utf8')}\nreturn transformDOM;`
)() as DomTransform;

new Function(readFileSync('extensions/djot/djot.js', 'utf8')).call(globalThis);
const djotText = new Function(
  'djot',
  `${readFileSync('extensions/djot/transformDjot.js', 'utf8')}\nreturn transformText;`
)(globals.djot) as (text: string) => string;

function render(source: string): Document {
  const html = djotText(source);
  const doc = new DOMParser().parseFromString(`<html><body>${html}</body></html>`, 'text/html');
  return transform(doc, 'song');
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
});

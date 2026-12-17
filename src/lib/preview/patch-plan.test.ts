import { describe, it, expect } from 'vitest';
import { planPatch } from './patch-plan';

const doc = (body: string, head = '<link rel="stylesheet" href="a.css"/>', bodyAttrs = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title>${head}</head><body${bodyAttrs}>${body}</body></html>`;

const base = `<section id="s1"><h1>Title</h1>
<p>One</p>
<p>Two <em>x</em></p>
<p>Three</p>
</section>`;

describe('planPatch', () => {
  it('reports identical strings with no work', () => {
    const plan = planPatch(doc(base), doc(base));
    expect(plan.identical).toBe(true);
    expect(plan.ops).toEqual([]);
  });

  it('replaces only the edited paragraph, at the block floor', () => {
    const plan = planPatch(doc(base), doc(base.replace('<em>x</em>', '<em>y</em>')));
    expect(plan.fallback).toBeNull();
    expect(plan.stats).toMatchObject({ replaced: 1, inserted: 0, removed: 0 });
    const op = plan.ops[0];
    expect((op.newNode as Element).outerHTML).toBe('<p>Two <em>y</em></p>');
    expect((op.oldParent as Element).id).toBe('s1');
  });

  it('inserts a new paragraph without replacing what follows it', () => {
    const plan = planPatch(doc(base), doc(base.replace('<p>Two', '<p>New</p>\n<p>Two')));
    expect(plan.stats).toMatchObject({ replaced: 0, inserted: 1, removed: 0 });
    const op = plan.ops[0];
    expect(op.type).toBe('insert');
    expect((op.beforeOld as Element).outerHTML).toBe('<p>Two <em>x</em></p>');
  });

  it('removes a deleted paragraph', () => {
    const plan = planPatch(doc(base), doc(base.replace('<p>One</p>', '')));
    expect(plan.stats).toMatchObject({ replaced: 0, inserted: 0, removed: 1 });
  });

  it('swaps a stylesheet whose href alone changed', () => {
    const plan = planPatch(doc(base), doc(base, '<link rel="stylesheet" href="b.css"/>'));
    expect(plan.fallback).toBeNull();
    expect(plan.ops).toEqual([]);
    expect(plan.stylesheetSwaps.map(s => s.newHref)).toEqual(['b.css']);
  });

  it('falls back on any other head change', () => {
    const plan = planPatch(
      doc(base),
      doc(base, '<link rel="stylesheet" href="a.css"/><script src="blob:s"></script>')
    );
    expect(plan.fallback).toBe('head');
  });

  it('falls back when body attributes change', () => {
    expect(planPatch(doc(base), doc(base, undefined, ' class="x"')).fallback).toBe(
      'root-attributes'
    );
  });

  it('falls back when text changes outside any block', () => {
    expect(planPatch(doc('loose one<p>a</p>'), doc('loose two<p>a</p>')).fallback).toBe(
      'loose-text'
    );
  });

  it('falls back when a changed subtree holds a script', () => {
    const plan = planPatch(
      doc('<div class="w"><p>a</p></div>'),
      doc('<div class="w"><p>b</p><script>x()</script></div>')
    );
    expect(plan.fallback).toBe('unsafe-element');
  });

  describe('enhanced content', () => {
    const page = (lyric: string, clip: string) =>
      doc(
        `<p>${lyric}</p><p lang="it"><span class="clip" data-src="blob:m">${clip}</span></p><audio class="clip-audio"></audio>`
      );
    const enhances = 'span.clip[data-src], audio';

    it('patches an edit beside the enhanced content', () => {
      const plan = planPatch(page('a', 'x'), page('b', 'x'), { enhances });
      expect(plan.fallback).toBeNull();
      expect(plan.stats.replaced).toBe(1);
    });

    it('falls back when the edit holds enhanced content', () => {
      expect(planPatch(page('a', 'x'), page('a', 'y'), { enhances }).fallback).toBe('enhanced');
    });

    it('falls back when the edit sits inside enhanced content', () => {
      const plan = planPatch(
        doc('<div class="abc-play" data-play="1"><p>a</p></div>'),
        doc('<div class="abc-play" data-play="1"><p>b</p></div>'),
        { enhances: 'div.abc-play[data-play]' }
      );
      expect(plan.fallback).toBe('enhanced');
    });
  });

  it('falls back when more than the allowed share changed', () => {
    const plan = planPatch(doc(base), doc('<p>Something else entirely</p>'), {
      maxChangedShare: 0.5,
    });
    expect(plan.fallback).toBe('too-much');
  });
});

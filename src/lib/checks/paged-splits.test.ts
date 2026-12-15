import { describe, it, expect } from 'vitest';
import { dropPagedSplitFindings } from './paged-splits.js';

function docWith(body: string): Document {
  const doc = document.implementation.createHTMLDocument('t');
  doc.body.innerHTML = body;
  return doc;
}

const mainRule = (target = 'main[data-split-original]') => ({
  id: 'landmark-no-duplicate-main',
  nodes: [{ target: [target] }],
});

describe('dropPagedSplitFindings', () => {
  it('drops a duplicate main that is one main split across pages', () => {
    const doc = docWith(
      '<main data-ref="a" data-split-original="true"></main><main data-ref="a" data-split-from="a"></main>'
    );
    expect(dropPagedSplitFindings(doc, [mainRule()])).toEqual([]);
  });

  it('keeps a duplicate main when the second is a different element', () => {
    const doc = docWith(
      '<main data-ref="a" data-split-original="true"></main><main data-ref="a" data-split-from="a"></main><main data-ref="b"></main>'
    );
    expect(dropPagedSplitFindings(doc, [mainRule()])).toHaveLength(1);
  });

  it('drops landmark-unique only among pieces of the same element', () => {
    const doc = docWith(
      '<nav data-ref="n" aria-label="x"></nav><nav data-ref="n" data-split-from="n" aria-label="x"></nav>'
    );
    const rule = { id: 'landmark-unique', nodes: [{ target: ['nav'] }] };
    expect(dropPagedSplitFindings(doc, [rule])).toEqual([]);
  });

  it('leaves other rules and unsplit documents alone', () => {
    const doc = docWith('<main></main><main></main>');
    const rules = [mainRule('main'), { id: 'color-contrast', nodes: [{ target: ['main'] }] }];
    expect(dropPagedSplitFindings(doc, rules)).toEqual(rules);
  });

  it('keeps the other nodes of a rule when only some are split artifacts', () => {
    const doc = docWith(
      '<p id="x" data-ref="p"></p><p id="x" data-ref="p" data-split-from="p"></p><span id="y"></span><b id="y"></b>'
    );
    const rule = { id: 'duplicate-id', nodes: [{ target: ['p'] }, { target: ['span'] }] };
    expect(dropPagedSplitFindings(doc, [rule])).toEqual([
      { id: 'duplicate-id', nodes: [{ target: ['span'] }] },
    ]);
  });
});

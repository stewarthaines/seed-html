import { describe, it, expect } from 'vitest';
import { addExtensionRules, enhancedSelector, type PreviewPatchRules } from './patch-rules';

const page = (head: string, body = '<p>x</p>') =>
  new DOMParser().parseFromString(
    `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`,
    'text/html'
  );

const CLIPS = {
  enhances: 'span.clip[data-src], audio',
  assets: [{ target: 'Scripts/clip-player.js' }, { target: 'Styles/clips.css' }],
};

describe('patch rules', () => {
  it('maps a declaring extension’s scripts to its selector', () => {
    const rules: PreviewPatchRules = { scripts: {}, headScripts: [] };
    addExtensionRules(rules, CLIPS, '');
    expect(rules.scripts).toEqual({ 'Scripts/clip-player.js': 'span.clip[data-src], audio' });
  });

  it('adds nothing for an extension that declares nothing', () => {
    const rules: PreviewPatchRules = { scripts: {}, headScripts: [] };
    addExtensionRules(rules, { assets: [{ target: 'Scripts/x.js' }] }, '<script>x()</script>');
    expect(rules).toEqual({ scripts: {}, headScripts: [] });
  });

  it('joins the selectors of the scripts on the page', () => {
    const rules: PreviewPatchRules = { scripts: {}, headScripts: [] };
    addExtensionRules(rules, CLIPS, '');
    addExtensionRules(
      rules,
      { enhances: '.bricks', assets: [{ target: 'Scripts/bricks3d.js' }] },
      ''
    );
    const doc = page('<script src="blob:a" data-source-href="Scripts/clip-player.js"></script>');
    expect(enhancedSelector(doc, rules)).toBe('span.clip[data-src], audio');
  });

  it('gives null for a script no extension accounts for', () => {
    const rules: PreviewPatchRules = { scripts: {}, headScripts: [] };
    addExtensionRules(rules, CLIPS, '');
    expect(enhancedSelector(page('<script>seed.hooks.x = 1;</script>'), rules)).toBeNull();
    expect(
      enhancedSelector(
        page('<script src="blob:b" data-source-href="Scripts/mine.js"></script>'),
        rules
      )
    ).toBeNull();
  });

  it('accepts a declaring extension’s inline preview-head script', () => {
    const rules: PreviewPatchRules = { scripts: {}, headScripts: [] };
    const head = '<script>\n//<![CDATA[\nseed.hooks.paginated = f;\n//]]>\n</script>';
    addExtensionRules(rules, { enhances: '' }, head);
    expect(enhancedSelector(page(head), rules)).toBe('');
  });
});

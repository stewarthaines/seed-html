/**
 * What runs in a held book's document, in a real browser: each attempt tries to
 * reach the app's page from a frame with the app's origin, as the previews are
 * (process/SCRIPT_EXPOSURE.md). `npm run test:storage`.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { applyRules, holdScripts, newNonce, type ScriptRules } from './script-policy.js';

const reached = () => (window as unknown as { reached?: string[] }).reached ?? [];
const STEAL = `(top.frames.length,parent.reached=(parent.reached||[])).push('x')`;
const HELD: ScriptRules = { held: true, isKnown: () => false };
const page = (body: string, head = '') =>
  `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`;

const frames: HTMLIFrameElement[] = [];
function show(html: string): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  frames.push(frame);
  frame.contentDocument!.open();
  frame.contentDocument!.write(html);
  frame.contentDocument!.close();
  return frame;
}
const settle = () => new Promise(resolve => setTimeout(resolve, 250));

afterEach(() => {
  for (const frame of frames.splice(0)) frame.remove();
  delete (window as unknown as { reached?: string[] }).reached;
});

const nested = STEAL.replaceAll('parent', 'parent.parent');
const attempts: Record<string, string> = {
  'inline script': page(`<script>${STEAL}</script>`),
  'module script': page(`<script type="module">${STEAL}</script>`),
  'script in the head': page('', `<script>${STEAL}</script>`),
  'data: script': page(`<script src="data:text/javascript,${encodeURIComponent(STEAL)}"></script>`),
  'svg script': page(`<svg><script>${STEAL}</script></svg>`),
  handler: page(`<img src="data:," onerror="${STEAL}">`),
  'svg handler': page(`<svg onload="${STEAL}"></svg>`),
  'nested srcdoc': page(`<iframe srcdoc="&lt;script&gt;${nested}&lt;/script&gt;"></iframe>`),
  'javascript: frame': page(`<iframe src="javascript:${nested}"></iframe>`),
  'app mark guessed': page(`<script data-seed-own="undefined">${STEAL}</script>`),
  'mark-up that changes when read again': page(
    `<noscript><p title="</noscript><script>${STEAL}</script>"></p></noscript>`
  ),
};

describe('a held book', () => {
  it.each(Object.entries(attempts))('stops: %s', async (_name, html) => {
    show(html);
    await settle();
    // The attempt is real: with nothing held, it gets through.
    expect(reached().length, 'attempt works when open').toBeGreaterThan(0);
    delete (window as unknown as { reached?: string[] }).reached;

    const held = await applyRules(html, HELD, newNonce());
    show(held.html);
    await settle();
    expect(reached()).toEqual([]);
  });

  it('stops a javascript: link', async () => {
    const html = page(`<a href="javascript:void ${STEAL}">x</a>`);
    show(html).contentDocument!.querySelector('a')!.click();
    await settle();
    expect(reached()).toHaveLength(1);
    show((await applyRules(html, HELD)).html)
      .contentDocument!.querySelector('a')!
      .click();
    await settle();
    expect(reached()).toHaveLength(1);
  });

  it('runs a known script, which can’t run what the book supplies', async () => {
    const known =
      `parent.reached=['known'];try{new Function(document.body.dataset.code)()}catch(e){}` +
      `var s=document.createElement('script');s.textContent=document.body.dataset.code;document.head.append(s);`;
    const html = `<!DOCTYPE html><html><head></head><body data-code="parent.reached.push('x')"><script>${known}</script></body></html>`;
    const { html: held } = await applyRules(html, { held: true, isKnown: () => true });
    const frame = show(held);
    await settle();
    expect(reached()).toEqual(['known']);
    // The policy outlives a rewrite of the same document.
    frame.contentDocument!.open();
    frame.contentDocument!.write(page(`<script>${STEAL}</script>`));
    frame.contentDocument!.close();
    await settle();
    expect(reached()).toEqual(['known']);
  });

  it('runs a book file known by its content', async () => {
    const src = URL.createObjectURL(
      new Blob([`parent.reached=['file']`], { type: 'text/javascript' })
    );
    const html = page(`<script src="${src}"></script>`);
    show((await applyRules(html, { held: true, isKnown: () => true })).html);
    await settle();
    expect(reached()).toEqual(['file']);
  });

  it('reports what a page tries to run later', async () => {
    const own = newNonce();
    const { html, found } = holdScripts(
      page(
        `<script data-seed-own="${own}">setTimeout(()=>document.body.append(Object.assign(document.createElement('script'),{textContent:'x()'})),50)</script>`
      ),
      { nonce: newNonce(), allowed: new Set(), own, meta: true }
    );
    expect(found).toBe(false);
    let heard = 0;
    show(html).contentDocument!.addEventListener('securitypolicyviolation', () => heard++);
    await settle();
    expect(heard).toBeGreaterThan(0);
  });
});

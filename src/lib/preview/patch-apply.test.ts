import { describe, it, expect } from 'vitest';
import { planPatch } from './patch-plan';
import { applyPatch, mapWrittenDocument, type NodeMap } from './patch-apply';

const doc = (body: string) =>
  `<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`;
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

const BASE = `<section id="s"><h1>T</h1><p>One</p><div class="score"><p>Two</p></div><p>Three</p></section>`;

/** A written preview: the parsed output, the live document, and their map. */
function written(body: string) {
  const html = doc(body);
  const parsed = parse(html);
  const liveDoc = parse(html);
  const map = mapWrittenDocument(parsed, liveDoc)!;
  return { html, parsed, liveDoc, map };
}

function patch(
  from: { parsed: Document; liveDoc: Document; map: NodeMap },
  body: string,
  enhances?: string
) {
  const plan = planPatch(from.parsed, doc(body), { enhances });
  const map = plan.fallback ? null : applyPatch(plan, from.map, from.liveDoc);
  return { plan, map, parsed: plan.newDoc! };
}

describe('mapWrittenDocument', () => {
  it('pairs every element of the written body', () => {
    const w = written(BASE);
    expect(w.map.get(w.parsed.querySelector('div.score')!)).toBe(
      w.liveDoc.querySelector('div.score')
    );
  });

  it('refuses a live document that has already changed shape', () => {
    const parsed = parse(doc(BASE));
    const liveDoc = parse(doc(BASE));
    liveDoc.querySelector('section')!.append(liveDoc.createElement('aside'));
    expect(mapWrittenDocument(parsed, liveDoc)).toBeNull();
  });
});

describe('applyPatch', () => {
  it('replaces only the edited element and keeps the others as they are', () => {
    const w = written(BASE);
    const keptScore = w.liveDoc.querySelector('div.score')!;
    const r = patch(w, BASE.replace('<p>One</p>', '<p>One!</p>'));
    expect(r.map).not.toBeNull();
    expect(w.liveDoc.body.innerHTML).toBe(parse(doc(BASE.replace('One', 'One!'))).body.innerHTML);
    expect(w.liveDoc.querySelector('div.score')).toBe(keptScore);
  });

  it('keeps nodes a script added, and finds its way past them next time', () => {
    const w = written(BASE);
    // A reading-system script adds controls after the score.
    const controls = w.liveDoc.createElement('nav');
    w.liveDoc.querySelector('div.score')!.after(controls);

    const first = patch(w, BASE.replace('<p>Three</p>', '<p>Three!</p>'));
    expect(first.map).not.toBeNull();
    expect(controls.isConnected).toBe(true);

    // A second patch through the carried map.
    const second = patch(
      { parsed: first.parsed, liveDoc: w.liveDoc, map: first.map! },
      BASE.replace('<p>Three</p>', '<p>Three!</p>').replace('<p>One</p>', '<p>Uno</p>')
    );
    expect(second.map).not.toBeNull();
    expect(w.liveDoc.querySelector('section > p')!.textContent).toBe('Uno');
    expect(controls.isConnected).toBe(true);
  });

  it('inserts a new paragraph before the next unchanged one', () => {
    const w = written(BASE);
    const r = patch(w, BASE.replace('<p>Three</p>', '<p>New</p><p>Three</p>'));
    expect(r.map).not.toBeNull();
    const texts = [...w.liveDoc.querySelectorAll('section > p')].map(p => p.textContent);
    expect(texts).toEqual(['One', 'New', 'Three']);
  });

  it('removes a deleted paragraph', () => {
    const w = written(BASE);
    patch(w, BASE.replace('<p>One</p>', ''));
    expect([...w.liveDoc.querySelectorAll('section > p')].map(p => p.textContent)).toEqual([
      'Three',
    ]);
  });

  it('changes nothing when a node it needs has left the page', () => {
    const w = written(BASE);
    w.liveDoc.querySelectorAll('section > p')[0].remove(); // a script took it away
    const before = w.liveDoc.body.innerHTML;
    const plan = planPatch(w.parsed, doc(BASE.replace('<p>One</p>', '<p>One!</p>')));
    expect(applyPatch(plan, w.map, w.liveDoc)).toBeNull();
    expect(w.liveDoc.body.innerHTML).toBe(before);
  });

  it('pauses media in a subtree it removes', () => {
    const w = written('<p>a</p><div><audio></audio></div>');
    const audio = w.liveDoc.querySelector('audio')!;
    let paused = false;
    audio.pause = () => {
      paused = true;
    };
    patch(w, '<p>a</p>');
    expect(paused).toBe(true);
  });
});

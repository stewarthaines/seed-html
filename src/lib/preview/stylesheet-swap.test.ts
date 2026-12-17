import { describe, it, expect } from 'vitest';
import { swapStylesheets } from './stylesheet-swap';
import type { StylesheetSwap } from './patch-plan';

/** An inert parsed document: its links never load on their own, so the test
 *  decides when `load` arrives. */
function page(): Document {
  return new DOMParser().parseFromString(
    '<html><head><link rel="stylesheet" href="old.css" data-source-href="Styles/page.css"><style id="host"></style></head><body><p>x</p></body></html>',
    'text/html'
  );
}

function swapTo(href: string, from = 'old.css'): StylesheetSwap[] {
  const oldLink = page().createElement('link');
  oldLink.setAttribute('href', from);
  return [{ oldLink, newHref: href }];
}

describe('swapStylesheets', () => {
  it('puts the new sheet beside the old one, keeping its other attributes', () => {
    const doc = page();
    expect(swapStylesheets(doc, swapTo('new.css'))).toBe(true);
    const links = [...doc.querySelectorAll('link')];
    expect(links.map(l => l.getAttribute('href'))).toEqual(['old.css', 'new.css']);
    expect(links[1].getAttribute('data-source-href')).toBe('Styles/page.css');
  });

  it('retires the old sheet once the new one has loaded', () => {
    const doc = page();
    swapStylesheets(doc, swapTo('new.css'));
    doc.querySelector('link[href="new.css"]')!.dispatchEvent(new Event('load'));
    expect([...doc.querySelectorAll('link')].map(l => l.getAttribute('href'))).toEqual(['new.css']);
  });

  it('changes nothing when the old sheet is not in the document', () => {
    const doc = page();
    expect(swapStylesheets(doc, swapTo('new.css', 'other.css'))).toBe(false);
    expect([...doc.querySelectorAll('link')].map(l => l.getAttribute('href'))).toEqual(['old.css']);
  });
});

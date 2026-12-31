import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  allowedScripts,
  applyRules,
  holdScripts,
  isReleasedScript,
  OWN_SCRIPT_ATTR,
  type ScriptRules,
} from './script-policy';

const page = (head: string, body = '<p>x</p>') =>
  `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`;
const hold = (html: string, allowed: string[] = [], own?: string) =>
  holdScripts(html, { nonce: 'N1', allowed: new Set(allowed), own, meta: true });
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('a held document', () => {
  it('puts the policy first in the head', () => {
    const { html } = hold(page('<title>t</title>'));
    const first = parse(html).head.firstElementChild!;
    expect(first.getAttribute('http-equiv')).toBe('Content-Security-Policy');
    expect(first.getAttribute('content')).toBe(
      `script-src 'nonce-N1'; object-src 'none'; frame-src ${location.origin}/__book/`
    );
  });

  it('gives the nonce to allowed and own scripts only', () => {
    const { html, found } = hold(
      page(
        `<script>known()</script><script>other()</script>` +
          `<script ${OWN_SCRIPT_ATTR}="T">app()</script><script ${OWN_SCRIPT_ATTR}="guess">no()</script>`
      ),
      ['text:known()'],
      'T'
    );
    const nonced = Array.from(parse(html).querySelectorAll('[nonce]'), s => s.textContent);
    expect(nonced).toEqual(['known()', 'app()']);
    expect(html).not.toContain(OWN_SCRIPT_ATTR);
    expect(found).toBe(true);
  });

  it('removes a nonce the book brought', () => {
    const { html } = hold(page('<script nonce="N1">bad()</script><style nonce="N1"></style>'));
    expect(parse(html).querySelector('[nonce]')).toBeNull();
  });

  it('has nothing to ask about in prose and data blocks', () => {
    const { found } = hold(
      page(
        '<script type="application/json">{}</script>',
        '<p>onload= and javascript: and &lt;script&gt;</p><a href="x.xhtml">x</a>'
      )
    );
    expect(found).toBe(false);
  });

  it.each([
    '<script>x()</script>',
    '<script src="blob:unknown"></script>',
    '<script type="module">x()</script>',
    '<p onclick="x()">x</p>',
    '<a href=" java\nscript:x()">x</a>',
    '<iframe srcdoc="x"></iframe>',
    '<iframe src="page.xhtml"></iframe>',
    '<iframe src="https://video.example/1"></iframe>',
    '<object data="a.svg"></object>',
  ])('asks about %s', markup => {
    expect(hold(page('', markup)).found).toBe(true);
  });
});

describe('the rules for a book', () => {
  const rules = (known: string[]): ScriptRules => ({ held: true, isKnown: h => known.includes(h) });
  // printf 'known()' | openssl dgst -sha256 -binary | base64
  const hash = execFileSync('node', [
    '-e',
    "process.stdout.write(require('crypto').createHash('sha256').update('known()').digest('base64'))",
  ]).toString();

  it('knows a script by its content', async () => {
    const markup = [page('<script>known()</script><script>other()</script>')];
    expect([...(await allowedScripts(markup, rules([hash])))]).toEqual(['text:known()']);
  });

  it('leaves an open book’s document alone', async () => {
    const html = page('<script>x()</script>');
    expect(await applyRules(html, { held: false, isKnown: () => false })).toEqual({
      html,
      found: false,
    });
  });
});

describe('the released scripts', () => {
  it('include the inline script of an extension’s preview head', async () => {
    const head = readFileSync('extensions/print-index/capture.head.xml', 'utf8');
    const rules = { held: true, isKnown: isReleasedScript };
    const { found } = await applyRules(page(head), rules);
    expect(found).toBe(false);
  });

  // `npm run build:known-scripts` after changing one of these.
  it.each([
    'audio-clips',
    'reader-choices',
    'score-player',
    'puzzlescript',
    'bricks',
    'lcd',
    'scintillascope',
  ])('include every script %s puts in a book', async id => {
    const { createHash } = await import('node:crypto');
    const meta = JSON.parse(readFileSync(`extensions/${id}/extension.json`, 'utf8'));
    const scripts = meta.assets.filter((a: { target: string }) => /\.m?js$/.test(a.target));
    expect(scripts.length).toBeGreaterThan(0);
    for (const { file } of scripts) {
      const digest = createHash('sha256')
        .update(readFileSync(`extensions/${id}/${file}`))
        .digest('base64');
      expect(isReleasedScript(digest), `${id}/${file}`).toBe(true);
    }
  });
});

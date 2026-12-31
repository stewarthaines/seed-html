/**
 * What a book's scripts may do in a render (process/SCRIPT_EXPOSURE.md, phases
 * 2 and 3). Previews and PDFs are written into frames with the app's own
 * origin, so a script in one can reach storage sign-ins and every other book.
 *
 * A book is open or held (`book-scripts.svelte.ts`). An open book is written as
 * it is. A held book's document gets a Content Security Policy that runs only
 * scripts carrying this render's nonce, and only two kinds get one: the app's
 * own, and scripts the browser already knows by their content. The browser
 * enforces that; nothing here depends on finding every way to write a script.
 *
 * The policy never gains 'unsafe-inline', 'unsafe-eval' or 'strict-dynamic':
 * without them a known script can't be used to run something the book supplies.
 */
import { BOOK_ROUTE } from '../book-server/book-server.js';
import { randomUUID } from '../utils/uuid.js';
import knownScriptHashes from './known-scripts.json';

/** What a render needs to know about its book. */
export interface ScriptRules {
  held: boolean;
  /** Whether a script with this content hash runs without asking. */
  isKnown(hash: string): boolean;
}

/** Everything runs: for documents that are the app's own. */
export const OPEN_RULES: ScriptRules = { held: false, isKnown: () => true };

/** The rules as a preview surface takes them, worked out for one render. */
export interface PreviewScripts {
  held: boolean;
  /** Keys (`scriptKey`) of the render's scripts that may run. */
  allowed: ReadonlySet<string>;
  /** Changes when the book is held again or opened: each needs a new frame,
   *  since a policy lasts as long as its document. */
  revision: number;
  /** For the reader engine's served chapter, which both split panes share. */
  sectionNonce: string;
}

export const OPEN_PREVIEW: PreviewScripts = {
  held: false,
  allowed: new Set(),
  revision: 0,
  sectionNonce: '',
};

const RELEASED = new Set<string>(knownScriptHashes);

/** Whether this is a script of the app's own extension catalog, any release. */
export function isReleasedScript(hash: string): boolean {
  return RELEASED.has(hash);
}

export function newNonce(): string {
  return randomUUID().replace(/-/g, '');
}

/**
 * What a held book's document may run and show in frames: scripts with the
 * nonce, and pages of a served book. The reader-engine preview shows the
 * chapter itself in such a frame. The worker sends the same (sw-template.js).
 */
export function heldPolicy(nonce: string): string {
  const { protocol, origin } = globalThis.location;
  const frames = protocol.startsWith('http') ? origin + BOOK_ROUTE : "'none'";
  return `script-src 'nonce-${nonce}'; object-src 'none'; frame-src ${frames}`;
}

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
/** Marks the app's own scripts in a document it builds around a book's markup.
 *  The value is made for one render, so the book can't carry it. */
export const OWN_SCRIPT_ATTR = 'data-seed-own';

const JAVASCRIPT_TYPE = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i;

/** A `<script>` the browser would act on; a data block (JSON and so on) isn't. */
function isActive(script: Element): boolean {
  const type = (script.getAttribute('type') ?? '').split(';')[0].trim();
  return type === '' || JAVASCRIPT_TYPE.test(type) || /^(importmap|speculationrules)$/i.test(type);
}

/**
 * What identifies a script within a render: the blob address of a book file
 * (a blob's content can't change), or an inline script's text. Null for one
 * that can't be known: a remote file, or a script inside an SVG.
 */
function scriptKey(script: Element): string | null {
  if (script.namespaceURI !== XHTML_NS) return null;
  const src = script.getAttribute('src');
  if (src === null) return `text:${script.textContent ?? ''}`;
  return src.startsWith('blob:') ? `src:${src}` : null;
}

function parseHtml(markup: string): Document {
  return new DOMParser().parseFromString(markup, 'text/html');
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return btoa(String.fromCharCode(...digest));
}

const blobHashes = new Map<string, string>();
const MAX_BLOB_HASHES = 500;

async function hashOf(key: string): Promise<string | null> {
  // Only a secure context has crypto.subtle; elsewhere no script is known.
  if (!globalThis.crypto?.subtle) return null;
  if (key.startsWith('text:')) {
    return sha256(new TextEncoder().encode(key.slice('text:'.length)).buffer as ArrayBuffer);
  }
  const cached = blobHashes.get(key);
  if (cached) return cached;
  try {
    const response = await fetch(key.slice('src:'.length));
    const hash = await sha256(await response.arrayBuffer());
    if (blobHashes.size >= MAX_BLOB_HASHES) blobHashes.clear();
    blobHashes.set(key, hash);
    return hash;
  } catch {
    return null; // a revoked address: the render it belonged to is gone
  }
}

/** The content hash of every script in the markup that can be identified, by key. */
async function identifyScripts(markup: string[]): Promise<Map<string, string>> {
  const keys = new Set<string>();
  for (const part of markup) {
    if (!/<script/i.test(part)) continue;
    for (const script of Array.from(parseHtml(part).querySelectorAll('script'))) {
      const key = isActive(script) ? scriptKey(script) : null;
      if (key !== null) keys.add(key);
    }
  }
  const hashes = new Map<string, string>();
  await Promise.all(
    [...keys].map(async key => {
      const hash = await hashOf(key);
      if (hash) hashes.set(key, hash);
    })
  );
  return hashes;
}

/** The keys of the scripts in the markup that run without asking. */
export async function allowedScripts(
  markup: string[],
  rules: ScriptRules
): Promise<ReadonlySet<string>> {
  const hashes = await identifyScripts(markup);
  return new Set([...hashes].filter(([, hash]) => rules.isKnown(hash)).map(([key]) => key));
}

const URL_ATTRIBUTES = ['href', 'xlink:href', 'src', 'action', 'formaction', 'data'];

function isJavascriptUrl(value: string): boolean {
  // Browsers ignore leading control characters and tabs and newlines anywhere.
  // eslint-disable-next-line no-control-regex
  return /^javascript:/i.test(value.replace(/[\u0000-\u0020]/g, ''));
}

/** Whether the document has anything, scripts aside, that the policy stops. */
function hasOtherActiveContent(doc: Document): boolean {
  for (const element of Array.from(doc.querySelectorAll('*'))) {
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) return true;
      if (URL_ATTRIBUTES.includes(name) && isJavascriptUrl(attr.value)) return true;
    }
  }
  return doc.querySelector('object[data], embed[src], iframe[srcdoc], iframe[src]') !== null;
}

export interface HoldOptions {
  nonce: string;
  allowed: ReadonlySet<string>;
  /** The value the app's own scripts carry in `data-seed-own`, for this render. */
  own?: string;
  /** Write the policy into the document. Left out when the frame's first page
   *  came with it as a header, where the book can't read the nonce. */
  meta: boolean;
}

export interface HeldDocument {
  html: string;
  /** Something in the document was held back: there is a question to ask. */
  found: boolean;
}

function serialise(doc: Document): string {
  const doctype = doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>\n` : '';
  return doctype + doc.documentElement.outerHTML;
}

const nonceCarriers = (doc: Document): string =>
  JSON.stringify(
    Array.from(doc.querySelectorAll('[nonce]'), el => [
      el.localName,
      el.getAttribute('src'),
      el.textContent,
    ])
  );

/**
 * A whole document, app's scripts and book's markup together, made ready to
 * write for a held book: the policy first in the head, and the nonce on the
 * app's own and the allowed scripts and on nothing else. The result is the HTML
 * serialization of the parsed document, which is how the frame will read it.
 */
export function holdScripts(html: string, options: HoldOptions): HeldDocument {
  const doc = parseHtml(html);
  for (const element of Array.from(doc.querySelectorAll('[nonce]')))
    element.removeAttribute('nonce');
  // This parser reads what's inside <noscript> as elements and the frame, where
  // scripts are on, reads it as text. A book could use the difference to put a
  // nonce where none was given; the frame wouldn't show it anyway.
  for (const element of Array.from(doc.querySelectorAll('noscript'))) element.remove();

  let found = false;
  for (const script of Array.from(doc.querySelectorAll('script'))) {
    const own = options.own !== undefined && script.getAttribute(OWN_SCRIPT_ATTR) === options.own;
    script.removeAttribute(OWN_SCRIPT_ATTR);
    if (!isActive(script)) continue;
    const key = scriptKey(script);
    if (own || (key !== null && options.allowed.has(key))) {
      script.setAttribute('nonce', options.nonce);
    } else {
      found = true;
    }
  }
  if (!found) found = hasOtherActiveContent(doc);

  if (options.meta) {
    const policy = doc.createElement('meta');
    policy.setAttribute('http-equiv', 'Content-Security-Policy');
    policy.setAttribute('content', heldPolicy(options.nonce));
    doc.head.prepend(policy);
  }

  const held = serialise(doc);
  // Some markup changes shape when it is written out and read again. If that
  // moves a nonce, give none to anything: the scripts stay held.
  if (nonceCarriers(parseHtml(held)) !== nonceCarriers(doc)) {
    for (const element of Array.from(doc.querySelectorAll('[nonce]')))
      element.removeAttribute('nonce');
    return { html: serialise(doc), found: true };
  }
  return { html: held, found };
}

/** `holdScripts` for a document written once into a window or frame of its own. */
export async function applyRules(
  html: string,
  rules: ScriptRules,
  own?: string
): Promise<HeldDocument> {
  if (!rules.held) return { html, found: false };
  const allowed = await allowedScripts([html], rules);
  return holdScripts(html, { nonce: newNonce(), allowed, own, meta: true });
}

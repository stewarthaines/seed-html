/**
 * The package-metadata link that points to a book's source.
 *
 * A packaged book carries its SOURCE/ folder as ordinary container files, with
 * a generated SOURCE/README.txt saying what the folder is. The package document
 * declares that README as a linked resource (EPUB 3.3 §5.5.6), so the source is
 * discoverable from the OPF itself:
 *
 *   <link rel="seedhtml:source" href="../SOURCE/README.txt" media-type="text/plain"/>
 *
 * The link exists only in packaged books. Packaging adds it; import removes it,
 * so the stored OPF never carries one and a repackage never writes two.
 */

import {
  SEEDHTML_PREFIX,
  SEEDHTML_PREFIX_URI,
  parsePrefixAttribute,
  formatPrefixAttribute,
} from './opf-utils.js';
import { SOURCE_README_PATH } from '../source/source-utils.js';

/** The `rel` value of the source link. */
export const SOURCE_LINK_REL = `${SEEDHTML_PREFIX}:source`;

const OPF_NS = 'http://www.idpf.org/2007/opf';

/** The link's href: the README's container path, relative to the package
 *  document's directory (`OEBPS/content.opf` → `../SOURCE/README.txt`). */
export function sourceLinkHref(rootfilePath: string): string {
  const depth = rootfilePath.split('/').length - 1;
  return '../'.repeat(depth) + SOURCE_README_PATH;
}

const sourceLinksIn = (doc: Document): Element[] =>
  [...doc.getElementsByTagNameNS(OPF_NS, 'link')].filter(link =>
    (link.getAttribute('rel') ?? '').split(/\s+/).includes(SOURCE_LINK_REL)
  );

const removeWithLeadingSpace = (node: Element) => {
  // Take the whitespace before it too, so no blank line is left behind.
  const before = node.previousSibling;
  if (before?.nodeType === 3 && !before.textContent?.trim()) before.remove();
  node.remove();
};

const serialize = (doc: Document): string => {
  const serialized = new XMLSerializer().serializeToString(doc);
  return serialized.startsWith('<?xml')
    ? serialized
    : `<?xml version="1.0" encoding="utf-8"?>\n${serialized}`;
};

/**
 * Give a package document exactly one source link, pointing at the README from
 * the package document at `rootfilePath`, with the `seedhtml` prefix declared
 * (a declaration with an older URI is updated). EPUB 2 packages have no `link`
 * or `prefix`, so they get none and any stray link is removed. Returns the OPF
 * unchanged when it does not parse.
 */
export function addSourceLink(opfXml: string, rootfilePath: string): string {
  const doc = new DOMParser().parseFromString(opfXml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return opfXml;

  const pkg = doc.documentElement;
  const metadata = doc.getElementsByTagNameNS(OPF_NS, 'metadata')[0];
  if (!metadata) return opfXml;

  const stale = sourceLinksIn(doc);
  stale.forEach(removeWithLeadingSpace);
  if ((pkg.getAttribute('version') ?? '').startsWith('2')) {
    return stale.length ? serialize(doc) : opfXml;
  }

  const prefixes = parsePrefixAttribute(pkg.getAttribute('prefix'));
  if (prefixes[SEEDHTML_PREFIX] !== SEEDHTML_PREFIX_URI) {
    prefixes[SEEDHTML_PREFIX] = SEEDHTML_PREFIX_URI;
    pkg.setAttribute('prefix', formatPrefixAttribute(prefixes));
  }

  const link = doc.createElementNS(OPF_NS, 'link');
  link.setAttribute('rel', SOURCE_LINK_REL);
  link.setAttribute('href', sourceLinkHref(rootfilePath));
  link.setAttribute('media-type', 'text/plain');

  // Indent like the metadata's own children, before its closing whitespace.
  const last = metadata.lastChild;
  const closing = last?.nodeType === 3 && !last.textContent?.trim() ? last : null;
  const indent = closing ? '\n    ' : '';
  metadata.insertBefore(doc.createTextNode(indent), closing);
  metadata.insertBefore(link, closing);
  return serialize(doc);
}

/**
 * Remove every source link from a package document. Returns the new OPF text,
 * or null when there was none (or the OPF does not parse), so callers leave the
 * file untouched — a foreign book's OPF is never reserialised.
 */
export function removeSourceLinks(opfXml: string): string | null {
  const doc = new DOMParser().parseFromString(opfXml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return null;

  const links = sourceLinksIn(doc);
  if (links.length === 0) return null;
  links.forEach(removeWithLeadingSpace);
  return serialize(doc);
}

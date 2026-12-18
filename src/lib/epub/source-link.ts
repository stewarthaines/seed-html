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

import { SEEDHTML_PREFIX } from './opf-utils.js';

/** The `rel` value of the source link. */
export const SOURCE_LINK_REL = `${SEEDHTML_PREFIX}:source`;

const OPF_NS = 'http://www.idpf.org/2007/opf';

/**
 * Remove every source link from a package document. Returns the new OPF text,
 * or null when there was none (or the OPF does not parse), so callers leave the
 * file untouched — a foreign book's OPF is never reserialised.
 */
export function removeSourceLinks(opfXml: string): string | null {
  const doc = new DOMParser().parseFromString(opfXml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) return null;

  const links = [...doc.getElementsByTagNameNS(OPF_NS, 'link')].filter(link =>
    (link.getAttribute('rel') ?? '').split(/\s+/).includes(SOURCE_LINK_REL)
  );
  if (links.length === 0) return null;

  for (const link of links) {
    // Take the whitespace before it too, so no blank line is left behind.
    const before = link.previousSibling;
    if (before?.nodeType === 3 && !before.textContent?.trim()) before.remove();
    link.remove();
  }

  const serialized = new XMLSerializer().serializeToString(doc);
  return serialized.startsWith('<?xml')
    ? serialized
    : `<?xml version="1.0" encoding="utf-8"?>\n${serialized}`;
}

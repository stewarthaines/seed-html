import { describe, it, expect } from 'vitest';
import {
  addSourceLink,
  removeSourceLinks,
  sourceLinkHref,
  SOURCE_LINK_REL,
} from './source-link.js';

const opf = (metadataExtra: string) => `<?xml version="1.0" encoding="utf-8"?>
<package version="3.0" xmlns="http://www.idpf.org/2007/opf" unique-identifier="id" prefix="seedhtml: https://readitinabook.com/vocab/#">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Book</dc:title>${metadataExtra}
  </metadata>
  <manifest/>
  <spine/>
</package>`;

describe('removeSourceLinks', () => {
  it('uses the seedhtml vocabulary', () => {
    expect(SOURCE_LINK_REL).toBe('seedhtml:source');
  });

  it('leaves an OPF without a source link alone', () => {
    expect(removeSourceLinks(opf(''))).toBeNull();
    expect(
      removeSourceLinks(
        opf('\n    <link rel="record" href="meta.xml" media-type="application/xml"/>')
      )
    ).toBeNull();
  });

  it('removes the source link and keeps everything else', () => {
    const out = removeSourceLinks(
      opf(
        '\n    <link rel="seedhtml:source" href="../SOURCE/README.txt" media-type="text/plain"/>' +
          '\n    <link rel="record" href="meta.xml" media-type="application/xml"/>'
      )
    );
    expect(out).not.toBeNull();
    expect(out).not.toContain('seedhtml:source');
    expect(out).toContain('rel="record"');
    expect(out).toContain('<dc:title>Book</dc:title>');
    expect(out!.startsWith('<?xml')).toBe(true);
  });

  it('removes a link whose rel lists the source among other values', () => {
    const out = removeSourceLinks(
      opf('\n    <link rel="alternate seedhtml:source" href="x.txt" media-type="text/plain"/>')
    );
    expect(out).not.toContain('<link');
  });

  it('returns null for an OPF that does not parse', () => {
    expect(removeSourceLinks('<package><metadata>')).toBeNull();
  });
});

describe('sourceLinkHref', () => {
  it('is relative to the package document', () => {
    expect(sourceLinkHref('OEBPS/content.opf')).toBe('../SOURCE/README.txt');
    expect(sourceLinkHref('content.opf')).toBe('SOURCE/README.txt');
    expect(sourceLinkHref('a/b/package.opf')).toBe('../../SOURCE/README.txt');
  });
});

describe('addSourceLink', () => {
  const count = (text: string, needle: string) => text.split(needle).length - 1;

  it('adds one link and keeps the existing prefixes', () => {
    const out = addSourceLink(
      opf('').replace(
        'prefix="seedhtml: https://readitinabook.com/vocab/#"',
        'prefix="rendition: http://www.idpf.org/vocab/rendition/#"'
      ),
      'OEBPS/content.opf'
    );
    expect(count(out, 'rel="seedhtml:source"')).toBe(1);
    expect(out).toContain('href="../SOURCE/README.txt"');
    expect(out).toContain('media-type="text/plain"');
    expect(out).toContain('rendition: http://www.idpf.org/vocab/rendition/#');
    expect(out).toContain('seedhtml: https://readitinabook.com/vocab/#');
  });

  it('never writes two links or two prefix declarations', () => {
    const once = addSourceLink(opf(''), 'OEBPS/content.opf');
    const twice = addSourceLink(once, 'OEBPS/content.opf');
    expect(count(twice, 'rel="seedhtml:source"')).toBe(1);
    expect(count(twice, 'seedhtml: ')).toBe(1);
  });

  it('moves an older seedhtml prefix URI to the current one', () => {
    const out = addSourceLink(
      opf('').replace(
        'https://readitinabook.com/vocab/#',
        'https://github.com/stewarthaines/seed-html/vocab/#'
      ),
      'OEBPS/content.opf'
    );
    expect(out).not.toContain('github.com');
    expect(out).toContain('seedhtml: https://readitinabook.com/vocab/#');
  });

  it('gives an EPUB 2 package no link', () => {
    const epub2 = opf('').replace('version="3.0"', 'version="2.0"');
    expect(addSourceLink(epub2, 'OEBPS/content.opf')).toBe(epub2);
  });

  it('leaves an OPF that does not parse unchanged', () => {
    expect(addSourceLink('<package><metadata>', 'OEBPS/content.opf')).toBe('<package><metadata>');
  });
});

import { describe, it, expect } from 'vitest';
import { removeSourceLinks, SOURCE_LINK_REL } from './source-link.js';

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

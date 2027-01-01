/**
 * The bytes ZipWriter writes, checked against a plain second implementation:
 * a bit-by-bit CRC-32 and headers spelled out field by field. A faster writer
 * must leave every packaged book exactly as it was.
 */
import { describe, it, expect, vi } from 'vitest';
import { ZipWriter } from './zip-writer.js';

// Node's CompressionStream never finishes when a chunk is an ArrayBuffer, which
// browsers accept, so here the writer's input reaches it as a Uint8Array.
vi.mock('./utils.js', async importOriginal => {
  const utils = await importOriginal<typeof import('./utils.js')>();
  return {
    ...utils,
    bufferToStream: (buffer: ArrayBuffer) =>
      utils.bufferToStream(new Uint8Array(buffer) as unknown as ArrayBuffer),
  };
});

const MODIFIED = new Date(2026, 11, 31, 23, 58, 57);
const DOS_TIME = (23 << 11) | (58 << 5) | 28;
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 31;

interface ReferenceFile {
  name: string;
  data: Uint8Array;
  method: number;
}

function referenceCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  }).pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Little-endian fields, each given as [bytes, value]. */
function fields(...list: [2 | 4, number][]): number[] {
  return list.flatMap(([size, value]) =>
    Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 0xff)
  );
}

async function referenceZip(files: ReferenceFile[]): Promise<Uint8Array> {
  const body: number[] = [];
  const directory: number[] = [];
  for (const { name, data, method } of files) {
    const nameBytes = new TextEncoder().encode(name);
    const stored = method === 0 ? data : await deflate(data);
    // Shared by the local header and the directory: version needed, flags,
    // method, time, date, CRC, both sizes, name length, no extra field.
    const common = fields(
      [2, 20],
      [2, nameBytes.length === name.length ? 0 : 0x0800],
      [2, method],
      [2, DOS_TIME],
      [2, DOS_DATE],
      [4, referenceCrc32(data)],
      [4, stored.length],
      [4, data.length],
      [2, nameBytes.length],
      [2, 0]
    );
    directory.push(...fields([4, 0x02014b50], [2, 20]), ...common);
    directory.push(...fields([2, 0], [2, 0], [2, 0], [4, 0], [4, body.length]), ...nameBytes);
    body.push(...fields([4, 0x04034b50]), ...common, ...nameBytes, ...stored);
  }
  const end = fields(
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, files.length],
    [2, files.length],
    [4, directory.length],
    [4, body.length],
    [2, 0]
  );
  return new Uint8Array([...body, ...directory, ...end]);
}

/** Repeatable bytes that use every value, high bit included. */
function noise(length: number): Uint8Array {
  let seed = 12345 + length;
  return Uint8Array.from({ length }, () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed >>> 24;
  });
}

const text = (value: string) => new TextEncoder().encode(value);

const BOOK: ReferenceFile[] = [
  { name: 'mimetype', data: text('application/epub+zip'), method: 0 },
  { name: 'META-INF/container.xml', data: text('<container/>'.repeat(40)), method: 8 },
  { name: 'OEBPS/Text/chapter-1.xhtml', data: text('<p>ქართული</p>'.repeat(300)), method: 8 },
  { name: 'OEBPS/Images/café 📚.jpg', data: noise(5003), method: 0 },
  { name: 'OEBPS/empty.txt', data: new Uint8Array(0), method: 0 },
  // Every remainder after whole groups of eight bytes.
  ...Array.from({ length: 17 }, (_, length) => ({
    name: `OEBPS/Data/${length}.bin`,
    data: noise(length),
    method: 0,
  })),
];

async function writerFor(files: ReferenceFile[]): Promise<ZipWriter> {
  const writer = new ZipWriter();
  for (const { name, data, method } of files) {
    await writer.addFile(name, data, { compressionMethod: method, lastModified: MODIFIED });
  }
  return writer;
}

describe('ZipWriter output', () => {
  it('matches the reference byte for byte, as a buffer and as a Blob', async () => {
    const expected = await referenceZip(BOOK);
    const writer = await writerFor(BOOK);

    const blob = await writer.buildBlob();

    expect(blob.type).toBe('application/zip');
    expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(expected))).toBe(true);
    expect(Buffer.from(await writer.build()).equals(Buffer.from(expected))).toBe(true);
  });

  it('puts mimetype first whatever order the files were added in', async () => {
    const [mimetype, ...others] = BOOK;
    const expected = await referenceZip(BOOK);
    const writer = await writerFor([...others, mimetype]);

    const blob = await writer.buildBlob();

    expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(expected))).toBe(true);
  });

  it('writes an archive with no files', async () => {
    const blob = await new ZipWriter().buildBlob();

    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(await referenceZip([]));
  });
});

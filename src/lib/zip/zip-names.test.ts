import { describe, it, expect } from 'vitest';
import { ZipWriter } from './zip-writer.js';
import { Zip } from './zip-reader.js';
import { ZIP_FLAG_UTF8 } from './utils.js';

const roundTrip = async (names: string[]) => {
  const writer = new ZipWriter();
  for (const name of names) await writer.addFile(name, 'x', { compressionMethod: 0 });
  return new Zip(await writer.build());
};

describe('ZIP entry names', () => {
  it('round-trips non-ASCII names', async () => {
    const zip = await roundTrip(['SOURCE/text/ორერა.txt', 'OEBPS/Images/café.jpg']);
    expect(zip.entries.map(e => e.fileName)).toEqual([
      'SOURCE/text/ორერა.txt',
      'OEBPS/Images/café.jpg',
    ]);
  });

  it('flags non-ASCII names as UTF-8 and leaves ASCII names unflagged', async () => {
    const zip = await roundTrip(['mimetype', 'SOURCE/text/café.txt']);
    const [plain, accented] = zip.entries;
    expect(plain.generalPurpose & ZIP_FLAG_UTF8).toBe(0);
    expect(accented.generalPurpose & ZIP_FLAG_UTF8).toBe(ZIP_FLAG_UTF8);
  });

  it('reads an unflagged UTF-8 name (as written before the flag was set) as UTF-8', async () => {
    const writer = new ZipWriter();
    await writer.addFile('SOURCE/text/café.txt', 'x', { compressionMethod: 0 });
    const bytes = new Uint8Array(await writer.build());
    // Clear bit 11 in the local header (offset 6) and central directory (offset 8).
    const view = new DataView(bytes.buffer);
    view.setUint16(6, 0, true);
    const cd = bytes.findIndex(
      (_, i) => i + 4 <= bytes.length && view.getUint32(i, true) === 0x02014b50
    );
    view.setUint16(cd + 8, 0, true);
    expect(new Zip(bytes.buffer).entries[0].fileName).toBe('SOURCE/text/café.txt');
  });
});

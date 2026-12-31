/**
 * Unit tests for the EPUBProcessor service wrapper.
 *
 * The processor is a thin delegation layer over EPUBUnpacker/EPUBPackager; the
 * delegates carry their own suites, so these tests pin the wrapper's contract:
 * lazy storage init and error wrapping into EPUBProcessorError codes.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EPUBProcessor, EPUBProcessorError } from './epub-processor.service.js';
import type { FileStorageAPI } from '../../storage/index.js';

const unpackEPUB = vi.fn();
const packageEPUB = vi.fn();

vi.mock('../../epub/EPUBUnpacker.js', () => ({
  EPUBUnpacker: vi.fn(() => ({ unpackEPUB })),
}));

vi.mock('../../epub/EPUBPackager.js', () => ({
  EPUBPackager: vi.fn(() => ({ packageEPUB })),
}));

function mockStorage(initialized: boolean): FileStorageAPI {
  return {
    isInitialized: vi.fn().mockReturnValue(initialized),
    init: vi.fn().mockResolvedValue(undefined),
  } as unknown as FileStorageAPI;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('unpackEPUB', () => {
  const file = new File(['zipbytes'], 'book.epub');

  it('initializes storage first when uninitialized, then delegates', async () => {
    const storage = mockStorage(false);
    const result = { success: true };
    unpackEPUB.mockResolvedValue(result);

    const processor = new EPUBProcessor(storage);

    await expect(processor.unpackEPUB(file, 'ws-1')).resolves.toBe(result);
    expect(storage.init).toHaveBeenCalledTimes(1);
    expect(unpackEPUB).toHaveBeenCalledWith(file, 'ws-1');
  });

  it('skips storage init when already initialized', async () => {
    const storage = mockStorage(true);
    unpackEPUB.mockResolvedValue({ success: true });

    await new EPUBProcessor(storage).unpackEPUB(file, 'ws-1');

    expect(storage.init).not.toHaveBeenCalled();
  });

  it('wraps delegate failures in EPUBProcessorError with EPUB_UNPACK_ERROR', async () => {
    unpackEPUB.mockRejectedValue(new Error('bad central directory'));

    const attempt = new EPUBProcessor(mockStorage(true)).unpackEPUB(file, 'ws-1');

    await expect(attempt).rejects.toBeInstanceOf(EPUBProcessorError);
    await expect(attempt).rejects.toMatchObject({
      code: 'EPUB_UNPACK_ERROR',
      message: expect.stringContaining('bad central directory'),
    });
  });
});

describe('packageEPUB', () => {
  it('initializes storage first when uninitialized, then delegates with options', async () => {
    const storage = mockStorage(false);
    const result = { success: true };
    packageEPUB.mockResolvedValue(result);
    const options = { includeSource: false };

    const processor = new EPUBProcessor(storage);

    await expect(processor.packageEPUB('ws-1', options)).resolves.toBe(result);
    expect(storage.init).toHaveBeenCalledTimes(1);
    expect(packageEPUB).toHaveBeenCalledWith('ws-1', options);
  });

  it('wraps delegate failures with EPUB_PACKAGE_ERROR', async () => {
    packageEPUB.mockRejectedValue(new Error('missing content.opf'));

    const attempt = new EPUBProcessor(mockStorage(true)).packageEPUB('ws-1');

    await expect(attempt).rejects.toMatchObject({
      name: 'EPUBProcessorError',
      code: 'EPUB_PACKAGE_ERROR',
      message: expect.stringContaining('missing content.opf'),
    });
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@likecoin/epubcheck-ts', () => ({
  EpubCheck: { validate: vi.fn() },
}));

import { EpubCheck } from '@likecoin/epubcheck-ts';
import {
  validateEpub,
  publishLatestReport,
  clearLatestReport,
  saveValidationReport,
  loadReportForPackage,
  summarizeReport,
  type ValidationReport,
} from './epub-validation.js';

const mockValidate = vi.mocked(EpubCheck.validate);

const epubFile = () => new File([new Uint8Array([1, 2, 3])], 'book.epub');

const baseResult = {
  valid: true,
  messages: [],
  fatalCount: 0,
  errorCount: 0,
  warningCount: 0,
  infoCount: 0,
  usageCount: 0,
  elapsedMs: 1,
};

describe('validateEpub mapping', () => {
  beforeEach(() => mockValidate.mockReset());

  it('surfaces location (path + line/col), rule id, and suggestion', async () => {
    mockValidate.mockResolvedValue({
      ...baseResult,
      valid: false,
      errorCount: 1,
      messages: [
        {
          id: 'RSC-007',
          severity: 'error',
          message: 'Referenced resource not found',
          location: { path: 'OEBPS/Text/index.xhtml', line: 42, column: 10 },
          suggestion: 'Add the missing file',
        },
      ],
    });

    const report = await validateEpub(epubFile());
    expect(report.isValid).toBe(false);
    expect(report.errorCount).toBe(1);
    expect(report.messages[0]).toEqual({
      level: 'error',
      id: 'RSC-007',
      message: 'Referenced resource not found',
      location: { path: 'OEBPS/Text/index.xhtml', line: 42, column: 10 },
      suggestion: 'Add the missing file',
    });
  });

  it('counts fatal as an error, and reports only the usage note worth acting on', async () => {
    mockValidate.mockResolvedValue({
      ...baseResult,
      valid: false,
      fatalCount: 1,
      usageCount: 2,
      messages: [
        { id: 'F', severity: 'fatal', message: 'boom' },
        { id: 'HTM-060b', severity: 'usage', message: 'viewport ignored' },
        { id: 'OPF-096b', severity: 'usage', message: 'no hyperlink' },
      ],
    });

    const report = await validateEpub(epubFile());
    expect(report.errorCount).toBe(1); // fatalCount + errorCount
    expect(report.messages.map((m) => [m.id, m.level])).toEqual([
      ['F', 'error'],
      ['OPF-096b', 'warning'],
    ]);
    expect(report.warningCount).toBe(1);
    expect(mockValidate).toHaveBeenCalledWith(expect.anything(), {
      includeUsage: true,
    });
  });

  it('omits location when epubcheck provides none', async () => {
    mockValidate.mockResolvedValue({
      ...baseResult,
      messages: [{ id: 'PKG-001', severity: 'info', message: 'note' }],
    });

    const report = await validateEpub(epubFile());
    expect(report.messages[0].location).toBeUndefined();
  });
});

describe('summarizeReport', () => {
  const make = (
    levels: Array<'error' | 'warning' | 'info'>,
  ): ValidationReport => ({
    filename: 'book.epub',
    isValid: levels.every((l) => l !== 'error'),
    timestamp: 1,
    errorCount: levels.filter((l) => l === 'error').length,
    warningCount: levels.filter((l) => l === 'warning').length,
    messages: levels.map((level) => ({ level, message: level })),
  });

  it('counts messages per level', () => {
    expect(
      summarizeReport(make(['error', 'warning', 'warning', 'info'])),
    ).toEqual({
      error: 1,
      warning: 2,
      info: 1,
    });
  });

  it('is all-zero for a clean report', () => {
    expect(summarizeReport(make([]))).toEqual({
      error: 0,
      warning: 0,
      info: 0,
    });
  });
});

describe('latest-report mirror (localStorage)', () => {
  const KEY = 'seedhtml_validation_report';
  const report: ValidationReport = {
    filename: 'book.epub',
    isValid: false,
    timestamp: 123,
    errorCount: 1,
    warningCount: 0,
    messages: [{ level: 'error', message: 'boom' }],
  };

  beforeEach(() => localStorage.clear());

  it('publishLatestReport writes the serialized report to the shared key', () => {
    publishLatestReport(report);
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual(report);
  });

  it('clearLatestReport removes the mirror only when the filename matches', () => {
    publishLatestReport(report);
    clearLatestReport('other.epub');
    expect(localStorage.getItem(KEY)).not.toBeNull();
    clearLatestReport('book.epub');
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe('saved reports (OPFS)', () => {
  const MIRROR = 'seedhtml_validation_report';
  const NAME = 'book.epub';
  const PATH = `${NAME}.json`;
  const reportAt = (timestamp: number): ValidationReport => ({
    filename: NAME,
    isValid: true,
    timestamp,
    errorCount: 0,
    warningCount: 0,
    messages: [],
  });

  // Like the browser's: a created file exists, empty, until its writable closes.
  let files: Map<string, string>;
  /** Awaited before a write commits and before a read returns. */
  let beforeClose: () => Promise<void>;
  let beforeRead: () => Promise<void>;

  /** Long enough for every operation that isn't held to finish. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  function gate() {
    let open = () => {};
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { opened, open };
  }

  beforeEach(() => {
    localStorage.clear();
    files = new Map();
    beforeClose = async () => {};
    beforeRead = async () => {};
    const dir = {
      getDirectoryHandle: async () => dir,
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        if (!files.has(name)) {
          if (!options?.create) throw new DOMException('', 'NotFoundError');
          files.set(name, '');
        }
        return {
          getFile: async () => {
            const content = files.get(name) ?? '';
            return {
              text: async () => {
                await beforeRead();
                return content;
              },
            };
          },
          createWritable: async () => {
            let pending = '';
            return {
              write: async (data: string) => void (pending += data),
              close: async () => {
                await beforeClose();
                files.set(name, pending);
              },
            };
          },
        };
      },
      removeEntry: async (name: string) => {
        if (!files.delete(name)) throw new DOMException('', 'NotFoundError');
      },
    };
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => dir } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('gives back a saved report, and null when there is none', async () => {
    expect(await loadReportForPackage(NAME, 1)).toBeNull();
    await saveValidationReport(reportAt(2));
    expect(await loadReportForPackage(NAME, 1)).toEqual(reportAt(2));
  });

  it('deletes a report older than the package, with its mirror', async () => {
    await saveValidationReport(reportAt(1));
    publishLatestReport(reportAt(1));
    expect(await loadReportForPackage(NAME, 2)).toBeNull();
    expect(files.has(PATH)).toBe(false);
    expect(localStorage.getItem(MIRROR)).toBeNull();
  });

  it('treats an empty report file as not validated, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    files.set(PATH, '');
    expect(await loadReportForPackage(NAME, 1)).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('passes other failures on, and still runs the next operation', async () => {
    files.set(PATH, '{}');
    beforeRead = async () => {
      throw new DOMException('', 'NotReadableError');
    };
    await expect(loadReportForPackage(NAME, 1)).rejects.toThrow(DOMException);
    beforeRead = async () => {};
    await saveValidationReport(reportAt(2));
    expect(await loadReportForPackage(NAME, 1)).toEqual(reportAt(2));
  });

  it('a load during a save waits for the whole report', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { opened, open } = gate();
    beforeClose = () => opened;
    const saving = saveValidationReport(reportAt(2));
    await settle();
    expect(files.get(PATH)).toBe(''); // the window the load must not see
    const loading = loadReportForPackage(NAME, 1);
    await settle();
    open();
    await saving;
    expect(await loading).toEqual(reportAt(2));
    expect(warn).not.toHaveBeenCalled();
  });

  it('dropping an old report leaves one saved meanwhile', async () => {
    await saveValidationReport(reportAt(1));
    const { opened, open } = gate();
    beforeRead = () => opened;
    const loading = loadReportForPackage(NAME, 2);
    await settle();
    const saving = saveValidationReport(reportAt(3)).then(() =>
      publishLatestReport(reportAt(3)),
    );
    await settle();
    open();
    await Promise.all([loading, saving]);
    expect(JSON.parse(files.get(PATH) ?? 'null')).toEqual(reportAt(3));
    expect(JSON.parse(localStorage.getItem(MIRROR) ?? 'null')).toEqual(
      reportAt(3),
    );
  });
});

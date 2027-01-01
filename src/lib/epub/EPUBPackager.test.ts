/**
 * EPUB Packaging Tests
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EPUBPackager } from './EPUBPackager.js';
import type { WorkspaceFile, PackageOptions, EPUBMetadata } from './EPUBPackager.js';
import { createVitestMockFileStorage } from '../test/mocks/file-storage-vitest.mock.js';

// Mock the ZIP modules
vi.mock('../zip/index.js', () => ({
  ZipWriter: vi.fn(() => ({
    addFile: vi.fn(),
    buildBlob: vi.fn(() => Promise.resolve(new Blob(['mock-zip'], { type: 'application/zip' }))),
  })),
  downloadBlob: vi.fn(),
}));

// Mock the FileStorageAPI singleton
const mockFileStorageInstance = createVitestMockFileStorage();
vi.mock('../storage/index.ts', () => ({
  FileStorageAPI: {
    getInstance: vi.fn(() => mockFileStorageInstance),
  },
}));

// Mock OPFUtils to avoid happy-dom namespace parsing issues
vi.mock('./opf-utils.js', async importOriginal => ({
  ...(await importOriginal<typeof import('./opf-utils.js')>()),
  OPFUtils: {
    parseOPFMetadata: vi.fn(() => ({
      title: 'Test Book',
      author: 'Test Author',
      language: 'en',
      identifier: 'test-book-123',
      publisher: 'Test Publisher',
      date: '2024-01-01',
    })),
    validateXML: vi.fn(() => ({ isValid: true })),
    parseContainerXml: vi.fn(() => ({ rootfilePath: 'OEBPS/content.opf' })),
    parseRootfilePath: vi.fn(() => 'OEBPS/content.opf'),
  },
  creatorName: (c: any) => (typeof c === 'string' ? c : (c?.name ?? '')),
  DEFAULT_FILENAME_TEMPLATE: '<title>-<author>-<date>',
}));

describe('EPUBPackager', () => {
  let packager: EPUBPackager;
  let mockStorage: ReturnType<typeof createVitestMockFileStorage>;

  beforeEach(async () => {
    // Reset all mocks
    vi.clearAllMocks();

    // The mockFileStorageInstance is already available via the module mock
    mockStorage = mockFileStorageInstance;
    packager = new EPUBPackager();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('packageEPUB', () => {
    const mockWorkspaceId = 'test-workspace';

    const mockValidFiles: WorkspaceFile[] = [
      {
        path: 'mimetype',
        content: new TextEncoder().encode('application/epub+zip').buffer as ArrayBuffer,
        size: 20,
        mimeType: 'application/epub+zip',
      },
      {
        path: 'META-INF/container.xml',
        content: new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
	<rootfiles>
		<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
	</rootfiles>
</container>`).buffer as ArrayBuffer,
        size: 200,
        mimeType: 'application/xml',
      },
      {
        path: 'OEBPS/content.opf',
        content: new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
	<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
		<dc:title>Test Book</dc:title>
		<dc:creator>Test Author</dc:creator>
		<dc:language>en</dc:language>
		<dc:identifier id="uid">test-book-123</dc:identifier>
		<dc:publisher>Test Publisher</dc:publisher>
		<dc:date>2024-01-01</dc:date>
	</metadata>
</package>`).buffer as ArrayBuffer,
        size: 400,
        mimeType: 'application/oebps-package+xml',
      },
    ];

    beforeEach(() => {
      // Setup default mock behavior
      mockStorage.listFiles.mockResolvedValue(mockValidFiles.map(f => f.path));
      mockValidFiles.forEach(file => {
        mockStorage.readFile.mockResolvedValueOnce(file.content);
      });
    });

    it('should successfully package a valid EPUB workspace', async () => {
      const result = await packager.packageEPUB(mockWorkspaceId);

      expect(result.success).toBe(true);
      expect(result.blob).toBeInstanceOf(Blob);
      expect(result.filename).toMatch(/^Test-Book-\d{4}-\d{2}-\d{2}\.epub$/);
      expect(result.fileCount).toBe(3);
      expect(result.totalSize).toBe(708);
      expect(result.processingTime).toBeGreaterThan(0);
    });

    it('should persist the packaged epub to the publish output directory', async () => {
      const result = await packager.packageEPUB(mockWorkspaceId);

      expect(result.success).toBe(true);
      expect(result.filename).toBeDefined();

      // The packaged epub is written to the shared, reserved 'publish' workspace
      // under its generated filename, so the Publish view (and later the plugin)
      // can list and act on it.
      expect(mockStorage.writeFile).toHaveBeenCalledWith('publish', result.filename, result.blob);
    });

    it('should handle empty workspace', async () => {
      mockStorage.listFiles.mockResolvedValue([]);

      const result = await packager.packageEPUB(mockWorkspaceId);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Workspace is empty');
    });

    it('should handle missing container.xml', async () => {
      const filesWithoutContainer = mockValidFiles.filter(f => f.path !== 'META-INF/container.xml');
      mockStorage.listFiles.mockResolvedValue(filesWithoutContainer.map(f => f.path));
      filesWithoutContainer.forEach(file => {
        mockStorage.readFile.mockResolvedValueOnce(file.content);
      });

      const result = await packager.packageEPUB(mockWorkspaceId);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Missing META-INF/container.xml file - invalid EPUB structure');
    });

    it('should handle missing OPF file', async () => {
      const filesWithoutOPF = mockValidFiles.filter(f => f.path !== 'OEBPS/content.opf');
      mockStorage.listFiles.mockResolvedValue(filesWithoutOPF.map(f => f.path));
      filesWithoutOPF.forEach(file => {
        mockStorage.readFile.mockResolvedValueOnce(file.content);
      });

      const result = await packager.packageEPUB(mockWorkspaceId);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Missing OPF file at path: OEBPS/content.opf');
    });

    it('should call progress callback during packaging', async () => {
      const progressCallback = vi.fn();
      const options: PackageOptions = { progressCallback };

      await packager.packageEPUB(mockWorkspaceId, options);

      expect(progressCallback).toHaveBeenCalledWith(expect.objectContaining({ phase: 'reading' }));
      expect(progressCallback).toHaveBeenCalledWith(
        expect.objectContaining({ phase: 'compressing' })
      );
      expect(progressCallback).toHaveBeenCalledWith(expect.objectContaining({ phase: 'writing' }));
      expect(progressCallback).toHaveBeenCalledWith(expect.objectContaining({ phase: 'complete' }));
    });

    const spyCollect = () =>
      vi
        .spyOn(
          (
            packager as unknown as {
              sourceManager: { collectSourceFiles: (ws: string) => Promise<unknown> };
            }
          ).sourceManager,
          'collectSourceFiles'
        )
        .mockResolvedValue({
          files: [
            {
              path: 'SOURCE/settings.json',
              content: new TextEncoder().encode('{}').buffer as ArrayBuffer,
            },
            {
              path: 'SOURCE/text/chapter01.txt',
              content: new TextEncoder().encode('# One').buffer as ArrayBuffer,
            },
          ],
          skipped: [],
        });

    it('includes the source as SOURCE/ files, a README and a package link', async () => {
      mockStorage.listFiles.mockResolvedValue([
        ...mockValidFiles.map(f => f.path),
        'SOURCE/settings.json',
        'SOURCE/text/chapter01.txt',
      ]);
      const sourceSpy = spyCollect();

      const files = await packager.readWorkspaceFiles(mockWorkspaceId);
      const paths = files.map(f => f.path);

      expect(sourceSpy).toHaveBeenCalledWith(mockWorkspaceId);
      expect(paths).toEqual(
        expect.arrayContaining([
          'SOURCE/settings.json',
          'SOURCE/text/chapter01.txt',
          'SOURCE/README.txt',
        ])
      );
      expect(paths).not.toContain('SEED.zip');

      const readme = new TextDecoder().decode(
        files.find(f => f.path === 'SOURCE/README.txt')!.content
      );
      expect(readme).toContain('text/ - ');
      expect(readme).not.toContain('extensions/ - ');

      const opf = new TextDecoder().decode(
        files.find(f => f.path === 'OEBPS/content.opf')!.content
      );
      expect(opf).toContain('rel="seedhtml:source"');
      expect(opf).toContain('href="../SOURCE/README.txt"');
      expect(opf).toContain('seedhtml: https://readitinabook.com/vocab/#');
    });

    it('leaves out the source, README and link when includeSource is false', async () => {
      mockStorage.listFiles.mockResolvedValue([
        ...mockValidFiles.map(f => f.path),
        'SOURCE/settings.json',
      ]);
      const sourceSpy = spyCollect();

      const files = await packager.readWorkspaceFiles(mockWorkspaceId, { includeSource: false });

      expect(sourceSpy).not.toHaveBeenCalled();
      expect(files.some(f => f.path.startsWith('SOURCE/'))).toBe(false);
      const opf = new TextDecoder().decode(
        files.find(f => f.path === 'OEBPS/content.opf')!.content
      );
      expect(opf).not.toContain('seedhtml:source');
    });

    it('never packages the app-internal .workspace-metadata.json', async () => {
      mockStorage.listFiles.mockResolvedValue([
        ...mockValidFiles.map(f => f.path),
        '.workspace-metadata.json',
      ]);

      const files = await packager.readWorkspaceFiles(mockWorkspaceId);

      // Workspace state is the app's, not the book's (settings.service.ts
      // documents that it must not travel) — but stray book-area files DO
      // travel: the sweep is deliberately lossless for author files.
      expect(files.some(f => f.path === '.workspace-metadata.json')).toBe(false);
      expect(mockStorage.readFile).not.toHaveBeenCalledWith(
        mockWorkspaceId,
        '.workspace-metadata.json'
      );
    });

    describe('when a file cannot be read', () => {
      const all = ['SOURCE/settings.json', 'SOURCE/text/chapter01.txt', 'SEED.html'];

      it.each(['META-INF/container.xml', 'SOURCE/text/chapter01.txt', 'SEED.html'])(
        'stops, names %s and keeps no package',
        async bad => {
          mockStorage.listWorkspaces.mockResolvedValue([mockWorkspaceId]);
          mockStorage.listFiles.mockResolvedValue([...mockValidFiles.map(f => f.path), ...all]);
          mockStorage.readFile.mockReset();
          mockStorage.readFile.mockImplementation(async (_id: string, path: string) => {
            if (path === bad) throw new Error('timed out');
            return mockValidFiles.find(f => f.path === path)?.content ?? new ArrayBuffer(2);
          });

          const result = await packager.packageEPUB(mockWorkspaceId, { includeSeedHtml: true });
          mockStorage.readFile.mockReset();

          expect(result.success).toBe(false);
          expect(result.error).toBe(`The book was not packaged: ${bad} could not be read.`);
          expect(mockStorage.writeFile).not.toHaveBeenCalled();
        }
      );
    });

    it('does not persist to the publish dir when persistToPublish is false', async () => {
      const result = await packager.packageEPUB(mockWorkspaceId, { persistToPublish: false });

      expect(result.success).toBe(true);
      expect(result.blob).toBeInstanceOf(Blob);
      expect(mockStorage.writeFile).not.toHaveBeenCalledWith(
        'publish',
        expect.anything(),
        expect.anything()
      );
    });
  });

  describe('optimizeCompression', () => {
    it('should not compress mimetype file', () => {
      const result = packager.optimizeCompression('mimetype', new ArrayBuffer(0));
      expect(result.method).toBe(0x00);
      expect(result.reason).toBe('EPUB compliance requirement');
    });

    it('should not compress already compressed formats', () => {
      const formats = ['jpg', 'jpeg', 'png', 'gif', 'mp3', 'mp4', 'webp'];

      formats.forEach(ext => {
        const result = packager.optimizeCompression(`test.${ext}`, new ArrayBuffer(0));
        expect(result.method).toBe(0x00);
        expect(result.reason).toBe('Already compressed format');
      });
    });

    it('should compress text-based formats', () => {
      const formats = ['html', 'xhtml', 'xml', 'css', 'js', 'txt', 'opf', 'ncx'];

      formats.forEach(ext => {
        const result = packager.optimizeCompression(`test.${ext}`, new ArrayBuffer(0));
        expect(result.method).toBe(0x08);
        expect(result.reason).toBe('Text-based content compresses well');
      });
    });

    it('deflates a .zip, so no stored ZIP sits inside the book', () => {
      expect(
        packager.optimizeCompression('OEBPS/downloads/data.zip', new ArrayBuffer(0)).method
      ).toBe(0x08);
    });

    it('should compress unknown formats by default', () => {
      const result = packager.optimizeCompression('test.unknown', new ArrayBuffer(0));
      expect(result.method).toBe(0x08);
      expect(result.reason).toBe('Default compression');
    });
  });

  describe('generateFilename', () => {
    it('should generate filename with title, author, and date', () => {
      const metadata: EPUBMetadata = {
        title: 'Test Book',
        creator: [{ name: 'Test Author', roles: [] }],
        language: ['en'],
        identifier: 'test-123',
      };

      const filename = packager.generateFilename(metadata);
      expect(filename).toMatch(/^Test-Book-Test-Author-\d{4}-\d{2}-\d{2}\.epub$/);
    });

    it('should generate filename without author', () => {
      const metadata: EPUBMetadata = {
        title: 'Test Book',
        language: ['en'],
        identifier: 'test-123',
      };

      const filename = packager.generateFilename(metadata);
      expect(filename).toMatch(/^Test-Book-\d{4}-\d{2}-\d{2}\.epub$/);
    });

    it('should sanitize invalid characters', () => {
      const metadata: EPUBMetadata = {
        title: 'Test<>Book:|?*',
        creator: [{ name: 'Test/\\Author', roles: [] }],
        language: ['en'],
        identifier: 'test-123',
      };

      const filename = packager.generateFilename(metadata);
      expect(filename).toMatch(/^Test-Book-Test-Author-\d{4}-\d{2}-\d{2}\.epub$/);
    });

    it('should slug URL-hostile characters while keeping letters in any script', () => {
      const metadata: EPUBMetadata = {
        title: '100% Pure — Café & Кофе ქართული',
        creator: [{ name: "Seán O'Brien", roles: [] }],
        language: ['en'],
        identifier: 'test-123',
        date: '1999-12-31',
      };

      const filename = packager.generateFilename(metadata);
      expect(filename).toBe('100-Pure-Café-Кофе-ქართული-Seán-OBrien-1999-12-31.epub');
    });

    it('should keep mid-token dots (SEED.html-style titles) and stay space-free', () => {
      const metadata: EPUBMetadata = {
        title: 'SEED.html User Manual',
        creator: [{ name: 'Stewart Haines', roles: [] }],
        language: ['en'],
        identifier: 'test-123',
        date: '2026-06-20',
      };

      const filename = packager.generateFilename(metadata);
      expect(filename).toBe('SEED.html-User-Manual-Stewart-Haines-2026-06-20.epub');
    });

    it('should use the publication date (dc:date) when present', () => {
      const metadata: EPUBMetadata = {
        title: 'Test Book',
        creator: [{ name: 'Test Author', roles: [] }],
        language: ['en'],
        identifier: 'test-123',
        date: '1999-12-31',
      };

      const filename = packager.generateFilename(metadata);
      expect(filename).toBe('Test-Book-Test-Author-1999-12-31.epub');
    });

    it('should take the date portion of a full dc:date timestamp', () => {
      const metadata: EPUBMetadata = {
        title: 'Test Book',
        language: ['en'],
        identifier: 'test-123',
        date: '2010-06-15T09:30:00Z',
      };

      const filename = packager.generateFilename(metadata);
      expect(filename).toBe('Test-Book-2010-06-15.epub');
    });

    it('should apply a custom filename template', () => {
      const metadata: EPUBMetadata = {
        title: 'Test Book',
        creator: [{ name: 'Test Author', roles: [] }],
        language: ['en'],
        identifier: 'test-123',
        date: '1999-12-31',
      };

      const filename = packager.generateFilename(metadata, '<author>_<title>_<date>');
      expect(filename).toBe('Test-Author_Test-Book_1999-12-31.epub');
    });

    it('should collapse separators left by an empty token in a custom template', () => {
      const metadata: EPUBMetadata = {
        title: 'Test Book',
        language: ['en'],
        identifier: 'test-123',
        date: '1999-12-31',
      };

      // No author → the orphaned separators around <author> collapse, and the
      // hyphens inside the date are preserved — in both template styles.
      const spaced = packager.generateFilename(metadata, '<title> - <author> - <date>');
      expect(spaced).toBe('Test-Book - 1999-12-31.epub');
      const hyphenated = packager.generateFilename(metadata, '<title>-<author>-<date>');
      expect(hyphenated).toBe('Test-Book-1999-12-31.epub');
    });

    it('should trim a trailing separator when the final token is empty', () => {
      const metadata: EPUBMetadata = {
        title: 'Test Book',
        language: ['en'],
        identifier: 'test-123',
        date: '1999-12-31',
      };

      const filename = packager.generateFilename(metadata, '<title> - <date> - <author>');
      expect(filename).toBe('Test-Book - 1999-12-31.epub');
    });
  });

  // Note: parseRootfilePath tests moved to opf-utils.test.ts
  // This method is now a static method on OPFUtils class

  // Note: parseOPFMetadata tests moved to opf-utils.test.ts
  // This method is now a static method on OPFUtils class

  describe('downloadEPUB', () => {
    it('should call downloadBlob utility', async () => {
      const { downloadBlob } = await import('../zip/index.js');
      const blob = new Blob(['test'], { type: 'application/epub+zip' });
      const filename = 'test.epub';

      packager.downloadEPUB(blob, filename);

      expect(downloadBlob).toHaveBeenCalledWith(blob, filename);
    });
  });
});

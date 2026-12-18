import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EPUBUnpacker } from './EPUBUnpacker.js';
import { SourceManager } from '../source/index.js';
import type { ZipEntry } from '../zip/types.js';
import { createVitestMockFileStorage } from '../test/mocks/file-storage-vitest.mock.js';

// Create a singleton mock instance for consistent access across tests
const mockFileStorageInstance = createVitestMockFileStorage();

// Mock the FileStorageAPI
vi.mock('../storage/index.js', () => ({
  FileStorageAPI: {
    getInstance: vi.fn(() => mockFileStorageInstance),
  },
}));

// Mock the ZIP library to avoid DecompressionStream issues in happy-dom
vi.mock('../zip/index.js', () => ({
  Zip: vi.fn(),
}));

// Helper to create mock ZIP entries
const createMockZipEntry = (
  fileName: string,
  content: string,
  compressionMethod = 0x00
): ZipEntry => ({
  signature: 'PK\\x03\\x04',
  version: 20,
  generalPurpose: 0,
  compressionMethod,
  lastModifiedTime: 0,
  lastModifiedDate: 0,
  crc: 0,
  compressedSize: content.length,
  uncompressedSize: content.length,
  fileNameLength: fileName.length,
  fileName,
  extraLength: 0,
  extra: '',
  startsAt: 0,
  extract: vi.fn().mockResolvedValue(new Blob([content], { type: 'text/plain' })),
});

// Helper to create mock ZIP instance
const createMockZip = (entries: ZipEntry[]) => ({
  entries,
});

describe('EPUBUnpacker', () => {
  let unpacker: EPUBUnpacker;
  let mockStorage: any;

  beforeEach(() => {
    vi.clearAllMocks();
    unpacker = new EPUBUnpacker();
    mockStorage = (unpacker as any).fileStorage;
  });

  describe('validateEPUBStructure (with mocked ZIP)', () => {
    it('should validate a proper EPUB structure', async () => {
      // Mock a valid EPUB ZIP structure
      const mockEntries = [
        createMockZipEntry('mimetype', 'application/epub+zip'),
        createMockZipEntry(
          'META-INF/container.xml',
          '<?xml version="1.0"?>\\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\\n' +
            '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\\n' +
            '</container>'
        ),
        createMockZipEntry(
          'OEBPS/content.opf',
          '<?xml version="1.0"?>\\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0">\\n' +
            '<metadata></metadata><manifest></manifest><spine></spine>\\n' +
            '</package>'
        ),
      ];

      const mockZip = createMockZip(mockEntries);

      const result = await unpacker.validateEPUBStructure(mockZip as any);

      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.rootfilePath).toBe('OEBPS/content.opf');
      expect(result.packageDirectory).toBe('OEBPS');
    });

    it('should detect invalid mimetype content', async () => {
      const mockEntries = [
        createMockZipEntry('mimetype', 'invalid/mimetype'),
        createMockZipEntry('META-INF/container.xml', '<container></container>'),
      ];

      const mockZip = createMockZip(mockEntries);
      const result = await unpacker.validateEPUBStructure(mockZip as any);

      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(error => error.includes('Invalid mimetype content'))).toBe(true);
    });

    it('should detect missing container.xml', async () => {
      const mockEntries = [
        createMockZipEntry('mimetype', 'application/epub+zip'),
        // Missing META-INF/container.xml
      ];

      const mockZip = createMockZip(mockEntries);
      const result = await unpacker.validateEPUBStructure(mockZip as any);

      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(error => error.includes('container.xml'))).toBe(true);
    });

    it('should detect missing mimetype file', async () => {
      const mockEntries = [
        // Missing mimetype file
        createMockZipEntry('META-INF/container.xml', '<container></container>'),
      ];

      const mockZip = createMockZip(mockEntries);
      const result = await unpacker.validateEPUBStructure(mockZip as any);

      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(error => error.includes('Missing required mimetype file'))).toBe(
        true
      );
    });
  });

  describe('unpackEPUB (with mocked ZIP)', () => {
    it('should successfully unpack a valid EPUB', async () => {
      // Create a mock file
      const mockFile = new File(['mock epub data'], 'test.epub', { type: 'application/epub+zip' });

      // Mock valid EPUB structure
      const mockEntries = [
        createMockZipEntry('mimetype', 'application/epub+zip'),
        createMockZipEntry(
          'META-INF/container.xml',
          '<?xml version="1.0"?>\\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\\n' +
            '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\\n' +
            '</container>'
        ),
        createMockZipEntry('OEBPS/content.opf', '<package></package>'),
        createMockZipEntry('OEBPS/chapter1.xhtml', '<html><body>Chapter 1</body></html>'),
      ];

      const mockZip = createMockZip(mockEntries);
      const { Zip } = await import('../zip/index.js');
      (Zip as any).mockReturnValue(mockZip);

      mockStorage.writeFile.mockResolvedValue(true);
      mockStorage.createWorkspace.mockResolvedValue(true);

      const result = await unpacker.unpackEPUB(mockFile, 'test-workspace');

      expect(result.success).toBe(true);
      expect(result.extractedFiles).toBeDefined();
      expect(result.extractedFiles!.length).toBeGreaterThan(0);
      expect(result.workspaceId).toBe('test-workspace');
    });

    it('should handle invalid EPUB structure', async () => {
      const mockFile = new File(['mock epub data'], 'test.epub', { type: 'application/epub+zip' });

      // Mock invalid EPUB structure (missing mimetype)
      const mockEntries = [createMockZipEntry('some-file.txt', 'content')];

      const mockZip = createMockZip(mockEntries);
      const { Zip } = await import('../zip/index.js');
      (Zip as any).mockReturnValue(mockZip);

      mockStorage.writeFile.mockResolvedValue(true);
      mockStorage.createWorkspace.mockResolvedValue(true);

      const result = await unpacker.unpackEPUB(mockFile, 'test-workspace');

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error).toContain('Invalid EPUB structure');
    });

    // The editor-source archive is named SEED.zip for new EPUBs but older EPUBs
    // carry the legacy SOURCE.zip — both must be detected, handed to the source
    // manager for extraction, and NOT written as a regular workspace file.
    it.each(['SEED.zip', 'SOURCE.zip'])(
      'detects and extracts the editor-source archive named %s',
      async archiveName => {
        const extractSpy = vi
          .spyOn(SourceManager.prototype, 'extractSourceZip')
          .mockResolvedValue({ written: [], skipped: [] });

        const mockFile = new File(['mock epub data'], 'test.epub', {
          type: 'application/epub+zip',
        });
        const mockEntries = [
          createMockZipEntry('mimetype', 'application/epub+zip'),
          createMockZipEntry(
            'META-INF/container.xml',
            '<?xml version="1.0"?>\\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\\n' +
              '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\\n' +
              '</container>'
          ),
          createMockZipEntry('OEBPS/content.opf', '<package></package>'),
          createMockZipEntry(archiveName, 'archive-bytes'),
        ];

        const mockZip = createMockZip(mockEntries);
        const { Zip } = await import('../zip/index.js');
        (Zip as any).mockReturnValue(mockZip);

        mockStorage.writeFile.mockResolvedValue(true);
        mockStorage.createWorkspace.mockResolvedValue(true);

        const result = await unpacker.unpackEPUB(mockFile, 'test-workspace');

        expect(result.success).toBe(true);
        // The archive was detected and routed to the source manager…
        expect(extractSpy).toHaveBeenCalledTimes(1);
        // …and not written verbatim as a regular workspace file.
        const wroteArchiveVerbatim = mockStorage.writeFile.mock.calls.some(
          (call: any[]) => call[1] === archiveName
        );
        expect(wroteArchiveVerbatim).toBe(false);

        extractSpy.mockRestore();
      }
    );

    it('should initialize storage if not already initialized', async () => {
      const mockFile = new File(['mock epub data'], 'test.epub', { type: 'application/epub+zip' });

      // Mock valid EPUB structure
      const mockEntries = [
        createMockZipEntry('mimetype', 'application/epub+zip'),
        createMockZipEntry(
          'META-INF/container.xml',
          '<?xml version="1.0"?>\\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\\n' +
            '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\\n' +
            '</container>'
        ),
        createMockZipEntry('OEBPS/content.opf', '<package></package>'),
      ];

      const mockZip = createMockZip(mockEntries);
      const { Zip } = await import('../zip/index.js');
      (Zip as any).mockReturnValue(mockZip);

      mockStorage.isInitialized.mockReturnValue(false);
      mockStorage.init.mockResolvedValue(true);
      mockStorage.writeFile.mockResolvedValue(true);
      mockStorage.createWorkspace.mockResolvedValue(true);

      await unpacker.unpackEPUB(mockFile, 'test-workspace');

      expect(mockStorage.init).toHaveBeenCalled();
    });
  });

  describe('analyzeEPUB (with mocked ZIP)', () => {
    it('should analyze EPUB without extracting', async () => {
      const mockFile = new File(['mock epub data'], 'test.epub', { type: 'application/epub+zip' });

      // Mock valid EPUB structure
      const mockEntries = [
        createMockZipEntry('mimetype', 'application/epub+zip'),
        createMockZipEntry(
          'META-INF/container.xml',
          '<?xml version="1.0"?>\\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\\n' +
            '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\\n' +
            '</container>'
        ),
        createMockZipEntry('OEBPS/content.opf', '<package></package>'),
        createMockZipEntry('OEBPS/chapter1.xhtml', '<html><body>Chapter 1</body></html>'),
      ];

      const mockZip = createMockZip(mockEntries);
      const { Zip } = await import('../zip/index.js');
      (Zip as any).mockReturnValue(mockZip);

      const result = await unpacker.analyzeEPUB(mockFile);

      expect(result.isValid).toBe(true);
      expect(result.validation).toBeDefined();
      expect(result.fileCount).toBeGreaterThan(0);
      expect(result.fileList).toBeDefined();
      expect(result.totalSize).toBeGreaterThan(0);
      // Should not call storage methods for analysis
      expect(mockStorage.writeFile).not.toHaveBeenCalled();
    });

    it('should handle analysis errors', async () => {
      const mockFile = new File(['mock epub data'], 'test.epub', { type: 'application/epub+zip' });

      // Mock invalid EPUB structure
      const mockEntries = [
        createMockZipEntry('mimetype', 'invalid/mimetype'), // Invalid mimetype
      ];

      const mockZip = createMockZip(mockEntries);
      const { Zip } = await import('../zip/index.js');
      (Zip as any).mockReturnValue(mockZip);

      const result = await unpacker.analyzeEPUB(mockFile);

      expect(result.isValid).toBe(false);
      expect(result.validation.errors.length).toBeGreaterThan(0);
    });
  });

  describe('the book source on import', () => {
    const CONTAINER =
      '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
      '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
    const OPF_WITH_LINK =
      '<?xml version="1.0" encoding="utf-8"?>\n<package version="3.0" xmlns="http://www.idpf.org/2007/opf" unique-identifier="id">' +
      '<metadata><link rel="seedhtml:source" href="../SOURCE/README.txt" media-type="text/plain"/></metadata>' +
      '<manifest/><spine/></package>';

    const unpackWith = async (extra: ZipEntry[], opf = '<package></package>') => {
      const { Zip } = await import('../zip/index.js');
      (Zip as any).mockReturnValue(
        createMockZip([
          createMockZipEntry('mimetype', 'application/epub+zip'),
          createMockZipEntry('META-INF/container.xml', CONTAINER),
          createMockZipEntry('OEBPS/content.opf', opf),
          ...extra,
        ])
      );
      mockStorage.writeFile.mockResolvedValue(true);
      mockStorage.writeTextFile.mockResolvedValue(true);
      mockStorage.createWorkspace.mockResolvedValue(true);
      const file = new File(['epub'], 'book.epub', { type: 'application/epub+zip' });
      return unpacker.unpackEPUB(file, 'ws');
    };

    const writtenPaths = () => [
      ...mockStorage.writeFile.mock.calls.map((c: any[]) => c[1]),
      ...mockStorage.writeTextFile.mock.calls.map((c: any[]) => c[1]),
    ];

    it('hands a SOURCE/ folder to the source manager, not the generic write', async () => {
      const importSpy = vi
        .spyOn(SourceManager.prototype, 'importSourceEntries')
        .mockResolvedValue({ written: ['SOURCE/settings.json'], skipped: [] });

      const result = await unpackWith([
        createMockZipEntry('SOURCE/settings.json', '{}'),
        createMockZipEntry('SOURCE/text/ch.txt', 'text'),
      ]);

      expect(result.success).toBe(true);
      expect(importSpy).toHaveBeenCalledTimes(1);
      expect(importSpy.mock.calls[0][1].map(e => e.name)).toEqual([
        'SOURCE/settings.json',
        'SOURCE/text/ch.txt',
      ]);
      expect(writtenPaths().some((p: string) => p.startsWith('SOURCE/'))).toBe(false);
      importSpy.mockRestore();
    });

    it('skips aliased spellings of SOURCE/ paths', async () => {
      const importSpy = vi
        .spyOn(SourceManager.prototype, 'importSourceEntries')
        .mockResolvedValue({ written: [], skipped: [] });

      await unpackWith([
        createMockZipEntry('SOURCE/settings.json', '{}'),
        createMockZipEntry('SOURCE//settings.json', 'evil'),
        createMockZipEntry('./SOURCE/scripts/x.js', 'evil'),
        createMockZipEntry('SOURCE\\scripts\\y.js', 'evil'),
      ]);

      expect(importSpy.mock.calls[0][1].map(e => e.name)).toEqual(['SOURCE/settings.json']);
      expect(writtenPaths()).not.toContain('SOURCE//settings.json');
      expect(writtenPaths()).not.toContain('./SOURCE/scripts/x.js');
      expect(writtenPaths()).not.toContain('SOURCE\\scripts\\y.js');
      importSpy.mockRestore();
    });

    it('takes an archive only at the container root', async () => {
      const extractSpy = vi
        .spyOn(SourceManager.prototype, 'extractSourceZip')
        .mockResolvedValue({ written: [], skipped: [] });

      await unpackWith([createMockZipEntry('OEBPS/downloads/SOURCE.zip', 'a download')]);

      expect(extractSpy).not.toHaveBeenCalled();
      expect(writtenPaths()).toContain('OEBPS/downloads/SOURCE.zip');
      extractSpy.mockRestore();
    });

    it('prefers the folder when a book carries both', async () => {
      const importSpy = vi
        .spyOn(SourceManager.prototype, 'importSourceEntries')
        .mockResolvedValue({ written: [], skipped: [] });
      const extractSpy = vi
        .spyOn(SourceManager.prototype, 'extractSourceZip')
        .mockResolvedValue({ written: [], skipped: [] });

      const result = await unpackWith([
        createMockZipEntry('SOURCE/settings.json', '{}'),
        createMockZipEntry('SEED.zip', 'archive'),
      ]);

      expect(importSpy).toHaveBeenCalledTimes(1);
      expect(extractSpy).not.toHaveBeenCalled();
      expect(result.success).toBe(true);
      importSpy.mockRestore();
      extractSpy.mockRestore();
    });

    it('removes the source link from the stored package document', async () => {
      await unpackWith([], OPF_WITH_LINK);

      const opfWrite = mockStorage.writeTextFile.mock.calls.find(
        (c: any[]) => c[1] === 'OEBPS/content.opf'
      );
      expect(opfWrite).toBeDefined();
      expect(opfWrite[2]).not.toContain('seedhtml:source');
      expect(opfWrite[2]).toContain('<spine');
    });
  });
});

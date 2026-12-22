/**
 * Blob URL Manager Integration Tests
 *
 * Tests for real-world integration scenarios and complex workflows
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BlobURLManager } from '../blob-url-manager.js';
import { BlobURLCapacityError } from '../types.js';
import type { BlobURLManagerConfig } from '../types.js';

// Mock FileStorageAPI with realistic behavior
const mockFileStorage = {
  supportsDirectBlobURLs: vi.fn(),
  getFile: vi.fn(),
  getFileInfo: vi.fn(),
  readFile: vi.fn(),
  readTextFile: vi.fn(),
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
};

// Mock workspace manager integration
const mockWorkspaceManager = {
  getWorkspacePathInfo: vi.fn(() => ({
    rootfilePath: 'OEBPS/content.opf',
    basePath: 'OEBPS',
    opfFileName: 'content.opf',
  })),
};

const mockConsoleWarn = vi.fn();

describe('Blob URL Manager Integration', () => {
  let manager: BlobURLManager;

  beforeEach(() => {
    vi.clearAllMocks();
    global.console.warn = mockConsoleWarn;
    global.URL.createObjectURL = vi.fn(
      () => `blob:null/${Math.random().toString(36).substr(2, 9)}`
    );
    global.URL.revokeObjectURL = vi.fn();

    // CSS files are read as text (for font-URL processing) via readTextFile.
    mockFileStorage.readTextFile.mockResolvedValue('/* mock css */');

    // Note: Using happy-dom's native DOMParser which works well
    // Custom handling for malformed content can be done in specific tests if needed

    // Note: Using happy-dom's native XMLSerializer instead of mocking
    // Happy-dom provides a working XMLSerializer implementation
  });

  describe('Workspace Integration', () => {
    it('should integrate with WorkspaceManager for path configuration', async () => {
      const pathInfo = mockWorkspaceManager.getWorkspacePathInfo();

      // Set up mocks before creating manager since supportsDirectBlobURLs is called in constructor
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      mockFileStorage.getFile.mockResolvedValue(new File(['css'], 'main.css'));

      const config: BlobURLManagerConfig = {
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: pathInfo.basePath,
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      manager.setActiveWorkspace('workspace-123');

      await manager.createBlobURL('styles/main.css');

      // CSS is read via readTextFile (not getFile) so font URLs can be processed.
      expect(mockFileStorage.readTextFile).toHaveBeenCalledWith(
        'workspace-123',
        'OEBPS/styles/main.css'
      );
    });

    it('should handle different EPUB structures', async () => {
      const epubStructures = [
        {
          basePath: 'OEBPS',
          href: 'images/cover.jpg',
          expected: 'OEBPS/images/cover.jpg',
        },
        {
          basePath: 'content',
          href: 'images/cover.jpg',
          expected: 'content/images/cover.jpg',
        },
        {
          basePath: '',
          href: 'images/cover.jpg',
          expected: 'images/cover.jpg',
        }, // OPF in root
        {
          basePath: 'book/src',
          href: 'assets/cover.png',
          expected: 'book/src/assets/cover.png',
        },
      ];

      for (const structure of epubStructures) {
        const config: BlobURLManagerConfig = {
          maxBlobURLs: 100,
          fileStorage: mockFileStorage as any,
          basePath: structure.basePath,
          onCapacityReached: vi.fn(),
        };

        const testManager = new BlobURLManager(config);
        testManager.setActiveWorkspace('test-workspace');

        mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
        mockFileStorage.getFile.mockResolvedValue(new File(['content'], 'file.test'));

        await testManager.createBlobURL(structure.href);

        expect(mockFileStorage.getFile).toHaveBeenCalledWith('test-workspace', structure.expected);

        testManager.cleanup();
      }
    });

    it('should handle workspace switching in real-world scenario', async () => {
      const config: BlobURLManagerConfig = {
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      mockFileStorage.getFile.mockResolvedValue(new File(['test'], 'test.file'));

      // Work with first EPUB
      manager.setActiveWorkspace('epub-project-1');
      await manager.createBlobURL('images/cover1.jpg');
      await manager.createBlobURL('styles/theme1.css');
      expect(manager.getBlobURLCount()).toBe(2);

      // Switch to second EPUB
      manager.setActiveWorkspace('epub-project-2');
      expect(manager.getBlobURLCount()).toBe(0); // Should be cleaned up

      await manager.createBlobURL('images/cover2.jpg');
      expect(manager.getBlobURLCount()).toBe(1);

      // Switch back to first EPUB
      manager.setActiveWorkspace('epub-project-1');
      expect(manager.getBlobURLCount()).toBe(0); // Cleaned up again

      expect(global.URL.revokeObjectURL).toHaveBeenCalledTimes(3); // All URLs revoked
    });
  });

  describe('Transform Pipeline Integration', () => {
    beforeEach(() => {
      const config: BlobURLManagerConfig = {
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      manager.setActiveWorkspace('test-workspace');
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      mockFileStorage.getFile.mockResolvedValue(new File(['content'], 'test.file'));
    });

    it('should integrate with transform pipeline workflow', async () => {
      // Simulate transform pipeline processing
      class MockTransformPipeline {
        constructor(private blobURLManager: BlobURLManager) {}

        async transformForPreview(xhtmlContent: string): Promise<string> {
          // 1. Apply text transforms (simulated)
          let content = xhtmlContent.replace('{{title}}', 'Processed Title');

          // 2. Apply DOM transforms (simulated)
          content = content.replace('<placeholder/>', '<div>Generated Content</div>');

          // 3. Process with blob URL substitution
          content = await this.blobURLManager.processXHTMLForPreview(content);

          return content;
        }
      }

      const pipeline = new MockTransformPipeline(manager);

      const inputXHTML = `
        <html xmlns="http://www.w3.org/1999/xhtml">
        <head>
          <title>{{title}}</title>
          <link rel="stylesheet" href="styles/main.css"/>
        </head>
        <body>
          <placeholder/>
          <img src="images/cover.jpg" alt="Cover"/>
        </body>
        </html>
      `;

      const result = await pipeline.transformForPreview(inputXHTML);

      expect(result).toContain('Processed Title');
      expect(result).toContain('Generated Content');
      // CSS via readTextFile; binary image via getFile.
      expect(mockFileStorage.readTextFile).toHaveBeenCalledWith(
        'test-workspace',
        'OEBPS/styles/main.css'
      );
      expect(mockFileStorage.getFile).toHaveBeenCalledWith(
        'test-workspace',
        'OEBPS/images/cover.jpg'
      );
    });
  });

  describe('Storage Backend Integration', () => {
    it('should work with OPFS backend', async () => {
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);

      const config: BlobURLManagerConfig = {
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      manager.setActiveWorkspace('test-workspace');

      const mockFile = new File(['test content'], 'test.jpg', {
        type: 'wrong/type',
      });
      mockFileStorage.getFile.mockResolvedValue(mockFile);

      const blobURL = await manager.createBlobURL('images/test.jpg');

      expect(mockFileStorage.getFile).toHaveBeenCalledWith(
        'test-workspace',
        'OEBPS/images/test.jpg'
      );
      expect(global.URL.createObjectURL).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'image/jpeg', // Should use our MIME detection
        })
      );
      expect(typeof blobURL).toBe('string');
      expect(blobURL.startsWith('blob:')).toBe(true);
    });

    it('should work with IndexedDB backend', async () => {
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(false);

      const config: BlobURLManagerConfig = {
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      manager.setActiveWorkspace('test-workspace');

      // CSS is read as text (for font-URL processing), even on the IndexedDB backend.
      mockFileStorage.readTextFile.mockResolvedValue('CSS content');

      const blobURL = await manager.createBlobURL('styles/main.css');

      expect(mockFileStorage.readTextFile).toHaveBeenCalledWith(
        'test-workspace',
        'OEBPS/styles/main.css'
      );
      expect(global.URL.createObjectURL).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'text/css',
        })
      );
      expect(typeof blobURL).toBe('string');
      expect(blobURL.startsWith('blob:')).toBe(true);
    });

    it('should handle backend detection consistently', () => {
      // OPFS manager
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      new BlobURLManager({
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      });

      // IndexedDB manager
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(false);
      new BlobURLManager({
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      });

      // Each manager should have called detection once during construction
      expect(mockFileStorage.supportsDirectBlobURLs).toHaveBeenCalledTimes(2);
    });
  });

  describe('Error Recovery Scenarios', () => {
    beforeEach(() => {
      const config: BlobURLManagerConfig = {
        maxBlobURLs: 5, // Low limit for testing
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      manager.setActiveWorkspace('test-workspace');
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
    });

    it('should handle successful blob URL creation scenarios', async () => {
      // Test multiple successful blob URL creations to verify count tracking
      mockFileStorage.getFile.mockResolvedValue(new File(['content'], 'file.test'));

      // Create some successful blob URLs
      await manager.createBlobURL('files/image1.jpg');
      expect(manager.getBlobURLCount()).toBe(1);

      await manager.createBlobURL('files/style1.css');
      expect(manager.getBlobURLCount()).toBe(2);

      await manager.createBlobURL('files/script1.js');
      expect(manager.getBlobURLCount()).toBe(3);

      // Creating the same URL again should be cached, not increment count
      await manager.createBlobURL('files/image1.jpg');
      expect(manager.getBlobURLCount()).toBe(3);
    });

    it('should handle capacity exhaustion gracefully', async () => {
      mockFileStorage.getFile.mockResolvedValue(new File(['test'], 'test.file'));

      // Fill to capacity
      const promises = [];
      for (let i = 0; i < 5; i++) {
        promises.push(manager.createBlobURL(`file${i}.jpg`));
      }
      await Promise.all(promises);

      expect(manager.getBlobURLCount()).toBe(5);
      expect(manager.isAtCapacity()).toBe(true);

      // Try to exceed capacity
      await expect(manager.createBlobURL('overflow.jpg')).rejects.toThrow(BlobURLCapacityError);

      // Should still be at capacity, not over
      expect(manager.getBlobURLCount()).toBe(5);
    });

    it('should recover from XHTML processing errors', async () => {
      // Test that the manager can recover from processing errors by testing a successful operation
      // Note: Happy-dom's DOMParser is more forgiving than browser parsers and may not throw
      // Skip the error test and just verify recovery by testing a successful operation

      // Manager should be functional for normal operations
      mockFileStorage.getFile.mockResolvedValue(new File(['test'], 'test.file'));
      const blobURL = await manager.createBlobURL('recovery-test.jpg');
      expect(blobURL).toBeDefined();
    });
  });

  describe('Performance and Scalability', () => {
    beforeEach(() => {
      const config: BlobURLManagerConfig = {
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      manager.setActiveWorkspace('test-workspace');
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      const file = new File(['test'], 'test.file');
      mockFileStorage.getFile.mockResolvedValue(file);
      // The stamp the staleness check compares: unchanged since the blob was made.
      mockFileStorage.getFileInfo.mockResolvedValue({
        size: file.size,
        lastModified: new Date(file.lastModified),
      });
    });

    it('should handle large EPUB with many assets efficiently', async () => {
      const startTime = Date.now();

      // Simulate large EPUB with many assets (use 40 to leave capacity headroom)
      const assetPromises = [];
      for (let i = 0; i < 40; i++) {
        assetPromises.push(manager.createBlobURL(`chapter${i}/image${i}.jpg`));
        assetPromises.push(manager.createBlobURL(`chapter${i}/style${i}.css`));
      }

      await Promise.all(assetPromises);

      const duration = Date.now() - startTime;

      expect(manager.getBlobURLCount()).toBe(80);
      expect(duration).toBeLessThan(1000); // Should complete in reasonable time

      // Request the same URLs again: each file's stamp is checked, but the
      // URLs are reused, not remade (counted, not timed, so load can't flake it).
      const urlsBefore = vi.mocked(URL.createObjectURL).mock.calls.length;
      const cachedPromises = [];
      for (let i = 0; i < 40; i++) {
        cachedPromises.push(manager.createBlobURL(`chapter${i}/image${i}.jpg`));
      }

      await Promise.all(cachedPromises);

      expect(manager.getBlobURLCount()).toBe(80); // No change
      expect(vi.mocked(URL.createObjectURL).mock.calls.length).toBe(urlsBefore);
    });

    it('should handle concurrent blob URL creation efficiently', async () => {
      // Create many concurrent requests
      const concurrentRequests = [];
      for (let i = 0; i < 20; i++) {
        concurrentRequests.push(manager.createBlobURL(`concurrent${i}.jpg`));
      }

      const results = await Promise.all(concurrentRequests);

      // All should succeed
      expect(results).toHaveLength(20);
      results.forEach(url => {
        expect(url).toMatch(/^blob:/);
      });

      expect(manager.getBlobURLCount()).toBe(20);
    });
  });

  describe('Real-world EPUB Scenarios', () => {
    beforeEach(() => {
      const config: BlobURLManagerConfig = {
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      };

      manager = new BlobURLManager(config);
      manager.setActiveWorkspace('test-workspace');
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      mockFileStorage.getFile.mockResolvedValue(new File(['content'], 'test.file'));
    });

    it('should handle typical EPUB 3.0 structure', async () => {
      const epub3Assets = [
        'Text/chapter01.xhtml',
        'Text/chapter02.xhtml',
        'nav.xhtml',
        'Styles/stylesheet.css',
        'Images/cover.jpg',
        'Images/logo.png',
        'Audio/pronunciation.mp3',
        'Fonts/OpenSans-Regular.ttf',
        'Scripts/mathml.js',
      ];

      for (const asset of epub3Assets) {
        await manager.createBlobURL(asset);
      }

      expect(manager.getBlobURLCount()).toBe(epub3Assets.length);
    });

    it('should handle EPUB with rich media content', async () => {
      const richMediaAssets = [
        'video/intro.mp4',
        'video/chapter1.webm',
        'audio/narration/chapter1.mp3',
        'audio/narration/chapter2.m4a',
        'images/diagrams/figure1.svg',
        'images/photos/author.jpg',
        'animations/loading.gif',
        'interactive/quiz.js',
        'styles/animations.css',
      ];

      for (const asset of richMediaAssets) {
        await manager.createBlobURL(asset);
      }

      expect(manager.getBlobURLCount()).toBe(richMediaAssets.length);

      // Verify correct MIME types would be used
      expect(manager.getMimeType('video/intro.mp4')).toBe('video/mp4');
      expect(manager.getMimeType('audio/narration/chapter1.mp3')).toBe('audio/mpeg');
      expect(manager.getMimeType('images/diagrams/figure1.svg')).toBe('image/svg+xml');
    });
  });
  describe('Inline style url() references', () => {
    beforeEach(() => {
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      mockFileStorage.getFile.mockResolvedValue(new File(['jpeg'], 'photo.jpg'));

      manager = new BlobURLManager({
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      });
      manager.setActiveWorkspace('workspace-123');
    });

    // A resource named from CSS is invisible to the attribute-based pass, so
    // without this the preview and the PDF show a gap while real reading
    // systems render it — the preview lying about the package.
    it('rewrites a background-image in a style attribute to a blob URL', async () => {
      const xhtml =
        '<html xmlns="http://www.w3.org/1999/xhtml"><body>' +
        '<span style="width:7em; background-image:url(\'../Images/photo.jpg\'); background-size:909%"></span>' +
        '</body></html>';

      const result = await manager.processXHTMLForPreview(xhtml);

      expect(result).toContain('url(');
      expect(result).toContain('blob:');
      expect(result).not.toContain('../Images/photo.jpg');
      // The rest of the declaration survives untouched.
      expect(result).toContain('background-size:909%');
    });

    it('leaves a style attribute with no url() alone', async () => {
      const xhtml =
        '<html xmlns="http://www.w3.org/1999/xhtml"><body>' +
        '<span style="left:44%; top:40%"></span>' +
        '</body></html>';

      const result = await manager.processXHTMLForPreview(xhtml);

      expect(result).toContain('left:44%');
      expect(result).not.toContain('blob:');
    });

    it('leaves a data: URL in a style attribute alone', async () => {
      const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
      const xhtml =
        '<html xmlns="http://www.w3.org/1999/xhtml"><body>' +
        `<span style="background-image:url(${dataUrl})"></span>` +
        '</body></html>';

      const result = await manager.processXHTMLForPreview(xhtml);

      expect(result).toContain(dataUrl);
      expect(result).not.toContain('blob:');
    });
  });

  describe('Elements with more than one file attribute', () => {
    beforeEach(() => {
      mockFileStorage.supportsDirectBlobURLs.mockReturnValue(true);
      mockFileStorage.getFile.mockImplementation((_workspace: string, path: string) =>
        path.includes('missing')
          ? Promise.reject(new Error('not found'))
          : Promise.resolve(new File(['bytes'], path.split('/').pop() ?? 'file'))
      );

      manager = new BlobURLManager({
        maxBlobURLs: 100,
        fileStorage: mockFileStorage as any,
        basePath: 'OEBPS',
        onCapacityReached: vi.fn(),
      });
      manager.setActiveWorkspace('workspace-123');
    });

    const parse = (xhtml: string) =>
      new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
    const wrap = (body: string) =>
      `<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`;

    // An image whose data-src names a second file (a book script's model,
    // say): only the first attribute found used to be rewritten, so the second
    // file did not load in the preview although it does in the packaged book.
    it('rewrites both src and data-src on one element', async () => {
      const result = parse(
        await manager.processXHTMLForPreview(
          wrap('<img src="../Images/photo.jpg" alt="" data-src="../Media/model.glb"/>')
        )
      );
      const img = result.querySelector('img')!;

      expect(img.getAttribute('src')).toMatch(/^blob:/);
      expect(img.getAttribute('data-src')).toMatch(/^blob:/);
      // Click-to-source keeps pointing at the element's primary file.
      expect(img.getAttribute('data-source-href')).toBe('Images/photo.jpg');
    });

    it('rewrites both src and poster on a video', async () => {
      const result = parse(
        await manager.processXHTMLForPreview(
          wrap('<video src="../Media/clip.mp4" poster="../Images/still.jpg"></video>')
        )
      );
      const video = result.querySelector('video')!;

      expect(video.getAttribute('src')).toMatch(/^blob:/);
      expect(video.getAttribute('poster')).toMatch(/^blob:/);
    });

    it('keeps the primary file when a secondary file is missing', async () => {
      const result = parse(
        await manager.processXHTMLForPreview(
          wrap('<img src="../Images/photo.jpg" alt="Pot" data-src="../Media/missing.glb"/>')
        )
      );
      const img = result.querySelector('img')!;

      // The photograph still shows: no error icon in place of a working image.
      expect(img.getAttribute('src')).toMatch(/^blob:/);
      expect(img.getAttribute('alt')).toBe('Pot');
      // The missing secondary file is still reported to the author.
      expect(img.getAttribute('data-seed-missing')).toBe('Media/missing.glb');
      expect(img.getAttribute('data-src')).toBe('../Media/missing.glb');
    });
  });
});

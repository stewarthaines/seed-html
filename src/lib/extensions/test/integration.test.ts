/**
 * Extension Manager Integration Tests
 *
 * End-to-end workflow testing and integration scenarios for the
 * Extension Manager system.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ExtensionManager } from '../extension-manager.js';
import { MockFileStorage } from '../../test/mocks/file-storage.mock.js';
import {
  TEST_WORKSPACE_IDS,
  createMockFile,
  createCompleteWorkspace,
  PERFORMANCE_LIMITS,
} from './fixtures/create-test-data.js';
import {
  EXTENSION_SAMPLES,
  createLargeExtensionSample,
  createExtensionFiles,
} from './fixtures/extension-samples.js';

describe('Extension Manager Integration', () => {
  let extensionManager: ExtensionManager;
  let mockFileStorage: MockFileStorage;

  beforeEach(() => {
    mockFileStorage = new MockFileStorage();
    extensionManager = new ExtensionManager(mockFileStorage as any);
  });

  afterEach(() => {
    mockFileStorage.reset();
    vi.clearAllMocks();
  });

  describe('Complete Import Workflow', () => {
    it('should handle full file upload to workspace import workflow', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      // 1. File upload simulation
      const file = createMockFile(
        'markdown-it-13.0.1.min.js',
        EXTENSION_SAMPLES.LODASH.files['lodash.min.js']
      );

      // 2. Name detection
      const detectedName = extensionManager.detectExtensionName(file.name);
      expect(detectedName).toBe('markdown-it');

      // 3. User confirmation (user overrides name)
      const confirmedName = 'markdown-processor';

      // 4. Import
      const result = await extensionManager.importExtension(workspaceId, file, confirmedName);

      expect(result.name).toBe('markdown-processor');
      expect(result.files).toHaveLength(1);

      // 5. Verify workspace has extension
      const workspaceExtensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      expect(workspaceExtensions.some(ext => ext.name === 'markdown-processor')).toBe(true);

      // 6. A LICENSE file arrives beside it
      await mockFileStorage.addTestFiles(workspaceId, {
        'SOURCE/extensions/markdown-processor/LICENSE.txt': 'MIT License',
      });

      // 7. Verify extension now has both files
      const updatedExtensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      const extension = updatedExtensions.find(ext => ext.name === 'markdown-processor');
      expect(extension?.files).toHaveLength(2);
      expect(extension?.files.some(f => f.type === 'javascript')).toBe(true);
      expect(extension?.files.some(f => f.type === 'license')).toBe(true);
    });
  });

  describe('Error Recovery and Cleanup', () => {

    it('should maintain consistency during concurrent operations', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      // Simulate concurrent extension imports
      const file1 = createMockFile('lib1.js', 'function lib1() {}');
      const file2 = createMockFile('lib2.js', 'function lib2() {}');
      const file3 = createMockFile('lib3.js', 'function lib3() {}');

      const imports = [
        extensionManager.importExtension(workspaceId, file1, 'lib1'),
        extensionManager.importExtension(workspaceId, file2, 'lib2'),
        extensionManager.importExtension(workspaceId, file3, 'lib3'),
      ];

      const results = await Promise.allSettled(imports);

      // All should succeed (no naming conflicts)
      expect(results.every(r => r.status === 'fulfilled')).toBe(true);

      // Verify all extensions in workspace
      const workspaceExtensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      expect(workspaceExtensions).toHaveLength(3);
    });
  });

  describe('Performance and Scalability', () => {
    it('should handle large extension imports efficiently', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.LARGE;
      const largeExtension = createLargeExtensionSample();

      const startTime = Date.now();

      // Import large extension
      const mainFile = createMockFile(
        'large-library.min.js',
        largeExtension.files['large-library.min.js']
      );

      const result = await extensionManager.importExtension(
        workspaceId,
        mainFile,
        largeExtension.name
      );

      const importTime = Date.now() - startTime;

      // Should complete within reasonable time
      expect(importTime).toBeLessThan(PERFORMANCE_LIMITS.OPERATION_TIMEOUT);
      expect(result.name).toBe(largeExtension.name);

      // Verify large file was handled correctly
      expect(result.totalSize).toBeGreaterThan(100000); // > 100KB
    });

    it('should handle many small extensions efficiently', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.LARGE;

      const startTime = Date.now();

      // Create and import many small extensions
      const importPromises = [];
      for (let i = 0; i < 20; i++) {
        const file = createMockFile(`small-lib-${i}.js`, `function lib${i}() { return ${i}; }`);
        importPromises.push(extensionManager.importExtension(workspaceId, file, `small-lib-${i}`));
      }

      await Promise.all(importPromises);

      const totalTime = Date.now() - startTime;

      // Should complete batch within reasonable time
      expect(totalTime).toBeLessThan(PERFORMANCE_LIMITS.BATCH_OPERATION_TIMEOUT);

      // Verify all extensions imported
      const workspaceExtensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      expect(workspaceExtensions).toHaveLength(20);
    });

    it('should handle memory efficiently with large workspaces', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.LARGE;

      // Create workspace with many extensions
      const files: Record<string, string> = {};
      for (let i = 0; i < 50; i++) {
        files[`SOURCE/extensions/ext-${i}/lib-${i}.js`] =
          `// Extension ${i}\nfunction lib${i}() {}`;
        files[`SOURCE/extensions/ext-${i}/LICENSE.txt`] = `License for extension ${i}`;
      }

      await mockFileStorage.addTestFiles(workspaceId, files);

      const initialMemory = process.memoryUsage().heapUsed;

      const extensions = await extensionManager.listWorkspaceExtensions(workspaceId);

      const finalMemory = process.memoryUsage().heapUsed;
      const memoryIncrease = finalMemory - initialMemory;

      // Memory increase should be reasonable
      expect(memoryIncrease).toBeLessThan(50 * 1024 * 1024); // < 50MB increase

      expect(extensions).toHaveLength(50);
    });
  });

  describe('Real-world Integration Scenarios', () => {
    it('should support typical markdown processing workflow', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      // 1. Import markdown-it library
      const markdownFile = createMockFile(
        'markdown-it.min.js',
        EXTENSION_SAMPLES.MARKED.files['marked.min.js']
      );

      await extensionManager.importExtension(workspaceId, markdownFile, 'markdown-it');

      // 2. Add syntax highlighting
      const highlightFile = createMockFile(
        'highlight.min.js',
        EXTENSION_SAMPLES.HIGHLIGHT_COMPLETE.files['highlight.min.js']
      );

      await extensionManager.importExtension(workspaceId, highlightFile, 'highlight');

      // 3. Add math rendering
      const mathFile = createMockFile(
        'katex.min.js',
        EXTENSION_SAMPLES.KATEX.files['katex.min.js']
      );

      await extensionManager.importExtension(workspaceId, mathFile, 'katex');

      // Verify complete markdown processing stack
      const extensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      const extensionNames = extensions.map(ext => ext.name);

      expect(extensionNames).toContain('markdown-it');
      expect(extensionNames).toContain('highlight');
      expect(extensionNames).toContain('katex');
      expect(extensions).toHaveLength(3);
    });

    it('should support music notation workflow', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      // 1. Import ABC.js for music notation
      const abcFile = createMockFile(
        'abcjs-basic.min.js',
        EXTENSION_SAMPLES.ABCJS_COMPLETE.files['abcjs-basic.min.js']
      );

      await extensionManager.importExtension(workspaceId, abcFile, 'abcjs');

      // 2. A plugin and a license arrive beside it
      await mockFileStorage.addTestFiles(workspaceId, {
        'SOURCE/extensions/abcjs/abcjs-plugin.js':
          EXTENSION_SAMPLES.ABCJS_COMPLETE.files['abcjs-plugin.js'],
        'SOURCE/extensions/abcjs/LICENSE.txt':
          EXTENSION_SAMPLES.ABCJS_COMPLETE.files['LICENSE.txt'],
      });

      // Verify complete music notation setup
      const extensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      const abcExtension = extensions.find(ext => ext.name === 'abcjs');

      expect(abcExtension).toBeDefined();
      expect(abcExtension?.files).toHaveLength(3);
      expect(abcExtension?.files.some(f => f.type === 'javascript')).toBe(true);
      expect(abcExtension?.files.some(f => f.type === 'license')).toBe(true);
    });

    it('should support data visualization workflow', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      // 1. Import D3.js for visualization
      const d3File = createMockFile('d3.min.js', EXTENSION_SAMPLES.D3.files['d3.min.js']);

      await extensionManager.importExtension(workspaceId, d3File, 'd3');

      // 2. Import utility library
      const lodashFile = createMockFile(
        'lodash.min.js',
        EXTENSION_SAMPLES.LODASH.files['lodash.min.js']
      );

      await extensionManager.importExtension(workspaceId, lodashFile, 'lodash');

      // Verify data visualization stack
      const extensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      const extensionNames = extensions.map(ext => ext.name);

      expect(extensionNames).toContain('d3');
      expect(extensionNames).toContain('lodash');
    });

    it('keeps extensions under SOURCE/ ready for packaging', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;

      // 1. Set up complete workspace with extensions
      await mockFileStorage.addTestFiles(workspaceId, createCompleteWorkspace());

      // 2. Verify extensions are ready for packaging
      const extensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      expect(extensions.length).toBeGreaterThan(0);

      // 3. Extensions travel in the book's SOURCE/ folder
      const allFiles = await mockFileStorage.listFiles(workspaceId);
      const extensionFiles = allFiles.filter(path => path.startsWith('SOURCE/extensions/'));

      expect(extensionFiles.length).toBeGreaterThan(0);

      // 4. Verify each extension has proper structure for packaging
      for (const extension of extensions) {
        const extensionPath = `SOURCE/extensions/${extension.name}/`;
        const extensionFilePaths = allFiles.filter(path => path.startsWith(extensionPath));

        expect(extensionFilePaths.length).toBe(extension.files.length);

        // Each extension should have at least one JS file
        const hasJsFile = extensionFilePaths.some(path => path.endsWith('.js'));
        expect(hasJsFile).toBe(true);
      }
    });
  });
});

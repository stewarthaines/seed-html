/**
 * ExtensionManager Unit Tests
 *
 * Comprehensive tests for the ExtensionManager API following documented
 * behavior and error handling patterns.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ExtensionManager } from '../extension-manager.js';
import { MockFileStorage } from '../../test/mocks/file-storage.mock.js';
import {
  TEST_WORKSPACE_IDS,
  SAMPLE_EXTENSIONS,
  FILENAME_PATTERNS,
  FILE_VALIDATION_CASES,
  createMockFile,
  createCompleteWorkspace,
  createMinimalWorkspace,
  createCorruptedWorkspace,
  validateFileContent,
} from './fixtures/create-test-data.js';
import {
  EXTENSION_SAMPLES,
  VERSIONED_EXTENSIONS,
  SPECIAL_CHAR_EXTENSIONS,
  createLargeExtensionSample,
  createExtensionFiles,
} from './fixtures/extension-samples.js';

describe('ExtensionManager', () => {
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

  describe('Constructor', () => {
    it('should initialize with valid FileStorageAPI', () => {
      expect(extensionManager).toBeInstanceOf(ExtensionManager);
      expect((extensionManager as any).fileStorage).toBe(mockFileStorage);
    });

    it('should throw error with null storage', () => {
      expect(() => new ExtensionManager(null as any)).toThrow('FileStorageAPI is required');
    });
  });

  describe('importExtension()', () => {
    it('should import valid JS file with auto-detected name', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;
      await mockFileStorage.createWorkspace();

      const file = createMockFile(
        'markdown-it.min.js',
        SAMPLE_EXTENSIONS.MARKDOWN_IT.files['markdown-it.min.js']
      );

      const result = await extensionManager.importExtension(workspaceId, file, 'markdown-it');

      expect(result.name).toBe('markdown-it');
      expect(result.files).toHaveLength(1);
      expect(result.files[0].filename).toBe('markdown-it.min.js');
      expect(result.files[0].type).toBe('javascript');
      expect(result.location).toBe('workspace');

      // Verify file was written to workspace
      const workspaceFiles = mockFileStorage.getWorkspaceFiles(workspaceId);
      expect(workspaceFiles.has('SOURCE/extensions/markdown-it/markdown-it.min.js')).toBe(true);

      // The book's own copy is the only one written
      expect(workspaceFiles.size).toBe(1);
      expect(mockFileStorage.getWorkspaceFiles('extensions-cache').size).toBe(0);
    });

    it('should handle user name override different from detected name', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      const file = createMockFile(
        'highlight.js',
        SAMPLE_EXTENSIONS.HIGHLIGHT_JS.files['highlight.min.js']
      );
      const userConfirmedName = 'my-custom-highlighter';

      const result = await extensionManager.importExtension(workspaceId, file, userConfirmedName);

      expect(result.name).toBe('my-custom-highlighter');

      // Verify stored under user-confirmed name
      const workspaceFiles = mockFileStorage.getWorkspaceFiles(workspaceId);
      expect(workspaceFiles.has('SOURCE/extensions/my-custom-highlighter/highlight.js')).toBe(true);
    });

    it('should throw error for workspace conflicts', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;
      await mockFileStorage.addTestFiles(workspaceId, createCompleteWorkspace());

      const file = createMockFile('markdown-it.min.js', 'different content');

      await expect(
        extensionManager.importExtension(workspaceId, file, 'markdown-it')
      ).rejects.toThrow("Extension 'markdown-it' already exists in workspace");
    });

    it('should validate file type and reject invalid files', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      const invalidFile = createMockFile('style.css', 'body { color: red; }', 'text/css');

      await expect(
        extensionManager.importExtension(workspaceId, invalidFile, 'styles')
      ).rejects.toThrow('Invalid file type');
    });

    it('should handle storage write errors gracefully', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;
      mockFileStorage.setFailureMode('write');

      const file = createMockFile('test.js', 'function test() {}');

      await expect(extensionManager.importExtension(workspaceId, file, 'test')).rejects.toThrow(
        'Failed to write file'
      );
    });

    it('should normalize extension names consistently', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      const file = createMockFile('My Custom Library.js', 'window.custom = {};');

      const result = await extensionManager.importExtension(workspaceId, file, 'My Custom Library');

      expect(result.name).toBe('my-custom-library');

      const workspaceFiles = mockFileStorage.getWorkspaceFiles(workspaceId);
      expect(workspaceFiles.has('SOURCE/extensions/my-custom-library/My Custom Library.js')).toBe(
        true
      );
    });

    it('should list a LICENSE file kept beside an imported extension', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

      const jsFile = createMockFile('library.js', 'window.library = {};');

      // Import JS file first
      await extensionManager.importExtension(workspaceId, jsFile, 'library');

      // Add LICENSE file
      await mockFileStorage.addTestFiles(workspaceId, {
        'SOURCE/extensions/library/LICENSE.txt': 'MIT License',
      });

      const extensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      const library = extensions.find(ext => ext.name === 'library');

      expect(library?.files).toHaveLength(2);
      expect(library?.files.some(f => f.type === 'javascript')).toBe(true);
      expect(library?.files.some(f => f.type === 'license')).toBe(true);
    });
  });

  describe('listWorkspaceExtensions()', () => {
    it('should return empty array for workspace with no extensions', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.EMPTY;
      await mockFileStorage.createWorkspace();

      const result = await extensionManager.listWorkspaceExtensions(workspaceId);

      expect(result).toEqual([]);
    });

    it('should list all extensions in populated workspace', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;
      await mockFileStorage.addTestFiles(workspaceId, createCompleteWorkspace());

      const result = await extensionManager.listWorkspaceExtensions(workspaceId);

      expect(result).toHaveLength(5); // Number of extensions in createCompleteWorkspace()

      const extensionNames = result.map(ext => ext.name);
      expect(extensionNames).toContain('markdown-it');
      expect(extensionNames).toContain('highlight');
      expect(extensionNames).toContain('prism');

      // Verify each extension has correct structure
      for (const extension of result) {
        expect(extension).toHaveProperty('name');
        expect(extension).toHaveProperty('files');
        expect(extension).toHaveProperty('totalSize');
        expect(extension).toHaveProperty('location', 'workspace');
        expect(extension.files.length).toBeGreaterThan(0);
        expect(extension.totalSize).toBeGreaterThan(0);
      }
    });

    it('should calculate file sizes and types correctly', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;
      await mockFileStorage.addTestFiles(workspaceId, createMinimalWorkspace());

      const result = await extensionManager.listWorkspaceExtensions(workspaceId);

      expect(result).toHaveLength(1);
      const extension = result[0];

      expect(extension.name).toBe('markdown-it');
      expect(extension.files).toHaveLength(1);
      expect(extension.files[0].type).toBe('javascript');
      expect(extension.files[0].size).toBe(
        SAMPLE_EXTENSIONS.MARKDOWN_IT.files['markdown-it.min.js'].length
      );
    });

    it('should handle storage read errors', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;
      await mockFileStorage.addTestFiles(workspaceId, createCompleteWorkspace());
      mockFileStorage.setFailureMode('list');

      await expect(extensionManager.listWorkspaceExtensions(workspaceId)).rejects.toThrow(
        'Failed to list files'
      );
    });
  });

  describe('deleteWorkspaceExtension()', () => {
    beforeEach(async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;
      await mockFileStorage.addTestFiles(workspaceId, createCompleteWorkspace());
    });

    it('should delete existing extension completely', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;

      await extensionManager.deleteWorkspaceExtension(workspaceId, 'markdown-it');

      const extensions = await extensionManager.listWorkspaceExtensions(workspaceId);
      expect(extensions.every(ext => ext.name !== 'markdown-it')).toBe(true);

      // Verify files were removed from workspace
      const workspaceFiles = mockFileStorage.getWorkspaceFiles(workspaceId);
      const markdownFiles = Array.from(workspaceFiles.keys()).filter(path =>
        path.includes('SOURCE/extensions/markdown-it/')
      );
      expect(markdownFiles).toHaveLength(0);
    });

    it('should throw error for non-existent extension', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;

      await expect(
        extensionManager.deleteWorkspaceExtension(workspaceId, 'non-existent')
      ).rejects.toThrow("Extension 'non-existent' does not exist in workspace");
    });

    it('should handle storage delete errors', async () => {
      const workspaceId = TEST_WORKSPACE_IDS.COMPLETE;
      mockFileStorage.setFailureMode('delete');

      await expect(
        extensionManager.deleteWorkspaceExtension(workspaceId, 'markdown-it')
      ).rejects.toThrow('Failed to delete file');
    });
  });

  describe('readWorkspaceExtensionTemplates()', () => {
    const workspaceId = TEST_WORKSPACE_IDS.MINIMAL;

    it('reads validated templates from the copied extension.json', async () => {
      await mockFileStorage.createWorkspace(workspaceId);
      await mockFileStorage.writeTextFile(
        workspaceId,
        'SOURCE/extensions/djot/extension.json',
        JSON.stringify({
          id: 'djot',
          name: 'Djot',
          templates: {
            image: '![<alt>](<href>)',
            audioClip: ':clip[<label>]{src="<href>" begin="<begin>" end="<end>"}',
            bogus: 'dropped',
            video: 42,
          },
        })
      );

      const templates = await extensionManager.readWorkspaceExtensionTemplates(
        workspaceId,
        'djot'
      );

      expect(templates).toEqual({
        image: '![<alt>](<href>)',
        audioClip: ':clip[<label>]{src="<href>" begin="<begin>" end="<end>"}',
      });
    });

    it('returns undefined for a missing manifest, malformed JSON, or no templates', async () => {
      await mockFileStorage.createWorkspace(workspaceId);

      expect(
        await extensionManager.readWorkspaceExtensionTemplates(workspaceId, 'absent')
      ).toBeUndefined();

      await mockFileStorage.writeTextFile(
        workspaceId,
        'SOURCE/extensions/broken/extension.json',
        'not json{{{'
      );
      expect(
        await extensionManager.readWorkspaceExtensionTemplates(workspaceId, 'broken')
      ).toBeUndefined();

      await mockFileStorage.writeTextFile(
        workspaceId,
        'SOURCE/extensions/plain/extension.json',
        JSON.stringify({ id: 'plain', name: 'Plain' })
      );
      expect(
        await extensionManager.readWorkspaceExtensionTemplates(workspaceId, 'plain')
      ).toBeUndefined();
    });
  });
});

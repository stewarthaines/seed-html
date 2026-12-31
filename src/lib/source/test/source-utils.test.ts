import { describe, it, expect } from 'vitest';
import {
  classifySourceFile,
  validateSourcePath,
  isSourceFile,
  workspaceIsReadOnly,
  getSourceFileType,
  sanitizeSourcePath,
} from '../source-utils.js';

describe('source-utils', () => {
  describe('classifySourceFile()', () => {
    it('should classify settings.json as settings type', () => {
      const result = classifySourceFile('SOURCE/settings.json');
      expect(result).toBe('settings');
    });

    it('should classify text files correctly', () => {
      expect(classifySourceFile('SOURCE/text/chapter1.txt')).toBe('text');
      expect(classifySourceFile('SOURCE/text/story.md')).toBe('text');
      expect(classifySourceFile('SOURCE/text/notes.rst')).toBe('text');
      expect(classifySourceFile('SOURCE/text/data.csv')).toBe('text');
    });

    it('should classify script files correctly', () => {
      expect(classifySourceFile('SOURCE/scripts/transform.js')).toBe('script');
      expect(classifySourceFile('SOURCE/scripts/helper.ts')).toBe('script');
      expect(classifySourceFile('SOURCE/scripts/build.py')).toBe('script');
      expect(classifySourceFile('SOURCE/scripts/process.sh')).toBe('script');
    });

    it('should classify extension files correctly', () => {
      expect(classifySourceFile('SOURCE/extensions/plugin/package.json')).toBe('extension');
      expect(classifySourceFile('SOURCE/extensions/plugin/index.js')).toBe('extension');
      expect(classifySourceFile('SOURCE/extensions/theme/style.css')).toBe('extension');
      expect(classifySourceFile('SOURCE/extensions/lib/helper.py')).toBe('extension');
    });

    it('should classify stored translation files as locale type', () => {
      expect(classifySourceFile('SOURCE/locale/en/text/chapter1.txt')).toBe('locale');
      expect(classifySourceFile('SOURCE/locale/en/meta.json')).toBe('locale');
    });

    it('should classify other files as other type', () => {
      expect(classifySourceFile('SOURCE/README.md')).toBe('other');
      expect(classifySourceFile('SOURCE/config.yaml')).toBe('other');
      expect(classifySourceFile('SOURCE/data.xml')).toBe('other');
      expect(classifySourceFile('SOURCE/unknown.xyz')).toBe('other');
    });

    it('should classify files by directory location', () => {
      // Files are now classified by directory location, not by special handling
      expect(classifySourceFile('SOURCE/text/any-file.txt')).toBe('text');
      expect(classifySourceFile('SOURCE/scripts/any-file.js')).toBe('script');
      expect(classifySourceFile('SOURCE/extensions/any-file.json')).toBe('extension');
    });

    it('should handle paths without extensions', () => {
      expect(classifySourceFile('SOURCE/text/chapter')).toBe('text');
      expect(classifySourceFile('SOURCE/scripts/transform')).toBe('script');
      expect(classifySourceFile('SOURCE/extensions/plugin/main')).toBe('extension');
      expect(classifySourceFile('SOURCE/README')).toBe('other');
    });

    it('should handle nested directories', () => {
      expect(classifySourceFile('SOURCE/text/chapters/chapter1.txt')).toBe('text');
      expect(classifySourceFile('SOURCE/scripts/utils/helper.js')).toBe('script');
      expect(classifySourceFile('SOURCE/extensions/plugin/lib/index.js')).toBe('extension');
    });

    it('should handle case sensitivity', () => {
      expect(classifySourceFile('SOURCE/text/Chapter1.TXT')).toBe('text');
      expect(classifySourceFile('SOURCE/scripts/Transform.JS')).toBe('script');
      expect(classifySourceFile('SOURCE/extensions/Plugin/Index.JS')).toBe('extension');
    });
  });

  describe('validateSourcePath()', () => {
    it('should accept valid SOURCE/ paths', () => {
      expect(validateSourcePath('SOURCE/settings.json')).toBe(true);
      expect(validateSourcePath('SOURCE/text/chapter1.txt')).toBe(true);
      expect(validateSourcePath('SOURCE/scripts/transform.js')).toBe(true);
      expect(validateSourcePath('SOURCE/extensions/plugin/index.js')).toBe(true);
    });

    it('should reject paths with directory traversal', () => {
      expect(validateSourcePath('SOURCE/../../../etc/passwd')).toBe(false);
      expect(validateSourcePath('SOURCE/text/../../config.txt')).toBe(false);
      expect(validateSourcePath('SOURCE/scripts/../../../bin')).toBe(false);
    });

    it('should reject absolute paths', () => {
      expect(validateSourcePath('/SOURCE/settings.json')).toBe(false);
      expect(validateSourcePath('/etc/passwd')).toBe(false);
      expect(validateSourcePath('C:\\Windows\\System32')).toBe(false);
    });

    it('should reject paths outside SOURCE/', () => {
      expect(validateSourcePath('OEBPS/content.opf')).toBe(false);
      expect(validateSourcePath('META-INF/container.xml')).toBe(false);
      expect(validateSourcePath('mimetype')).toBe(false);
    });

    it('should reject empty or null paths', () => {
      expect(validateSourcePath('')).toBe(false);
      expect(validateSourcePath('   ')).toBe(false);
    });

    it('should handle various path separators', () => {
      expect(validateSourcePath('SOURCE\\text\\chapter1.txt')).toBe(true);
      expect(validateSourcePath('SOURCE/text\\chapter1.txt')).toBe(true);
    });

    it('should reject suspicious file names', () => {
      expect(validateSourcePath('SOURCE/text/con.txt')).toBe(false); // Windows reserved
      expect(validateSourcePath('SOURCE/text/aux.txt')).toBe(false); // Windows reserved
      expect(validateSourcePath('SOURCE/text/.DS_Store')).toBe(false); // macOS system file
    });
  });

  describe('isSourceFile()', () => {
    it('should identify SOURCE/ files correctly', () => {
      expect(isSourceFile('SOURCE/settings.json')).toBe(true);
      expect(isSourceFile('SOURCE/text/chapter1.txt')).toBe(true);
      expect(isSourceFile('SOURCE/scripts/transform.js')).toBe(true);
    });

    it('should identify non-SOURCE/ files correctly', () => {
      expect(isSourceFile('OEBPS/content.opf')).toBe(false);
      expect(isSourceFile('OEBPS/Text/chapter1.xhtml')).toBe(false);
      expect(isSourceFile('mimetype')).toBe(false);
    });

    it('should handle edge cases', () => {
      expect(isSourceFile('')).toBe(false);
      expect(isSourceFile('SOURCE')).toBe(false);
      expect(isSourceFile('SOURCE/')).toBe(false);
    });

    it('should be case sensitive', () => {
      expect(isSourceFile('source/settings.json')).toBe(false);
      expect(isSourceFile('Source/settings.json')).toBe(false);
      expect(isSourceFile('SOURCE/settings.json')).toBe(true);
    });
  });

  describe('getSourceFileType()', () => {
    it('should return correct file type for SOURCE/ files', () => {
      expect(getSourceFileType('SOURCE/settings.json')).toBe('settings');
      expect(getSourceFileType('SOURCE/text/chapter1.txt')).toBe('text');
      expect(getSourceFileType('SOURCE/scripts/transform.js')).toBe('script');
      expect(getSourceFileType('SOURCE/extensions/plugin/index.js')).toBe('extension');
    });

    it('should return null for non-SOURCE/ files', () => {
      expect(getSourceFileType('OEBPS/content.opf')).toBeNull();
      expect(getSourceFileType('mimetype')).toBeNull();
      expect(getSourceFileType('')).toBeNull();
    });

    it('should handle invalid paths', () => {
      expect(getSourceFileType('SOURCE/../../../etc/passwd')).toBeNull();
      expect(getSourceFileType('/SOURCE/settings.json')).toBeNull();
    });
  });

  describe('sanitizeSourcePath()', () => {
    it('should normalize path separators', () => {
      expect(sanitizeSourcePath('SOURCE\\text\\chapter1.txt')).toBe('SOURCE/text/chapter1.txt');
      expect(sanitizeSourcePath('SOURCE/text\\chapter1.txt')).toBe('SOURCE/text/chapter1.txt');
    });

    it('should remove redundant path segments', () => {
      expect(sanitizeSourcePath('SOURCE/./text/chapter1.txt')).toBe('SOURCE/text/chapter1.txt');
      expect(sanitizeSourcePath('SOURCE/text/./chapter1.txt')).toBe('SOURCE/text/chapter1.txt');
    });

    it('should handle trailing slashes', () => {
      expect(sanitizeSourcePath('SOURCE/text/')).toBe('SOURCE/text');
      expect(sanitizeSourcePath('SOURCE/text/chapter1.txt/')).toBe('SOURCE/text/chapter1.txt');
    });

    it('should preserve valid paths unchanged', () => {
      expect(sanitizeSourcePath('SOURCE/settings.json')).toBe('SOURCE/settings.json');
      expect(sanitizeSourcePath('SOURCE/text/chapter1.txt')).toBe('SOURCE/text/chapter1.txt');
    });

    it('should handle empty paths', () => {
      expect(sanitizeSourcePath('')).toBe('');
      expect(sanitizeSourcePath('   ')).toBe('');
    });

    it('should not modify dangerous path traversal (for validation)', () => {
      // Sanitization should not fix security issues - they should be caught by validation
      expect(sanitizeSourcePath('SOURCE/../../../etc/passwd')).toBe('SOURCE/../../../etc/passwd');
    });
  });

  describe('workspaceIsReadOnly', () => {
    it('is read-only when no SOURCE/ files are present (a regular EPUB)', () => {
      expect(
        workspaceIsReadOnly([
          'mimetype',
          'META-INF/container.xml',
          'OEBPS/content.opf',
          'OEBPS/Text/chap01.xhtml',
        ])
      ).toBe(true);
    });

    it('is editable when any SOURCE/ file is present (created / SEED EPUB)', () => {
      expect(workspaceIsReadOnly(['OEBPS/content.opf', 'SOURCE/text/chapter1.txt'])).toBe(false);
      expect(workspaceIsReadOnly(['SOURCE/settings.json'])).toBe(false);
    });

    it('is read-only for an empty file list', () => {
      expect(workspaceIsReadOnly([])).toBe(true);
    });
  });
});

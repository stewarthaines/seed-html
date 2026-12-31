/**
 * Utility functions for the editor-source archive (SEED.zip) management.
 *
 * Provides helper functions for file classification, path validation,
 * and SOURCE/ directory management. Note: the EPUB archive is named SEED.zip
 * (legacy SOURCE.zip still imported); the extracted working directory is SOURCE/.
 */

import type { SourceFileType } from './types.js';

/**
 * Filenames of the editor-source archive older books carry at the container
 * root: SEED.zip, and before it SOURCE.zip. Books now carry their source as a
 * SOURCE/ folder; import still reads these archives.
 */
export const SOURCE_ARCHIVE_NAMES = ['SEED.zip', 'SOURCE.zip'];

/**
 * The README packaging writes at the top of the book's SOURCE/ folder, saying
 * what the folder is. It describes the current layout, so it is generated on
 * every package and never kept in the workspace: imports skip it and packaging
 * ignores a workspace file of the same name. The name is reserved.
 */
export const SOURCE_README_PATH = 'SOURCE/README.txt';

/** Whether a SOURCE path is the generated README (case-insensitive, as EPUB
 *  checkers compare container names). */
export function isSourceReadme(path: string): boolean {
  return path.toLowerCase() === SOURCE_README_PATH.toLowerCase();
}

/**
 * Classify a SOURCE/ file by its path and extension
 */
export function classifySourceFile(path: string): SourceFileType {
  // Remove SOURCE/ prefix for classification
  const relativePath = path.startsWith('SOURCE/') ? path.substring(7) : path;

  // Settings file
  if (relativePath === 'settings.json') {
    return 'settings';
  }

  // Text files (in text/ directory)
  if (relativePath.startsWith('text/')) {
    return 'text';
  }

  // Script files (in scripts/ directory)
  if (relativePath.startsWith('scripts/')) {
    return 'script';
  }

  // Extension files (in extensions/ directory)
  if (relativePath.startsWith('extensions/')) {
    return 'extension';
  }

  // Stored translation editions (in locale/ directory)
  if (relativePath.startsWith('locale/')) {
    return 'locale';
  }

  // Everything else
  return 'other';
}

/**
 * Validate a SOURCE/ file path for security and correctness
 */
export function validateSourcePath(path: string): boolean {
  if (!path || typeof path !== 'string' || path.trim() === '') {
    return false;
  }

  let trimmedPath = path.trim();

  // Normalize path separators for validation
  trimmedPath = trimmedPath.replace(/\\/g, '/');

  // Must start with SOURCE/
  if (!trimmedPath.startsWith('SOURCE/')) {
    return false;
  }

  // No absolute paths
  if (trimmedPath.startsWith('/') || /^[A-Za-z]:/.test(trimmedPath)) {
    return false;
  }

  // No path traversal
  if (trimmedPath.includes('..')) {
    return false;
  }

  // No suspicious Windows reserved names
  const fileName = trimmedPath.split('/').pop()?.toLowerCase() || '';
  const reservedNames = [
    'con',
    'aux',
    'prn',
    'nul',
    'com1',
    'com2',
    'com3',
    'com4',
    'com5',
    'com6',
    'com7',
    'com8',
    'com9',
    'lpt1',
    'lpt2',
    'lpt3',
    'lpt4',
    'lpt5',
    'lpt6',
    'lpt7',
    'lpt8',
    'lpt9',
  ];
  const baseName = fileName.split('.')[0];
  if (reservedNames.includes(baseName)) {
    return false;
  }

  // No system files
  if (fileName === '.ds_store' || fileName === 'thumbs.db') {
    return false;
  }

  return true;
}

/**
 * Check if a path refers to a SOURCE/ file
 */
export function isSourceFile(path: string): boolean {
  if (!path || typeof path !== 'string') {
    return false;
  }

  // Must start with SOURCE/ and have content after it
  return path.startsWith('SOURCE/') && path.length > 7;
}

/**
 * A workspace is read-only (a regular EPUB, not made by SEED.html) when it has no
 * SOURCE/ files — no plain-text sources or settings to edit. Created projects and
 * active/SEED EPUBs always carry SOURCE/, so they are editable.
 */
export function workspaceIsReadOnly(files: string[]): boolean {
  return !files.some(isSourceFile);
}

/**
 * Get the file type for a SOURCE/ file (returns null for non-SOURCE files)
 */
export function getSourceFileType(path: string): SourceFileType | null {
  if (!isSourceFile(path) || !validateSourcePath(path)) {
    return null;
  }

  return classifySourceFile(path);
}

/**
 * Sanitize and normalize SOURCE/ file paths
 */
export function sanitizeSourcePath(path: string): string {
  if (!path || typeof path !== 'string') {
    return '';
  }

  let sanitized = path.trim();

  // Normalize path separators
  sanitized = sanitized.replace(/\\/g, '/');

  // Remove redundant path segments
  sanitized = sanitized.replace(/\/+/g, '/'); // Multiple slashes

  // Handle current directory references carefully
  // Split path into segments, remove '.', rebuild
  const segments = sanitized.split('/');
  const cleanSegments = segments.filter(segment => segment !== '.' && segment !== '');
  sanitized = cleanSegments.join('/');

  // Remove trailing slashes (except for the root)
  if (sanitized.length > 1 && sanitized.endsWith('/')) {
    sanitized = sanitized.slice(0, -1);
  }

  return sanitized;
}

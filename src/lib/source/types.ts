/**
 * Type definitions for the book source (SOURCE/)
 *
 * Provides comprehensive types for SOURCE/ directory management,
 * ZIP creation/extraction, and file classification.
 */

export interface SourceFileInfo {
  path: string; // Relative path within SOURCE/
  size: number; // File size in bytes
  type: SourceFileType;
  lastModified?: Date; // Last modification time (if available)
}

export type SourceFileType = 'settings' | 'text' | 'script' | 'extension' | 'locale' | 'other';

/**
 * Editor-source archive (SEED.zip) Management API
 *
 * Complete API for managing SOURCE/ directory files and the editor-source
 * archive (SEED.zip; legacy SOURCE.zip still imported) creation/extraction in
 * EPUB workspaces.
 */

// Main classes
export { SourceManager } from './source-manager.js';

// Utility functions
export {
  SOURCE_ARCHIVE_NAME,
  SOURCE_ARCHIVE_NAMES,
  SOURCE_README_PATH,
  isSourceReadme,
  sanitizeSourcePath,
} from './source-utils.js';
export type { SourceEntry, SourceImportResult } from './source-manager.js';

// Chapter frontmatter (the leading `---` YAML block) and its store
export {
  splitFrontmatter,
  frontmatterStorePath,
  FRONTMATTER_STORE_PREFIX,
  type FrontmatterSplit,
} from './frontmatter.js';

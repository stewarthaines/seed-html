/**
 * Book source (SOURCE/) API
 *
 * Managing a workspace's SOURCE/ files, and carrying them in a packaged book: as
 * a SOURCE/ folder with a generated README (older books: a SEED.zip / SOURCE.zip
 * archive, still imported).
 */

// Main classes
export { SourceManager, SourceReadError } from './source-manager.js';

// Utility functions
export {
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

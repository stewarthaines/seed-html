/**
 * SourceManager - the book source (SOURCE/) going into and out of a packaged book
 *
 * Handles the book's source — the workspace's SOURCE/ tree — as it goes into a
 * packaged book (collectSourceFiles: plain files under SOURCE/) and comes back
 * out (importSourceEntries, from the book's SOURCE/ folder or, for older books,
 * a SEED.zip / SOURCE.zip archive via extractSourceZip).
 */

import { Zip } from '../zip';
import type { FileStorageAPI } from '../storage';
import {
  classifySourceFile,
  validateSourcePath,
  isSourceFile,
  validateSettingsJson,
  calculateDirectoryStats,
  sanitizeSourcePath,
  isSourceReadme,
} from './source-utils.js';
import type { SourceFileInfo, SourceValidation, SourceStats } from './types.js';
import { DEFAULT_SOURCE_SETTINGS } from './types.js';
import { BASE_PREFIX } from '../track-changes/base-snapshot.js';
import {
  BASE_PATCH_SUFFIX,
  basePatchPath,
  originalFromBasePatch,
  encodeBaseDiff,
  decodeBaseDiff,
} from '../track-changes/base-diff.js';

/** One SOURCE file to import: its name as found (in the book or an archive)
 *  and a way to read its bytes. */
export interface SourceEntry {
  name: string;
  read: () => Promise<ArrayBuffer>;
}

/** What an import wrote (workspace paths) and what it skipped, and why. */
export interface SourceImportResult {
  written: string[];
  skipped: { name: string; reason: string }[];
}

export class SourceManager {
  constructor(private fileStorage: FileStorageAPI) {}

  /**
   * The workspace's SOURCE/ files as they go into a packaged book, each at its
   * workspace path. Track-changes base snapshots (SOURCE/main/<path>) go as a
   * diff against the current content when that is smaller; import rehydrates
   * them. Files import would refuse (see validateSourcePath) and a workspace
   * SOURCE/README.txt (the name is reserved for the generated README) are left
   * out and reported, so a packaged source always imports.
   */
  async collectSourceFiles(workspaceId: string): Promise<{
    files: { path: string; content: ArrayBuffer }[];
    skipped: { name: string; reason: string }[];
  }> {
    const workspaces = await this.fileStorage.listWorkspaces();
    if (!workspaces.includes(workspaceId)) {
      throw new Error(`Workspace ${workspaceId} not found`);
    }

    const files: { path: string; content: ArrayBuffer }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    const sourceFiles = (await this.fileStorage.listFiles(workspaceId)).filter(isSourceFile);

    for (const filePath of sourceFiles) {
      if (isSourceReadme(filePath)) {
        skipped.push({ name: filePath, reason: 'reserved name' });
        continue;
      }
      if (!validateSourcePath(filePath)) {
        skipped.push({ name: filePath, reason: 'invalid path' });
        continue;
      }

      let content: ArrayBuffer;
      try {
        content = await this.fileStorage.readFile(workspaceId, filePath);
      } catch (error) {
        throw new Error(`Failed to read file ${filePath}: ${error}`);
      }

      if (filePath.startsWith(BASE_PREFIX)) {
        const original = filePath.slice(BASE_PREFIX.length);
        const patch = await this.tryEncodeBaseDiff(workspaceId, original, content);
        if (patch !== null) {
          files.push({
            path: basePatchPath(original),
            content: new TextEncoder().encode(patch).buffer as ArrayBuffer,
          });
          continue;
        }
      }

      files.push({ path: filePath, content });
    }

    for (const { name, reason } of skipped) {
      console.warn(`Not packaging ${name}: ${reason}`);
    }
    return { files, skipped };
  }

  /**
   * Encode a base snapshot as a diff vs its current content, or null to keep the
   * full copy (no current file, or the diff isn't a net win).
   */
  private async tryEncodeBaseDiff(
    workspaceId: string,
    original: string,
    baseBuffer: ArrayBuffer
  ): Promise<string | null> {
    let currentText: string;
    try {
      currentText = await this.fileStorage.readTextFile(workspaceId, original);
    } catch {
      return null; // no current content to diff against — ship the full base
    }
    const baseText = new TextDecoder().decode(baseBuffer);
    return encodeBaseDiff(original, currentText, baseText);
  }

  /**
   * Extract a legacy editor-source archive (SEED.zip / SOURCE.zip) to the
   * workspace's SOURCE/ directory. See importSourceEntries for the rules.
   */
  async extractSourceZip(workspaceId: string, sourceZipBlob: Blob): Promise<SourceImportResult> {
    const zip = new Zip(await sourceZipBlob.arrayBuffer());
    return this.importSourceEntries(
      workspaceId,
      zip.entries
        .filter(entry => !entry.fileName.endsWith('/'))
        .map(entry => ({
          name: entry.fileName,
          read: async () => (await entry.extract()).arrayBuffer(),
        }))
    );
  }

  /**
   * Write SOURCE/ files into the workspace — from a book's SOURCE/ folder or a
   * legacy archive alike.
   *
   * - A name that is not a valid SOURCE path (traversal, system files, reserved
   *   Windows names) skips that one file and is reported; the rest import.
   * - The generated SOURCE/README.txt is skipped (never kept in the workspace).
   * - Two passes: current files first, so the content needed to rehydrate a
   *   `SOURCE/main/<path>.patch` base is present before the base is rebuilt.
   * - When a full base copy and a patch for the same file both arrive (a book
   *   that passed through an older app), the full copy wins.
   * - A write failure aborts and throws.
   */
  async importSourceEntries(
    workspaceId: string,
    entries: SourceEntry[]
  ): Promise<SourceImportResult> {
    const result: SourceImportResult = { written: [], skipped: [] };
    const paths = new Set(entries.map(entry => sanitizeSourcePath(entry.name)));
    const bases: { entry: SourceEntry; filePath: string }[] = [];

    const write = async (filePath: string, content: ArrayBuffer | string) => {
      try {
        if (typeof content === 'string') {
          await this.fileStorage.writeTextFile(workspaceId, filePath, content);
        } else {
          await this.fileStorage.writeFile(workspaceId, filePath, content);
        }
      } catch (error) {
        throw new Error(`Failed to write file ${filePath}: ${error}`);
      }
      result.written.push(filePath);
    };

    // Pass 1 — current SOURCE files, settings, scripts, etc.
    for (const entry of entries) {
      const filePath = sanitizeSourcePath(entry.name);
      if (!validateSourcePath(filePath)) {
        result.skipped.push({ name: entry.name, reason: 'invalid path' });
        continue;
      }
      if (isSourceReadme(filePath)) {
        result.skipped.push({ name: entry.name, reason: 'generated' });
        continue;
      }
      if (filePath.startsWith(BASE_PREFIX)) {
        if (
          filePath.endsWith(BASE_PATCH_SUFFIX) &&
          paths.has(`${BASE_PREFIX}${originalFromBasePatch(filePath)}`)
        ) {
          result.skipped.push({ name: entry.name, reason: 'full base present' });
          continue;
        }
        bases.push({ entry, filePath });
        continue;
      }
      await write(filePath, await entry.read());
    }

    // Pass 2 — base snapshots: rehydrate diffs from current content; write full
    // copies (legacy / small files) verbatim.
    for (const { entry, filePath } of bases) {
      const content = await entry.read();
      if (!filePath.endsWith(BASE_PATCH_SUFFIX)) {
        await write(filePath, content);
        continue;
      }
      const original = originalFromBasePatch(filePath);
      let currentText: string;
      try {
        currentText = await this.fileStorage.readTextFile(workspaceId, original);
      } catch {
        console.warn(`Cannot rehydrate base for ${original}: current content missing`);
        result.skipped.push({ name: entry.name, reason: 'current content missing' });
        continue;
      }
      const baseText = decodeBaseDiff(currentText, new TextDecoder().decode(content));
      if (baseText === null) {
        console.warn(`Cannot rehydrate base for ${original}: patch did not apply`);
        result.skipped.push({ name: entry.name, reason: 'patch did not apply' });
        continue;
      }
      await write(`${BASE_PREFIX}${original}`, baseText);
    }

    return result;
  }

  /**
   * Check if workspace has SOURCE/ files
   */
  async hasSourceFiles(workspaceId: string): Promise<boolean> {
    try {
      const allFiles = await this.fileStorage.listFiles(workspaceId);
      const sourceFiles = allFiles.filter(path => isSourceFile(path));

      // Check for SOURCE files
      return sourceFiles.length > 0;
    } catch (error) {
      throw new Error(`Failed to check SOURCE/ files: ${error}`);
    }
  }

  /**
   * List all SOURCE/ files with metadata
   */
  async listSourceFiles(workspaceId: string): Promise<SourceFileInfo[]> {
    try {
      const allFiles = await this.fileStorage.listFiles(workspaceId);
      const sourceFiles = allFiles
        .filter(path => isSourceFile(path))
        .filter(path => !path.endsWith('.gitkeep')); // Filter out .gitkeep files

      const fileInfos: SourceFileInfo[] = [];

      for (const filePath of sourceFiles) {
        try {
          const content = await this.fileStorage.readFile(workspaceId, filePath);
          const fileInfo: SourceFileInfo = {
            path: filePath,
            size: content.byteLength,
            type: classifySourceFile(filePath),
          };

          fileInfos.push(fileInfo);
        } catch {
          // Skip files that can't be read
          continue;
        }
      }

      return fileInfos;
    } catch (error) {
      throw new Error(`Failed to list SOURCE/ files: ${error}`);
    }
  }

  /**
   * Initialize SOURCE/ directory structure in workspace
   */
  async initializeSourceStructure(workspaceId: string): Promise<void> {
    try {
      // Create default settings.json if it doesn't exist
      const settingsPath = 'SOURCE/settings.json';
      if (!(await this.fileStorage.fileExists(workspaceId, settingsPath))) {
        const defaultSettings = JSON.stringify(DEFAULT_SOURCE_SETTINGS, null, 2);
        await this.fileStorage.writeTextFile(workspaceId, settingsPath, defaultSettings);
      }

      // Directory structure will be created implicitly when files are written to these paths
    } catch (error) {
      throw new Error(`Failed to initialize SOURCE/ structure: ${error}`);
    }
  }

  /**
   * Validate SOURCE/ directory structure
   */
  async validateSourceStructure(workspaceId: string): Promise<SourceValidation> {
    const validation: SourceValidation = {
      isValid: true,
      errors: [],
      warnings: [],
      fileCount: 0,
      totalSize: 0,
      hasSettings: false,
    };

    try {
      const allFiles = await this.fileStorage.listFiles(workspaceId);
      const sourceFiles = allFiles.filter(path => isSourceFile(path));

      validation.fileCount = sourceFiles.length;

      // Calculate total size and check for settings.json
      for (const filePath of sourceFiles) {
        try {
          const content = await this.fileStorage.readFile(workspaceId, filePath);
          validation.totalSize += content.byteLength;

          // Check settings.json
          if (filePath === 'SOURCE/settings.json') {
            validation.hasSettings = true;
            const settingsContent = new TextDecoder().decode(content);
            const settingsValidation = validateSettingsJson(settingsContent);

            if (!settingsValidation.isValid) {
              validation.isValid = false;
              validation.errors.push(
                ...settingsValidation.errors.map(e => `Invalid settings.json format: ${e}`)
              );
            }
            validation.warnings.push(...settingsValidation.warnings);
          }

          // Check for unexpected files in root SOURCE/ directory
          const relativePath = filePath.substring(7); // Remove 'SOURCE/'
          if (!relativePath.includes('/') && filePath !== 'SOURCE/settings.json') {
            validation.warnings.push(`Unexpected file in SOURCE/ root: ${relativePath}`);
          }
        } catch {
          // Skip files that can't be read
          continue;
        }
      }

      // Warn about missing settings.json
      if (!validation.hasSettings) {
        validation.warnings.push('Missing settings.json file');
      }
    } catch (error) {
      validation.isValid = false;
      validation.errors.push(`Failed to validate SOURCE/ structure: ${error}`);
    }

    return validation;
  }

  /**
   * Get detailed statistics about SOURCE/ directory
   */
  async getSourceDirectoryStats(workspaceId: string): Promise<SourceStats> {
    try {
      return await calculateDirectoryStats(this.fileStorage, workspaceId);
    } catch (error) {
      throw new Error(`Failed to get SOURCE/ directory statistics: ${error}`);
    }
  }
}

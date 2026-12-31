/**
 * ExtensionManager - Main API for extension management
 *
 * Provides unified JavaScript extension management for workspaces including
 * importing new extensions and managing existing ones.
 */

import type { FileStorageAPI } from '../storage/index.js';
import type { ExtensionInfo, ExtensionFile, ValidationResult } from './types.js';
import type { EPUBSettings, TransformOption } from '../services/settings/settings.service.js';
import {
  resolveExtensionFileUrl,
  asTemplates,
  type ExtensionCatalogEntry,
  type ExtensionTemplates,
  type GeneratorManifest,
} from './extension-catalog.js';
import { isDomTransformStage, type DomTransformStage } from './stages.js';
import { extensionOf, insertByStage } from '../settings/dom-transforms.js';
import { writeGenerator } from '../generators/generator-store.js';
import {
  detectExtensionName,
  normalizeExtensionName,
  validateExtensionFile,
  isValidExtensionName,
} from './utils.js';

/**
 * The files an extension keeps in SOURCE/extensions/<id>/, each once: a license
 * may be shared by several scripts and assets. Not its assets (OEBPS/) or its
 * generators' scripts (SOURCE/generators/).
 */
export function extensionSourceFiles(entry: ExtensionCatalogEntry): string[] {
  return [
    ...new Set([
      ...entry.scripts,
      ...entry.domTransforms,
      ...entry.textTransforms,
      ...entry.licenses,
      // Preview-head fragment: injected into previews, never packaged.
      ...(entry.previewHead ? [entry.previewHead] : []),
      // Data files the transforms read back (a schema, a table).
      ...(entry.files ?? []),
      'extension.json',
    ]),
  ];
}

/**
 * ExtensionManager provides the main API for extension operations
 */
export class ExtensionManager {
  constructor(private fileStorage: FileStorageAPI) {
    if (!fileStorage) {
      throw new Error('FileStorageAPI is required');
    }
  }

  // Extension Import Methods

  /**
   * Imports a new extension from uploaded file
   *
   * @param workspaceId - Target workspace identifier
   * @param file - JavaScript file to import
   * @param extensionName - User-confirmed extension name (normalized)
   * @returns Promise resolving to information about the created extension
   */
  async importExtension(
    workspaceId: string,
    file: File,
    extensionName: string
  ): Promise<ExtensionInfo> {
    // Normalize extension name
    const normalizedName = normalizeExtensionName(extensionName);

    // Validate inputs
    if (!isValidExtensionName(normalizedName)) {
      throw new Error(`Invalid extension name: '${extensionName}' contains illegal characters`);
    }

    const validation = this.validateExtensionFile(file);
    if (!validation.isValid) {
      throw new Error(validation.error!);
    }

    // Check for workspace conflicts
    const existingExtensions = await this.listWorkspaceExtensions(workspaceId);
    if (existingExtensions.some(ext => ext.name === normalizedName)) {
      throw new Error(`Extension '${normalizedName}' already exists in workspace`);
    }

    // Read file content
    const arrayBuffer = await file.arrayBuffer();

    // Save to workspace
    const filePath = `SOURCE/extensions/${normalizedName}/${file.name}`;
    await this.fileStorage.writeFile(workspaceId, filePath, arrayBuffer);

    // Return extension info
    return {
      name: normalizedName,
      files: [
        {
          filename: file.name,
          size: file.size,
          type: validation.fileType as 'javascript' | 'license',
        },
      ],
      totalSize: file.size,
      location: 'workspace',
    };
  }

  /**
   * Import a catalog extension into a project: fetch each of its files (libs,
   * transforms, license, and its extension.json) and write them under
   * SOURCE/extensions/<id>/. The copied extension.json lets the project classify
   * libs vs transforms reliably (see getAvailableTransforms / the iframe loader).
   *
   * Assets (e.g. a CSS theme) are different: they belong in the EPUB output, so
   * they are written under OEBPS/<target> and returned so the caller can register
   * them in the OPF manifest.
   *
   * @param workspaceId - Target workspace identifier
   * @param entry - Catalog entry (from loadExtensionCatalog)
   * @param options.fetch - Fetch implementation (injectable for tests)
   * @param options.baseUrl - Base URL the extensions/ folder resolves against
   * @returns The written EPUB assets (manifest target + media), for manifest registration
   */
  async importCatalogExtension(
    workspaceId: string,
    entry: ExtensionCatalogEntry,
    options: { fetch?: typeof fetch; baseUrl?: string } = {}
  ): Promise<Array<{ target: string; media?: string }>> {
    const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    const fetchFile = async (file: string): Promise<ArrayBuffer> => {
      const url = resolveExtensionFileUrl(entry.id, file, { baseUrl: options.baseUrl });
      const response = await fetchImpl(url);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${file} for extension '${entry.id}': ${response.status}`);
      }
      return response.arrayBuffer();
    };

    // Everything is fetched before anything is written, so a missing file leaves
    // the book as it was instead of half installed.
    const sourceFiles = new Map<string, ArrayBuffer>();
    for (const file of extensionSourceFiles(entry)) {
      sourceFiles.set(file, await fetchFile(file));
    }

    // Optional, by convention rather than declaration: an agent-facing syntax
    // reference travels with the extension when the catalog serves one. Its
    // absence is normal (most extensions have none) — never an install error.
    try {
      const url = resolveExtensionFileUrl(entry.id, 'SYNTAX.md', { baseUrl: options.baseUrl });
      const response = await fetchImpl(url);
      if (response.ok) {
        const text = await response.text();
        // A host that answers a missing file with its index.html (200 OK) must
        // not have that HTML shell saved as a syntax reference.
        if (!/^\s*<!doctype html|^\s*<html[\s>]/i.test(text)) {
          sourceFiles.set('SYNTAX.md', new TextEncoder().encode(text).buffer as ArrayBuffer);
        }
      }
    } catch {
      // no syntax reference served — fine
    }

    // Generators → SOURCE/generators/<gen.id>/ (generator.json + script + license),
    // so extension-made and hand-made generators share one on-disk shape and discovery
    // only scans SOURCE/generators/. The scripts were copied flat into the served
    // extension dir by the manifest build, so they fetch by basename like the rest.
    // A generator's license is one of entry.licenses, fetched above.
    const generators: Array<{ manifest: GeneratorManifest; script: ArrayBuffer }> = [];
    for (const manifest of entry.generators ?? []) {
      generators.push({ manifest, script: await fetchFile(manifest.script) });
    }

    // EPUB assets → OEBPS/<target> (book output), reported back for manifest registration.
    const assets: Array<{ target: string; media?: string; content: ArrayBuffer }> = [];
    for (const asset of entry.assets ?? []) {
      if (!this.isSafeAssetTarget(asset.target)) {
        throw new Error(`Unsafe asset target '${asset.target}' for extension '${entry.id}'`);
      }
      assets.push({
        target: asset.target,
        media: asset.media,
        content: await fetchFile(asset.file),
      });
    }

    for (const [file, content] of sourceFiles) {
      await this.fileStorage.writeFile(
        workspaceId,
        `SOURCE/extensions/${entry.id}/${file}`,
        content
      );
    }
    for (const { manifest, script } of generators) {
      const license = manifest.license ? sourceFiles.get(manifest.license) : undefined;
      await writeGenerator(this.fileStorage, workspaceId, manifest, script, license);
    }
    for (const { target, content } of assets) {
      await this.fileStorage.writeFile(workspaceId, `OEBPS/${target}`, content);
    }

    return assets.map(({ target, media }) => ({ target, media }));
  }

  /** Reject absolute paths and any '..' segment so an asset can't escape OEBPS/. */
  private isSafeAssetTarget(target: string): boolean {
    if (!target || target.startsWith('/')) return false;
    return !target.split('/').includes('..');
  }

  /**
   * Fetch a catalog extension's sample chapter (plain-text source), used to seed a
   * new project's first chapter when that extension is chosen. Returns null when the
   * entry declares no chapter or the fetch fails — the caller falls back to the
   * generic sample. Not written into the project; it's a create-time template.
   *
   * @param entry - Catalog entry (from loadExtensionCatalog)
   * @param options.fetch - Fetch implementation (injectable for tests)
   * @param options.baseUrl - Base URL the extensions/ folder resolves against
   */
  async getExtensionChapterText(
    entry: ExtensionCatalogEntry,
    options: { fetch?: typeof fetch; baseUrl?: string } = {}
  ): Promise<string | null> {
    if (!entry.chapter) return null;
    const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    try {
      const url = resolveExtensionFileUrl(entry.id, entry.chapter, { baseUrl: options.baseUrl });
      const response = await fetchImpl(url);
      if (!response.ok) return null;
      return await response.text();
    } catch {
      return null;
    }
  }

  // Workspace Extension Management

  /**
   * Lists all extensions in a workspace
   *
   * @param workspaceId - Target workspace identifier
   * @param knownFiles - Optional pre-listed workspace file paths; avoids a
   *   second recursive directory walk when the caller already has one
   * @returns Promise resolving to array of extensions in workspace
   */
  async listWorkspaceExtensions(
    workspaceId: string,
    knownFiles?: string[]
  ): Promise<ExtensionInfo[]> {
    try {
      const files = knownFiles ?? (await this.fileStorage.listFiles(workspaceId));
      const extensionFiles = files.filter(f => f.startsWith('SOURCE/extensions/'));

      const extensionDirs = new Set<string>();
      for (const file of extensionFiles) {
        const pathParts = file.split('/');
        if (pathParts.length >= 3) {
          extensionDirs.add(pathParts[2]); // SOURCE/extensions/{name}/file
        }
      }

      const extensions: ExtensionInfo[] = [];
      for (const extensionName of extensionDirs) {
        try {
          const info = await this.getWorkspaceExtensionInfo(workspaceId, extensionName, files);
          extensions.push(info);
        } catch {
          // Skip corrupted extensions silently
        }
      }

      return extensions.sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
      // If workspace doesn't exist, return empty array
      // But re-throw other storage errors
      if (error instanceof Error && error.message.includes('not found')) {
        return [];
      }
      throw error;
    }
  }

  /**
   * Deletes an extension from a workspace
   *
   * @param workspaceId - Target workspace identifier
   * @param extensionName - Extension to delete
   * @returns Promise that resolves when deletion is complete
   */
  async deleteWorkspaceExtension(workspaceId: string, extensionName: string): Promise<void> {
    const files = await this.fileStorage.listFiles(workspaceId);
    const extensionFiles = files.filter(f => f.startsWith(`SOURCE/extensions/${extensionName}/`));

    if (extensionFiles.length === 0) {
      throw new Error(`Extension '${extensionName}' does not exist in workspace`);
    }

    // Delete all extension files
    for (const filePath of extensionFiles) {
      await this.fileStorage.deleteFile(workspaceId, filePath);
    }
  }

  /**
   * Gets the license text for an extension
   *
   * @param workspaceId - Target workspace identifier
   * @param extensionName - Extension name
   * @returns Promise resolving to license text, or empty string if no license exists
   */
  async getExtensionLicense(workspaceId: string, extensionName: string): Promise<string> {
    try {
      const licensePath = `SOURCE/extensions/${extensionName}/LICENSE.txt`;
      const content = await this.fileStorage.readFile(workspaceId, licensePath);

      // Convert ArrayBuffer to text
      const decoder = new TextDecoder();
      return decoder.decode(content);
    } catch {
      // File doesn't exist, return empty string
      return '';
    }
  }

  /**
   * Saves license text for an extension
   *
   * @param workspaceId - Target workspace identifier
   * @param extensionName - Extension name
   * @param licenseText - License text to save
   * @returns Promise that resolves when license is saved
   */
  async saveExtensionLicense(
    workspaceId: string,
    extensionName: string,
    licenseText: string
  ): Promise<void> {
    // Check that extension exists
    const existingExtensions = await this.listWorkspaceExtensions(workspaceId);
    if (!existingExtensions.some(ext => ext.name === extensionName)) {
      throw new Error(`Extension '${extensionName}' does not exist in workspace`);
    }

    const licensePath = `SOURCE/extensions/${extensionName}/LICENSE.txt`;
    const encoder = new TextEncoder();
    const content = encoder.encode(licenseText);

    await this.fileStorage.writeFile(workspaceId, licensePath, content.buffer as ArrayBuffer);
  }

  // Utility Methods

  /**
   * Detects extension name from JavaScript filename
   *
   * @param filename - JavaScript filename
   * @returns Normalized extension name
   */
  detectExtensionName(filename: string): string {
    return detectExtensionName(filename);
  }

  /**
   * Validates uploaded file for extension import
   *
   * @param file - File to validate
   * @returns Validation result with file type and any errors
   */
  validateExtensionFile(file: File): ValidationResult {
    return validateExtensionFile(file);
  }

  /**
   * Normalizes extension name for safe directory usage
   *
   * @param name - Raw extension name
   * @returns Normalized name
   */
  normalizeExtensionName(name: string): string {
    return normalizeExtensionName(name);
  }

  // Private Helper Methods

  /**
   * Gets detailed information about a workspace extension. Pass `knownFiles`
   * (a pre-listed workspace enumeration) to avoid a recursive directory walk
   * per extension.
   */
  private async getWorkspaceExtensionInfo(
    workspaceId: string,
    extensionName: string,
    knownFiles?: string[]
  ): Promise<ExtensionInfo> {
    const files = knownFiles ?? (await this.fileStorage.listFiles(workspaceId));
    const extensionFiles = files.filter(f => f.startsWith(`SOURCE/extensions/${extensionName}/`));

    if (extensionFiles.length === 0) {
      throw new Error(`Extension '${extensionName}' does not exist in workspace`);
    }

    const extensionFileInfos: ExtensionFile[] = [];
    let totalSize = 0;

    for (const filePath of extensionFiles) {
      const filename = filePath.split('/').pop()!;

      let fileType: 'javascript' | 'license';
      if (filename.endsWith('.js')) {
        fileType = 'javascript';
      } else if (filename.toLowerCase().includes('license')) {
        fileType = 'license';
      } else {
        continue; // Skip unknown files
      }

      // Size via stat, not a content read (same pattern as the signature
      // helper above) — extensions bundle vendored JS this would otherwise
      // read in full on every listing.
      let size: number;
      try {
        size = (await this.fileStorage.getFileInfo(workspaceId, filePath)).size;
      } catch {
        size = (await this.fileStorage.readFile(workspaceId, filePath)).byteLength;
      }

      extensionFileInfos.push({
        filename,
        size,
        type: fileType,
      });

      totalSize += size;
    }

    // Homepage URL from the copied manifest, when the extension shipped one
    // (hand-imported JS extensions have no extension.json).
    let url: string | undefined;
    try {
      const meta = JSON.parse(
        await this.fileStorage.readTextFile(
          workspaceId,
          `SOURCE/extensions/${extensionName}/extension.json`
        )
      );
      if (typeof meta?.url === 'string' && meta.url) url = meta.url;
    } catch {
      // No manifest — url stays undefined.
    }

    return {
      name: extensionName,
      files: extensionFileInfos,
      totalSize,
      location: 'workspace',
      url,
    };
  }

  /**
   * Get available transform scripts for a workspace
   *
   * @param workspaceId - Target workspace identifier
   * @returns Promise resolving to array of available transform options
   */
  async getAvailableTransforms(workspaceId: string): Promise<TransformOption[]> {
    const transforms: TransformOption[] = [];
    const seen = new Set<string>(); // dedupe by path

    const add = (path: string, extensionName: string) => {
      if (seen.has(path)) return;
      seen.add(path);
      transforms.push({ path, extensionName, fileName: path.split('/').pop() || path });
    };
    const isTransformName = (name: string) => /transform/i.test(name);

    try {
      const files = await this.fileStorage.listFiles(workspaceId);

      // Extension dirs: prefer extension.json `domTransforms[]` for precise,
      // naming-independent classification; fall back to the transform-name
      // heuristic for manually-uploaded extensions without a manifest.
      for (const ext of this.extensionDirsOf(files)) {
        const prefix = `SOURCE/extensions/${ext}/`;
        const declared = await this.declaredTransforms(workspaceId, files, ext, 'domTransforms');
        if (declared) {
          for (const t of declared) add(`${prefix}${t}`, ext);
        } else {
          for (const file of files) {
            if (
              file.startsWith(prefix) &&
              file.endsWith('.js') &&
              isTransformName(file.split('/').pop() || '')
            ) {
              add(file, ext);
            }
          }
        }
      }

      // Loose project scripts (under SOURCE/ but not extensions/): transform-named .js.
      for (const file of files) {
        if (!file.startsWith('SOURCE/') || file.startsWith('SOURCE/extensions/')) continue;
        if (!file.endsWith('.js')) continue;
        const fileName = file.split('/').pop() || '';
        if (isTransformName(fileName)) add(file, `Transform: ${fileName}`);
      }
    } catch (error) {
      // If we can't list files, return empty array rather than throwing
      console.warn('Failed to get available transforms:', error);
    }

    return transforms;
  }

  /**
   * Get available TEXT-transform scripts: the default text transform plus each
   * installed extension's declared `textTransforms`. Single-slot (text_transform)
   * is chosen from these in Settings.
   */
  async getAvailableTextTransforms(workspaceId: string): Promise<TransformOption[]> {
    const options: TransformOption[] = [];
    const seen = new Set<string>();
    const add = (path: string, extensionName: string) => {
      if (seen.has(path)) return;
      seen.add(path);
      options.push({ path, extensionName, fileName: path.split('/').pop() || path });
    };

    try {
      const files = await this.fileStorage.listFiles(workspaceId);

      // The conventional default text transform, when present.
      if (files.includes('SOURCE/scripts/transformText.js')) {
        add('SOURCE/scripts/transformText.js', 'Project scripts');
      }

      // Extension-declared text transforms (naming-independent, via extension.json).
      for (const ext of this.extensionDirsOf(files)) {
        const declared = await this.declaredTransforms(workspaceId, files, ext, 'textTransforms');
        for (const t of declared ?? []) add(`SOURCE/extensions/${ext}/${t}`, ext);
      }
    } catch {
      // Discovery failed (e.g. workspace gone) — return whatever we have.
    }

    return options;
  }

  /** Distinct extension directory names present in the workspace file list. */
  private extensionDirsOf(files: string[]): Set<string> {
    const dirs = new Set<string>();
    for (const file of files) {
      if (!file.startsWith('SOURCE/extensions/')) continue;
      const parts = file.split('/');
      if (parts.length >= 3) dirs.add(parts[2]);
    }
    return dirs;
  }

  /**
   * The media-insertion templates a workspace extension declares in its copied
   * extension.json, or undefined when absent/unreadable. Used when the active
   * text transform is switched, so the format's templates follow it.
   */
  async readWorkspaceExtensionTemplates(
    workspaceId: string,
    extensionName: string
  ): Promise<ExtensionTemplates | undefined> {
    try {
      const meta = JSON.parse(
        await this.fileStorage.readTextFile(
          workspaceId,
          `SOURCE/extensions/${extensionName}/extension.json`
        )
      );
      return asTemplates(meta?.templates);
    } catch {
      return undefined;
    }
  }

  /**
   * `list` with a catalog extension's DOM transforms placed by stage (see
   * {@link insertByStage}). An installed extension's stage is read from its
   * workspace extension.json, falling back to the catalog entry with the same id
   * for copies made before stages existed.
   */
  async placeDomTransforms(
    workspaceId: string,
    list: string[],
    entry: ExtensionCatalogEntry,
    catalog: ExtensionCatalogEntry[]
  ): Promise<string[]> {
    const stages = new Map<string, DomTransformStage | undefined>();
    for (const id of new Set(list.map(extensionOf).filter(id => id !== undefined))) {
      let stage: DomTransformStage | undefined;
      try {
        const meta = JSON.parse(
          await this.fileStorage.readTextFile(workspaceId, `SOURCE/extensions/${id}/extension.json`)
        );
        if (isDomTransformStage(meta?.stage)) stage = meta.stage;
      } catch {
        // No readable manifest — fall through to the catalog.
      }
      stages.set(id, stage ?? catalog.find(e => e.id === id)?.stage);
    }
    const stageOf = (path: string) => {
      const id = extensionOf(path);
      return id === undefined ? undefined : stages.get(id);
    };
    const paths = entry.domTransforms.map(file => `SOURCE/extensions/${entry.id}/${file}`);
    return insertByStage(list, paths, entry.stage, stageOf);
  }

  /**
   * Add an extension's DOM transforms to the project's saved transform list,
   * placed by stage, and return the settings as saved.
   *
   * The list is read from settings.json at the moment of placing, never from a
   * caller's copy: a Settings dialog opened while another install was still
   * running holds settings from before that install's write, and saving its copy
   * would silently drop the other extension's transform.
   *
   * @param settings - the settings service (load and save only)
   * @returns the saved settings; the loaded object unchanged when every
   *   transform was already listed (nothing is written)
   */
  async addDomTransformsToSettings(
    workspaceId: string,
    entry: ExtensionCatalogEntry,
    catalog: ExtensionCatalogEntry[],
    settings: {
      loadEPUBSettings(workspaceId: string): Promise<EPUBSettings>;
      saveEPUBSettings(workspaceId: string, settings: EPUBSettings): Promise<void>;
    }
  ): Promise<EPUBSettings> {
    const current = await settings.loadEPUBSettings(workspaceId);
    const dom_transforms = await this.placeDomTransforms(
      workspaceId,
      current.dom_transforms,
      entry,
      catalog
    );
    if (dom_transforms === current.dom_transforms) return current;
    const next = { ...current, dom_transforms };
    await settings.saveEPUBSettings(workspaceId, next);
    return next;
  }

  /**
   * The scripts an extension declares in `extension.json[field]`, or null when the
   * extension has no (readable) manifest — so callers can fall back to a heuristic.
   */
  private async declaredTransforms(
    workspaceId: string,
    files: string[],
    ext: string,
    field: 'domTransforms' | 'textTransforms'
  ): Promise<string[] | null> {
    const manifestPath = `SOURCE/extensions/${ext}/extension.json`;
    if (!files.includes(manifestPath)) return null;
    try {
      const meta = JSON.parse(await this.fileStorage.readTextFile(workspaceId, manifestPath));
      return Array.isArray(meta?.[field])
        ? meta[field].filter((t: unknown): t is string => typeof t === 'string')
        : [];
    } catch {
      return null; // malformed manifest → heuristic fallback
    }
  }
}

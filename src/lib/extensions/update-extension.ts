/**
 * Replace a book's copy of an extension with the one the server has now.
 *
 * For working on an extension: development builds offer it in Settings, the
 * released app does not (process/DECISIONS.md, 2026-09-30 and 2026-12-29).
 */

import type { FileStorageAPI } from '../storage/index.js';
import type { EPUBSettings } from '../services/settings/settings.service.js';
import {
  loadExtensionCatalog,
  normalizeCatalogEntry,
  type ExtensionCatalogEntry,
} from './extension-catalog.js';
import { extensionSourceFiles, type ExtensionManager } from './extension-manager.js';

export interface UpdateExtensionDeps {
  workspaceId: string;
  /** The extension's id, which is also its folder in the book. */
  id: string;
  extensionManager: ExtensionManager;
  fileStorage: FileStorageAPI;
  settings: {
    loadEPUBSettings(workspaceId: string): Promise<EPUBSettings>;
    saveEPUBSettings(workspaceId: string, settings: EPUBSettings): Promise<void>;
    getDefaultEPUBSettings(): EPUBSettings;
  };
  /** Injectable for tests. */
  fetch?: typeof fetch;
  baseUrl?: string;
}

export interface UpdateExtensionResult {
  /** The book's EPUB settings, as saved. */
  settings: EPUBSettings;
  /** The extension's EPUB assets, for manifest registration. */
  assets: Array<{ target: string; media?: string }>;
  /** Workspace paths that were rewritten. */
  changedPaths: string[];
}

/**
 * Update one installed extension from the server.
 *
 * Nothing in the book changes until every file has arrived. Edits made in the
 * book to the extension's files are replaced. Files the extension declared
 * before and no longer does are deleted, except licenses; files it never
 * declared are the author's and stay. The transform list keeps its order: only
 * transforms new to the extension are added, so one the author switched off
 * stays off.
 */
export async function updateInstalledExtension(
  deps: UpdateExtensionDeps
): Promise<UpdateExtensionResult> {
  const { workspaceId, id, extensionManager, fileStorage, baseUrl } = deps;
  const fetchImpl = deps.fetch ?? globalThis.fetch.bind(globalThis);
  // The point is the file as it is on disk now, never the browser's copy.
  const fetchFresh: typeof fetch = (input, init) =>
    fetchImpl(input, { ...init, cache: 'no-store' });

  // The app's own catalog was read at startup, before the edits being tried.
  const catalog = await loadExtensionCatalog({ fetch: fetchFresh, baseUrl });
  const entry = catalog.find(candidate => candidate.id === id);
  if (!entry) throw new Error(`Extension '${id}' is not in the catalog`);

  const dir = `SOURCE/extensions/${id}`;
  const before = await readInstalledEntry(fileStorage, workspaceId, dir);
  const assets = await extensionManager.importCatalogExtension(workspaceId, entry, {
    fetch: fetchFresh,
    baseUrl,
  });

  const files = extensionSourceFiles(entry);
  if (before) {
    const keep = new Set([...files, ...before.licenses]);
    for (const file of extensionSourceFiles(before)) {
      if (keep.has(file)) continue;
      if (await fileStorage.fileExists(workspaceId, `${dir}/${file}`)) {
        await fileStorage.deleteFile(workspaceId, `${dir}/${file}`);
      }
    }
  }

  return {
    settings: await updateSettings(deps, dir, before, entry, catalog),
    assets,
    changedPaths: [
      ...files.map(file => `${dir}/${file}`),
      ...assets.map(asset => `OEBPS/${asset.target}`),
    ],
  };
}

/** What the book's copy declares, or null when its extension.json can't be read. */
async function readInstalledEntry(
  fileStorage: FileStorageAPI,
  workspaceId: string,
  dir: string
): Promise<ExtensionCatalogEntry | null> {
  try {
    return normalizeCatalogEntry(
      JSON.parse(await fileStorage.readTextFile(workspaceId, `${dir}/extension.json`))
    );
  } catch {
    return null;
  }
}

/** Follow transforms the extension has gained or lost; everything else stays. */
async function updateSettings(
  { workspaceId, extensionManager, settings }: UpdateExtensionDeps,
  dir: string,
  before: ExtensionCatalogEntry | null,
  entry: ExtensionCatalogEntry,
  catalog: ExtensionCatalogEntry[]
): Promise<EPUBSettings> {
  const current = await settings.loadEPUBSettings(workspaceId);

  const lostDom = (before?.domTransforms ?? [])
    .filter(file => !entry.domTransforms.includes(file))
    .map(file => `${dir}/${file}`);
  const gainedDom = entry.domTransforms.filter(file => !before?.domTransforms.includes(file));
  const dom_transforms = await extensionManager.placeDomTransforms(
    workspaceId,
    current.dom_transforms.filter(path => !lostDom.includes(path)),
    { ...entry, domTransforms: gainedDom },
    catalog
  );

  const lostText = (before?.textTransforms ?? [])
    .filter(file => !entry.textTransforms.includes(file))
    .map(file => `${dir}/${file}`);
  let text_transform = current.text_transform;
  if (lostText.includes(text_transform)) {
    text_transform =
      entry.textTransforms.length > 0
        ? `${dir}/${entry.textTransforms[0]}`
        : settings.getDefaultEPUBSettings().text_transform;
  }

  const unchanged =
    text_transform === current.text_transform &&
    dom_transforms.length === current.dom_transforms.length &&
    dom_transforms.every((path, i) => path === current.dom_transforms[i]);
  if (unchanged) return current;

  const next = { ...current, dom_transforms, text_transform };
  await settings.saveEPUBSettings(workspaceId, next);
  return next;
}

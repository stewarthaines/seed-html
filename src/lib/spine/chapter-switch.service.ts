/**
 * Chapter-switch orchestration (process/CHAPTER_SWITCH_SERVICE.md).
 *
 * The switch's I/O runs behind one entry point: `performSwitch` looks up the
 * incoming chapter (never the whole spine, so a switch costs the same however
 * long the book is), builds the shared per-switch context (one workspace
 * enumeration, one settings read — shared by generators, extension
 * preview-heads, and the editor's file dropdown), and reads the incoming
 * chapter's source text exactly once, for both the preview manager and the
 * editor store to consume.
 * The context is built fresh on every switch and discarded — the orchestrator
 * holds no cross-switch state, so there is nothing to invalidate; services
 * that want longer-lived caching own it themselves (workspace mtime cache
 * precedent). The counting tests in test/chapter-switch.test.ts are the
 * design's acceptance criteria.
 */
import type { FileStorageAPI } from '../storage/index.js';
import type { SettingsService, EPUBSettings } from '../services/settings/settings.service.js';
import type { ExtensionManager } from '../extensions/extension-manager.js';
import type { SpineService } from '../services/spine/spine.service.js';
import type { WorkspaceState } from '../services/workspace/workspace.service.js';
import type { SpineItemWithSource } from './types.js';
import { listGenerators, type InstalledGenerator } from '../generators/generator-store.js';
import { extensionEditors, type ExtensionEditor } from '../extensions/extension-editors.js';
import {
  addExtensionRules,
  NO_PATCH_RULES,
  type PreviewPatchRules,
} from '../preview/patch-rules.js';

export interface SwitchContextDeps {
  fileStorage: FileStorageAPI;
  settingsService: SettingsService;
  extensionManager: ExtensionManager;
  workspaceId: string;
}

/** Everything a switch reads once and shares; see the design doc. */
export interface SwitchContext {
  /** The single workspace enumeration for this switch ([] if it failed). */
  files: string[];
  /** EPUB settings, or null when unavailable (older/partial projects). */
  settings: EPUBSettings | null;
  /** Workspace path of the preview-only <head> fragment (SOURCE/-prefixed). */
  previewHeadPath: string;
  /** Contents of that fragment ('' when absent). */
  previewHeadContent: string;
  /** Concatenated previewHead fragments of installed extensions ('' if none). */
  extensionPreviewHead: string;
  /** What installed extensions' scripts enhance, for preview hot reload. */
  previewPatchRules: PreviewPatchRules;
  /** Editors that installed extensions bring for their own code blocks. */
  editors: ExtensionEditor[];
  /** The project's generators (empty on discovery failure). */
  generators: InstalledGenerator[];
}

/**
 * Build the shared context for one chapter switch. Failure semantics mirror
 * the per-consumer fallbacks this replaces: each field degrades independently
 * (empty list / null / empty string) rather than failing the switch.
 */
export async function buildSwitchContext(deps: SwitchContextDeps): Promise<SwitchContext> {
  const { fileStorage, settingsService, extensionManager, workspaceId } = deps;

  let files: string[] = [];
  try {
    files = await fileStorage.listFiles(workspaceId);
  } catch {
    // Enumeration-dependent fields degrade to empty below.
  }

  let settings: EPUBSettings | null = null;
  try {
    settings = await settingsService.loadEPUBSettings(workspaceId);
  } catch {
    // Settings unavailable — transform/preview-head consumers skip their entries.
  }

  // The remaining reads are independent of each other — run them together.
  const headPath = settings?.preview?.head ?? 'preview/head.xml';
  const previewHeadPath = headPath.startsWith('SOURCE/') ? headPath : `SOURCE/${headPath}`;
  const [previewHeadContent, extensionPreview, generators] = await Promise.all([
    fileStorage.readTextFile(workspaceId, previewHeadPath).catch(() => ''),
    collectExtensionPreviewHeads(extensionManager, fileStorage, workspaceId, files),
    listGenerators(fileStorage, workspaceId, files).catch(() => [] as InstalledGenerator[]),
  ]);

  return {
    files,
    settings,
    previewHeadPath,
    previewHeadContent,
    extensionPreviewHead: extensionPreview.head,
    previewPatchRules: extensionPreview.rules,
    editors: extensionPreview.editors,
    generators,
  };
}

/**
 * The incoming chapter's source text, read once per switch. `missing` means
 * there is no source file (new chapter, or hand-authored XHTML) — render
 * empty but never persist over the stored XHTML; `error` means the read
 * failed (possibly transient) — same persistence block, and the editor must not
 * open the chapter: typing into an empty pane would replace the real text.
 */
export type ChapterSource =
  | { state: 'loaded'; text: string }
  | { state: 'missing' }
  | { state: 'error'; error: unknown };

export interface PerformSwitchDeps extends SwitchContextDeps {
  spineService: SpineService;
  workspace: WorkspaceState;
  /** The spine item (idref) being switched to. */
  selectedItemId: string;
}

export interface SwitchResult {
  /** The item matching selectedItemId, or null when it is not in the spine. */
  selectedItem: SpineItemWithSource | null;
  context: SwitchContext;
  /** The chapter's source text — the switch's single read of it. */
  source: ChapterSource;
}

/**
 * Run one chapter switch's I/O: look up the chapter, build the shared context,
 * and read the incoming chapter's source once. Pure data in/out — UI sequencing
 * (stores, panes, the single render trigger) stays with the caller.
 */
export async function performSwitch(deps: PerformSwitchDeps): Promise<SwitchResult> {
  const { fileStorage, spineService, workspace, selectedItemId } = deps;

  const selectedItem = await spineService.loadSpineItem(workspace, selectedItemId);

  const context = await buildSwitchContext(deps);

  let source: ChapterSource;
  const sourcePath = `SOURCE/text/${selectedItemId}.txt`;
  // Only the enumeration can say a file is missing: a failed read or stat looks
  // the same whether the file is absent or can't be read. An empty list means
  // the enumeration itself failed, since an open project always has files.
  if (context.files.length > 0 && !context.files.includes(sourcePath)) {
    source = { state: 'missing' };
  } else {
    try {
      source = { state: 'loaded', text: await fileStorage.readTextFile(workspace.id, sourcePath) };
    } catch (error) {
      source = { state: 'error', error };
    }
  }

  return { selectedItem, context, source };
}

/**
 * Gather every installed extension's `previewHead` fragment (extension.json
 * `previewHead` key) into one string — see process/PREVIEW_HEAD_EXTENSIONS.md —
 * and, from the same manifest reads, what its scripts enhance (`enhances`,
 * process/PREVIEW_HOT_RELOAD.md) and the editors it brings (`editors`). A missing/malformed manifest or fragment
 * skips that extension; any broader failure yields no head and no rules.
 */
export async function collectExtensionPreviewHeads(
  extensionManager: ExtensionManager,
  fileStorage: FileStorageAPI,
  workspaceId: string,
  knownFiles: string[]
): Promise<{ head: string; rules: PreviewPatchRules; editors: ExtensionEditor[] }> {
  try {
    const exts = await extensionManager.listWorkspaceExtensions(workspaceId, knownFiles);
    const fragments: string[] = [];
    const rules: PreviewPatchRules = { scripts: {}, headScripts: [] };
    const editors: ExtensionEditor[] = [];
    for (const ext of exts) {
      try {
        const metaRaw = await fileStorage.readTextFile(
          workspaceId,
          `SOURCE/extensions/${ext.name}/extension.json`
        );
        const meta = JSON.parse(metaRaw);
        editors.push(...extensionEditors(ext.name, meta));
        const file = meta?.previewHead;
        let fragment = '';
        if (typeof file === 'string' && file) {
          fragment = await fileStorage.readTextFile(
            workspaceId,
            `SOURCE/extensions/${ext.name}/${file}`
          );
          if (fragment.trim()) fragments.push(fragment);
        }
        addExtensionRules(rules, meta ?? {}, fragment.trim() ? fragment : '');
      } catch {
        // Missing/malformed extension.json or fragment — skip that extension.
      }
    }
    return { head: fragments.join('\n'), rules, editors };
  } catch {
    return { head: '', rules: NO_PATCH_RULES, editors: [] };
  }
}

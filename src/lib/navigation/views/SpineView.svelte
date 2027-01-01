<script lang="ts">
  import { onMount, onDestroy, untrack, tick } from 'svelte';
  import { NO_PATCH_RULES, type PreviewPatchRules } from '$lib/preview/patch-rules';
  import type { PendingEditorSelection } from '../../search/chapter-search-store.svelte.js';
  import { navigationStore } from '../navigation-store';
  import type {
    WorkspaceService,
    WorkspaceState,
  } from '../../services/workspace/workspace.service.js';
  import type { SpineService } from '../../services/spine/spine.service.js';
  import type { ContentService } from '../../services/content/content.service.js';
  import type { AudioClipService } from '../../audio/audio-clip.service.js';
  import type { SpineItemWithSource } from '../../spine/types';
  import {
    performSwitch,
    type ChapterSource,
    type SwitchContext,
    type SwitchResult,
    collectExtensionPreviewHeads,
  } from '../../spine/chapter-switch.service.js';
  import { createLatestWinsRunner } from '../../spine/latest-wins.js';
  import { parseLocaleTextPath } from '../../translations/editions.js';
  import EditorPane from '../../components/spine/EditorPane.svelte';
  import ExtensionEditorFrame from '../../components/spine/ExtensionEditorFrame.svelte';
  import type { ExtensionEditor } from '../../extensions/extension-editors.js';
  import type { EditedText, EditorPage } from '../../extensions/editor-session.js';
  import { findBlock } from '../../editor/fenced-block.js';
  import { bookViewport } from '../../epub/fixed-layout.js';
  import {
    listGenerators,
    readGeneratorScript,
    readGeneratorValues,
    writeGeneratorValues,
    type GeneratorRunner,
    type InstalledGenerator,
  } from '$lib/generators/generator-store.js';
  // import PreviewPane from '../../components/spine/PreviewPane.svelte';
  import {
    createSpinePreviewManager,
    DEFAULT_PREVIEW_CONFIG,
  } from '../../transform/spine-preview-manager.js';
  import { writable } from 'svelte/store';
  import type {
    PreviewUpdateEvent,
    PreviewErrorEvent,
    CurrentContent,
    ContentType,
    TransformError,
  } from '../../types/spine-editor.js';
  import { BlobURLManager } from '../../blob-url/blob-url-manager.js';
  import { SettingsService } from '../../services/settings/settings.service.js';
  import { basename, extensionOf } from '../../settings/dom-transforms.js';
  import { ExtensionManager } from '../../extensions/extension-manager.js';
  import { FileStorageAPI } from '../../storage/index.js';
  import type { TransformEngine } from '../../infrastructure/transform-engine.js';
  import { t } from '../../i18n';
  import { themeStore } from '../../stores/theme.js';
  import { i18nService } from '../../i18n/index.js';
  import {
    createTextEditorStore,
    clearAllTextEditorStores,
  } from '../../stores/text-editor-store.js';
  import { editorSaves, unsavedFiles } from '$lib/editor/editor-saves.svelte.js';
  import { manifestHrefToPath } from '$lib/epub/path-utils.js';
  import type { TextEditorStore } from '../../stores/index.js';
  import { Lock } from 'phosphor-svelte';

  // Element reference for event binding
  let spineViewElement = $state<HTMLElement>();

  // Props using clean service architecture with Svelte 5 runes
  let {
    workspace = null as any,
    workspaceService = null as any,
    spineService = null as any,
    contentService,
    audioClipService = null,
    selectedItemId = null,
    transformEngine = null as any,
    readOnly = false,
    readOnlyReason = '',
    scriptsHeld = false,
    audioPluginUrl = null,
    photoPluginUrl = null,
    placeMapsPluginUrl = null,
    midiPluginUrl = null,
    settingsRevision = 0,
    onPreviewUpdate,
    onWorkspaceUpdate,
    pendingEditorSelection = null,
    onEditorSelectionConsumed,
  }: {
    workspace: WorkspaceState;
    workspaceService: WorkspaceService;
    spineService: SpineService;
    contentService: ContentService;
    audioClipService: AudioClipService | null;
    selectedItemId: string | null;
    transformEngine: TransformEngine;
    /** Read-only EPUB: preview the stored XHTML, no editor, no writes. */
    readOnly?: boolean;
    /** Why it is read-only, for the author. */
    readOnlyReason?: string;
    /** The book's scripts wait for the author (process/SCRIPT_EXPOSURE.md). */
    scriptsHeld?: boolean;
    /** Resolved iframe src for the audio clip panel plugin (supersedes the
        built-in audio clip editor when set). */
    audioPluginUrl?: string | null;
    photoPluginUrl?: string | null;
    /** place-maps plugin entry, when available + enabled; null hides its panel. */
    placeMapsPluginUrl?: string | null;
    /** midi-note-entry plugin entry, when available + enabled; null hides its panel. */
    midiPluginUrl?: string | null;
    /** Changes when Settings changes the book, which may add or edit a generator. */
    settingsRevision?: number;
    onPreviewUpdate?: (detail: {
      xhtmlContent: string;
      /** The XHTML as written to the workspace this render (no blob URLs).
       *  Absent when the render skipped persistence (disk may be stale). */
      persistedXhtml?: string;
      isTransforming: boolean;
      transformError: TransformError | null;
      transformWarnings: string[];
      executionTime: number;
      spineItemId: string | null;
      /** The project this render was started for. */
      workspaceId: string;
      /** Contents of the project's preview/head.xml (preview-only <head> fragment). */
      previewHead?: string;
      /** Preview-head fragments from installed extensions — injected into every
       *  preview regardless of includeHead (they self-guard). Never packaged. */
      extensionPreviewHead?: string;
      /** What installed extensions' scripts enhance (preview hot reload). */
      previewPatchRules?: PreviewPatchRules;
      /** The chapter's container path (e.g. OEBPS/Text/ch1.xhtml), for the
       *  preview document's base URL. */
      documentPath?: string;
    }) => void;
    /** Report a manifest change (content-derived properties) back to app state. */
    onWorkspaceUpdate?: (workspace: WorkspaceState) => void;
    /** A search hit to select once its chapter's text is in the editor. */
    pendingEditorSelection?: PendingEditorSelection | null;
    /** Called once the pending selection has been applied (or found unusable). */
    onEditorSelectionConsumed?: () => void;
  } = $props();

  // Component state - using $state() for reactivity in Svelte 5
  let selectedItem = $state<SpineItemWithSource | null>(null);

  /** The open chapter's container path, for the preview's base URL. */
  function currentChapterPath(): string | undefined {
    const item = workspace.opf.manifest.find(m => m.id === selectedItem?.idref);
    return item ? manifestHrefToPath(workspace.pathInfo.basePath, item.href) : undefined;
  }

  // The chapter column's edit dialog writes the title sidecar; re-run the
  // transform so the <title> in the preview and the saved xhtml follow.
  async function handleChapterMetaChanged(event: Event): Promise<void> {
    const { itemId } = (event as CustomEvent<{ itemId: string }>).detail;
    const item = selectedItem;
    if (!item || item.idref !== itemId) return;
    await forcePreviewUpdate();
  }
  $effect(() => {
    window.addEventListener('chapter-meta-changed', handleChapterMetaChanged);
    return () => window.removeEventListener('chapter-meta-changed', handleChapterMetaChanged);
  });
  let isLoading = $state(false);
  let error = $state<string | null>(null);
  let guardId: string;

  // Service dependencies for spine editor
  let fileStorage: FileStorageAPI;
  let extensionManager: ExtensionManager;
  let blobURLManager: BlobURLManager;
  let settingsService = $state<SettingsService>();
  let servicesInitialized = $state(false);

  // Spine editor state
  let previewManager = $state<any>(null);
  let currentContent: CurrentContent = {
    text: '',
  };

  // Generators available in this project (discovered from SOURCE/generators/).
  let availableGenerators = $state<InstalledGenerator[]>([]);

  // The project's preview-only <head> fragment (SOURCE/preview/head.xml) and its
  // workspace path. Loaded from EPUB settings; forwarded to the preview pane so it
  // can inject it into the preview (never the packaged EPUB). Empty when absent.
  let previewHeadContent = $state('');
  let previewHeadPath = $state('SOURCE/preview/head.xml');

  // Preview-head fragments contributed by installed extensions (extension.json
  // `previewHead`). Injected into every preview independent of the author's
  // includeHead toggle (they self-guard) — see process/PREVIEW_HEAD_EXTENSIONS.md.
  // Never packaged. Loaded via the per-switch SwitchContext.
  let extensionPreviewHeadContent = $state('');
  // What installed extensions' scripts enhance (process/PREVIEW_HOT_RELOAD.md).
  let previewPatchRules = $state<PreviewPatchRules>(NO_PATCH_RULES);

  /** Re-scan the project for generators (after services + workspace are ready).
   *  During a chapter switch the shared SwitchContext supplies the list (one
   *  enumeration per switch — process/CHAPTER_SWITCH_SERVICE.md). */
  async function refreshGenerators(context?: SwitchContext): Promise<void> {
    if (context) {
      availableGenerators = context.generators;
      return;
    }
    if (!fileStorage || !workspace) {
      availableGenerators = [];
      return;
    }
    try {
      availableGenerators = await listGenerators(fileStorage, workspace.id);
    } catch {
      availableGenerators = [];
    }
  }

  // A chapter load reads the generators itself; this is for changes in between.
  $effect(() => {
    if (settingsRevision > 0) {
      untrack(() => {
        void refreshGenerators();
        void refreshExtensionEditors();
      });
    }
  });

  // What the editor's generator panel needs — runs through the preview manager so the
  // generator gets the same brokered file-access ctx as a transform. Null/empty hides
  // the Generators control.
  let generatorRunner = $derived<GeneratorRunner | null>(
    availableGenerators.length > 0 && workspace && previewManager
      ? {
          generators: availableGenerators,
          run: async (gen, options) => {
            const script = await readGeneratorScript(fileStorage, workspace.id, gen);
            return previewManager.runGenerator(script, options);
          },
          loadValues: id => readGeneratorValues(fileStorage, workspace.id, id),
          saveValues: (id, values) => writeGeneratorValues(fileStorage, workspace.id, id, values),
        }
      : null
  );

  // One dropdown entry in the editor panes' file pickers. 'locale-text' is a
  // frozen translation reference (read-only, process/TRANSLATION_EDITIONS.md).
  type EditorFileType =
    | 'text'
    | 'locale-text'
    | 'css'
    | 'javascript'
    | 'transform'
    | 'preview-head'
    | 'generator';
  type EditorFileEntry = {
    value: string;
    label: string;
    path: string;
    href: string;
    type: EditorFileType;
  };

  // Available files for editor pane dropdowns
  let availableFiles: EditorFileEntry[] = [];

  // Pane-specific available files (filtered to prevent conflicts)
  let availableFiles1 = $state<EditorFileEntry[]>([]);
  let availableFiles2 = $state<EditorFileEntry[]>([]);

  // Track previous selectedItemId to prevent unnecessary reloads
  let previousSelectedItemId: string | null = null;

  // Editor reference for preview click navigation
  let editorPaneRef = $state<any>(null);

  // Spine editor configuration interface for persistence (content never persisted)
  interface SpineEditorConfig {
    pane1: { fileType: string; selectedFile?: string } | null;
    pane2: { fileType: string; selectedFile?: string } | null;
    mode: 'single' | 'dual';
    /** The extension's editor that is open. */
    editor?: { extension: string; id: string } | null;
  }

  // Complete pane state tracking including UI state (content for non-text files only)
  let paneState = $state({
    mode: 'single' as 'single' | 'dual',
    pane1: {
      filePath: '',
      fileHref: '',
      fileType: '',
      contentType: null as ContentType | null,
      selectedFileValue: '', // For dropdown display
      content: '', // For non-text files only (CSS, JS)
    },
    pane2: {
      filePath: '',
      fileHref: '',
      fileType: '',
      contentType: null as ContentType | null,
      selectedFileValue: '', // For dropdown display
      content: '', // For CSS/JS files
    },
  });

  // Reactive stores for spine editor
  const previewContent = writable<string>('');
  const transformWarnings = writable<string[]>([]);
  const transformError = writable<TransformError | null>(null);
  const isTransforming = writable<boolean>(false);
  const executionTime = writable<number>(0);

  // Pane-specific error state for inline error display
  let pane1Error = $state<string | null>(null);
  let pane2Error = $state<string | null>(null);

  // File-backed content stores for any text-based file (text, CSS, JS, transform scripts)
  let fileContentStores = new Map<string, TextEditorStore>();

  // All debounced persistence goes through the pending-saves manager
  // ($lib/editor/API.md): save identity is captured at schedule time, pending
  // saves flush to their own workspace on a switch, and writes serialize per
  // file. This component only wires lifecycle (invalidateWorkspace / flushAll)
  // and the post-save preview side effects.
  const pendingSaves = untrack(() => editorSaves(workspaceService));

  // Simple reactive store variables - assigned imperatively in handleFileSelect
  // Raw, because they are compared with the stores in fileContentStores.
  let pane1Store = $state.raw<TextEditorStore | null>(null);
  let pane2Store = $state.raw<TextEditorStore | null>(null);

  // An extension's own editor (process/PICKLETS_EXTENSION.md) stands over the
  // editor pane, outside the part a chapter load replaces, so it stays open from
  // page to page. The chosen one is remembered with the panes.
  let extensionEditors = $state<ExtensionEditor[]>([]);
  let chosenEditor = $state<{ extension: string; id: string } | null>(
    navigationStore.getViewData<SpineEditorConfig>('spine')?.editor ?? null
  );
  /** Counts the frames made: a new number replaces the frame. */
  let editorFrame = $state(0);
  let extensionEditorRef = $state<{ finish: () => EditedText | null } | null>(null);
  /** It has a page to show; otherwise the text pane is there as usual. */
  let editorShown = $state(false);

  const openEditor = $derived(
    // Offered while a book's scripts are held, too: the frame is fenced like the
    // one transforms already run in, and its code sees less.
    readOnly || !servicesInitialized
      ? null
      : (extensionEditors.find(
          e => e.extension === chosenEditor?.extension && e.id === chosenEditor.id
        ) ?? null)
  );
  const isChapterLoading = $derived(isLoading || (selectedItem?.id ?? null) !== selectedItemId);
  /** The visible pane with the chapter's text, if either has it. */
  const textPane = $derived(
    paneState.pane1.fileType === 'text'
      ? 1
      : paneState.mode === 'dual' && paneState.pane2.fileType === 'text'
        ? 2
        : null
  );
  const editorImages = $derived(
    workspace.opf.manifest
      .filter(item => item.mediaType?.startsWith('image/'))
      .map(({ href, mediaType }) => ({ href, mediaType }))
  );
  /** What the editor works on, or null when no text pane is open to take it back. */
  const editorPage = $derived.by((): EditorPage | null => {
    const store = textPane === 1 ? pane1Store : textPane === 2 ? pane2Store : null;
    if (!store || !selectedItem) return null;
    return { store, size: bookViewport(workspace.opf.metadata), images: editorImages };
  });

  function chooseEditor(editor: ExtensionEditor | null): void {
    chosenEditor = editor && { extension: editor.extension, id: editor.id };
    editorFrame += 1;
    editorShown = false;
    persistPaneConfiguration();
  }

  function openExtensionEditor(editor: ExtensionEditor): void {
    clearTextPaneError();
    chooseEditor(editor);
  }

  /** Bring the text back, with the editor's work on this page as one step of undo. */
  async function closeExtensionEditor(): Promise<void> {
    const block = openEditor?.block;
    const edited = extensionEditorRef?.finish();
    chooseEditor(null);
    await tick();
    const store = textPane === 1 ? pane1Store : pane2Store;
    if (isChapterLoading || !block || !edited || edited.store !== store) return;
    await editorPaneRef?.takeEditedBlock(edited.before, edited.after, block);
  }

  function setTextPaneError(message: string | null): void {
    if (textPane === 1) pane1Error = message;
    else if (textPane === 2) pane2Error = message;
  }
  /** The error an editor left on a page doesn't follow the author to the next. */
  let editorError: string | null = null;
  function clearTextPaneError(): void {
    if (editorError !== null) {
      if (pane1Error === editorError) pane1Error = null;
      if (pane2Error === editorError) pane2Error = null;
    }
    editorError = null;
  }
  $effect(() => {
    if (isChapterLoading) untrack(clearTextPaneError);
  });

  function handleUnreadableBlock(line: number): void {
    const store = textPane === 1 ? pane1Store : pane2Store;
    const block = store && openEditor && findBlock(store.getContent(), openEditor.block);
    if (!block) return;
    editorError = $t('{name}: line {line} can’t be read.', {
      name: openEditor!.name,
      line: block.firstLine + line - 1,
    });
    setTextPaneError(editorError);
  }

  function handleEditorFailed(): void {
    const name = openEditor?.name ?? '';
    void closeExtensionEditor();
    editorError = $t('The {name} editor stopped working.', { name });
    setTextPaneError(editorError);
  }

  const readEditorFile = (path: string) => fileStorage.readTextFile(workspace.id, path);
  const readEditorImage = (href: string) =>
    fileStorage.readFile(workspace.id, manifestHrefToPath(workspace.pathInfo.basePath, href));
  const isOpenStore = (store: TextEditorStore) => [...fileContentStores.values()].includes(store);

  // Workspace change tracking for store cleanup
  let previousWorkspaceId: string | null = null;

  // Workspace change detection - cleanup stores when workspace switches
  $effect(() => {
    if (workspace?.id && (previousWorkspaceId === null || workspace.id !== previousWorkspaceId)) {
      // Flush pending saves to the workspaces they were scheduled against and
      // orphan their side effects — BEFORE the stores backing getContent are
      // destroyed below.
      pendingSaves.invalidateWorkspace();

      // Clean up local stores
      for (const store of fileContentStores.values()) {
        store.destroy();
      }
      fileContentStores.clear();
      pane1Store = null;
      pane2Store = null;

      // Clear global TextEditorStore registry to prevent ID collisions
      clearAllTextEditorStores();

      // Load workspace extensions into transform engine
      transformEngine.setWorkspaceExtensions(workspace.id).catch(error => {
        console.error('Failed to load workspace extensions:', error);
      });
    }

    // Update tracking
    previousWorkspaceId = workspace?.id || null;
  });

  // A chapter that leaves the book (renamed or deleted) takes its cached
  // editor store with it. Stores are keyed by path, and new chapters reuse the
  // lowest free id, so a store left behind under SOURCE/text/chapter01.txt
  // would hand the previous chapter's text to the next chapter01, and a pane
  // still bound to it would keep saving under the departed id. Its pending
  // save is cancelled, not flushed: the file has already moved or gone, and a
  // flush would recreate it. Declared after the workspace-switch effect, so a
  // project switch has already cleared the stores by the time this runs.
  $effect(() => {
    const manifest = workspace?.opf?.manifest;
    const workspaceId = workspace?.id;
    if (!manifest || !workspaceId) return;
    const ids = new Set(manifest.map(item => item.id));
    untrack(() => evictDepartedChapterStores(workspaceId, ids));
  });

  function evictDepartedChapterStores(workspaceId: string, manifestIds: Set<string>) {
    for (const [path, store] of [...fileContentStores]) {
      const match = /^SOURCE\/text\/([^/]+)\.txt$/.exec(path);
      if (!match || manifestIds.has(match[1])) continue;
      pendingSaves.cancel(workspaceId, path);
      fileContentStores.delete(path);
      if (pane1Store === store) pane1Store = null;
      if (pane2Store === store) pane2Store = null;
      store.destroy();
      previewManager?.forgetChapter(match[1]);
    }
    // Nor may text that is still waiting to be saved bring such a chapter back.
    for (const file of [...unsavedFiles]) {
      const match = /^SOURCE\/text\/([^/]+)\.txt$/.exec(file.path);
      if (file.workspaceId === workspaceId && match && !manifestIds.has(match[1]))
        pendingSaves.cancel(workspaceId, file.path);
    }
  }

  // Store subscriptions will be handled after implementing direct assignment

  // ViewComponent interface implementation
  export function onViewEnter(_data?: any): void {
    // Initialize services and load selected item if available
    initializeServices();
    if (selectedItemId) {
      loadSelected();
    }
  }

  export function onViewLeave(): void {
    // Clean up any state if needed
  }

  export function getViewData(): any {
    return {
      selectedItemId,
      selectedItem,
    };
  }

  export function setViewData(data: any): void {
    if (data.selectedItemId) {
      selectedItemId = data.selectedItemId;
      loadSelected();
    }
  }

  export async function canLeave(): Promise<boolean> {
    // Allow leaving (spine editor handles auto-save)
    return true;
  }

  // Initialize service dependencies
  async function initializeServices() {
    if (servicesInitialized) return;

    try {
      // Get FileStorageAPI singleton
      fileStorage = FileStorageAPI.getInstance();

      // Initialize extension manager
      extensionManager = new ExtensionManager(fileStorage);

      // Initialize blob URL manager with config object
      blobURLManager = new BlobURLManager({
        fileStorage,
        basePath: 'OEBPS', // Standard EPUB content base path
        maxBlobURLs: 2000,
        onCapacityReached: () => {
          console.warn('Blob URL capacity reached - consider cleanup');
        },
      });
      blobURLManager.setHoldDocuments(scriptsHeld);

      // Initialize settings service with real implementations
      settingsService = new SettingsService(fileStorage, extensionManager, themeStore, i18nService);

      servicesInitialized = true;
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to initialize services';
      console.error('Failed to initialize spine editor services:', err);
    }
  }

  // Update pane-specific available files based on current selections
  function updatePaneSpecificFiles() {
    if (paneState.mode === 'single') {
      // Single pane mode - no conflicts possible, all files available to both panes
      availableFiles1 = availableFiles;
      availableFiles2 = availableFiles;
    } else {
      // Dual pane mode: a file already open in the other pane is hidden (two
      // editors on one file would fight over a single store). Keyed on path,
      // not type, so the chapter text and a frozen translation reference can
      // be shown side by side.
      // Each pane offers every file but the other pane's — except its own
      // current file, which stays so the pane can still name it (both panes
      // open on the same file when the second pane is first opened).
      availableFiles1 = availableFiles.filter(
        file => file.path !== paneState.pane2.filePath || file.path === paneState.pane1.filePath
      );
      availableFiles2 = availableFiles.filter(
        file => file.path !== paneState.pane1.filePath || file.path === paneState.pane2.filePath
      );
    }
  }

  // Assemble the editor panes' file dropdown from the per-switch context.
  // All I/O happened once in buildSwitchContext; this only shapes the list
  // and updates the preview-head state it carries.
  function loadAvailableFiles(context: SwitchContext) {
    if (!selectedItemId || !servicesInitialized) return;

    previewHeadPath = context.previewHeadPath;
    previewHeadContent = context.previewHeadContent;
    extensionPreviewHeadContent = context.extensionPreviewHead;
    previewPatchRules = context.previewPatchRules;
    extensionEditors = context.editors;

    try {
      // Always include text content for current spine item
      const files: EditorFileEntry[] = [
        {
          value: 'text',
          // Show the actual chapter plain-text filename; it's the primary edit target.
          label: `${selectedItemId}.txt`,
          path: `SOURCE/text/${selectedItemId}.txt`,
          href: `SOURCE/text/${selectedItemId}.txt`, // text files don't have manifest hrefs
          type: 'text',
        },
      ];

      // This chapter's frozen copies in stored translations (SOURCE/locale/,
      // process/TRANSLATION_EDITIONS.md) — read-only references beside the
      // editable text. Derived from the switch's single workspace enumeration.
      for (const path of context.files) {
        const locale = parseLocaleTextPath(path);
        if (!locale || locale.rest !== `${selectedItemId}.txt`) continue;
        files.push({
          value: `locale-${locale.tag}`,
          label: `${locale.tag.toUpperCase()} · ${selectedItemId}.txt`,
          path,
          href: path, // not a manifest item
          type: 'locale-text',
        });
      }

      // Add CSS and JavaScript files from the manifest. The manifest is the
      // source of truth (it's what gets injected into the rendered/preview
      // <head>), so a stylesheet renamed/relocated via the manifest editor still
      // appears here and the dropdown always matches the head. Resolve each
      // manifest href to its actual workspace path for content loading.
      const resolveManifestHref = (href: string) =>
        manifestHrefToPath(workspace.pathInfo.basePath, href);

      for (const item of workspace.opf.manifest) {
        if (item.mediaType === 'text/css') {
          const baseName = item.href.split('/').pop() || item.href;
          const fileName = baseName.replace(/\.css$/, '');
          files.push({
            value: `css-${fileName}`,
            // Full filename (with extension) — the "Reading System" group header
            // supplies the category, and the extension keeps CSS/JS distinct.
            label: baseName,
            path: resolveManifestHref(item.href),
            href: item.href,
            type: 'css',
          });
        } else if (
          item.mediaType === 'text/javascript' ||
          item.mediaType === 'application/javascript'
        ) {
          const baseName = item.href.split('/').pop() || item.href;
          const fileName = baseName.replace(/\.js$/, '');
          files.push({
            value: `js-${fileName}`,
            label: baseName,
            path: resolveManifestHref(item.href),
            href: item.href,
            type: 'javascript',
          });
        }
      }

      // Transform scripts come from the project's configured pipeline (the text
      // transform + the DOM transforms managed in Settings), so the dropdown
      // matches what actually runs and reflects edits to that list. A null
      // settings in the context (unavailable) skips the transform and
      // preview-head entries, as the settings-read failure did before.
      if (context.settings) {
        const epub = context.settings;
        const seen = new Set<string>();
        for (const transformPath of [epub.text_transform, ...epub.dom_transforms]) {
          if (!transformPath || seen.has(transformPath)) continue;
          seen.add(transformPath);
          const ext = extensionOf(transformPath);
          const name = basename(transformPath).replace(/\.js$/, '');
          files.push({
            value: `transform-${ext ? `${name}-${ext}` : name}`,
            // The JS source filename identifies it; no owning-extension suffix.
            label: basename(transformPath),
            path: transformPath,
            href: transformPath, // transform files don't have manifest hrefs
            type: 'transform',
          });
        }

        // Preview-only <head> fragment. Authoring-time CSS/JS that surfaces hidden
        // markup in the preview without touching the published XHTML. Created on
        // first save for older projects.
        files.push({
          value: 'preview-head',
          label: basename(previewHeadPath),
          path: previewHeadPath,
          href: previewHeadPath, // not a manifest item
          type: 'preview-head',
        });
      }

      // Generator scripts — editable here alongside transforms. They run on demand
      // from the Generators panel (not the render pipeline); listing them lets you
      // view/edit the source. Their own 'generator' type (JS syntax; grouped apart
      // from reading-system JS).
      for (const gen of context.generators) {
        files.push({
          value: `generator-${gen.manifest.id}`,
          label: gen.manifest.name,
          path: gen.scriptPath, // SOURCE/generators/<id>/<script>
          href: gen.scriptPath,
          type: 'generator',
        });
      }

      availableFiles = files;

      // Update pane-specific files based on current selections
      updatePaneSpecificFiles();
    } catch (err) {
      console.error('Failed to load available files:', err);
      // Fallback to just text content
      availableFiles = [
        {
          value: 'text',
          // Show the actual chapter plain-text filename; it's the primary edit target.
          label: `${selectedItemId}.txt`,
          path: `SOURCE/text/${selectedItemId}.txt`,
          href: `SOURCE/text/${selectedItemId}.txt`, // text files don't have manifest hrefs
          type: 'text',
        },
      ];

      // Update pane-specific files for fallback case too
      updatePaneSpecificFiles();
    }
  }

  // File-backed text editor store functions
  /**
   * Create a file-backed store for any text-based file
   * Implements the pattern from text-editor-store-API.md
   */
  async function createFileBackedStore(
    manifestItem: EditorFileEntry,
    workspaceId: string,
    workspaceService: WorkspaceService,
    seededContent?: string
  ): Promise<TextEditorStore> {
    const filePath = manifestItem.path;
    const editorId = `file-content-${filePath.replace(/[^a-zA-Z0-9]/g, '-')}`;

    // Initial content: the switch's already-read chapter source when supplied
    // (one read per switch — process/CHAPTER_SWITCH_SERVICE.md), else read it.
    seededContent ??= pendingSaves.unsaved(workspaceId, filePath) ?? undefined;
    let initialContent = seededContent ?? '';
    if (seededContent === undefined) {
      try {
        const buffer = await workspaceService.readFile(workspaceId, filePath);
        initialContent = new TextDecoder().decode(buffer);
      } catch (error) {
        // A file that doesn't exist yet starts empty. One that exists but can't
        // be read must not: the first key typed would replace its contents.
        if ((await workspaceService.listFiles(workspaceId)).includes(filePath)) throw error;
      }
    }

    const store = createTextEditorStore(editorId, initialContent);

    // Frozen translation references are never saved — the pane is read-only
    // and workspaceService.writeFile rejects SOURCE/locale/** regardless.
    if (manifestItem.type === 'locale-text') {
      return store;
    }

    // Save + preview subscription. The manager owns the debounce, the
    // schedule-time identity (`workspaceId` here is the workspace this store
    // was created for), the flush on workspace switch, and the guarantee that
    // onSaved never runs for a save whose workspace has been switched away
    // from. onSaved therefore only handles CURRENT-workspace side effects.
    //
    // The subscribe fires synchronously with the just-read initial value —
    // skip that emission: scheduling it wrote the unedited content straight
    // back and its onSaved echoed a second full render on every first visit
    // (process/CHAPTER_SWITCH_SERVICE.md). Saves start with the first edit.
    let seeded = false;
    store.subscribe(() => {
      if (!seeded) {
        seeded = true;
        return;
      }
      if (!previewManager) return;

      pendingSaves.schedule(workspaceId, filePath, () => store.getContent(), {
        onSaved: content => {
          if (!previewManager) return;
          if (manifestItem.type === 'text') {
            // Guard against the chapter-switch race (BRIDGE_WRITE_CLOBBER_INCIDENT):
            // this save can outlive a navigation, and the preview manager
            // saves its text under the CURRENT spine item — pushing a stale
            // store's content into it writes chapter A's text to chapter B's
            // file. Only the store belonging to the selected chapter may feed
            // the manager (the cross-PROJECT case, where this path equality
            // is a false positive, never reaches onSaved — the manager's
            // epoch orphans it); the file write was path-consistent regardless.
            if (manifestItem.path === `SOURCE/text/${selectedItemId}.txt`) {
              previewManager.updateContent('text', content, selectedItemId);
            }
          } else if (manifestItem.type === 'preview-head') {
            // The preview head isn't part of the rendered XHTML — it's injected by
            // the preview pane. Update our copy and re-emit so the pane re-injects.
            previewHeadContent = content;
            previewManager.forcePreviewUpdate();
          } else if (['css', 'javascript', 'transform'].includes(manifestItem.type)) {
            if (manifestItem.href && blobURLManager) {
              blobURLManager.revokeFileBlob(manifestItem.href);
            }
            // A transform script's content changed under an unchanged settings
            // list — the pipeline's script cache can't see that, so drop it
            // before the forced render re-reads the pipeline.
            if (manifestItem.type === 'transform') {
              previewManager.invalidateTransformScripts();
            }
            previewManager.forcePreviewUpdate();
          }
        },
      });
    });

    return store;
  }

  /**
   * Get existing store or create new one (lazy initialization)
   * Stores are cached for session-level performance
   */
  async function getOrCreateFileStore(
    manifestItem: EditorFileEntry,
    workspaceId: string,
    workspaceService: WorkspaceService,
    seededContent?: string
  ): Promise<TextEditorStore | null> {
    try {
      const filePath = manifestItem.path;

      // Check if store already exists
      if (fileContentStores.has(filePath)) {
        return fileContentStores.get(filePath)!;
      }

      // Create new file-backed store
      const store = await createFileBackedStore(
        manifestItem,
        workspaceId,
        workspaceService,
        seededContent
      );

      // Cache for session (check again in case of concurrent creation)
      if (!fileContentStores.has(filePath)) {
        fileContentStores.set(filePath, store);
        return store;
      } else {
        // Someone else created it, destroy ours and return theirs
        store.destroy();
        return fileContentStores.get(filePath)!;
      }
    } catch (error) {
      console.error(`Failed to get/create file store for ${manifestItem.path}:`, error);
      return null;
    }
  }

  // Initialize spine editor preview manager. Accepts the per-switch context
  // when the caller (handleSpineItemSwitch) already built one; builds it
  // otherwise (initial load path). One context — one workspace enumeration —
  // per switch either way.
  async function initializeSpineEditor(result: SwitchResult) {
    if (!selectedItemId || !servicesInitialized) return;

    try {
      const context = result.context;

      // Load available files for editor panes
      loadAvailableFiles(context);

      // Validate spine item synchronization before proceeding
      if (!selectedItem || selectedItem.id !== selectedItemId) {
        console.warn('⚠️ Spine item synchronization issue:', {
          selectedItemId,
          selectedItemActualId: selectedItem?.id,
          selectedItem: selectedItem,
        });
        // Skip preview manager operation if spine item data is mismatched
        return;
      }

      // Create or reuse preview manager (workspace singleton pattern)
      if (!previewManager) {
        // First time creation - initialize workspace-scoped preview manager
        previewManagerWorkspaceId = workspace.id;
        previewManager = createSpinePreviewManager(
          workspace.id,
          selectedItem.idref,
          fileStorage,
          extensionManager,
          blobURLManager,
          workspaceService,
          settingsService!,
          transformEngine,
          DEFAULT_PREVIEW_CONFIG,
          handlePreviewUpdate,
          handlePreviewError,
          selectedItem,
          onWorkspaceUpdate
        );

        // Initialize transform pipeline first
        await previewManager.initialize();

        // Seed with the switch's single source read (no re-read)
        await previewManager.loadInitialContent(result.source);
      } else {
        // Existing preview manager - switch spine context, seeded likewise
        await previewManager.switchToSpineItem(selectedItem.idref, selectedItem, result.source);
      }

      // Discover the project's generators (for the editor's Generators panel).
      await refreshGenerators(context);

      // Update current content reference
      currentContent = previewManager.getCurrentContent();

      // Restore saved pane configuration or initialize with defaults
      await restoreOrInitializePaneContent(result.source);
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to initialize spine editor';
      console.error('Failed to initialize spine editor:', err);
    }
  }

  /** The file's store for a pane, seeded from the chapter source this switch
   *  already read (the chapter text file only), or null if it can't be read. */
  async function openFile(
    file: EditorFileEntry,
    source?: ChapterSource
  ): Promise<TextEditorStore | null> {
    const isChapter = file.type === 'text' && file.path === `SOURCE/text/${selectedItemId}.txt`;
    if (!source || !isChapter) return getOrCreateFileStore(file, workspace.id, workspaceService);
    const open = fileContentStores.get(file.path);
    if (open) return open;
    if (source.state === 'error') {
      console.error(`Failed to read ${file.path}:`, source.error);
      return null;
    }
    const seed = source.state === 'loaded' ? source.text : '';
    return getOrCreateFileStore(file, workspace.id, workspaceService, seed);
  }

  /** The message each pane shows in place of a file that couldn't be read. */
  const unreadable: Record<1 | 2, string | null> = { 1: null, 2: null };

  /** Put a file's store in a pane. Without one the pane is empty and locked, and
   *  says why: never the file it had before, which would take the typing. */
  function showInPane(pane: 1 | 2, file: EditorFileEntry, store: TextEditorStore | null): void {
    const before = unreadable[pane];
    unreadable[pane] = store
      ? null
      : $t('{file} could not be read. It has not been changed. Reload the page to try again.', {
          file: file.label,
        });
    if (pane === 1) {
      pane1Store = store;
      if (!store || pane1Error === before) pane1Error = unreadable[1];
    } else {
      pane2Store = store;
      if (!store || pane2Error === before) pane2Error = unreadable[2];
    }
  }

  // Restore saved pane configuration or initialize with defaults
  async function restoreOrInitializePaneContent(source?: ChapterSource) {
    if (availableFiles.length === 0) return;

    // Try to restore saved configuration from navigationStore
    const savedConfig = navigationStore.getViewData<SpineEditorConfig>('spine');

    if (savedConfig && (savedConfig.pane1 || savedConfig.pane2)) {
      // Restore saved pane configuration
      await restorePaneConfiguration(savedConfig, source);
    } else {
      // Default initialization - text content in pane 1
      const textFile = availableFiles.find(f => f.type === 'text');
      if (textFile) {
        const contentType = getContentType(textFile.type);
        paneState.mode = 'single';
        paneState.pane1 = {
          filePath: textFile.path,
          fileHref: textFile.href,
          fileType: textFile.type,
          contentType,
          selectedFileValue: textFile.value,
          content: '', // Empty for text files (handled by store)
        };

        // Create the file-backed store so the editor textarea is populated with
        // the chapter's source and edits persist/transform. Without this, a fresh
        // project's first spine item shows a blank editor and drops keystrokes
        // ("No file store available for input") until a reload runs the
        // saved-config path. Mirrors restorePaneState's store creation.
        showInPane(1, textFile, await openFile(textFile, source));

        // Persist the default configuration
        persistPaneConfiguration();
      }
    }

    // Force preview update after pane restoration to ensure new spine item content is shown
    if (previewManager) {
      await previewManager.forcePreviewUpdate();
    }
  }

  // Map file type to ContentType for preview manager
  function getContentType(fileType: string): ContentType | null {
    if (fileType === 'text') return 'text';
    // CSS/JS files are no longer handled by preview manager - they are auto-saved by SpineView
    return null;
  }

  // Determine if a file type is spine-specific (changes per spine item) or global (shared across spine items)
  function isSpineSpecificFile(fileType: string): boolean {
    return fileType === 'text'; // Only text content is spine-specific
    // CSS, JS, and transform files are global and shared across spine items
  }

  // Handle file selection in editor panes
  async function handleFileSelect(
    event: CustomEvent<{ pane: 1 | 2; filePath: string; fileType: string }>
  ) {
    const { pane, filePath, fileType } = event.detail;

    // Find the file in availableFiles to get the href and value
    const selectedFile = availableFiles.find(f => f.path === filePath);
    if (!selectedFile) {
      return;
    }

    const fileHref = selectedFile.href;
    const fileValue = selectedFile.value;

    // Clear existing content to prevent stale content display
    const paneKey = `pane${pane}` as keyof Pick<typeof paneState, 'pane1' | 'pane2'>;

    // Update pane state tracking with fresh state
    const contentType = getContentType(fileType);
    paneState[paneKey] = {
      filePath,
      fileHref,
      fileType,
      contentType,
      selectedFileValue: fileValue,
      content: '', // Will be loaded below for non-text files
    };

    // Clear any existing pane-specific error when switching files
    if (pane === 1) {
      pane1Error = null;
    } else {
      pane2Error = null;
    }

    // Switch to dual mode if pane 2 is being used
    if (pane === 2 && paneState.mode === 'single') {
      paneState.mode = 'dual';
    }

    // Persist pane configuration to navigationStore
    persistPaneConfiguration();

    // Get or create store for this file (stores are cached in fileContentStores map)
    showInPane(pane, selectedFile, await openFile(selectedFile));

    // Update pane-specific available files to reflect new selections
    updatePaneSpecificFiles();
  }

  /**
   * Validate JavaScript syntax before execution
   * Returns null if valid, error message if invalid
   *
   * Note: CSS validation is not supported due to browser limitations.
   * CSS parsers are designed for graceful error recovery rather than validation.
   */
  function validateJavaScriptSyntax(code: string): string | null {
    if (!code || code.trim() === '') {
      return null; // Empty content is valid
    }

    try {
      // Use Function constructor to validate syntax without executing
      new Function(code);
      return null; // Syntax is valid
    } catch (error) {
      if (error instanceof SyntaxError) {
        return `JavaScript syntax error: ${error.message}`;
      }
      return `JavaScript validation error: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  // Handle content changes from editor panes (for non-text files only)
  function handlePaneContentChange(event: CustomEvent<{ pane: 1 | 2; content: string }>) {
    const { pane, content } = event.detail;

    const paneKey = `pane${pane}` as keyof Pick<typeof paneState, 'pane1' | 'pane2'>;

    // Update pane state content for non-text files (CSS, JS)
    paneState[paneKey].content = content;

    // Get the content type for this pane
    const { contentType, filePath, fileHref, fileType } = paneState[paneKey];

    // Validate JavaScript syntax for JS and transform files
    if (
      (fileType.includes('javascript') || fileType.includes('js') || fileType === 'transform') &&
      content.trim()
    ) {
      const syntaxError = validateJavaScriptSyntax(content);
      if (syntaxError) {
        // Set pane-specific error for inline display
        if (pane === 1) {
          pane1Error = syntaxError;
        } else {
          pane2Error = syntaxError;
        }
        return; // Don't proceed with auto-save if syntax is invalid
      } else {
        // Clear pane error if syntax becomes valid
        if (pane === 1) {
          pane1Error = null;
        } else {
          pane2Error = null;
        }
      }
    } else {
      // Clear error for non-JavaScript files or empty content
      if (pane === 1) {
        pane1Error = null;
      } else {
        pane2Error = null;
      }
    }

    // Update preview manager if this is text content (only text content flows to preview)
    if (contentType && previewManager) {
      currentContent[contentType] = content;
      previewManager.updateContent(contentType, content, selectedItemId);
    }

    // Auto-save all content to file system (debounced) - CSS/JS auto-save is the only path for those files
    if (filePath) {
      debounceAutoSave(filePath, fileHref, content);
    }
  }

  // Handle pane toggle with smart conflict resolution and auto-selection
  async function handlePaneToggle() {
    const newMode = paneState.mode === 'single' ? 'dual' : 'single';

    if (newMode === 'dual') {
      let defaultFile = null;

      // Check for text content conflicts when switching to dual mode
      if (paneState.pane1.fileType === 'text' && paneState.pane2.fileType === 'text') {
        // Conflict: keep text in pane 1, find alternative for pane 2
        defaultFile = availableFiles.find(f => f.type !== 'text');
      } else if (!paneState.pane2.selectedFileValue || paneState.pane2.selectedFileValue === '') {
        // No conflict, but pane 2 needs default selection - use first available file
        defaultFile = availableFiles[0];
      }

      // Apply default selection and create store if needed
      if (defaultFile) {
        paneState.pane2 = {
          selectedFileValue: defaultFile.value,
          filePath: defaultFile.path,
          fileType: defaultFile.type,
          fileHref: defaultFile.href,
          contentType: 'text',
          content: '',
        };

        // Create store for the default file
        showInPane(2, defaultFile, await openFile(defaultFile));
      }
    }

    paneState.mode = newMode;
    persistPaneConfiguration();
    updatePaneSpecificFiles();
  }

  // Debounced auto-save for pane content events (CSS/JS). Identity and
  // cross-lifetime safety live in the pending-saves manager; `workspace.id`
  // is read here at schedule time, per the manager's contract. The longer
  // settle (vs the store path's default) is deliberate: a CSS/JS save
  // triggers a blob revoke + full preview refresh, costlier than a text
  // re-render.
  function debounceAutoSave(filePath: string, fileHref: string, content: string) {
    pendingSaves.schedule(workspace.id, filePath, () => content, {
      delay: 500,
      onSaved: () => {
        // Invalidate blob URL cache using manifest href for CSS/JS files
        if (blobURLManager && (filePath.includes('/Styles/') || filePath.includes('/Scripts/'))) {
          blobURLManager.revokeFileBlob(fileHref);

          // Trigger preview update to pick up fresh blob URLs for updated CSS/JS
          if (previewManager) {
            previewManager.forcePreviewUpdate();
          }
        }
      },
    });
  }

  // Persist current pane configuration to navigationStore (without content)
  function persistPaneConfiguration() {
    const config: SpineEditorConfig = {
      pane1: paneState.pane1.fileType
        ? {
            fileType: paneState.pane1.fileType,
            selectedFile: paneState.pane1.filePath,
            // Note: content is never persisted - always loaded fresh from disk
          }
        : null,
      pane2: paneState.pane2.fileType
        ? {
            fileType: paneState.pane2.fileType,
            selectedFile: paneState.pane2.filePath,
            // Note: content is never persisted - always loaded fresh from disk
          }
        : null,
      mode: paneState.mode,
      editor: chosenEditor && $state.snapshot(chosenEditor),
    };

    navigationStore.setViewData('spine', config);
  }

  // Restore pane configuration from saved state
  async function restorePaneConfiguration(savedConfig: SpineEditorConfig, source?: ChapterSource) {
    // Restore editor mode
    paneState.mode = savedConfig.mode;

    // Restore pane 1 configuration
    if (savedConfig.pane1) {
      await restorePaneState(1, savedConfig.pane1, source);
    }

    // Restore pane 2 configuration
    if (savedConfig.pane2) {
      await restorePaneState(2, savedConfig.pane2, source);
    }
  }

  // Restore individual pane state
  async function restorePaneState(
    pane: 1 | 2,
    paneConfig: { fileType: string; selectedFile?: string; content?: string },
    source?: ChapterSource
  ) {
    const { fileType, selectedFile } = paneConfig;

    // Find appropriate file for this pane
    let targetFile;

    if (fileType === 'text') {
      // Text files: always use current spine item's text file
      targetFile = availableFiles.find(f => f.type === 'text');
    } else if (fileType === 'locale-text') {
      // Translation references: follow the same language to the current
      // chapter's frozen copy; fall back to any reference, then the chapter
      // text, when this chapter has no copy in that language.
      const tag = selectedFile ? parseLocaleTextPath(selectedFile)?.tag : undefined;
      targetFile =
        (tag ? availableFiles.find(f => f.value === `locale-${tag}`) : undefined) ??
        availableFiles.find(f => f.type === 'locale-text') ??
        availableFiles.find(f => f.type === 'text');
    } else if (selectedFile) {
      // Global files (CSS/JS/transform): try to find the same file
      targetFile = availableFiles.find(f => f.path === selectedFile);
      if (!targetFile) {
        // If exact file not found, find any file of the same type
        targetFile = availableFiles.find(f => f.type === fileType);
      }
    } else {
      // Fallback: find any file of the requested type
      targetFile = availableFiles.find(f => f.type === fileType);
    }

    if (targetFile) {
      // Update pane state
      const contentType = getContentType(targetFile.type);
      const paneKey = `pane${pane}` as keyof Pick<typeof paneState, 'pane1' | 'pane2'>;
      paneState[paneKey] = {
        filePath: targetFile.path,
        fileHref: targetFile.href,
        fileType: targetFile.type,
        contentType,
        selectedFileValue: targetFile.value,
        content: '', // Will be loaded below for non-text files
      };

      // Create store and assign to appropriate pane (same logic as handleFileSelect)
      showInPane(pane, targetFile, await openFile(targetFile, source));
    }
  }

  // The project the preview manager renders for, captured at its creation: by
  // the time a render reports back, the workspace prop may already be the next
  // project's, and its render must not pass as the new project's.
  let previewManagerWorkspaceId: string | null = null;

  // Handle preview updates
  function handlePreviewUpdate(event: PreviewUpdateEvent) {
    previewContent.set(event.xhtml);
    transformWarnings.set(event.warnings);
    transformError.set(null);
    isTransforming.set(false);
    executionTime.set(event.executionTime);

    // Notify parent component of preview data
    onPreviewUpdate?.({
      xhtmlContent: event.xhtml,
      persistedXhtml: event.persistedXhtml,
      isTransforming: false,
      transformError: null,
      transformWarnings: event.warnings,
      executionTime: event.executionTime,
      spineItemId: selectedItemId,
      workspaceId: previewManagerWorkspaceId ?? workspace.id,
      previewHead: previewHeadContent,
      extensionPreviewHead: extensionPreviewHeadContent,
      previewPatchRules,
      documentPath: currentChapterPath(),
    });
  }

  // Handle preview errors
  function handlePreviewError(event: PreviewErrorEvent) {
    transformError.set(event.error);
    isTransforming.set(false);

    // Notify parent component of error state
    onPreviewUpdate?.({
      xhtmlContent: '',
      isTransforming: false,
      transformError: event.error,
      transformWarnings: [],
      executionTime: 0,
      spineItemId: selectedItemId,
      workspaceId: previewManagerWorkspaceId ?? workspace.id,
      previewHead: previewHeadContent,
      extensionPreviewHead: extensionPreviewHeadContent,
      previewPatchRules,
    });
  }

  // Force immediate preview update
  async function forcePreviewUpdate() {
    if (!previewManager) return;

    isTransforming.set(true);
    try {
      await previewManager.forcePreviewUpdate();
    } catch (err) {
      handlePreviewError({
        error: {
          stage: 'manual-update',
          message: err instanceof Error ? err.message : 'Manual update failed',
        },
        stage: 'manual-update',
        timestamp: Date.now(),
      });
    }
  }

  // Handle preview click for text selection in editor
  export function handlePreviewClick(
    event: CustomEvent<{ text: string; documentPosition: number; elementType: string }>
  ) {
    // The text is out of reach while an extension's editor stands over it.
    if (editorShown) return;
    if (editorPaneRef && typeof editorPaneRef.findAndSelectText === 'function') {
      editorPaneRef.findAndSelectText(event.detail);
    }
  }

  // Set up preview-click event listener using Svelte 5 runes
  $effect(() => {
    if (!spineViewElement) return;

    const handlePreviewClickEvent = (event: Event) => {
      const customEvent = event as CustomEvent<{
        text: string;
        documentPosition: number;
        elementType: string;
      }>;
      handlePreviewClick(customEvent);
    };

    spineViewElement.addEventListener('preview-click', handlePreviewClickEvent);

    // Cleanup function
    return () => {
      if (spineViewElement) {
        spineViewElement.removeEventListener('preview-click', handlePreviewClickEvent);
      }
    };
  });

  // Holding a book's scripts, or letting them run, renders the chapter again:
  // a held render leaves out the addresses of files that could run script.
  let lastHeld = untrack(() => ({ id: workspace?.id, held: scriptsHeld }));
  $effect(() => {
    const now = { id: workspace?.id, held: scriptsHeld };
    const changed = now.id === lastHeld.id && now.held !== lastHeld.held;
    lastHeld = now;
    if (!changed || !selectedItemId) return;
    untrack(() => (readOnly ? renderReadOnlyChapter() : forcePreviewUpdate()));
  });
  $effect.pre(() => {
    const held = scriptsHeld;
    blobURLManager?.setHoldDocuments(held);
  });

  // Single entry point for loading the selected chapter: a read-only EPUB
  // previews its stored XHTML; an editable project runs the full editor path.
  // All callers (onViewEnter, setViewData, the prop effect) route through here so
  // the read-only branch can't be bypassed.
  function loadSelected(): void {
    if (readOnly) {
      renderReadOnlyChapter();
    } else {
      loadSelectedItem();
    }
  }

  // Read-only EPUB: render the chapter's stored XHTML in the preview without the
  // transform pipeline (which would run on empty source and overwrite the file).
  async function renderReadOnlyChapter() {
    if (!selectedItemId || !spineService) return;
    const workspaceId = workspace.id;
    const itemId = selectedItemId;
    if (!servicesInitialized) await initializeServices();

    isLoading = true;
    error = null;
    try {
      const item = await spineService.loadSpineItem(workspace, itemId);
      // Another chapter was selected meanwhile; its own load shows it.
      if (itemId !== selectedItemId) return;
      selectedItem = item;
      if (!selectedItem) return;

      const manifestItem = workspace.opf.manifest.find(m => m.id === selectedItem!.idref);
      const basePath = workspace.pathInfo.basePath;
      const path = manifestItem ? manifestHrefToPath(basePath, manifestItem.href) : '';

      let xhtmlContent = '';
      let persistedXhtml: string | undefined;
      if (manifestItem && path) {
        const stored = await fileStorage.readTextFile(workspace.id, path);
        // Resolve image/style refs against this EPUB's actual OPF directory — an
        // imported book may not live under "OEBPS/" (the blob manager defaults to it).
        blobURLManager.setBasePath(basePath);
        blobURLManager.setActiveWorkspace(workspace.id);
        // References resolve against the chapter's own directory: an imported
        // book may keep its chapters deeper than one level below the OPF.
        blobURLManager.setDocumentPath(path);
        try {
          xhtmlContent = await blobURLManager.processXHTMLForPreview(stored);
        } finally {
          blobURLManager.setDocumentPath(null);
        }
        persistedXhtml = stored;
      }
      if (itemId !== selectedItemId) return;

      onPreviewUpdate?.({
        xhtmlContent,
        persistedXhtml,
        isTransforming: false,
        transformError: null,
        transformWarnings: [],
        executionTime: 0,
        spineItemId: selectedItemId,
        workspaceId,
        previewHead: previewHeadContent,
        extensionPreviewHead: extensionPreviewHeadContent,
        previewPatchRules,
        documentPath: path,
      });
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load chapter';
    } finally {
      isLoading = false;
    }
  }

  // Loads never overlap, and none is dropped: a selection that changes while a
  // load is in flight gets its own load once that one finishes. Dropping it
  // left the preview manager and the editor pane on the previous chapter while
  // the sidebar showed the new one, so saves went under the old id.
  const spineItemLoads = createLatestWinsRunner(
    () => selectedItemId,
    async () => {
      if (!selectedItemId || !spineService) return;
      await performSpineItemLoad(selectedItemId);
    }
  );

  // Load selected item data
  async function loadSelectedItem() {
    if (!selectedItemId || !spineService) return;
    await spineItemLoads.run();
  }

  async function performSpineItemLoad(itemId: string) {
    isLoading = true;
    error = null;

    try {
      // One entry point for the switch's I/O: chapter lookup, the shared
      // per-switch context, and the chapter source's single read
      // (process/CHAPTER_SWITCH_SERVICE.md). Before the services exist, only
      // the lookup is possible (or needed) — selection still updates.
      let result: SwitchResult | null = null;
      let newSelectedItem: SpineItemWithSource | null;
      if (servicesInitialized) {
        result = await performSwitch({
          fileStorage,
          settingsService: settingsService!,
          extensionManager,
          workspaceId: workspace.id,
          spineService,
          workspace,
          selectedItemId: itemId,
        });
        newSelectedItem = result.selectedItem;
        // Text that could not be stored is newer than what was just read.
        const text = pendingSaves.unsaved(workspace.id, `SOURCE/text/${itemId}.txt`);
        if (text !== null) result.source = { state: 'loaded', text };
      } else {
        newSelectedItem = await spineService.loadSpineItem(workspace, itemId);
      }

      // Check if this is a spine item switch (not initial load)
      const oldItemId = selectedItem?.id;
      const newItemId = newSelectedItem?.id;
      const isSpineItemSwitch = oldItemId && newItemId && oldItemId !== newItemId;

      // Update selected item reference
      selectedItem = newSelectedItem;

      if (selectedItem && result) {
        // File stores are now created on-demand when files are selected

        // Initialize services and preview as needed
        if (isSpineItemSwitch) {
          await handleSpineItemSwitch(result);
        } else {
          await initializeSpineEditor(result);
        }
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load spine item';
    } finally {
      isLoading = false;
    }
  }

  // Handle spine item switching with preserved global file selections
  async function handleSpineItemSwitch(result: SwitchResult) {
    try {
      // Update available files for new spine item
      loadAvailableFiles(result.context);

      // Update only spine-specific content in panes while preserving global selections
      await updateSpineSpecificContent();

      // Use the same initialization logic that handles both creation and reuse
      await initializeSpineEditor(result);
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to switch spine item';
    }
  }

  // Update only spine-specific content in panes (preserve global file selections)
  async function updateSpineSpecificContent() {
    // Settle pending edits before the panes are repointed at the new chapter.
    // Flushing (not cancelling) is deliberate: save identity was captured at
    // schedule time, so the writes are safe, and cancelling silently dropped
    // edits made in the last half-second before a chapter switch.
    pendingSaves.flushAll();

    // Update pane 1 if it contains spine-specific content
    if (paneState.pane1.fileType && isSpineSpecificFile(paneState.pane1.fileType)) {
      const newFilePath = `SOURCE/text/${selectedItemId}.txt`;

      // Auto-save current content before switching (CRITICAL for data integrity)
      // Auto-save is now handled by store subscriptions - no manual save needed
      /*
      if (oldContent && oldFilePath && oldFilePath !== newFilePath) {
        console.log('[SpineView] Pane 1 - Auto-saving current content before switch');
        try {
          await fileStorage.writeTextFile(workspace.id, oldFilePath, oldContent);
          console.log('[SpineView] Pane 1 - Current content saved successfully');
        } catch (err) {
          console.error('[SpineView] Pane 1 - CRITICAL: Failed to save current content before switch:', err);
          // Don't proceed with switch if we can't save current data
          throw new Error(`Failed to save current content for ${oldFilePath}: ${err}`);
        }
      }
      */

      // Update paths
      paneState.pane1.filePath = newFilePath;
      paneState.pane1.fileHref = newFilePath;

      // Content loading now handled by store switching - no manual file loading needed
      // await loadFileIntoPane(1, newFilePath, paneState.pane1.fileType);

      // console.log('[SpineView] Pane 1 - Content length after switch:', paneState.pane1.content.length);
    }

    // Update pane 2 if it contains spine-specific content
    if (paneState.pane2.fileType && isSpineSpecificFile(paneState.pane2.fileType)) {
      const newFilePath = `SOURCE/text/${selectedItemId}.txt`;

      // Auto-save is now handled by store subscriptions - no manual save needed
      /*
      if (oldContent && oldFilePath && oldFilePath !== newFilePath) {
        console.log('[SpineView] Pane 2 - Auto-saving current content before switch');
        try {
          await fileStorage.writeTextFile(workspace.id, oldFilePath, oldContent);
          console.log('[SpineView] Pane 2 - Current content saved successfully');
        } catch (err) {
          console.error('[SpineView] Pane 2 - CRITICAL: Failed to save current content before switch:', err);
          // Don't proceed with switch if we can't save current data
          throw new Error(`Failed to save current content for ${oldFilePath}: ${err}`);
        }
      }
      */

      // Update paths
      paneState.pane2.filePath = newFilePath;
      paneState.pane2.fileHref = newFilePath;

      // Content loading now handled by store switching - no manual file loading needed
      // await loadFileIntoPane(2, newFilePath, paneState.pane2.fileType);
    }

    // Data integrity verification removed
  }

  // Debug functions removed

  /** An extension was added, updated or removed: re-read the editors they bring. */
  async function refreshExtensionEditors(): Promise<void> {
    if (!fileStorage || !extensionManager || !workspace) return;
    const workspaceId = workspace.id;
    const files = await fileStorage.listFiles(workspaceId);
    const { editors } = await collectExtensionPreviewHeads(
      extensionManager,
      fileStorage,
      workspaceId,
      files
    );
    if (workspace?.id === workspaceId) extensionEditors = editors;
  }

  // An extension's manifest was rewritten: re-read the preview markup and
  // enhancement rules it declares, which otherwise wait for a chapter switch.
  async function refreshExtensionPreview(workspaceId: string): Promise<void> {
    if (!fileStorage || !extensionManager) return;
    const files = await fileStorage.listFiles(workspaceId);
    const preview = await collectExtensionPreviewHeads(
      extensionManager,
      fileStorage,
      workspaceId,
      files
    );
    if (workspace?.id !== workspaceId) return;
    extensionPreviewHeadContent = preview.head;
    previewPatchRules = preview.rules;
    extensionEditors = preview.editors;
    await previewManager?.forcePreviewUpdate();
  }

  // Re-read a SOURCE file that was rewritten externally (e.g. an import
  // overwrite, or an agent-bridge write) into its cached editor store, so an
  // open textarea bound to that store updates in place instead of showing
  // stale content until the user switches chapters and back. Files with an
  // open store refresh the preview via the store's save subscription; files
  // WITHOUT one (not open in a pane) are handled directly below, so an
  // externally rewritten stylesheet or script still repaints the preview.
  const handleSourceFilesChanged = (event: Event) => {
    const paths = (event as CustomEvent<{ paths?: string[] }>).detail?.paths ?? [];
    if (!workspace || !workspaceService) return;
    let needsForcedUpdate = false;
    // The open editor's own scripts changed: start it again with the new ones.
    if (
      chosenEditor &&
      paths.some(p => p.startsWith(`SOURCE/extensions/${chosenEditor!.extension}/`))
    )
      editorFrame += 1;
    for (const path of paths) {
      const store = fileContentStores.get(path);
      if (store) {
        void workspaceService
          .readFile(workspace.id, path)
          .then(buffer => store.updateContent(new TextDecoder().decode(buffer)))
          .catch(() => {
            // Best-effort refresh; leave the cached content untouched on failure.
          });
        continue;
      }
      // No open store: refresh the preview's view of the file directly.
      if (/\.(css|js)$/i.test(path)) {
        if (path.startsWith('OEBPS/') && blobURLManager) {
          blobURLManager.revokeFileBlob(path.slice('OEBPS/'.length));
        }
        if (path.startsWith('SOURCE/scripts/') || path.startsWith('SOURCE/extensions/')) {
          previewManager?.invalidateTransformScripts();
        }
        needsForcedUpdate = true;
      } else if (selectedItemId && path === `SOURCE/text/${selectedItemId}.txt`) {
        const chapterId = selectedItemId;
        void workspaceService
          .readFile(workspace.id, path)
          .then(buffer =>
            previewManager?.updateContent('text', new TextDecoder().decode(buffer), chapterId)
          )
          .catch(() => {
            // Best-effort; the preview keeps its current render.
          });
      }
    }
    if (paths.some(path => /^SOURCE\/extensions\/[^/]+\/extension\.json$/.test(path))) {
      void refreshExtensionPreview(workspace.id);
    } else if (needsForcedUpdate) {
      previewManager?.forcePreviewUpdate();
    }
  };

  // Answer "is this file open in a pane, and with what content?" for the
  // agent bridge's dirty-write refusal (process/AGENT_BRIDGE.md phase 2).
  // Listeners run synchronously, so the reply callback fires before the
  // dispatching code continues — a query, not a message exchange.
  const handleAgentFileStateQuery = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        path?: string;
        reply?: (state: { open: boolean; content: string | null }) => void;
      }>
    ).detail;
    const store = detail?.path ? fileContentStores.get(detail.path) : undefined;
    detail?.reply?.({ open: !!store, content: store ? store.getContent() : null });
  };

  // Component lifecycle
  onMount(() => {
    // Register navigation guard
    guardId = navigationStore.addNavigationGuard(canLeave);

    window.addEventListener('seed:source-files-changed', handleSourceFilesChanged);
    window.addEventListener('seed:agent-file-state', handleAgentFileStateQuery);

    // Call onViewEnter
    onViewEnter();
  });

  onDestroy(() => {
    window.removeEventListener('seed:source-files-changed', handleSourceFilesChanged);
    window.removeEventListener('seed:agent-file-state', handleAgentFileStateQuery);

    // Flush pending saves while the stores backing their getContent are still
    // alive; none of them may call back into this component.
    pendingSaves.invalidateWorkspace();

    // Cancel the preview manager's queued render and invalidate any
    // in-flight render, so nothing persists or calls back into this destroyed
    // component. Safe now that cleanup() no longer revokes the shared
    // app-level BlobURLManager.
    previewManager?.cleanup();
    previewManager = null;

    // Clean up file content stores
    for (const store of fileContentStores.values()) {
      store.destroy(); // Remove from text-editor-store registry
    }
    fileContentStores.clear();

    // Store subscriptions are automatically cleaned up with store destruction

    // Clean up guard
    if (guardId) {
      navigationStore.removeNavigationGuard(guardId);
    }

    // Call onViewLeave
    onViewLeave();
  });

  // A search hit is applied once its chapter is loaded and the editor is up:
  // after a switch (the load ends, EditorPane remounts) or straight away when
  // the chapter is already open. Checking the loaded item, not selectedItemId,
  // keeps a hit for chapter C out of chapter B's text when B's load finishes
  // after C was clicked.
  $effect(() => {
    const pending = pendingEditorSelection;
    if (!pending || isLoading || readOnly || !editorPaneRef) return;
    if (selectedItem?.id !== pending.chapterId || selectedItemId !== pending.chapterId) return;
    if (applyingSelection === pending) return;
    untrack(() => void applyEditorSelection(pending));
  });

  /** The hit being applied, so an effect re-run mid-apply doesn't apply it twice. */
  let applyingSelection: PendingEditorSelection | null = null;

  async function applyEditorSelection(pending: PendingEditorSelection) {
    applyingSelection = pending;
    if (openEditor) await closeExtensionEditor();
    const textPath = `SOURCE/text/${pending.chapterId}.txt`;
    let pane: 1 | 2;
    if (paneState.pane1.selectedFileValue === 'text') pane = 1;
    else if (paneState.mode === 'dual' && paneState.pane2.selectedFileValue === 'text') pane = 2;
    else {
      // Neither visible pane shows the chapter's text: pane 1 switches to it,
      // saved like any pane choice (the user chose sticky, CHAPTER_SEARCH.md).
      pane = 1;
      await handleFileSelect({
        detail: { pane: 1, filePath: textPath, fileType: 'text' },
      } as CustomEvent);
    }
    // The pending object may have been replaced while the pane switched.
    if (pendingEditorSelection !== pending) return;
    onEditorSelectionConsumed?.();
    const paneFile = pane === 1 ? paneState.pane1.filePath : paneState.pane2.filePath;
    if (paneFile !== textPath) return;
    await tick();
    editorPaneRef?.selectRange(pane, pending.start, pending.end, pending.query);
  }

  // React to prop changes - only reload when selectedItemId actually changes
  $effect(() => {
    // Only react if selectedItemId actually changed
    if (selectedItemId !== previousSelectedItemId) {
      previousSelectedItemId = selectedItemId;

      if (workspace && spineService) {
        // Initialize services if needed
        if (!servicesInitialized) {
          initializeServices();
        }

        if (selectedItemId) {
          // A read-only EPUB has no editable source — preview its stored XHTML
          // directly instead of running (and persisting) the transform pipeline.
          loadSelected();
        } else {
          // Clear previous workspace data
          selectedItem = null;
          error = null;
          previewManager?.cleanup();
          previewManager = null;
        }
      }
    }
  });
</script>

<div class="spine-view">
  <div class="spine-view-content" inert={editorShown}>
    {#if isLoading}
      <div class="loading-state">
        <div class="spinner"></div>
        <p>{$t('Loading spine item...')}</p>
      </div>
    {:else if error}
      <div class="error-state">
        <span class="error-icon">⚠️</span>
        <p>{error}</p>
      </div>
    {:else if selectedItem && readOnly}
      <!-- Read-only EPUB: the chapter renders in the preview pane; no editor here. -->
      <div class="readonly-notice">
        <div class="readonly-icon" aria-hidden="true"><Lock size={40} aria-hidden="true" /></div>
        <h3>{$t('Read-only chapter')}</h3>
        <p>
          {readOnlyReason}
        </p>
      </div>
    {:else if selectedItem && servicesInitialized && previewManager && settingsService}
      <!-- Editor Pane -->
      <div bind:this={spineViewElement} data-spine-view class="spine-editor-wrapper">
        <EditorPane
          bind:this={editorPaneRef}
          {availableFiles1}
          {availableFiles2}
          transformError={$transformError}
          transformWarnings={$transformWarnings}
          editorMode={paneState.mode}
          pane1SelectedFile={paneState.pane1.selectedFileValue}
          pane2SelectedFile={paneState.pane2.selectedFileValue}
          bind:pane1Error
          bind:pane2Error
          pane1FileStore={pane1Store}
          pane2FileStore={pane2Store}
          {contentService}
          onPaneToggle={() => handlePaneToggle()}
          onFileSelect={(pane, filePath, fileType) =>
            handleFileSelect({ detail: { pane, filePath, fileType } } as CustomEvent)}
          onContentChange={(pane, content) =>
            handlePaneContentChange({ detail: { pane, content } } as CustomEvent)}
          {workspace}
          {audioClipService}
          {workspaceService}
          {settingsService}
          {generatorRunner}
          {extensionEditors}
          onOpenExtensionEditor={openExtensionEditor}
          {audioPluginUrl}
          {photoPluginUrl}
          {placeMapsPluginUrl}
          {midiPluginUrl}
          chapterId={selectedItemId}
          onWorkspaceUpdate={ws => onWorkspaceUpdate?.(ws)}
        />
      </div>
    {:else if !selectedItem}
      <!-- An empty book: nothing to edit until a chapter exists. -->
      <div class="loading-state">
        <p>{$t('Add a chapter to start writing.')}</p>
      </div>
    {:else}
      <div class="loading-state">
        <div class="spinner"></div>
        <p>{$t('Initializing editor...')}</p>
      </div>
    {/if}
  </div>
  {#if openEditor}
    {#key `${workspace.id} ${editorFrame}`}
      <ExtensionEditorFrame
        bind:this={extensionEditorRef}
        editor={openEditor}
        page={editorPage}
        isLoading={isChapterLoading}
        bind:shown={editorShown}
        readFile={readEditorFile}
        readImage={readEditorImage}
        isOpen={isOpenStore}
        onUnreadable={handleUnreadableBlock}
        onFailed={handleEditorFailed}
        onDone={() => void closeExtensionEditor()}
      />
    {/key}
  {/if}
</div>

<style>
  .spine-view {
    position: relative;
    height: 100%;
  }

  .spine-view-content {
    height: 100%;
  }

  /* Loading, error, and empty states */
  .loading-state,
  .error-state,
  .readonly-notice {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100vh;
    text-align: center;
    padding: var(--space-8);
    background-color: var(--color-bg-primary);
    color: var(--color-text-primary);
  }

  .readonly-icon {
    font-size: 2.5rem;
    opacity: 0.6;
    margin-bottom: var(--space-4);
  }

  .readonly-notice h3 {
    margin: 0 0 var(--space-2) 0;
    font-size: var(--text-lg);
    font-weight: var(--font-medium);
  }

  .readonly-notice p {
    margin: 0;
    max-width: 28rem;
    color: var(--color-text-secondary);
    font-size: var(--text-sm);
  }

  .spinner {
    width: 40px;
    height: 40px;
    border: 3px solid var(--color-border-default);
    border-top-color: var(--color-accent-primary);
    border-radius: 50%;
    animation: spin 1s linear infinite;
    /* Own compositor layer from insertion: the switch does synchronous work
       right after this mounts, and without the layer promotion the animation
       can't start until the blocked main thread paints it (frozen spinner). */
    will-change: transform;
    margin-bottom: var(--space-4);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .error-icon {
    font-size: var(--text-2xl);
    margin-bottom: var(--space-3);
  }

  .error-state {
    color: var(--color-error-text);
  }

  /* Spine editor wrapper for event handling */
  .spine-editor-wrapper {
    height: 100%;
    display: flex;
    flex-direction: column;
  }

  /* Reduced motion support */
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }
</style>

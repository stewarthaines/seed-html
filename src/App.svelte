<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { NO_PATCH_RULES, type PreviewPatchRules } from '$lib/preview/patch-rules';
  import { diffLines } from 'diff';
  import { randomUUID } from './lib/utils/uuid.js';
  import { workspaceOpfsPath } from './lib/plugins/contract.js';
  import { isVerticalBook, primaryLanguage } from './lib/epub/opf-utils.js';
  import { pageProgression } from './lib/epub/language-direction.js';
  import { readValidationReport } from './lib/plugins/validation-report.js';
  import { addAgentMedia, checkAgentMedia } from './lib/import/agent-media.js';
  import { waitForPackageValidator } from './lib/plugins/package-validator.js';
  import { convertManifestPathToXHTMLPath, manifestHrefToPath } from './lib/epub/path-utils.js';
  import { buildEpubcheckSection } from './lib/checks/epubcheck-section.js';
  import {
    addTranslation,
    switchTranslation,
    removeTranslation,
    swapMetadataUpdates,
    newEditionUpdates,
    translationMetaFrom,
  } from './lib/translations/editions.js';
  import type { AgentBridge, NewChapterRequest } from './lib/agent-bridge/loader.svelte.js';
  import LayoutManager from './lib/LayoutManager.svelte';
  import TopBar from './lib/components/shell/TopBar.svelte';
  import BrandBar from './lib/components/shell/BrandBar.svelte';
  import WriteSidebar from './lib/components/shell/WriteSidebar.svelte';
  import BookSidebar from './lib/components/shell/BookSidebar.svelte';
  import { DeleteBookDialog } from './lib/components/books';
  import DuplicateProjectDialog from './lib/components/workspace/DuplicateProjectDialog.svelte';
  import Toast from './lib/components/Toast.svelte';
  import { navigationStore } from './lib/navigation';
  import type { ViewType } from './lib/navigation/types';
  import AboutDialog from './lib/components/shell/AboutDialog.svelte';
  import ConfirmDialog from './lib/components/confirm/ConfirmDialog.svelte';
  import { confirmDialog } from './lib/components/confirm/confirm.svelte';
  import BottomTabs, { type PhoneTab } from './lib/components/shell/BottomTabs.svelte';
  import ChapterStrip from './lib/components/shell/ChapterStrip.svelte';
  import { viewport } from './lib/stores/viewport.svelte.js';
  import { persisted, asEnum, asJSON } from './lib/state/persisted.svelte.js';
  import { BookScripts } from './lib/preview/book-scripts.svelte.js';
  import {
    allowedScripts,
    holdScripts,
    newNonce,
    type PreviewScripts,
  } from './lib/preview/script-policy.js';
  import ScriptQuestion from './lib/components/preview/ScriptQuestion.svelte';
  import { startBookServer, bookRoutePath } from './lib/book-server/book-server.js';
  import { BOOK_SECTIONS, lastBookSection } from './lib/stores/book-section.js';
  import BooksView from './lib/navigation/views/BooksView.svelte';
  import CoverView from './lib/navigation/views/CoverView.svelte';
  import MetadataEditor from './lib/components/metadata/MetadataEditor.svelte';
  import SpineView from './lib/navigation/views/SpineView.svelte';
  import ChaptersView from './lib/navigation/views/ChaptersView.svelte';
  import PublishView, { type PackageOptions } from './lib/navigation/views/PublishView.svelte';
  import PublishedView from './lib/navigation/views/PublishedView.svelte';
  import { settingsSection } from './lib/stores/settings-section.js';
  import { mapWorkspaceIdentifiers } from './lib/import/boot-payload.js';
  import SettingsView from './lib/navigation/views/SettingsView.svelte';
  import {
    loadPluginManifest,
    findActivePlugin,
    resolvePluginEntryUrl,
  } from './lib/plugins/plugin-registry';
  import type {
    ImportEpubHandler,
    ImportOutcome,
    PluginManifestEntry,
  } from './lib/plugins/contract';
  import { replaceWorkspaceContents } from './lib/import/replace-workspace.js';
  import { changedSinceSent } from './lib/plugins/remote-books';
  import { remoteShelf } from './lib/plugins/remote-shelf.svelte.js';
  import {
    loadExtensionCatalog,
    type ExtensionCatalogEntry,
  } from './lib/extensions/extension-catalog';
  import SpineSidebar from './lib/components/SpineSidebar.svelte';
  import ChapterActions from './lib/components/ChapterActions.svelte';
  import ManifestContainer from './lib/components/manifest/ManifestContainer.svelte';
  import ManifestPreview from './lib/components/manifest/ManifestPreview.svelte';
  import OutlineView from './lib/components/outline/OutlineView.svelte';
  import ContentPreview from './lib/components/preview/ContentPreview.svelte';
  import PaneHeader from './lib/components/layout/PaneHeader.svelte';
  import OPFPreview from './lib/components/metadata/OPFPreview.svelte';
  import PreviewPane from './lib/components/spine/PreviewPane.svelte';
  import { layoutStore } from './lib/stores/layout';
  import { t, currentLocale } from './lib/i18n';
  import { EnhancedAppState } from './lib/app-state-enhanced.svelte.js';
  import { FileStorageAPI } from './lib/storage/index.js';
  import { requestPersistentStorage } from './lib/storage/persist.js';
  import { BookOpenElsewhereError, createBookLocks } from './lib/storage/book-locks.js';
  import { TransformExecutor } from './lib/transform/transform-executor.js';
  import { TransformEngine } from './lib/infrastructure/transform-engine.js';
  import { i18nService } from './lib/i18n/index.js';
  import { WorkspaceService } from './lib/services/workspace/workspace.service.js';
  import { SpineService } from './lib/services/spine/spine.service.js';
  import { applyPatchset } from './lib/track-changes/patchset-apply.js';
  import type { ResolvedChange } from './lib/track-changes/types.js';
  import type { ManifestItem } from './lib/manifest/types';
  import { MetadataService } from './lib/services/metadata/metadata.service.js';
  import { PublishService } from './lib/services/publish/publish.service.js';
  import { BlobURLManager } from './lib/blob-url/blob-url-manager.js';
  import { ExtensionManager } from './lib/extensions/extension-manager.js';
  import { EPUBPackager, type PackageProgress } from './lib/epub/EPUBPackager.js';
  import { EPUBUnpacker } from './lib/epub/EPUBUnpacker.js';
  import { generateEPUBTimestamp } from './lib/epub/opf-utils.js';
  import { ensureGeneratedNav } from './lib/outline/nav-coherence.js';
  import { SpineTransformPipeline } from './lib/transform/spine-transform-pipeline.js';
  import { createSpinePreviewManager } from './lib/transform/spine-preview-manager.js';
  import CreateProjectDialog, {
    type CreateProjectData,
  } from './lib/components/workspace/CreateProjectDialog.svelte';
  import {
    generateCoverSvg,
    generateCoverPng,
    titleHue,
    type CoverMode,
  } from './lib/epub/cover-generator.js';
  import { coverMark } from './lib/stores/cover-mark.js';
  import { exportPdf, exportChapterPdf } from './lib/pdf/pdf-export.js';
  import { describeBook } from './lib/pdf/accessible-pdf.js';
  import { previewDataPath } from './lib/preview/preview-data.js';
  import { isHttpContext, readerOverlayUrl } from './lib/reader/open-in-reader.js';
  import { packageEpubAsReadHtml } from './lib/reader/package-as-read.js';
  import { packageEpubAsSeedHtml } from './lib/epub/package-as-seed.js';
  import {
    readEmbeddedPayload,
    readEpubIdentity,
    findWorkspaceByIdentifier,
  } from './lib/import/boot-payload.js';
  import { bookLinkHostToAsk, parseBookParam } from './lib/import/book-param.js';
  import { downloadBlob } from './lib/zip/index.js';
  import { discardUnsaved } from './lib/editor/editor-saves.svelte.js';
  import { showToast } from './lib/stores/toast.svelte.js';
  import ReaderOverlay from './lib/components/reader/ReaderOverlay.svelte';
  import { writePublishSidecar } from './lib/services/publish/publish-sidecar.js';
  import { chapterSearch, chapterSourcePath } from './lib/search/chapter-search-store.svelte.js';
  import type { PendingEditorSelection } from './lib/search/chapter-search-store.svelte.js';

  // Extension manager instance
  let extensionManager = $state<ExtensionManager>();

  const simpleThemeStore = {
    setTheme: () => {
      /* no-op placeholder store */
    },
    useSystemPreference: () => {
      /* no-op placeholder store */
    },
    getCurrentTheme: () => 'system',
  };

  const simpleI18nStore = {
    setLocale: () => {
      /* no-op placeholder store */
    },
    getCurrentLocale: () => 'en',
  };

  // Create singleton FileStorageAPI and services with shared instance
  const fileStorage = FileStorageAPI.getInstance();
  const transformExecutor = new TransformExecutor();

  // Create services using shared FileStorageAPI
  const workspaceService = new WorkspaceService(fileStorage);
  const spineService = new SpineService(workspaceService);
  const metadataService = new MetadataService(workspaceService);
  const publishService = new PublishService(fileStorage);
  const epubPackager = new EPUBPackager();
  const epubUnpacker = new EPUBUnpacker();
  // Which books may run their scripts here (process/SCRIPT_EXPOSURE.md).
  const bookScripts = new BookScripts(fileStorage);

  // One tab edits a book at a time (src/lib/storage/book-locks.ts). What runs
  // over many files counts itself here, so another tab can't take the book
  // half way through it.
  const bookTasks: Record<string, number> = {};
  async function duringBookTask<T>(workspaceId: string, task: () => Promise<T>): Promise<T> {
    bookTasks[workspaceId] = (bookTasks[workspaceId] ?? 0) + 1;
    try {
      return await task();
    } finally {
      bookTasks[workspaceId] -= 1;
    }
  }

  // The chapter to come back to when a book is closed and shown again.
  let chapterToReopen: string | null = null;
  // Taking the views down sends what they have not saved yet to storage.
  async function closeBook(workspaceId: string): Promise<void> {
    if (appState?.workspace?.id !== workspaceId) return;
    chapterToReopen = appState.selectedChapterId;
    appState.workspace = null;
    await tick();
  }
  async function showBook(workspaceId: string): Promise<void> {
    // The author opened something else meanwhile.
    if (!appState || appState.workspace) return;
    await appState.loadWorkspace(workspaceId);
    appState.selectChapter(chapterToReopen);
  }

  let takingOver = $state(false);
  async function editHere(): Promise<void> {
    const id = currentWorkspaceId;
    if (!id || !appState?.bookLocks || takingOver) return;
    takingOver = true;
    try {
      if ((await appState.bookLocks.takeOver(id)) === 'busy') {
        showToast(
          $t('The other tab is still working on this book. Try again when it has finished.'),
          'error'
        );
        return;
      }
      // Read again: the other tab has changed the book since it was opened here.
      await closeBook(id);
      await showBook(id);
    } catch (error) {
      console.error('Failed to take the book over:', error);
      showToast(error instanceof Error ? error.message : $t('Failed to open the book'), 'error');
    } finally {
      takingOver = false;
    }
  }

  /** Change a book that may be open in another tab; if it is, say so. */
  async function changeBook<T>(workspaceId: string, change: () => Promise<T>): Promise<T> {
    try {
      const locks = appState?.bookLocks;
      return await (locks ? locks.withBook(workspaceId, change) : change());
    } catch (error) {
      if (!(error instanceof BookOpenElsewhereError)) throw error;
      throw new Error($t('This book is open in another tab. Close it there first.'));
    }
  }
  const deleteBook = (workspaceId: string) =>
    changeBook(workspaceId, async () => appState?.deleteWorkspace(workspaceId));

  // BlobURLManager will be created after FileStorageAPI is initialized
  let blobURLManager = $state<BlobURLManager>();

  // The dc:identifiers of every book here, for the publish plugin's shelf
  // ("known on this device" versus importable). Refreshed on mount and whenever
  // the workspace list changes (the `workspace-list-refresh` event).
  let workspaceIdentifiers = $state<Record<string, string>>({});
  const knownIdentifiers = $derived(Object.values(workspaceIdentifiers));
  async function refreshKnownIdentifiers() {
    try {
      const workspaces = (await appState?.listWorkspaces()) ?? [];
      workspaceIdentifiers = await mapWorkspaceIdentifiers(fileStorage, workspaces);
    } catch {
      workspaceIdentifiers = {};
    }
  }

  // The publish plugin asks for one of the host's own screens.
  function openPluginTarget(target: 'published' | 'destinations'): void {
    if (target === 'published') {
      navigationStore.navigateTo('published');
    } else {
      settingsSection.current = 'destinations';
      navigationStore.navigateTo('settings');
    }
  }

  // The publish plugin fetched an EPUB from a destination: import it as a new
  // book (or reopen the project that already carries its identifier).
  const importEpubFromPlugin: ImportEpubHandler = async (filename, bytes, replace) => {
    try {
      if (replace) return await updateBook(new Uint8Array(bytes), filename, replace);
      // Going to the book closes the plugin's frame, which has still to record
      // the get; Books goes there once the plugin has answered.
      return await importOrReopenEpub(new Uint8Array(bytes), filename, { show: false });
    } catch (error) {
      console.error('Import from destination failed:', error);
      showToast(error instanceof Error ? error.message : $t('Failed to import EPUB'), 'error');
      return { outcome: 'failed' };
    }
  };

  // Update: the publish plugin fetched a newer copy of a book here from a
  // destination (from the Share band for the open book, or a Books card).
  // After the author agrees, the project's contents are replaced in place
  // (src/lib/import/replace-workspace.ts); its local settings stay. The open
  // book is preferred when several projects share the identifier. Its answer
  // about scripts stays too: Update is only offered from where the book was got
  // or sent, and it is the book and its origin the author trusts.
  async function updateBook(
    payload: Uint8Array,
    filename: string,
    replace: { identifier: string; source?: string }
  ): Promise<{ outcome: ImportOutcome; identifier?: string }> {
    if (!appState) return { outcome: 'failed' };
    const workspaces = await workspaceService.listWorkspaces();
    const workspaceId =
      currentWorkspaceId && currentWorkspaceState?.opf?.metadata?.identifier === replace.identifier
        ? currentWorkspaceId
        : await findWorkspaceByIdentifier(fileStorage, workspaces, replace.identifier);
    if (!workspaceId) return { outcome: 'failed' };
    const identity = await readEpubIdentity(payload);
    if (identity.identifier !== replace.identifier) {
      showToast($t('That file is a different book.'), 'error');
      return { outcome: 'failed' };
    }
    const title = workspaces.find(w => w.id === workspaceId)?.title || $t('Untitled');
    const agreed = await confirmDialog({
      message: replace.source
        ? $t(
            'Replace this browser’s copy of “{title}” with the newer one from {destination}? Changes you haven’t sent will be lost.',
            { title, destination: replace.source }
          )
        : $t(
            'Replace this browser’s copy of “{title}” with the newer one? Changes you haven’t sent will be lost.',
            { title }
          ),
      confirmLabel: $t('Replace'),
      cancelLabel: $t('Cancel'),
    });
    if (!agreed) return { outcome: 'cancelled', identifier: replace.identifier };
    // Text still waiting to be saved belongs to the copy being replaced.
    discardUnsaved(workspaceId);
    const file = new File([payload as BlobPart], filename, { type: 'application/epub+zip' });
    await changeBook(workspaceId, () =>
      duringBookTask(workspaceId, () =>
        replaceWorkspaceContents(
          fileStorage,
          (epub, id) => epubUnpacker.unpackEPUB(epub, id),
          workspaceId,
          file,
          'workspace-' + randomUUID()
        )
      )
    );
    if (workspaceId === currentWorkspaceId) await appState.loadWorkspace(workspaceId);
    await refreshKnownIdentifiers();
    showToast($t('Updated “{title}”.', { title }), 'success');
    return { outcome: 'updated', identifier: replace.identifier };
  }

  // Transform engine initialization state
  let transformEngine: TransformEngine | null = null;
  let transformEngineReady = $state(false);
  let transformEngineError = $state<string | null>(null);

  // AppState created in proper Svelte context, initialized later
  let appState = $state<EnhancedAppState | null>(null);

  // HTTP-only plugin layer: the plugins in plugins/manifest.json. Each is used
  // wherever it is available and this browser supports it; there is no per-user
  // switch. Without the publish plugin, the core Publish feature shows.
  const PUBLISH_PLUGIN_ID = 'publish-to-remote';
  // The audio clip `panel` plugin: supersedes the built-in audio clip editor in
  // the spine item editor when available; its panel can switch to the built-in.
  const AUDIO_PLUGIN_ID = 'audio-clip-editor';
  // The photo-regions `panel` plugin: adds a face-tagging panel to the spine
  // item editor when available. No built-in equivalent, so the panel
  // is simply absent otherwise.
  const PHOTO_PLUGIN_ID = 'photo-regions';
  // The place-maps `panel` plugin: locates the places a chapter names and adds
  // a small locator map for each to the book (process/PLACE_MAPS.md). No
  // built-in equivalent, so the panel is simply absent otherwise.
  const PLACE_MAPS_PLUGIN_ID = 'place-maps';
  // The midi-note-entry `panel` plugin: writes the notes played on a MIDI
  // keyboard at the editor's cursor (process/MIDI_NOTE_ENTRY.md). Plugin-only;
  // findActivePlugin leaves it off in browsers without Web MIDI.
  const MIDI_PLUGIN_ID = 'midi-note-entry';
  // The accessible-pdf `view` plugin: takes the Make a PDF card's place on Share
  // when available; Save as PDF stays as the fallback.
  const PDF_PLUGIN_ID = 'accessible-pdf';
  let availablePlugins = $state<PluginManifestEntry[]>([]);
  // HTTP-delivered extensions catalog (extensions/manifest.json), importable per project.
  let availableExtensions = $state<ExtensionCatalogEntry[]>([]);
  let publishPluginUrl = $derived.by(() => {
    const entry = findActivePlugin(availablePlugins, PUBLISH_PLUGIN_ID);
    return entry ? resolvePluginEntryUrl(entry) : null;
  });
  let audioPluginUrl = $derived.by(() => {
    const entry = findActivePlugin(availablePlugins, AUDIO_PLUGIN_ID);
    return entry ? resolvePluginEntryUrl(entry) : null;
  });
  let photoPluginUrl = $derived.by(() => {
    const entry = findActivePlugin(availablePlugins, PHOTO_PLUGIN_ID);
    return entry ? resolvePluginEntryUrl(entry) : null;
  });
  let placeMapsPluginUrl = $derived.by(() => {
    const entry = findActivePlugin(availablePlugins, PLACE_MAPS_PLUGIN_ID);
    return entry ? resolvePluginEntryUrl(entry) : null;
  });
  let midiPluginUrl = $derived.by(() => {
    const entry = findActivePlugin(availablePlugins, MIDI_PLUGIN_ID);
    return entry ? resolvePluginEntryUrl(entry) : null;
  });
  let pdfPluginUrl = $derived.by(() => {
    // Paged.js is fetched from the app origin, as for Save as PDF.
    if (!isHttpContext()) return null;
    const entry = findActivePlugin(availablePlugins, PDF_PLUGIN_ID);
    return entry ? resolvePluginEntryUrl(entry) : null;
  });

  // Reactive getters for template access
  let currentView = $derived($navigationStore.currentView);

  // Settings and About open over whatever you were doing: the layout keeps
  // rendering the last content view underneath, and closing returns there
  // (process/APP_MAKEOVER_LIBRARY.md, phase 4).
  const OVERLAY_VIEWS: ReadonlySet<ViewType> = new Set(['settings', 'about']);
  let lastContentView = $state<ViewType>('workspace');
  $effect(() => {
    if (!OVERLAY_VIEWS.has(currentView)) lastContentView = currentView;
  });
  let contentView = $derived(OVERLAY_VIEWS.has(currentView) ? lastContentView : currentView);
  let settingsOpen = $derived(currentView === 'settings');
  let aboutOpen = $derived(currentView === 'about');

  // Close an overlay and return focus to the control that opened it.
  function closeOverlay(opener: 'nav-settings' | 'nav-about'): void {
    navigationStore.navigateTo(lastContentView);
    tick().then(() => {
      document.querySelector<HTMLElement>(`[data-testid="${opener}"]`)?.focus();
    });
  }

  // Phone: the editor and the preview are two tabs of the Write view.
  const PHONE_PANES = ['editor', 'preview'] as const;
  const phonePane = persisted<(typeof PHONE_PANES)[number]>(
    'seedhtml_phone_pane',
    'editor',
    asEnum(PHONE_PANES)
  );
  const phoneTab = $derived.by((): PhoneTab | null => {
    if (contentView === 'spine') return phonePane.current === 'preview' ? 'preview' : 'write';
    if (contentView === 'publish') return 'share';
    if (BOOK_SECTION_VIEWS.has(contentView)) return 'book';
    return null;
  });
  const BOOK_SECTION_VIEWS: ReadonlySet<ViewType> = new Set(BOOK_SECTIONS);
  function selectPhoneTab(tab: PhoneTab): void {
    if (tab === 'write' || tab === 'preview') {
      phonePane.current = tab === 'preview' ? 'preview' : 'editor';
      if (contentView !== 'spine') navigationStore.navigateTo('spine');
    } else if (tab === 'share') {
      navigationStore.navigateTo('publish');
    } else {
      navigationStore.navigateTo(
        BOOK_SECTION_VIEWS.has(contentView) ? contentView : lastBookSection.current
      );
    }
  }

  // The full package (with source) from the top bar or the Share page. Share opens
  // first so the progress is visible while the package is made.
  let epubPackaging = $state(false);
  // 0..1 while packaging: reading the files is the first half, compressing the second.
  // Null while the date and the contents page are updated, before any file is read.
  let packageProgress = $state<number | null>(null);
  async function packageCurrentBook(options?: PackageOptions): Promise<void> {
    if (!currentWorkspaceState || epubPackaging) return;
    try {
      await runPackage(options);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : $t('Failed to package EPUB'),
        'error',
        10000
      );
    }
  }

  // The Send band's "Package and send": the same package, its filename back
  // to the plugin, failures to the plugin rather than a toast.
  async function packageForSend(options?: PackageOptions): Promise<string> {
    if (epubPackaging) throw new Error($t('A package is already being made.'));
    const filename = await runPackage(options);
    if (!filename) throw new Error($t('This book cannot be packaged.'));
    return filename;
  }

  // The Share dot (process/PAVED_REMOTE_WORKFLOW.md): the open book has a
  // package newer than its last send to a destination. Package times are
  // read when the book changes and after each package; the sends come from
  // the publish plugin's cached report (remote-shelf.svelte.ts).
  let latestPackageAt = $state<number | null>(null);
  $effect(() => {
    const identifier = currentWorkspaceState?.opf?.metadata?.identifier;
    if (epubPackaging || !identifier) {
      if (!identifier) latestPackageAt = null;
      return;
    }
    let stale = false;
    publishService
      .latestPackageTime(identifier)
      .then(time => {
        if (!stale) latestPackageAt = time;
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  });
  const shareNotice = $derived.by(() => {
    if (!publishPluginUrl) return null;
    const changed = changedSinceSent(
      currentWorkspaceState?.opf?.metadata?.identifier,
      latestPackageAt,
      remoteShelf.destinations,
      remoteShelf.exchanges
    );
    if (!changed) return null;
    return $t('Changed since you sent it to {destination}, {time}', {
      destination: changed.destination.name,
      time: new Date(changed.at).toLocaleString($currentLocale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    });
  });

  async function runPackage(options?: PackageOptions): Promise<string | undefined> {
    if (!currentWorkspaceState) return undefined;
    // Before any await, so the request carries this click's activation.
    requestPersistentStorage();
    epubPackaging = true;
    packageProgress = null;
    navigationStore.navigateTo('publish');
    // A re-render takes the first half of the bar: it is most of the time.
    const rerender = options?.rerender ?? false;
    const packStart = rerender ? 0.5 : 0;
    try {
      return await handlePackageRequest(currentWorkspaceState.id, {
        rerender,
        onRenderProgress: (done, total) => {
          packageProgress = total > 0 ? (done / total) * 0.5 : 0.5;
        },
        onProgress: ({ phase, processedFiles, totalFiles }) => {
          const done = totalFiles > 0 ? processedFiles / totalFiles : 1;
          const share =
            phase === 'reading' ? done / 2 : phase === 'compressing' ? 0.5 + done / 2 : 1;
          packageProgress = packStart + share * (1 - packStart);
        },
      });
    } finally {
      epubPackaging = false;
    }
  }
  // Single canonical page heading per view (visually hidden) for screen readers, so
  // every view satisfies "page should contain a level-one heading".
  let viewTitle = $derived(
    (
      {
        about: $t('About SEED.html'),
        workspace: $t('Books'),
        cover: $t('Cover'),
        metadata: $t('Metadata'),
        manifest: $t('Manifest'),
        navigation: $t('Navigation'),
        spine: $t('Spine'),
        chapters: $t('Chapters'),
        publish: $t('Share'),
        published: $t('Published'),
        settings: $t('Settings'),
      } as Record<string, string>
    )[currentView] ?? 'SEED.html'
  );
  let isExpanded = $derived($layoutStore.sidebar.isExpanded);

  // Whether any packaged EPUBs exist in the OPFS /publish dir. Gates the Publish nav

  let currentWorkspaceId = $derived(appState?.currentWorkspaceId);
  let selectedSpineItemId = $derived(appState?.selectedChapterId); // renamed in enhanced
  let initialized = $derived(appState?.initialized || false);
  let currentWorkspaceState = $derived(appState?.workspace);
  // A regular EPUB (no SOURCE/) opens read-only: viewable, every editor disabled.
  // So does a book that another tab is editing.
  let editedElsewhere = $derived(
    !!appState && appState.editedElsewhere && !appState.readOnly && !!appState.workspace
  );
  let isReadOnly = $derived((appState?.readOnly ?? false) || editedElsewhere);
  let readOnlyReason = $derived(
    editedElsewhere
      ? $t('This book was opened in another tab, so it can’t be changed here.')
      : $t("This EPUB wasn't created in the Simple EPUB Editor, so it can't be edited.")
  );
  const readOnlyForAgent = () =>
    editedElsewhere ? 'this book is being edited in another tab' : 'this project is read-only';
  // Track-changes review mode: structure + metadata are locked (no add/remove/reorder
  // of spine or manifest items, no metadata edits) while the content editor stays live.
  // Combined with isReadOnly when gating the structural surfaces.
  let reviewMode = $derived(appState?.reviewMode ?? false);
  let structureLocked = $derived(isReadOnly || reviewMode);

  // Metadata field focus tracking for OPF preview highlighting
  let focusedMetadataField = $state<keyof import('./lib/epub/opf-utils.js').EPUBMetadata | null>(
    null
  );
  let activeMetadataTabFields = $state<string[]>([]);

  // Granular reactive signals to prevent loading flicker during metadata updates
  let workspaceMetadata = $derived(currentWorkspaceState?.opf?.metadata);
  let workspaceTitle = $derived(workspaceMetadata?.title);

  // The line under each section in the Book sidebar.
  const bookSummaries = $derived.by(() => {
    const cover = appState?.epubSettings?.cover;
    const author = workspaceMetadata?.creator?.[0]?.name;
    const fileCount = currentWorkspaceState?.opf?.manifest?.length ?? 0;
    return {
      cover:
        cover?.hue !== undefined
          ? `${cover.mode === 'light' ? $t('Dark on light') : $t('Light on dark')} · ${Math.round(cover.hue)}°`
          : undefined,
      chapters: $t('{count} chapters', { count: chapterCount }),
      metadata: author || undefined,
      manifest: $t('{count} files', { count: fileCount }),
    };
  });

  // Dynamic window title based on workspace
  let windowTitle = $derived(workspaceTitle ? `${workspaceTitle} · SEED.html` : 'SEED.html');

  // --- Book menu (top bar): duplicate and delete the open book ----------------
  let duplicateOpen = $state(false);
  let deleteOpen = $state(false);
  let deleteCoverUrl = $state<string | null>(null);
  const duplicateDefaultTitle = $derived(`${workspaceTitle || $t('Untitled Project')} (copy)`);
  const chapterCount = $derived(currentWorkspaceState?.opf?.spine?.length ?? 0);
  // Fixed-layout (pre-paginated) EPUBs are organized as pages, not chapters.
  const spineLabel = $derived(
    currentWorkspaceState?.opf?.metadata?.renditionLayout === 'pre-paginated'
      ? $t('Pages')
      : $t('Chapters')
  );

  async function openDeleteDialog() {
    if (!currentWorkspaceId) return;
    deleteCoverUrl = null;
    deleteOpen = true;
    try {
      const row = await appState?.getWorkspaceRowDetails(currentWorkspaceId);
      deleteCoverUrl = row?.coverThumbUrl ?? null;
    } catch {
      // No thumbnail; the dialog shows the title alone.
    }
  }

  async function deleteCurrentBook() {
    const id = currentWorkspaceId;
    if (!id || !appState) return;
    await deleteBook(id);
    await refreshKnownIdentifiers();
    deleteOpen = false;
    navigationStore.navigateTo('workspace');
  }

  async function duplicateCurrentBook(title: string) {
    const id = currentWorkspaceId;
    if (!id || !appState) return;
    await appState.duplicateWorkspace(id, title);
    await refreshKnownIdentifiers();
    duplicateOpen = false;
    window.dispatchEvent(new CustomEvent('workspace-list-refresh'));
    navigationStore.navigateTo('workspace');
  }

  // The chapter column's + button (and the phone chapter strip's): ChapterActions
  // listens for this event.
  function appendSpineItem() {
    window.dispatchEvent(new CustomEvent('append-spine-item', { bubbles: true }));
  }

  // Opening a book from the shelf lands in the editor, or in Details when the
  // book has no chapters yet (as import and create already do).
  function openBookView() {
    const spine = appState?.workspace?.opf?.spine ?? [];
    if (spine.length === 0) {
      navigationStore.navigateTo('metadata');
      return;
    }
    // Select the last-open chapter, or the first, which also navigates to Write.
    const remembered = appState?.selectedChapterId;
    const itemId = spine.some(item => item.idref === remembered) ? remembered : spine[0].idref;
    window.dispatchEvent(new CustomEvent('select-spine-item', { detail: { itemId } }));
  }

  // The Write tab always shows a chapter: arriving with none selected (a new
  // book, a chapter deleted, a selection that no longer exists) opens the first.
  $effect(() => {
    if (currentView !== 'spine' || !appState?.workspace) return;
    const spine = appState.workspace.opf?.spine ?? [];
    const selected = appState.selectedChapterId;
    if (spine.length === 0 || spine.some(item => item.idref === selected)) return;
    window.dispatchEvent(
      new CustomEvent('select-spine-item', { detail: { itemId: spine[0].idref } })
    );
  });

  // Manifest item selection state
  let selectedManifestItem = $state<any>(null);
  let selectedManifestItemType = $state<'manifest' | 'source' | 'opf' | null>(null);
  // Multi-selected manifest items (batch move in the details pane).
  let selectedManifestItems = $state<ManifestItem[]>([]);
  // Bumped to make the manifest table reload its SOURCE file list after a
  // SOURCE/data/ file is deleted (such deletes don't change content.opf).
  let manifestRefreshToken = $state(0);
  /** Bumped when Settings changes the book, so the editor re-reads its generators. */
  let settingsRevision = $state(0);

  // Navigation preview state, stamped with the project it was rendered for.
  let navigationPreview = $state<{ xhtml: string; workspaceId: string } | null>(null);
  // Only the open project's contents page is shown: after a switch the last
  // project's page stays hidden until the new one renders.
  let navigationPreviewContent = $derived(
    navigationPreview && navigationPreview.workspaceId === currentWorkspaceId
      ? navigationPreview.xhtml
      : null
  );

  // Spine preview state
  type SpinePreviewData = {
    xhtmlContent: string;
    persistedXhtml?: string;
    isTransforming: boolean;
    transformError: any;
    transformWarnings: string[];
    executionTime: number;
    spineItemId: string | null;
    /** The project the render was started for; null before any render. */
    workspaceId: string | null;
    previewHead: string;
    extensionPreviewHead: string;
    previewPatchRules: PreviewPatchRules;
    documentPath?: string;
  };
  const EMPTY_SPINE_PREVIEW: SpinePreviewData = {
    xhtmlContent: '',
    isTransforming: false,
    transformError: null,
    transformWarnings: [],
    executionTime: 0,
    spineItemId: null,
    workspaceId: null,
    previewHead: '',
    extensionPreviewHead: '',
    previewPatchRules: NO_PATCH_RULES,
  };
  let spinePreviewStore = $state<SpinePreviewData>(EMPTY_SPINE_PREVIEW);
  // The preview everything reads: the last render if it belongs to the open
  // project, otherwise empty. Chapter ids repeat across projects, so a render
  // left over from the previous project must not show, nor pass to the bridge
  // as the new project's chapter.
  let spinePreviewData = $derived(
    spinePreviewStore.workspaceId === currentWorkspaceId ? spinePreviewStore : EMPTY_SPINE_PREVIEW
  );

  // Services are private in EnhancedAppState - workspace operations go through app state methods
  // No direct service access needed since EnhancedAppState handles service coordination

  // Handle manifest item selection
  const handleManifestItemSelect = (event: { item: any; type: 'manifest' | 'source' | 'opf' }) => {
    selectedManifestItem = event.item;
    selectedManifestItemType = event.type;
  };

  // Batch moves leave stale cached blob URLs behind — the moved files' old
  // locations, and rewritten stylesheets whose cached blobs still carry the
  // old url() spellings.
  const handleManifestFilesMoved = (staleHrefs: string[]) => {
    if (!blobURLManager) return;
    for (const href of staleHrefs) {
      blobURLManager.revokeFileBlob(href);
    }
  };

  // Handle metadata changes - refresh workspace list when author/title changes
  const handleMetadataChanged = async (detail: {
    field: string;
    value: any;
    verticalChanged?: boolean;
  }) => {
    const { field } = detail;

    // Each chapter carries the style for vertical text.
    if (detail.verticalChanged && appState?.workspace) {
      await regenerateAllChapters(appState.workspace.id);
      manifestRefreshToken += 1;
    }

    // Switching to fixed layout retargets the default spine naming: generated
    // items in a fixed-layout book are pages, not chapters (and back again).
    // Only the counterpart default is rewritten, so a hand-edited
    // spine_basename in SOURCE/settings.json survives the toggle.
    if (field === 'renditionLayout' && appState && currentWorkspaceState) {
      try {
        const settingsService = appState.getSettingsService();
        const settings = await settingsService.loadEPUBSettings(currentWorkspaceState.id);
        const target = detail.value === 'pre-paginated' ? 'page' : 'chapter';
        const counterpart = target === 'page' ? 'chapter' : 'page';
        if (settings.spine_basename === counterpart) {
          await settingsService.saveEPUBSettings(currentWorkspaceState.id, {
            ...settings,
            spine_basename: target,
          });
        }
      } catch (err) {
        console.warn('Failed to retarget spine_basename for layout change:', err);
      }
    }

    // Refresh workspace list for fields that affect workspace display
    if (field === 'creator' || field === 'title' || field === 'language') {
      // Trigger workspace list refresh by dispatching event to the Books shelf
      // Since we don't have direct access to the loadWorkspaces function,
      // we'll emit a custom event that the Books shelf can listen for
      window.dispatchEvent(new CustomEvent('workspace-list-refresh'));
    }
  };

  // Handle metadata field focus for OPF preview highlighting
  const handleMetadataFieldFocus = (detail: {
    field: keyof import('./lib/epub/opf-utils.js').EPUBMetadata | null;
  }) => {
    focusedMetadataField = detail.field;
  };

  // Track the active metadata tab's fields (for soft group highlighting), and
  // drop a stale focused field when the tab changes.
  const handleMetadataTabFields = (detail: { fields: string[] }) => {
    activeMetadataTabFields = detail.fields;
    focusedMetadataField = null;
  };

  // Handle navigation preview update
  const handleNavigationPreviewUpdate = (event: {
    xhtml: string;
    warnings?: string[];
    workspaceId: string;
  }) => {
    navigationPreview = { xhtml: event.xhtml, workspaceId: event.workspaceId };
  };

  // Handle navigation anchor clicks
  // Previous/next chapter for the preview header's navigation arrows, in spine
  // order around the chapter currently previewed. Null at either end.
  const spineNeighbors = $derived.by(() => {
    const spine = currentWorkspaceState?.opf?.spine;
    const id = spinePreviewData.spineItemId;
    if (!spine || !id) return { prev: null, next: null };
    const index = spine.findIndex(item => item.idref === id);
    if (index === -1) return { prev: null, next: null };
    return {
      prev: spine[index - 1]?.idref ?? null,
      next: spine[index + 1]?.idref ?? null,
    };
  });

  function handleNavigationClick(chapterId: string, fragment?: string) {
    // Find the manifest item whose href's filename is exactly the link's. A
    // substring test would send james_mccoll.xhtml to john_james_mccoll.xhtml.
    const fileName = `${chapterId}.xhtml`;
    const manifestItem = currentWorkspaceState?.opf?.manifest?.find(
      item => item.href?.split('/').pop() === fileName
    );

    if (manifestItem) {
      // Use the exact same event flow as SpineSidebar
      const event = new CustomEvent('select-spine-item', {
        detail: { itemId: manifestItem.id, fragment },
        bubbles: true,
      });
      window.dispatchEvent(event);
    }
  }

  /**
   * Mirror chapter selection into the browser history so Back/Forward walk
   * chapters. State-only pushState — the URL never changes, and the hash
   * stays free for the remote-EPUB import fragment (handleHashChange). The
   * first user navigation replaces the bare entry with the chapter it is
   * leaving, so Back from the second chapter reaches the first rather than
   * a dead entry. pushState can throw in odd contexts (some engines under
   * file:); history integration then degrades to nothing, never to a broken
   * chapter switch.
   */
  function recordChapterInHistory(
    itemId: string,
    fragment: string | undefined,
    fromHistory: boolean
  ): void {
    if (fromHistory) return;
    try {
      const current = history.state as { seedChapter?: string; seedView?: string } | null;
      if (current?.seedChapter === itemId) return; // re-selecting the open chapter
      if (
        !current?.seedChapter &&
        !current?.seedView &&
        appState?.selectedChapterId &&
        appState.selectedChapterId !== itemId
      ) {
        history.replaceState({ seedChapter: appState.selectedChapterId }, '');
      }
      history.pushState({ seedChapter: itemId, fragment }, '');
    } catch {
      // History unavailable — chapter switching works without it.
    }
  }

  // Non-spine views become history entries too, so Back walks every screen
  // the user actually saw — without this, a Settings visit is invisible to
  // history and Back skips straight past the chapter beneath it. Chapter
  // entries own the spine view; the same state-only pushState rules apply.
  $effect(() => {
    const view = currentView;
    if (view === lastRecordedView) return;
    const previous = lastRecordedView;
    lastRecordedView = view;
    if (previous === null) return; // the restored startup view
    if (suppressViewHistoryPush) {
      suppressViewHistoryPush = false;
      return;
    }
    if (view === 'spine') return;
    try {
      const current = history.state as { seedView?: string } | null;
      if (current?.seedView === view) return;
      history.pushState({ seedView: view }, '');
    } catch {
      // History unavailable — view switching works without it.
    }
  });

  // Handle spine preview update
  let previewUpdate = 0;
  const handleSpinePreviewUpdate = async (detail: {
    xhtmlContent: string;
    persistedXhtml?: string;
    isTransforming: boolean;
    transformError: any;
    transformWarnings: string[];
    executionTime: number;
    spineItemId: string | null;
    workspaceId: string;
    previewHead?: string;
    extensionPreviewHead?: string;
    previewPatchRules?: PreviewPatchRules;
    documentPath?: string;
  }) => {
    const markup = [detail.xhtmlContent, detail.previewHead, detail.extensionPreviewHead].filter(
      (part): part is string => !!part
    );
    // Only the newest render may be shown; a held one waits for its scripts to
    // be looked up.
    const update = ++previewUpdate;
    if (bookScripts.isHeld(detail.workspaceId)) {
      const allowed = await allowedScripts(markup, bookScripts.rulesFor(detail.workspaceId));
      if (update !== previewUpdate) return;
      allowedInPreview = allowed;
    }
    if (detail.spineItemId !== spinePreviewStore.spineItemId) questionFor = null;
    spinePreviewStore = {
      xhtmlContent: detail.xhtmlContent,
      persistedXhtml: detail.persistedXhtml,
      isTransforming: detail.isTransforming,
      transformError: detail.transformError,
      transformWarnings: detail.transformWarnings,
      executionTime: detail.executionTime,
      spineItemId: detail.spineItemId,
      workspaceId: detail.workspaceId,
      previewHead: detail.previewHead ?? '',
      extensionPreviewHead: detail.extensionPreviewHead ?? '',
      previewPatchRules: detail.previewPatchRules ?? NO_PATCH_RULES,
      documentPath: detail.documentPath,
    };
  };

  // The served book (process/PREVIEW_SERVED_BOOK.md): over http the service
  // worker answers /__book/… by asking this page, and the preview document
  // gets a base URL there. Whether a worker controls the page is tracked so
  // the base appears once it does.
  let bookServed = $state(
    typeof navigator !== 'undefined' &&
      location.protocol.startsWith('http') &&
      !!navigator.serviceWorker?.controller
  );
  $effect(() => {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
    const onControl = () => (bookServed = !!navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', onControl);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onControl);
  });
  let previewBaseUrl = $derived(
    bookServed && currentWorkspaceId && spinePreviewData.documentPath
      ? bookRoutePath(currentWorkspaceId, spinePreviewData.documentPath, location.origin)
      : null
  );

  // Whether the open book's scripts wait for the author. The records replaced a
  // per-book switch for books with no SOURCE/, whose answers are carried over.
  let scriptsHeld = $derived(bookScripts.isHeld(currentWorkspaceId));
  function allowedReadOnlyBooks(): string[] {
    return persisted<string[]>('seedhtml_scripts_allowed_books', [], asJSON<string[]>()).current;
  }

  // What a preview surface needs to hold this book's scripts, or not to.
  let allowedInPreview = $state.raw<ReadonlySet<string>>(new Set());
  let sectionNonce = $derived(sectionNonceFor(bookScripts.revision));
  let previewScripts = $derived<PreviewScripts>({
    held: scriptsHeld,
    allowed: allowedInPreview,
    revision: bookScripts.revision,
    sectionNonce,
  });
  function sectionNonceFor(_revision: number): string {
    return newNonce();
  }

  // The book in which something was held back: there is a question to ask.
  let questionFor = $state<string | null>(null);
  let askAboutScripts = $derived(
    scriptsHeld && currentWorkspaceId !== null && questionFor === currentWorkspaceId
  );
  function noteHeldScripts(): void {
    questionFor = currentWorkspaceId ?? null;
  }
  async function runBookScripts(): Promise<void> {
    if (currentWorkspaceId) await bookScripts.open(currentWorkspaceId);
  }

  // The contents page is the app's own work from the book's headings, so no
  // script in it is one the app knows.
  let heldNavigation = $derived(
    scriptsHeld && navigationPreviewContent
      ? holdScripts(navigationPreviewContent, {
          nonce: newNonce(),
          allowed: new Set(),
          meta: true,
        })
      : null
  );
  $effect(() => {
    if (heldNavigation?.found) noteHeldScripts();
  });
  $effect.pre(() => {
    const held = scriptsHeld;
    blobURLManager?.setHoldDocuments(held);
  });

  // Handle preview click for text selection in editor
  const handlePreviewClick = (detail: {
    text: string;
    documentPosition: number;
    elementType: string;
  }) => {
    // Deixis for the agent bridge: the last thing the author pointed at.
    lastPreviewClick = {
      kind: 'click',
      ...detail,
      chapterId: spinePreviewData.spineItemId,
      at: Date.now(),
    };
    // Dispatch custom event to SpineView to handle text selection
    const spineViewElement = document.querySelector('[data-spine-view]');
    if (spineViewElement) {
      spineViewElement.dispatchEvent(
        new CustomEvent('preview-click', {
          detail,
          bubbles: true,
        })
      );
    }
  };

  // --- Agent bridge (localhost-only; process/AGENT_BRIDGE.md) -------------------
  // Available wherever the app is served from the author's own machine — the dev
  // server and the npm package (`npx seed-html`) alike — because the bridge socket
  // is ws://localhost:8747: from any other host it could only dial the VISITOR's
  // machine. Hidden on the hosted site and file:/EPUB-embedded copies. The bridge
  // module stays an external asset fetched on first click (dev middleware serves
  // it from source; the build copies it to dist/agent-bridge/).
  const agentBridgeAvailable = ['localhost', '127.0.0.1'].includes(
    globalThis.location?.hostname ?? ''
  );
  let lastPreviewClick = $state<Record<string, unknown> | null>(null);
  let agentBridge = $state<AgentBridge | null>(null);
  let agentMountEl = $state<HTMLDivElement>();
  // The mounted spine preview, for the bridge's live axe run (unset outside
  // the spine view — the checks tool reports a11y unavailable then).
  let previewPaneRef = $state<PreviewPane | undefined>();

  // A bridge write grant is bound to the project it was given for: tell a
  // running bridge whenever the open project changes, so the grant clears.
  $effect(() => {
    void currentWorkspaceState?.id;
    agentBridge?.projectChanged();
  });

  // A #fragment travelling with a chapter switch (preview link or history
  // Back/Forward), consumed by the preview once that chapter renders.
  let pendingPreviewFragment = $state<{ chapterId: string; fragment: string } | null>(null);

  // A search hit travelling with a chapter switch, consumed by the editor once
  // that chapter's text is loaded (process/CHAPTER_SEARCH.md). A fresh object
  // per hit, so opening the same hit twice selects it twice.
  let pendingEditorSelection = $state<PendingEditorSelection | null>(null);

  // Chapter search follows the open book and its spine; every spine item is
  // searched, and one without a plain-text source simply has no text.
  $effect(() => {
    const workspaceId = currentWorkspaceState?.id ?? null;
    const ids = (currentWorkspaceState?.opf?.spine ?? []).map(item => item.idref);
    untrack(() =>
      chapterSearch.attach(workspaceId, ids, async (wsId, chapterId) => {
        const path = chapterSourcePath(chapterId);
        if (!(await fileStorage.fileExists(wsId, path))) return null;
        return fileStorage.readTextFile(wsId, path);
      })
    );
  });

  // Suppresses the view-history effect for the view change that history
  // itself caused (Back/Forward restoring a view must not push a new entry).
  let suppressViewHistoryPush = false;
  // The last view the history effect saw; null until its first run, so the
  // restored startup view never records an entry.
  let lastRecordedView: ViewType | null = null;

  /**
   * Show chapter `id` in the Write view for the bridge's seed_show_chapter and
   * wait for its render to settle (a fresh preview update for that chapter
   * that is no longer transforming), so the agent's next measurement or check
   * describes it rather than the chapter before.
   */
  async function showChapterForAgent(id: string): Promise<{
    chapterId: string;
    rendered: boolean;
    error?: string;
    warnings: string[];
  }> {
    const workspace = currentWorkspaceState;
    if (!workspace) throw new Error('no project open');
    if (!workspace.opf.spine.some(item => item.idref === id)) {
      throw new Error(`no chapter "${id}" in the book`);
    }
    const before = spinePreviewData;
    const alreadyShown =
      currentView === 'spine' && before.spineItemId === id && !before.isTransforming;
    if (!alreadyShown) {
      window.dispatchEvent(new CustomEvent('select-spine-item', { detail: { itemId: id } }));
    }
    const deadline = Date.now() + 30_000;
    for (;;) {
      const data = spinePreviewData;
      const settled =
        data.spineItemId === id &&
        !data.isTransforming &&
        (alreadyShown || data !== before) &&
        (data.xhtmlContent !== '' || data.transformError);
      if (settled) {
        const error = data.transformError
          ? String(data.transformError.message ?? data.transformError)
          : undefined;
        return {
          chapterId: id,
          rendered: !error,
          ...(error ? { error } : {}),
          warnings: [...data.transformWarnings],
        };
      }
      if (Date.now() > deadline) {
        throw new Error(`chapter "${id}" did not finish rendering within 30 seconds`);
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  /**
   * Check an agent's new-chapter request against the open book (the bridge's
   * create_chapter tool). The id is taken as given: a renamed chapter would
   * break the links the agent writes to it.
   */
  async function checkNewChapter(request: NewChapterRequest): Promise<{
    id: string;
    after: string | null;
    linear: boolean;
  }> {
    const workspace = currentWorkspaceState;
    if (!workspace) throw new Error('no project open');
    if (structureLocked) {
      throw new Error(
        reviewMode
          ? 'track changes is on, and it locks the chapter list — ask the author to turn it off to add chapters'
          : readOnlyForAgent()
      );
    }
    const id = request.id;
    if (!/^[a-z][a-z0-9_-]*$/.test(id)) {
      throw new Error(
        `"${id}" cannot be used as a chapter id — use lowercase letters, digits, "-" or "_", starting with a letter`
      );
    }
    if (workspace.opf.manifest.some(item => item.id === id)) {
      throw new Error(`the id "${id}" is already used in this book — choose another`);
    }
    const sourcePath = `SOURCE/text/${id}.txt`;
    if (await workspaceService.fileExists(workspace.id, sourcePath)) {
      throw new Error(
        `${sourcePath} already exists but is not a chapter in the book — choose another id, or ask the author`
      );
    }
    const spine = workspace.opf.spine;
    let after: string | null = spine.length ? spine[spine.length - 1].idref : null;
    if (request.after !== undefined) {
      if (!spine.some(item => item.idref === request.after)) {
        throw new Error(`no chapter "${request.after}" in the book to place it after`);
      }
      after = request.after;
    }
    return { id, after, linear: request.linear };
  }

  async function toggleAgentBridge(): Promise<void> {
    if (!agentBridgeAvailable) return;
    if (!agentBridge) {
      const { createAgentBridge } = await import('./lib/agent-bridge/loader.svelte.js');
      agentBridge = createAgentBridge(() => ({
        wsUrl: 'ws://localhost:8747',
        mountEl: agentMountEl!,
        getProjectInfo: () => ({
          workspaceId: currentWorkspaceState?.id ?? null,
          title: appState?.workspace?.opf?.metadata?.title ?? null,
          language: primaryLanguage(appState?.workspace?.opf?.metadata) || null,
          // The browser IS the agent's render target — engine identity shapes
          // preview diagnosis (paged raster, foliate clamps), so say it up front.
          userAgent: navigator.userAgent,
          // Read live from app state, not captured: the author can toggle
          // track changes while the bridge is connected.
          reviewMode: appState?.reviewMode ?? false,
        }),
        getWorkspaceDir: async () => {
          const id = currentWorkspaceState?.id;
          if (!id) return null;
          let dir = await navigator.storage.getDirectory();
          for (const segment of workspaceOpfsPath(id)) dir = await dir.getDirectoryHandle(segment);
          return dir;
        },
        getRenderedXhtml: () =>
          spinePreviewData.xhtmlContent
            ? { chapterId: spinePreviewData.spineItemId, xhtml: spinePreviewData.xhtmlContent }
            : null,
        getLastClick: () => lastPreviewClick,
        getChecks: async () => ({
          chapterId: spinePreviewData.spineItemId ?? null,
          a11y: previewPaneRef
            ? await previewPaneRef.runChecksForAgent()
            : {
                status: 'unavailable',
                reason: 'no chapter preview open — open a chapter in the spine editor',
              },
          epubcheck: buildEpubcheckSection(
            readValidationReport(),
            appState?.workspace?.opf?.metadata
          ),
        }),
        inspectElements: params =>
          previewPaneRef
            ? previewPaneRef.inspectForAgent(params.selectors, params.properties, params.surface)
            : {
                status: 'unavailable',
                reason: 'no chapter preview open — open a chapter in the spine editor',
              },
        // Writes route through workspaceService (the editor's own save path),
        // so copy-on-write snapshots and cache hygiene hold; the event tells
        // SpineView to reload open stores and repaint the preview.
        writeTextFile: async (path, text, workspaceId) => {
          if (currentWorkspaceState?.id !== workspaceId) {
            throw new Error('the open project changed — write refused');
          }
          await workspaceService.writeFile(workspaceId, path, text);
          window.dispatchEvent(
            new CustomEvent('seed:source-files-changed', { detail: { paths: [path] } })
          );
        },
        writeBinaryFile: async (path, bytes, workspaceId) => {
          if (currentWorkspaceState?.id !== workspaceId) {
            throw new Error('the open project changed — write refused');
          }
          // copy into a fresh ArrayBuffer (the service type excludes SharedArrayBuffer)
          const buffer = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(buffer).set(bytes);
          await workspaceService.writeBinaryFile(workspaceId, path, buffer);
          window.dispatchEvent(
            new CustomEvent('seed:source-files-changed', { detail: { paths: [path] } })
          );
        },
        // Code writes are reviewed as a diff, every time — the renderer already
        // exists (InlineTextDiff), so the bridge module delegates the drawing
        // and keeps the decision. Mounted imperatively behind a dynamic import
        // so no bridge UI reaches a production bundle.
        reviewWrite: async ({ path, current, incoming, bytes, signal }) => {
          const [{ mount, unmount }, { default: AgentWriteReviewDialog }] = await Promise.all([
            import('svelte'),
            import('./lib/components/agent-bridge/AgentWriteReviewDialog.svelte'),
          ]);
          const host = document.createElement('div');
          document.body.appendChild(host);
          return await new Promise<'accept' | 'deny'>(resolve => {
            let app: Record<string, unknown> | undefined;
            let settled = false;
            const finish = (choice: 'accept' | 'deny'): void => {
              if (settled) return;
              settled = true;
              signal.removeEventListener('abort', onAbort);
              if (app) void unmount(app);
              host.remove();
              resolve(choice);
            };
            const onAbort = (): void => finish('deny');
            app = mount(AgentWriteReviewDialog, {
              target: host,
              props: { path, current, incoming, bytes, onDecision: finish },
            });
            // Aborted before the dialog even mounted (disconnect races the
            // dynamic import): close it immediately rather than orphan it.
            if (signal.aborted) finish('deny');
            else signal.addEventListener('abort', onAbort);
          });
        },
        diffStat: (current, incoming) => {
          let added = 0;
          let removed = 0;
          for (const part of diffLines(current ?? '', incoming ?? '')) {
            if (!part.added && !part.removed) continue;
            const lines = part.value.split('\n');
            if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
            if (part.added) added += lines.length;
            else removed += lines.length;
          }
          return { added, removed };
        },
        checkNewChapter: request => checkNewChapter(request),
        createChapter: async (request, workspaceId) => {
          if (currentWorkspaceState?.id !== workspaceId) {
            throw new Error('the open project changed — chapter not added');
          }
          const plan = await checkNewChapter(request);
          const workspace = currentWorkspaceState;
          const index = plan.after
            ? workspace.opf.spine.findIndex(item => item.idref === plan.after) + 1
            : 0;
          const result = await spineService.addChapter(workspace, {
            title: request.title || plan.id,
            baseName: plan.id,
            linear: plan.linear,
            createSourceFile: true,
            sourceText: request.text,
            insertIndex: index,
          });
          // The service derives a unique id from the base name; checkNewChapter
          // made sure the name was free, so a different id means the book
          // changed underneath — say so rather than report the wrong id.
          if (result.newChapter.id !== plan.id) {
            throw new Error(`chapter was added as ${result.newChapter.id}, not ${plan.id}`);
          }
          if (appState) appState.workspace = result.updatedWorkspace;
          return {
            id: plan.id,
            after: plan.after,
            linear: plan.linear,
            sourcePath: result.newChapter.sourcePath ?? `SOURCE/text/${plan.id}.txt`,
          };
        },
        showChapter: id => showChapterForAgent(id),
        renderChapters: async ids => {
          const workspaceId = currentWorkspaceState?.id;
          if (!workspaceId) throw new Error('no project open');
          if (isReadOnly) throw new Error(readOnlyForAgent());
          if (ids) {
            const known = new Set(currentWorkspaceState!.opf.spine.map(item => item.idref));
            const unknown = ids.filter(id => !known.has(id));
            if (unknown.length) throw new Error(`not chapters in the book: ${unknown.join(', ')}`);
          }
          return renderChapters(workspaceId, ids);
        },
        packageBook: async () => {
          const workspaceId = currentWorkspaceState?.id;
          if (!workspaceId) throw new Error('no project open');
          if (isReadOnly) throw new Error(readOnlyForAgent());
          const filename = await handlePackageRequest(workspaceId);
          if (!filename) throw new Error('packaging produced no file');
          return { filename };
        },
        validatePackage: async () => {
          if (!currentWorkspaceState) throw new Error('no project open');
          if (!publishPluginUrl) {
            throw new Error(
              'validation needs the publishing plugin, which is off — the author can turn it on in Settings'
            );
          }
          navigationStore.navigateTo('publish');
          const validator = await waitForPackageValidator(30_000);
          return { ...(await validator()) };
        },
        checkMedia: async request => {
          const workspace = currentWorkspaceState;
          if (!workspace) throw new Error('no project open');
          if (structureLocked) {
            throw new Error(
              reviewMode
                ? 'track changes is on, and it locks the book’s file list — ask the author to turn it off to add media'
                : readOnlyForAgent()
            );
          }
          const plan = await checkAgentMedia(request, workspace, workspaceService);
          return { ...plan, fromChapter: convertManifestPathToXHTMLPath(plan.href) };
        },
        addMedia: async (request, workspaceId) => {
          const workspace = currentWorkspaceState;
          if (!workspace || workspace.id !== workspaceId) {
            throw new Error('the open project changed — nothing was added');
          }
          const plan = await checkAgentMedia(request, workspace, workspaceService);
          const added = await addAgentMedia(request, plan, workspace, workspaceService);
          // Hand the manifest change to app state before anything else, or the
          // next OPF save drops it.
          if (appState && added.workspace !== workspace) appState.workspace = added.workspace;
          window.dispatchEvent(
            new CustomEvent('seed:source-files-changed', {
              detail: {
                paths: [manifestHrefToPath(workspace.pathInfo.basePath, added.href)],
              },
            })
          );
          if (added.href !== plan.href) {
            throw new Error(`the file was added as ${added.href}, not ${plan.href}`);
          }
          return { href: added.href, fromChapter: convertManifestPathToXHTMLPath(added.href) };
        },
        isFileDirty: (path, diskText) => {
          if (diskText === null) return false;
          let dirty = false;
          window.dispatchEvent(
            new CustomEvent('seed:agent-file-state', {
              detail: {
                path,
                reply: (state: { open: boolean; content: string | null }) => {
                  dirty = state.open && state.content !== null && state.content !== diskText;
                },
              },
            })
          );
          return dirty;
        },
      }));
    }
    await agentBridge.toggle();
  }

  // Handle manifest item deletion (single item or the whole multi-selection)
  const handleManifestItemDelete = async (detail: { itemIds: string[] }) => {
    if (!currentWorkspaceState || !appState || isReadOnly || detail.itemIds.length === 0) return;

    const confirmed = await confirmDialog({
      message:
        detail.itemIds.length === 1
          ? $t('Are you sure you want to delete this item?')
          : $t('Delete {count} items? This cannot be undone.', { count: detail.itemIds.length }),
      confirmLabel: $t('Delete'),
      danger: true,
    });
    if (!confirmed) return;

    try {
      // Remove sequentially, threading the returned workspace through each call
      // (every removal saves the OPF).
      let workspace = currentWorkspaceState;
      for (const itemId of detail.itemIds) {
        workspace = await workspaceService.removeManifestItem(workspace, itemId);
      }

      // Update the workspace state in appState (same pattern as upload)
      appState.workspace = workspace;

      // Clear selection if a deleted item was selected
      if (selectedManifestItem && detail.itemIds.includes(selectedManifestItem.id)) {
        selectedManifestItem = null;
        selectedManifestItemType = null;
      }
      selectedManifestItems = selectedManifestItems.filter(
        item => !detail.itemIds.includes(item.id)
      );
    } catch (error) {
      console.error('Failed to delete manifest item:', error);
      // Could add a toast notification here in the future
    }
  };

  // Delete a path-based file the manifest preview allows deleting: a
  // transform-created SOURCE/data/ file, or an unmanifested stray (a workspace
  // file the book never references — packaging preserves those, so this is the
  // only way they leave). Neither is in content.opf, so the file is deleted
  // directly and the table nudged to reload (its workspace reference is
  // unchanged). Each service method re-checks its own guard.
  const handleSourceFileDelete = async (detail: { path: string }) => {
    if (!currentWorkspaceState || isReadOnly) return;

    const name = detail.path.split('/').pop() || detail.path;
    const confirmed = await confirmDialog({
      message: $t('Delete {name}? This cannot be undone.', { name }),
      confirmLabel: $t('Delete'),
      danger: true,
    });
    if (!confirmed) return;

    try {
      if (detail.path.startsWith('SOURCE/')) {
        await workspaceService.deleteSourceFile(currentWorkspaceState, detail.path);
      } else {
        await workspaceService.deleteUnmanifestedFile(currentWorkspaceState, detail.path);
      }

      if (
        selectedManifestItemType === 'source' &&
        selectedManifestItem &&
        selectedManifestItem.path === detail.path
      ) {
        selectedManifestItem = null;
        selectedManifestItemType = null;
      }
      manifestRefreshToken += 1;
    } catch (error) {
      console.error('Failed to delete SOURCE file:', error);
    }
  };

  // Apply resolved track-changes items to the current project. Content-only (chapter
  // text via overwriteChapter, CSS/JS via writeFile); the OPF is unchanged.
  const handleApplyPatchset = async (resolved: ResolvedChange[]) => {
    if (!currentWorkspaceState) return;
    const { changedPaths } = await applyPatchset(
      { spineService, workspaceService },
      currentWorkspaceState,
      resolved
    );
    manifestRefreshToken += 1;
    if (changedPaths.length > 0) {
      window.dispatchEvent(
        new CustomEvent('seed:source-files-changed', { detail: { paths: changedPaths } })
      );
    }
  };

  // Translation editions (process/TRANSLATION_EDITIONS.md): file mechanics live
  // in the translations module; this orchestrates the OPF update and the
  // mandatory full re-render (stored XHTML bakes in xml:lang at render time).
  const handleTranslationAction = async (
    action: 'add' | 'switch' | 'remove',
    tag: string
  ): Promise<void> => {
    if (!appState?.workspace) return;
    const workspaceId = appState.workspace.id;
    const metadata = appState.workspace.opf.metadata;
    const currentTag = primaryLanguage(metadata);
    const languages = Array.isArray(metadata.language)
      ? metadata.language
      : [metadata.language].filter(Boolean);

    if (action === 'add') {
      await addTranslation(fileStorage, workspaceId, {
        currentTag,
        targetTag: tag,
        meta: translationMetaFrom(metadata),
      });
      appState.workspace = await workspaceService.updateMetadata(
        appState.workspace,
        newEditionUpdates(metadata, tag)
      );
      await regenerateAllChapters(workspaceId);
    } else if (action === 'switch') {
      const { changedPaths } = await switchTranslation(fileStorage, workspaceId, {
        fromTag: currentTag,
        toTag: tag,
        outgoingMeta: translationMetaFrom(metadata),
        applyMetadata: async (incoming, toTag, fromTag) => {
          if (!appState?.workspace) return;
          appState.workspace = await workspaceService.updateMetadata(
            appState.workspace,
            swapMetadataUpdates(appState.workspace.opf.metadata, toTag, fromTag, incoming)
          );
        },
      });
      window.dispatchEvent(
        new CustomEvent('seed:source-files-changed', { detail: { paths: changedPaths } })
      );
      await regenerateAllChapters(workspaceId);
    } else {
      await removeTranslation(fileStorage, workspaceId, tag);
      appState.workspace = await workspaceService.updateMetadata(appState.workspace, {
        language: languages.filter(t => t !== tag),
      });
    }
    manifestRefreshToken += 1;
  };

  // Go to the open book's first chapter, or its details when it has none.
  const showOpenBook = (): void => {
    const firstSpineItem = appState?.workspace?.opf?.spine?.[0];
    if (firstSpineItem) {
      appState?.selectChapter(firstSpineItem.idref);
      navigationStore.navigateTo('spine');
    } else {
      navigationStore.navigateTo('metadata');
    }
  };

  // Handle EPUB import (unified handler for local files and remote URLs)
  // Resolves true when the EPUB became a book here. `show: false` leaves going
  // to the book to the caller.
  const handleEpubImport = async (
    file?: File,
    sourceUrl?: string,
    { madeHere = false, show = true }: { madeHere?: boolean; show?: boolean } = {}
  ): Promise<boolean> => {
    if (!appState) {
      console.error('AppState not initialized');
      return false;
    }

    try {
      let epubFile: File;

      if (file) {
        // Local file provided
        epubFile = file;
      } else if (sourceUrl) {
        // Remote URL provided - fetch the EPUB directly
        const response = await fetch(sourceUrl);

        if (!response.ok) {
          throw new Error(`Failed to download EPUB: ${response.status} ${response.statusText}`);
        }

        const blob = await response.blob();
        const filename = extractFilenameFromUrl(sourceUrl);
        epubFile = new File([blob], filename, { type: 'application/epub+zip' });
      } else {
        // No file or URL provided - show file picker
        const picked = await showFilePickerForEpub();
        // Cancelling the dialog is a normal user action, not an error — quietly
        // do nothing.
        if (!picked) return false;
        epubFile = picked;
      }

      // Generate unique workspace ID
      const workspaceId = 'workspace-' + randomUUID();
      // It came from elsewhere, so its scripts wait for the author.
      if (madeHere) await bookScripts.open(workspaceId);
      else await bookScripts.hold(workspaceId);

      // Unpack EPUB to workspace
      const result = await epubUnpacker.unpackEPUB(epubFile, workspaceId);

      if (!result.success) {
        await bookScripts.forget(workspaceId);
        throw new Error(result.error || 'Failed to unpack EPUB');
      }

      // Load the new workspace
      await appState.loadWorkspace(workspaceId);

      if (show) showOpenBook();

      // Clear hash to clean up URL after successful import
      location.hash = '';

      // A new book — refresh the identifiers the publish plugin knows.
      await refreshKnownIdentifiers();
      return true;
    } catch (error) {
      console.error('Failed to import EPUB:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      alert(`Failed to import EPUB: ${errorMessage}`);
      return false;
    }
  };

  // Helper function to extract filename from URL
  const extractFilenameFromUrl = (url: string): string => {
    try {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      const filename = pathname.split('/').pop() || 'imported-epub.epub';
      return filename.endsWith('.epub') ? filename : `${filename}.epub`;
    } catch {
      return 'imported-epub.epub';
    }
  };

  // Show the native file picker; resolves the chosen file, or null when the user
  // cancels / selects nothing (a no-op, not an error).
  const showFilePickerForEpub = (): Promise<File | null> => {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.epub';

      input.onchange = event => {
        resolve((event.target as HTMLInputElement).files?.[0] ?? null);
      };

      input.oncancel = () => resolve(null);

      input.click();
    });
  };

  // After a catalog extension is imported, register any EPUB assets it brought
  // (e.g. a CSS theme written to OEBPS/) in the OPF manifest, then re-link them
  // into existing chapters. Idempotent: an asset already in the manifest is skipped.
  const handleExtensionAssets = async (
    assets: Array<{ target: string; media?: string }>,
    options: { rerender?: boolean } = {}
  ): Promise<void> => {
    if (!appState || !currentWorkspaceState) return;

    let workspace = currentWorkspaceState;
    let addedStylesheet = false;
    for (const asset of assets) {
      if (workspace.opf.manifest.some(item => item.href === asset.target)) continue;
      workspace = await workspaceService.addManifestItem(workspace, {
        href: asset.target,
        mediaType: asset.media,
      });
      const isCss =
        (asset.media ?? '').startsWith('text/css') || asset.target.toLowerCase().endsWith('.css');
      if (isCss) addedStylesheet = true;
    }

    appState.workspace = workspace;

    // A new stylesheet only reaches existing chapters once their stored XHTML is
    // regenerated (the packager zips stored files as-is).
    if (options.rerender) {
      reportFailedRenders(await renderChapters(workspace.id));
    } else if (addedStylesheet) {
      await regenerateAllChapters(workspace.id);
    }
  };

  /** A chapter that fails keeps its last saved XHTML; the author hears which. */
  function reportFailedRenders(results: ChapterRenderResult[]): void {
    const failed = results.filter(result => result.status === 'failed').map(r => r.id);
    if (failed.length === 0) return;
    showToast(
      $t('These chapters could not be re-rendered and keep their last version: {ids}', {
        ids: failed.join(', '),
      }),
      'error',
      10000
    );
  }

  // Regenerate every editor-authored chapter's stored XHTML so manifest changes
  // (notably a newly added stylesheet) are linked into each chapter's <head>.
  // Reuses the spine preview render+save path. Only chapters that have a text
  // source are touched, so hand-authored XHTML without a SOURCE/text/*.txt is
  // never overwritten with an empty render.
  async function regenerateAllChapters(workspaceId: string): Promise<void> {
    await renderChapters(workspaceId);
  }

  /** One chapter's outcome from {@link renderChapters}. */
  type ChapterRenderResult =
    | { id: string; status: 'rendered'; ms: number }
    | { id: string; status: 'failed'; error: string; ms: number }
    | { id: string; status: 'no-source' };

  /**
   * Render chapters' stored XHTML through the project's transforms and save it,
   * without moving the visible preview: every chapter in spine order, or the
   * `ids` given (in spine order). The pass behind regenerateAllChapters and the
   * bridge's seed_render. A chapter with no text source is reported and left
   * alone, so hand-authored XHTML is never replaced by an empty render.
   */
  function renderChapters(
    workspaceId: string,
    ids?: string[],
    onProgress?: (done: number, total: number) => void
  ): Promise<ChapterRenderResult[]> {
    return duringBookTask(workspaceId, () => renderEachChapter(workspaceId, ids, onProgress));
  }

  async function renderEachChapter(
    workspaceId: string,
    ids?: string[],
    onProgress?: (done: number, total: number) => void
  ): Promise<ChapterRenderResult[]> {
    if (!transformEngine || !extensionManager) return [];

    const workspace = await workspaceService.loadWorkspace(workspaceId);
    const wanted = ids ? new Set(ids) : null;
    const spine = (workspace.opf.spine ?? []).filter(item => !wanted || wanted.has(item.idref));
    if (spine.length === 0) return [];
    const results: ChapterRenderResult[] = [];
    // The manager reports each render through these callbacks; the loop below
    // reads what the current chapter's render said.
    let lastError: string | null = null;

    const settingsService = appState!.getSettingsService();
    // A throwaway blob manager so this pass's blob URLs are separable from the
    // app-level manager's live preview URLs; revoked in the finally below.
    const scratchBlobs = new BlobURLManager({
      fileStorage,
      basePath: 'OEBPS',
      maxBlobURLs: 2000,
      onCapacityReached: () => {
        /* scratch pass — capacity pressure is irrelevant, URLs are discarded */
      },
    });

    const manager = createSpinePreviewManager(
      workspaceId,
      spine[0].idref,
      fileStorage,
      extensionManager,
      scratchBlobs,
      workspaceService,
      settingsService,
      transformEngine,
      { autoSave: false, persistToManifest: true },
      () => {
        /* preview output unused — this pass only persists regenerated XHTML */
      },
      event => {
        // Non-fatal for the pass: a bad chapter just isn't relinked, and the
        // caller hears which one and why.
        const where = event.error?.scriptName ? ` (${event.error.scriptName})` : '';
        lastError = `${event.stage}: ${event.error?.message ?? 'render failed'}${where}`;
      }
    );

    try {
      await manager.initialize();
      for (const item of spine) {
        const hasText = await fileStorage.fileExists(workspaceId, `SOURCE/text/${item.idref}.txt`);
        if (!hasText) {
          results.push({ id: item.idref, status: 'no-source' });
          onProgress?.(results.length, spine.length);
          continue;
        }
        // switchToSpineItem (re)loads the chapter's text; force a synchronous
        // render that persists the regenerated XHTML to the manifest.
        lastError = null;
        const started = performance.now();
        await manager.switchToSpineItem(item.idref);
        await manager.forcePreviewUpdate();
        // The chapter's XHTML is saved with its own hrefs; the blob URLs were
        // only for this render.
        scratchBlobs.cleanup();
        const ms = Math.round(performance.now() - started);
        const error = lastError as string | null;
        results.push(
          error
            ? { id: item.idref, status: 'failed', error, ms }
            : { id: item.idref, status: 'rendered', ms }
        );
        onProgress?.(results.length, spine.length);
      }
    } finally {
      manager.cleanup();
      // The manager no longer revokes injected blob managers (it doesn't own
      // them); this pass owns its scratch manager, so revoke it here.
      scratchBlobs.cleanup();
    }

    // The regeneration pass persisted content-derived manifest properties (svg,
    // mathml) straight to the OPF on disk via a throwaway manager. Refresh the
    // app's live workspace from disk so those properties are reflected in the UI
    // and survive the next full-OPF save (e.g. packaging's updateMetadata).
    if (appState) {
      appState.workspace = await workspaceService.loadWorkspace(workspaceId);
    }
    return results;
  }

  // The new-project dialog is owned here so any view can open it (the Projects
  // pane's "Create New" and the About page's "Create an EPUB Now" both do).
  let showCreateDialog = $state(false);
  // Only text-format extensions (markup languages) are offered in the dialog.
  const textFormats = $derived(availableExtensions.filter(e => e.textTransforms.length > 0));
  const openCreateDialog = () => {
    showCreateDialog = true;
  };

  // Create a project from the new-project dialog: provision it, set the author,
  // install the chosen text-format extension, then open the first chapter — so a
  // new author lands directly in a working chapter rendered through their format.
  const handleCreateProject = async (data: CreateProjectData): Promise<void> => {
    if (!appState) return;

    const workspaceId = await appState.createWorkspace(data.title, data.language);
    // Reload so the workspace id is persisted (restored on reload) and state is clean.
    await appState.loadWorkspace(workspaceId);

    if (data.author && appState.workspace) {
      appState.workspace = await workspaceService.updateMetadata(appState.workspace, {
        creator: [{ name: data.author, roles: [] }],
      });
    }

    if (data.generateCover && appState.workspace) {
      const svg = generateCoverSvg(data.title, data.author, data.hue, undefined, {
        mark: coverMark.current,
      });
      // SVG — plain manifest item for vector-quality use (no cover-image property)
      await fileStorage.writeTextFile(workspaceId, 'OEBPS/Images/cover.svg', svg);
      appState.workspace = await workspaceService.addManifestItem(appState.workspace, {
        id: 'cover-svg',
        href: 'Images/cover.svg',
        mediaType: 'image/svg+xml',
      });
      // PNG — rasterised thumbnail set as the EPUB cover-image
      const pngBuffer = await generateCoverPng(svg);
      await fileStorage.writeFile(workspaceId, 'OEBPS/Images/cover.png', pngBuffer);
      appState.workspace = await workspaceService.addManifestItem(appState.workspace, {
        id: 'cover-image',
        href: 'Images/cover.png',
        mediaType: 'image/png',
        properties: ['cover-image'],
      });
      // Persist the chosen hue/mode so the metadata view's cover controls restore
      // it (and the base colour stops tracking the title). Ensure settings are
      // loaded first — the workspace was only just created.
      await appState.loadEPUBSettings(workspaceId);
      await appState.updateEPUBSettings({
        cover: {
          ...appState.epubSettings?.cover,
          hue: data.hue ?? titleHue(data.title),
          mode: 'dark',
          title: data.title,
          author: data.author ?? '',
        },
      });
    }

    if (data.extension) {
      await installCatalogExtension(workspaceId, data.extension);
    }

    // Open the first chapter in the spine editor (mirrors the EPUB-import tail).
    const firstSpineItem = appState.workspace?.opf?.spine?.[0];

    // Seed that first chapter with the chosen text-format extension's sample
    // chapter, so the new project shows the format in action. The editor renders
    // it through the adopted text transform when it loads below.
    if (data.extension?.chapter && firstSpineItem && extensionManager) {
      const text = await extensionManager.getExtensionChapterText(data.extension);
      if (text != null) {
        await fileStorage.writeTextFile(
          workspaceId,
          `SOURCE/text/${firstSpineItem.idref}.txt`,
          text
        );
      }
    }

    if (firstSpineItem) {
      appState.selectChapter(firstSpineItem.idref);
      navigationStore.navigateTo('spine');
    } else {
      navigationStore.navigateTo('metadata');
    }

    // A new book — refresh the identifiers the publish plugin knows.
    await refreshKnownIdentifiers();
  };

  // Generate a cover from the metadata view: make a fresh SVG + PNG from the
  // current title/author and add them as NEW manifest items (existing files are
  // never overwritten — collision-resolved to a shared cover/cover-1/... stem).
  // The new PNG becomes the cover-image; the property is moved off any prior
  // holder so exactly one cover remains.
  const handleGenerateCover = async (hue?: number, mode?: CoverMode): Promise<void> => {
    if (!appState?.workspace || isReadOnly) return;
    const ws0 = appState.workspace;
    const meta = ws0.opf.metadata;
    const title = meta.title ?? '';
    const author = meta.creator?.[0]?.name ?? '';
    const base = ws0.pathInfo.basePath; // e.g. "OEBPS"

    const svg = generateCoverSvg(title, author, hue, mode, { mark: coverMark.current });
    const pngBuffer = await generateCoverPng(svg);

    // The hue/mode actually rendered — persisted so the choice sticks and the base
    // colour no longer tracks the title once the user has committed a cover.
    const persistCoverChoice = () =>
      appState!.updateEPUBSettings({
        cover: {
          ...appState!.epubSettings?.cover,
          hue: hue ?? titleHue(title),
          mode: mode ?? 'dark',
          title,
          author,
        },
      });

    // If a PNG cover-image already exists (one we generated), UPDATE it in place
    // — overwrite the same files and keep the manifest items, so repeated tweaks
    // don't accumulate cover-1/cover-2 entries. Otherwise CREATE a fresh pair.
    const existing = ws0.opf.manifest.find(
      m => m.properties?.includes('cover-image') && m.mediaType === 'image/png'
    );

    if (existing) {
      await fileStorage.writeFile(ws0.id, `${base}/${existing.href}`, pngBuffer);
      // The sibling SVG shares the stem (cover.png → cover.svg); update it too.
      const svgHref = existing.href.replace(/\.[^.]+$/, '.svg');
      if (ws0.opf.manifest.some(m => m.href === svgHref)) {
        await fileStorage.writeTextFile(ws0.id, `${base}/${svgHref}`, svg);
      }
      // Bump modifiedDate so the OPF is rewritten — refreshes the row-details
      // cache (projects thumbnail) and re-triggers the cover preview effect.
      appState.workspace = await workspaceService.updateMetadata(ws0, {
        modifiedDate: generateEPUBTimestamp(),
      });
      await persistCoverChoice();
      return;
    }

    // CREATE: a non-colliding shared stem so the .svg/.png pair always matches.
    const taken = new Set(ws0.opf.manifest.map(m => m.href.toLowerCase()));
    let stem = 'cover';
    let n = 0;
    while (taken.has(`images/${stem}.svg`) || taken.has(`images/${stem}.png`)) {
      stem = `cover-${++n}`;
    }
    const svgHref = `Images/${stem}.svg`;
    const pngHref = `Images/${stem}.png`;

    // Strip cover-image from any current (non-PNG) holder; the new PNG takes over.
    let ws = ws0;
    for (const item of ws.opf.manifest) {
      if (item.properties?.includes('cover-image')) {
        ws = await workspaceService.updateManifestItem(ws, item.id, {
          properties: item.properties.filter(p => p !== 'cover-image'),
        });
      }
    }
    // Write + add the SVG (plain image), then the PNG (cover-image). Omit `id`
    // so addManifestItem auto-resolves a unique manifest id.
    await fileStorage.writeTextFile(ws.id, `${base}/${svgHref}`, svg);
    ws = await workspaceService.addManifestItem(ws, {
      href: svgHref,
      mediaType: 'image/svg+xml',
    });
    await fileStorage.writeFile(ws.id, `${base}/${pngHref}`, pngBuffer);
    ws = await workspaceService.addManifestItem(ws, {
      href: pngHref,
      mediaType: 'image/png',
      properties: ['cover-image'],
    });
    appState.workspace = ws;
    await persistCoverChoice();
  };

  // Install a catalog extension into a project (the orchestration mirrored from
  // SettingsView): copy files, load libs, then adopt its text transform / place
  // its DOM transforms by stage, and register any EPUB assets. Used by the create flow.
  async function installCatalogExtension(
    workspaceId: string,
    entry: ExtensionCatalogEntry
  ): Promise<void> {
    if (!transformEngine || !extensionManager || !appState) return;

    const assets = await extensionManager.importCatalogExtension(workspaceId, entry);
    // Extension files land outside the OPF's view — drop the cached row data.
    appState.invalidateWorkspaceCache(workspaceId);
    await transformEngine.setWorkspaceExtensions(workspaceId);

    const settingsService = appState.getSettingsService();
    const epub = await settingsService.loadEPUBSettings(workspaceId);
    let next = epub;
    if (entry.domTransforms.length > 0) {
      const dom_transforms = await extensionManager.placeDomTransforms(
        workspaceId,
        epub.dom_transforms,
        entry,
        availableExtensions
      );
      if (dom_transforms !== epub.dom_transforms) next = { ...next, dom_transforms };
    }
    if (entry.textTransforms.length > 0) {
      // A text format brings its own media-insertion templates: adopting it sets
      // the project's image/video/audio-clip templates to the format's defaults
      // (keys the extension omits reset to the app defaults).
      const defaults = settingsService.getDefaultEPUBSettings();
      next = {
        ...next,
        text_transform: `SOURCE/extensions/${entry.id}/${entry.textTransforms[0]}`,
        image_template: entry.templates?.image ?? defaults.image_template,
        video_template: entry.templates?.video ?? defaults.video_template,
        audio_clip_template: entry.templates?.audioClip ?? defaults.audio_clip_template,
        photo_region_template: entry.templates?.photoRegion ?? defaults.photo_region_template,
        place_map_template: entry.templates?.placeMap ?? defaults.place_map_template,
      };
    }
    if (next !== epub) {
      await settingsService.saveEPUBSettings(workspaceId, next);
      await appState.loadEPUBSettings(workspaceId);
    }

    // Register any EPUB assets (e.g. a CSS theme) after settings, so a regenerate
    // uses the adopted transform. Text formats rarely carry assets.
    if (assets.length > 0) {
      await handleExtensionAssets(assets);
    }
  }

  // Handle EPUB package request
  // PDF export is an HTTP-only feature (the vendored Paged.js polyfill is fetched
  // from the app origin; file:// can't load it), mirroring the axe-core a11y check.
  const canGeneratePdf = isHttpContext();

  /** The direction the book's pages turn, as the packaged spine will declare it. */
  const bookPageDirection = $derived.by((): 'ltr' | 'rtl' => {
    const metadata = currentWorkspaceState?.opf?.metadata;
    const declared = pageProgression(
      metadata?.pageProgressionDirection,
      primaryLanguage(metadata),
      isVerticalBook(metadata)
    );
    return declared === 'rtl' ? 'rtl' : 'ltr';
  });
  // Same gate for "Package as READ.html": the vendored reader shell is fetched
  // from the app origin, unreachable from the file:// single-file build.
  const canPackageReadHtml = isHttpContext();
  let pdfGenerating = $state(false);

  // Build a paginated PDF from the chapters and open the browser's Save-as-PDF
  // dialog. Read-only safe (it only reads chapters), so it works on imported EPUBs.
  const handleGeneratePdf = async () => {
    if (!currentWorkspaceState || pdfGenerating) return;
    pdfGenerating = true;
    try {
      const { skippedChapterIds, scriptsHeld: held } = await exportPdf(
        currentWorkspaceState,
        fileStorage,
        workspaceService,
        bookScripts.rulesFor(currentWorkspaceState.id),
        appState?.epubSettings?.print
      );
      if (held) noteHeldScripts();
      // The PDF opened, but unparseable chapters were left out — say so, or
      // the user ships a PDF silently missing content.
      if (skippedChapterIds.length > 0 && appState) {
        appState.errorMessage = $t('PDF is missing unreadable chapters: {chapters}', {
          chapters: skippedChapterIds.join(', '),
        });
      }
    } catch (error) {
      console.error('PDF export failed:', error);
      if (appState) {
        appState.errorMessage = $t('PDF export failed: {message}', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      pdfGenerating = false;
    }
  };

  // Lay out and measure the whole book for the accessible-pdf plugin, which
  // writes the PDF itself (process/ACCESSIBLE_PDF_PDFKIT.md).
  const describeBookForPdf = async () => {
    if (!currentWorkspaceState) throw new Error($t('No book is open.'));
    const { scriptsHeld: held, ...book } = await describeBook(
      currentWorkspaceState,
      fileStorage,
      workspaceService,
      bookScripts.rulesFor(currentWorkspaceState.id),
      appState?.epubSettings?.print
    );
    if (held) noteHeldScripts();
    return book;
  };

  // Generate a PDF of just the currently-previewed chapter (spine preview's PDF
  // device banner). Same window/flow as the full export, minus the cover.
  let chapterPdfGenerating = $state(false);
  const handleGenerateChapterPdf = async () => {
    const chapterId = spinePreviewData.spineItemId;
    if (!currentWorkspaceState || !chapterId || chapterPdfGenerating) return;
    chapterPdfGenerating = true;
    try {
      await exportChapterPdf(
        currentWorkspaceState,
        fileStorage,
        workspaceService,
        chapterId,
        bookScripts.rulesFor(currentWorkspaceState.id),
        appState?.epubSettings?.print
      );
    } catch (error) {
      console.error('Chapter PDF export failed:', error);
      if (appState) {
        appState.errorMessage = $t('PDF export failed: {message}', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      chapterPdfGenerating = false;
    }
  };

  // Persist per-chapter data a preview head.xml script saved via window.seed
  // (process/PREVIEW_BRIDGE.md). The app owns the path — built from the idref, not
  // anything the iframe supplied — and hard-scopes it under SOURCE/data/preview/.
  const handleSavePreviewData = async (idref: string, slot: string, text: string) => {
    const workspaceId = currentWorkspaceState?.id;
    if (!workspaceId || editedElsewhere) return;
    const path = previewDataPath(idref, slot);
    if (!path) {
      console.warn('seed.saveData: rejected idref/slot', { idref, slot });
      return;
    }
    // Guard against a runaway head.xml script hammering the writer with huge blobs.
    if (text.length > 512 * 1024) {
      console.warn('seed.saveData: payload too large, skipped', path, text.length);
      return;
    }
    try {
      // Scratch data under SOURCE/data/. Write silently — deliberately NOT
      // dispatching seed:source-files-changed: that repaints the preview, which
      // re-fires the paginated hook, which writes again (a render→write loop).
      await workspaceService.writeFile(workspaceId, path, text);
    } catch (error) {
      console.error('seed.saveData failed:', path, error);
    }
  };

  /**
   * Book-absolute start page for a chapter, from the app-owned pagemaps
   * (SOURCE/data/preview/<idref>/pagemap.json). Honest-offset walk: the offset
   * is only known when EVERY preceding linear chapter has a pagemap — otherwise
   * null, and the paged preview keeps its relative folios rather than showing a
   * wrong number. Feeds PreviewPane's post-pagination folio seeding.
   */
  const getPagedStartPage = async (idref: string): Promise<number | null> => {
    const ws = appState?.workspace;
    if (!ws) return null;
    let acc = 0;
    for (const item of ws.opf.spine) {
      if (item.linear === false) continue;
      if (item.idref === idref) return acc + 1;
      const path = previewDataPath(item.idref, 'pagemap');
      if (!path) return null;
      try {
        const map = JSON.parse(await fileStorage.readTextFile(ws.id, path));
        const count = Number(map?.pageCount);
        if (!Number.isFinite(count) || count <= 0) return null;
        acc += count;
      } catch {
        return null; // an earlier chapter has no pagemap yet — offset unknown
      }
    }
    return null; // idref not in the spine
  };

  // Download a book-carrying HTML artifact with the shared size-honest toast
  // (base64 costs +33%; above mail-attachment size, nudge toward links).
  const downloadWrappedHtml = (wrapped: { blob: Blob; filename: string }) => {
    downloadBlob(wrapped.blob, wrapped.filename);
    const mb = wrapped.blob.size / (1024 * 1024);
    const size = mb >= 10 ? Math.round(mb).toString() : mb.toFixed(1);
    showToast(
      mb > 25
        ? $t('Packaged {filename} ({size} MB). Large for email — share it by link instead.', {
            filename: wrapped.filename,
            size,
          })
        : $t('Packaged {filename} ({size} MB)', { filename: wrapped.filename, size }),
      'success'
    );
  };

  type PackageRequestOptions = {
    includeSource?: boolean;
    download?: boolean;
    format?: 'epub' | 'read-html' | 'seed-html';
    /** Render every chapter first, so the package carries current output. */
    rerender?: boolean;
    onRenderProgress?: (done: number, total: number) => void;
    onProgress?: (progress: PackageProgress) => void;
  };

  const handlePackageRequest = (workspaceId: string, opts?: PackageRequestOptions) =>
    duringBookTask(workspaceId, () => packageBook(workspaceId, opts));

  const packageBook = async (workspaceId: string, opts?: PackageRequestOptions) => {
    if (!currentWorkspaceState || isReadOnly) return;

    try {
      if (opts?.rerender) {
        reportFailedRenders(await renderChapters(workspaceId, undefined, opts.onRenderProgress));
        if (!currentWorkspaceState) return;
      }

      // Update metadata.modifiedDate first
      const updatedWorkspace = await workspaceService.updateMetadata(currentWorkspaceState, {
        modifiedDate: generateEPUBTimestamp(),
      });

      // Regenerate nav.xhtml so the packaged EPUB always ships a coherent nav:
      // an auto nav from the current spine, a hand-written one re-rendered from
      // nav.txt, both with the current page-list and start-reading landmarks.
      // Runs before packaging, which zips files straight from storage.
      const navPipeline =
        transformEngine && extensionManager && blobURLManager && appState
          ? new SpineTransformPipeline(
              workspaceId,
              fileStorage,
              extensionManager,
              blobURLManager,
              transformEngine,
              appState.getSettingsService()
            )
          : undefined;
      // The nav's text transform needs the book's libraries (djot.js and the
      // like) in the transform iframe; the Write view loads them, but packaging
      // can run before it ever has.
      if (navPipeline && transformEngine) {
        await transformEngine.setWorkspaceExtensions(workspaceId);
      }
      const { workspace: navWorkspace } = await ensureGeneratedNav(
        updatedWorkspace,
        spineService,
        workspaceService,
        {
          startReading: appState?.epubSettings?.start_reading,
          transformPipeline: navPipeline,
        }
      );

      // Update the workspace state in appState
      if (appState) {
        appState.workspace = navWorkspace;
      }

      // A plain "without SEED" export drops the editor payloads and is delivered as a
      // throwaway direct download (never persisted to / listed in the Publish view).
      const plain = opts?.includeSource === false;
      const download = opts?.download === true;

      // Then package the EPUB, embedding the editor (SEED.html) when the project
      // opted in (Project Settings → "Add SEED.html to package"). A plain export
      // forces both editor payloads off.
      const epubSettings = await appState?.getSettingsService().loadEPUBSettings(workspaceId);
      const result = await epubPackager.packageEPUB(workspaceId, {
        // The SEED.html wrapper IS the editor — never nest a second copy in its payload.
        includeSeedHtml:
          plain || opts?.format === 'seed-html'
            ? false
            : (epubSettings?.include_seed_html_in_package ?? false),
        includeSource: opts?.includeSource,
        persistToPublish: download ? false : undefined,
        progressCallback: opts?.onProgress,
      });

      if (result.success && result.blob && result.filename) {
        if (download) {
          // Destination-format export: hand the file straight to the browser.
          if (opts?.format === 'read-html') {
            // Wrap the plain EPUB in the vendored reader — one double-clickable file.
            downloadWrappedHtml(await packageEpubAsReadHtml(result.blob, result.filename));
          } else if (opts?.format === 'seed-html') {
            // Wrap the Active EPUB in the app's own document — the self-editing book.
            downloadWrappedHtml(
              await packageEpubAsSeedHtml(fileStorage, result.blob, result.filename)
            );
          } else {
            epubPackager.downloadEPUB(result.blob, result.filename);
          }
          return;
        }

        // Write a publish sidecar (metadata JSON + cover thumbnail) next to the
        // packaged epub so the publish plugin can build rich OPDS entries.
        // Best-effort: never let a sidecar failure break packaging.
        try {
          const cover = (await workspaceService.getWorkspaceCoverImage(workspaceId)) ?? undefined;
          await writePublishSidecar(fileStorage, cover, navWorkspace.opf.metadata, result.filename);
        } catch (sidecarError) {
          console.warn('Failed to write publish sidecar:', sidecarError);
        }

        // Notify the Publish view (if already open) to refresh its list.
        window.dispatchEvent(new CustomEvent('epub-packaged'));
        return result.filename;
      } else {
        throw new Error(result.error || 'Unknown packaging error');
      }
    } catch (error) {
      console.error('Failed to package EPUB:', error);
      throw error; // Re-throw so SpineSidebar can handle UI feedback
    }
  };

  // Plain "destination format" EPUB: no SOURCE/ folder or SEED.html, downloaded directly.
  let plainEpubExporting = $state(false);
  const handleExportPlainEpub = async (options?: PackageOptions) => {
    if (!currentWorkspaceState || plainEpubExporting) return;
    plainEpubExporting = true;
    try {
      await handlePackageRequest(currentWorkspaceState.id, {
        rerender: options?.rerender ?? false,
        includeSource: false,
        download: true,
      });
    } catch (error) {
      console.error('Plain EPUB export failed:', error);
      if (appState) {
        appState.errorMessage = `EPUB export failed: ${error instanceof Error ? error.message : 'Unknown error'}`;
      }
    } finally {
      plainEpubExporting = false;
    }
  };

  // READ.html destination format: the plain EPUB wrapped in the vendored reader,
  // one double-clickable file. HTTP-only (the shell fetch), like Read and PDF.
  let readHtmlExporting = $state(false);
  const handleExportReadHtml = async (options?: PackageOptions) => {
    if (!currentWorkspaceState || readHtmlExporting) return;
    readHtmlExporting = true;
    try {
      await handlePackageRequest(currentWorkspaceState.id, {
        rerender: options?.rerender ?? false,
        includeSource: false,
        download: true,
        format: 'read-html',
      });
    } catch (error) {
      console.error('READ.html export failed:', error);
      if (appState) {
        appState.errorMessage = `READ.html export failed: ${error instanceof Error ? error.message : 'Unknown error'}`;
      }
    } finally {
      readHtmlExporting = false;
    }
  };

  // SEED.html destination format: the Active EPUB (SOURCE/ inside, no nested
  // editor) wrapped in the app's own document — the double-clickable
  // self-editing book (process/SEED_HTML_PACKAGE.md). HTTP-only, like PDF.
  let seedHtmlExporting = $state(false);
  const handleExportSeedHtml = async (options?: PackageOptions) => {
    if (!currentWorkspaceState || seedHtmlExporting) return;
    seedHtmlExporting = true;
    try {
      await handlePackageRequest(currentWorkspaceState.id, {
        rerender: options?.rerender ?? false,
        download: true,
        format: 'seed-html',
      });
    } catch (error) {
      console.error('SEED.html export failed:', error);
      if (appState) {
        appState.errorMessage = `SEED.html export failed: ${error instanceof Error ? error.message : 'Unknown error'}`;
      }
    } finally {
      seedHtmlExporting = false;
    }
  };

  // Package-as-SEED.html boot path: a non-empty payload slot means this document
  // is a book-carrying artifact (process/SEED_HTML_PACKAGE.md §2). The slot is
  // static markup and runs on every load of such a file, so the dc:identifier
  // dedupe is what prevents silent duplicate projects. Returns true when a
  // payload was handled (the artifact's own state wins over any URL hash).
  // Shared by the embedded-payload boot and the ?book= deep link: when the
  // book's dc:identifier already matches a project here, offer to reopen it
  // (the reader's "Edit in SEED.html" link is a durable button a user will
  // press twice); otherwise import a fresh copy.
  const importOrReopenEpub = async (
    payload: Uint8Array,
    filename: string,
    // The book this copy of the editor was packaged with: the file is its own
    // place, with no other books or sign-ins, and running it was the choice.
    { embedded, show = true }: { embedded?: { notice: string }; show?: boolean } = {}
  ): Promise<{ outcome: ImportOutcome; identifier?: string }> => {
    if (!appState) return { outcome: 'failed' };
    const identity = await readEpubIdentity(payload);
    const identifier = identity.identifier || undefined;
    if (identity.identifier) {
      const existing = await findWorkspaceByIdentifier(
        fileStorage,
        await workspaceService.listWorkspaces(),
        identity.identifier
      );
      if (existing) {
        const openExisting = await confirmDialog({
          message: $t('“{title}” is already a project in this browser.', {
            title: identity.title || $t('Untitled'),
          }),
          confirmLabel: $t('Open it'),
          cancelLabel: $t('Import a fresh copy'),
        });
        if (openExisting) {
          await appState.loadWorkspace(existing);
          if (show) showOpenBook();
          return { outcome: 'opened', identifier };
        }
      }
    }

    const file = new File([payload as BlobPart], filename, {
      type: 'application/epub+zip',
    });
    const imported = await handleEpubImport(file, undefined, {
      madeHere: embedded !== undefined,
      show,
    });
    if (embedded) showToast(embedded.notice, 'info', 10000);
    return { outcome: imported ? 'imported' : 'failed', identifier };
  };

  const handleEmbeddedPayloadBoot = async (): Promise<boolean> => {
    let payload: Uint8Array | null = null;
    try {
      payload = readEmbeddedPayload();
    } catch (error) {
      console.error('Embedded payload unreadable:', error);
      alert($t('This file carries a book, but the book could not be read.'));
      return true;
    }
    if (!payload || !appState) return false;

    try {
      await importOrReopenEpub(payload, 'embedded.epub', {
        embedded: {
          notice: $t(
            'Project imported — your edits live in this browser. Use the package buttons to save your work as files.'
          ),
        },
      });
    } catch (error) {
      console.error('Embedded payload import failed:', error);
      alert($t('This file carries a book, but the book could not be read.'));
    }
    return true;
  };

  // A link must not put a stranger's book here unasked, so this comes before
  // anything is downloaded. Books from the app's own site need no question.
  const agreeToBookLink = async (url: string): Promise<boolean> => {
    const host = bookLinkHostToAsk(url, window.location.origin);
    if (host === null) return true;
    return confirmDialog({
      message: $t('Import this book from {host}?', { host }),
      confirmLabel: $t('Import'),
    });
  };

  // ?book= deep link — the reader's "Edit in SEED.html" hand-off (see
  // process/BOOK_PARAM_IMPORT.md). Fetch mirrors the reader's own ?book=
  // handling: no-store, as-is, CORS applies, no proxy. The caller has already
  // cleared the param from the URL.
  const handleBookParamImport = async (url: string): Promise<void> => {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Failed to download EPUB: ${response.status} ${response.statusText}`);
      }
      const payload = new Uint8Array(await response.arrayBuffer());
      // response.url follows redirects, so the filename reflects where the
      // book actually came from.
      const filename = extractFilenameFromUrl(response.url || url);
      await importOrReopenEpub(payload, filename);
    } catch (error) {
      console.error('Failed to import book from URL:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      alert(`Failed to import EPUB: ${errorMessage}`);
    }
  };

  // Initialize app state
  onMount(() => {
    // Async initialization - transform engine first, then app state
    (async () => {
      try {
        // Initialize FileStorageAPI first
        await fileStorage.init();
        // Answer the service worker's requests for a book's files (http only).
        startBookServer(fileStorage, id => bookScripts.isHeld(id));

        // Create extension manager after FileStorageAPI is initialized
        extensionManager = new ExtensionManager(fileStorage);

        // Create blob URL manager after FileStorageAPI is initialized
        blobURLManager = new BlobURLManager({
          fileStorage,
          basePath: 'OEBPS',
          maxBlobURLs: 2000,
          onCapacityReached: () => {
            console.warn('Blob URL capacity reached - consider cleanup');
          },
        });

        // Initialize transform engine
        transformEngine = new TransformEngine(extensionManager);
        await transformEngine.initialize();
        transformEngineReady = true;
        // transformEngine.setDebugMode(true);

        // Create AppState with transform engine
        appState = new EnhancedAppState(
          fileStorage,
          transformExecutor,
          i18nService,
          extensionManager,
          simpleThemeStore,
          simpleI18nStore,
          transformEngine
        );

        appState.bookScripts = bookScripts;
        appState.bookLocks = await createBookLocks({
          isBusy: id => (bookTasks[id] ?? 0) > 0,
          closeBook,
          showBook,
        });
        fileStorage.setWriteGuard(appState.bookLocks);
        await bookScripts.settleExisting(
          (await workspaceService.listWorkspaces()).map(workspace => workspace.id),
          allowedReadOnlyBooks()
        );

        // Initialize app state (FileStorageAPI already initialized above)
        await appState.initialize();

        // Discover plugins (HTTP only; no-op on file:// or when no manifest is
        // served).
        availablePlugins = await loadPluginManifest();
        availableExtensions = await loadExtensionCatalog();

        // Seed the identifiers the publish plugin knows.
        await refreshKnownIdentifiers();

        // A first visit lands on the Books shelf; a returning visit restores the
        // last view (the navigation store's own default is About). The store
        // reads storage when its module loads; re-reading here also honours a
        // view written after that moment (the Storybook seed does this).
        const savedView = localStorage.getItem('seedhtml_nav_current_view');
        if (savedView === null) {
          navigationStore.navigateTo('workspace', { replaceHistory: true });
        } else if (savedView !== currentView) {
          navigationStore.navigateTo(savedView as ViewType, { replaceHistory: true });
        }

        // A book-carrying artifact imports (or reopens) its payload; otherwise
        // a ?book= deep link (the READ.html hand-off), then the legacy hash
        // form — all after appState is fully ready.
        const payloadHandled = await handleEmbeddedPayloadBoot();
        if (!payloadHandled) {
          const bookUrl = parseBookParam(window.location.search);
          if (bookUrl) {
            // Read once and clear BEFORE the fetch: a failed import must not
            // leave a URL that re-fires the download on every reload.
            history.replaceState(null, '', window.location.pathname);
            if (await agreeToBookLink(bookUrl)) await handleBookParamImport(bookUrl);
          } else if (window.location.hash) {
            await handleHashChange();
          }
        }
      } catch (error) {
        console.error('Failed to initialize app:', error);
        transformEngineError = error instanceof Error ? error.message : 'Initialization failed';
      }
    })();

    // Listen for spine item selection events
    const handleSelectSpineItem = (event: Event) => {
      if (!appState) return;
      const customEvent = event as CustomEvent<{
        itemId: string;
        fragment?: string;
        fromHistory?: boolean;
        selection?: { start: number; end: number; query: string };
      }>;
      const { itemId, fragment, fromHistory, selection } = customEvent.detail;
      pendingPreviewFragment = fragment ? { chapterId: itemId, fragment } : null;
      pendingEditorSelection = selection ? { chapterId: itemId, ...selection } : null;
      // Record BEFORE selecting: the baseline entry needs the chapter being left.
      recordChapterInHistory(itemId, fragment, fromHistory ?? false);
      appState.selectChapter(itemId);

      // Automatically navigate to spine view when a spine item is selected
      navigationStore.navigateTo('spine');
    };

    // Browser Back/Forward re-selects the chapter recorded at that history
    // entry, through the same event flow as every other selection — flagged
    // so it is not pushed again.
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as {
        seedChapter?: string;
        fragment?: string;
        seedView?: string;
      } | null;
      if (!state) return;
      if (state.seedView) {
        // Restoring a view entry must not push it again.
        suppressViewHistoryPush = true;
        void navigationStore.navigateTo(state.seedView as ViewType);
        return;
      }
      if (!state.seedChapter || !appState) return;
      window.dispatchEvent(
        new CustomEvent('select-spine-item', {
          detail: { itemId: state.seedChapter, fragment: state.fragment, fromHistory: true },
        })
      );
    };

    // Handle hashchange events for remote EPUB imports
    async function handleHashChange() {
      const fragment = window.location.hash.slice(1); // Remove #

      if (fragment.startsWith('http')) {
        // URL-encoded EPUB URL in hash fragment
        try {
          const decodedUrl = decodeURIComponent(fragment);
          // Cleared before asking, so that after a no, a reload doesn't ask
          // again and the same link can.
          history.replaceState(null, '', window.location.pathname + window.location.search);
          if (await agreeToBookLink(decodedUrl)) await handleEpubImport(undefined, decodedUrl);
        } catch (error) {
          console.error('Failed to decode URL from hash:', error);
          alert('Invalid URL in hash fragment');
        }
      }
    }

    // A language switch interrupted by a crash was completed during workspace
    // load — refresh open editors and re-render every chapter's stored XHTML.
    function handleSwapRecovered(event: Event) {
      const detail = (event as CustomEvent).detail as
        | { workspaceId?: string; changedPaths?: string[] }
        | undefined;
      if (!detail?.workspaceId) return;
      if (detail.changedPaths?.length) {
        window.dispatchEvent(
          new CustomEvent('seed:source-files-changed', { detail: { paths: detail.changedPaths } })
        );
      }
      void regenerateAllChapters(detail.workspaceId);
    }

    // Chapter search re-reads chapters whose source changed on disk.
    const handleSourceFilesChanged = (event: Event) => {
      const paths = (event as CustomEvent<{ paths?: string[] }>).detail?.paths ?? [];
      chapterSearch.invalidate(undefined, paths);
    };
    const handleSourceTextSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ workspaceId: string; path: string }>).detail;
      if (detail) chapterSearch.invalidate(detail.workspaceId, [detail.path]);
    };
    window.addEventListener('seed:source-files-changed', handleSourceFilesChanged);
    window.addEventListener('seed:source-text-saved', handleSourceTextSaved);

    // Back from the background, where iPad Safari suspends a tab: another may
    // have taken the book meanwhile.
    const handleReturn = () => {
      if (document.visibilityState === 'visible') void appState?.bookLocks?.recheck();
    };
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('pageshow', handleReturn);

    window.addEventListener('select-spine-item', handleSelectSpineItem);
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('seed:swap-recovered', handleSwapRecovered);
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('workspace-list-refresh', refreshKnownIdentifiers);

    return () => {
      document.removeEventListener('visibilitychange', handleReturn);
      window.removeEventListener('pageshow', handleReturn);
      window.removeEventListener('select-spine-item', handleSelectSpineItem);
      window.removeEventListener('seed:source-files-changed', handleSourceFilesChanged);
      window.removeEventListener('seed:source-text-saved', handleSourceTextSaved);
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('seed:swap-recovered', handleSwapRecovered);
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('workspace-list-refresh', refreshKnownIdentifiers);
      appState?.cleanup();
      transformEngine?.cleanup();
    };
  });
</script>

<svelte:head>
  <title>{windowTitle}</title>
</svelte:head>

{#if transformEngineError}
  <div class="error-state">
    <h2>{$t('Transform Engine Failed')}</h2>
    <p>{transformEngineError}</p>
    <p>{$t('Please refresh the page to try again.')}</p>
  </div>
{:else if !transformEngineReady}
  <div class="loading-state">
    <div class="spinner"></div>
    <p>{$t('Initializing transform engine...')}</p>
  </div>
{:else if !appState}
  <div class="loading-state">
    <div class="spinner"></div>
    <p>{$t('Initializing application...')}</p>
  </div>
{:else}
  <LayoutManager
    hasWorkspace={!!currentWorkspaceId}
    view={contentView}
    phone={viewport.phone}
    phonePane={phonePane.current}
  >
    {#snippet brandBar()}
      <BrandBar
        currentView={contentView}
        {settingsOpen}
        {aboutOpen}
        publishedAvailable={!!publishPluginUrl}
        onNavigate={view => navigationStore.navigateTo(view)}
      />
    {/snippet}

    {#snippet topBar()}
      <TopBar
        title={workspaceTitle}
        currentView={contentView}
        {settingsOpen}
        readOnly={isReadOnly}
        {readOnlyReason}
        {reviewMode}
        {agentBridgeAvailable}
        agentStatus={agentBridge?.status ?? null}
        agentDetail={agentBridge?.detail ?? null}
        onToggleAgent={toggleAgentBridge}
        onNavigate={view => navigationStore.navigateTo(view)}
        onPackage={packageCurrentBook}
        packaging={epubPackaging}
        {shareNotice}
        showSections={viewport.phone}
        onDuplicate={() => (duplicateOpen = true)}
        onDelete={openDeleteDialog}
      />
    {/snippet}

    {#snippet bookSidebar()}
      <BookSidebar
        currentView={contentView}
        summaries={bookSummaries}
        {isExpanded}
        onToggle={() => layoutStore.toggleSidebar()}
        onNavigate={section => navigationStore.navigateTo(section)}
      />
    {/snippet}

    {#snippet writeSidebar()}
      <WriteSidebar
        {isExpanded}
        readOnly={structureLocked}
        canSearch={!isReadOnly}
        label={spineLabel}
        count={chapterCount}
        onToggle={() => layoutStore.toggleSidebar()}
        onOpenContents={() => navigationStore.navigateTo('chapters')}
        onAppend={appendSpineItem}
      >
        {#if !initialized}
          <div class="placeholder-content">
            <p>{$t('Loading project…')}</p>
          </div>
        {:else if currentWorkspaceState}
          <SpineSidebar
            workspace={currentWorkspaceState}
            {spineService}
            selectedItemId={selectedSpineItemId}
            {isExpanded}
            readOnly={structureLocked}
            onWorkspaceUpdate={updatedWorkspace => {
              if (appState) appState.workspace = updatedWorkspace;
            }}
          />
        {:else}
          <div class="placeholder-content">
            <p>{$t('No project selected')}</p>
          </div>
        {/if}
      </WriteSidebar>
    {/snippet}

    {#snippet chapterStrip()}
      {#if currentWorkspaceState}
        <ChapterStrip
          workspace={currentWorkspaceState}
          {spineService}
          selectedItemId={selectedSpineItemId ?? null}
          mode={phonePane.current === 'preview' ? 'preview' : 'write'}
          readOnly={structureLocked}
          onSelect={itemId =>
            window.dispatchEvent(new CustomEvent('select-spine-item', { detail: { itemId } }))}
          onAppend={appendSpineItem}
        />
      {/if}
    {/snippet}

    {#snippet bottomTabs()}
      <BottomTabs active={phoneTab} onSelect={selectPhoneTab} {shareNotice} />
    {/snippet}

    {#snippet leftContent()}
      {#if contentView !== 'workspace' && contentView !== 'cover' && contentView !== 'publish' && contentView !== 'published'}
        <!-- Books, Cover, Share and Published carry their own visible heading. -->
        <h1 class="sr-only">{viewTitle}</h1>
      {/if}
      {#if isReadOnly && contentView !== 'workspace'}
        <div class="readonly-banner">
          <span role="status">{readOnlyReason}</span>
          {#if editedElsewhere}
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              onclick={editHere}
              disabled={takingOver}
              aria-busy={takingOver}
              data-testid="edit-here"
            >
              {$t('Edit here')}
            </button>
          {/if}
        </div>
      {/if}
      <!-- Main content area - switches based on current view -->
      {#if contentView === 'workspace' && initialized}
        <BooksView
          onListWorkspaces={() => appState?.listWorkspaces() ?? Promise.resolve([])}
          onCreateNewRequested={openCreateDialog}
          onDeleteWorkspace={async id => {
            await deleteBook(id);
            await refreshKnownIdentifiers();
          }}
          onDuplicateWorkspace={async (id, title) => {
            const newId = (await appState?.duplicateWorkspace(id, title)) ?? '';
            await refreshKnownIdentifiers();
            return newId;
          }}
          onLoadWorkspace={id => appState?.loadWorkspace(id) ?? Promise.resolve()}
          onLoadWorkspaceDetails={id =>
            appState?.getWorkspaceRowDetails(id) ??
            Promise.resolve({ fileCount: 0, readOnly: false })}
          onLoadCoverImage={id => appState?.getWorkspaceCoverImage(id) ?? Promise.resolve(null)}
          onEpubImportRequested={async (file, sourceUrl) => {
            await handleEpubImport(file, sourceUrl);
          }}
          {currentWorkspaceId}
          onWorkspaceOpened={openBookView}
          {publishPluginUrl}
          getPublishDirHandle={() => publishService.getOutputDirectoryHandle()}
          {workspaceIdentifiers}
          onImportEpub={importEpubFromPlugin}
          onBookGot={showOpenBook}
        />
      {:else if contentView === 'cover'}
        {#if initialized && currentWorkspaceState && appState}
          <CoverView
            workspace={currentWorkspaceState}
            {workspaceService}
            coverSettings={appState.epubSettings?.cover}
            onGenerateCover={handleGenerateCover}
            readOnly={structureLocked}
            onWorkspaceUpdate={updatedWorkspace => {
              if (appState) appState.workspace = updatedWorkspace;
            }}
          />
        {/if}
      {:else if contentView === 'metadata'}
        {#if initialized && currentWorkspaceState && appState}
          <MetadataEditor
            bind:workspace={appState.workspace}
            {metadataService}
            readOnly={structureLocked}
            onMetadataChanged={handleMetadataChanged}
            onFieldFocus={handleMetadataFieldFocus}
            onTabFieldsChange={handleMetadataTabFields}
          />
        {:else}
          <div class="view-loading">{$t('Loading project…')}</div>
        {/if}
      {:else if contentView === 'manifest'}
        {#if initialized && currentWorkspaceState && appState}
          <ManifestContainer
            workspace={currentWorkspaceState}
            {workspaceService}
            readOnly={structureLocked}
            refreshToken={manifestRefreshToken}
            onItemSelect={handleManifestItemSelect}
            onMultiSelect={items => (selectedManifestItems = items)}
            onWorkspaceUpdate={updatedWorkspace => {
              if (appState) appState.workspace = updatedWorkspace;
            }}
          />
        {:else}
          <div class="view-loading">{$t('Loading project…')}</div>
        {/if}
      {:else if contentView === 'navigation'}
        {#if initialized && currentWorkspaceState && appState && blobURLManager}
          <OutlineView
            workspace={currentWorkspaceState}
            {workspaceService}
            {spineService}
            transformEngine={appState.getTransformEngine()}
            settingsService={appState.getSettingsService()}
            extensionManager={appState.getExtensionManager()}
            {blobURLManager}
            {fileStorage}
            readOnly={isReadOnly}
            {readOnlyReason}
            {structureLocked}
            startReading={appState.epubSettings?.start_reading ?? null}
            textTransform={appState.epubSettings?.text_transform}
            onStartReadingChange={idref =>
              appState?.updateEPUBSettings({ start_reading: idref ?? undefined }) ??
              Promise.resolve()}
            previewUpdate={handleNavigationPreviewUpdate}
          />
        {:else}
          <div class="view-loading">{$t('Loading project…')}</div>
        {/if}
      {:else if contentView === 'spine'}
        {#if initialized && currentWorkspaceState && appState}
          <SpineView
            workspace={currentWorkspaceState}
            {workspaceService}
            {spineService}
            selectedItemId={selectedSpineItemId ?? null}
            transformEngine={appState.getTransformEngine()}
            contentService={appState.getContentService()}
            audioClipService={appState.getAudioClipService()}
            readOnly={isReadOnly}
            {readOnlyReason}
            {scriptsHeld}
            {audioPluginUrl}
            {photoPluginUrl}
            {placeMapsPluginUrl}
            {midiPluginUrl}
            {settingsRevision}
            onPreviewUpdate={handleSpinePreviewUpdate}
            onWorkspaceUpdate={updatedWorkspace => {
              if (appState) appState.workspace = updatedWorkspace;
            }}
            {pendingEditorSelection}
            onEditorSelectionConsumed={() => (pendingEditorSelection = null)}
          />
        {:else}
          <div class="view-loading">{$t('Loading project…')}</div>
        {/if}
      {:else if contentView === 'chapters'}
        {#if initialized && currentWorkspaceState && appState}
          <ChaptersView
            workspace={currentWorkspaceState}
            {workspaceService}
            {spineService}
            selectedItemId={selectedSpineItemId ?? null}
            readOnly={structureLocked}
            onWorkspaceUpdate={updatedWorkspace => {
              if (appState) appState.workspace = updatedWorkspace;
            }}
          />
        {:else}
          <div class="view-loading">{$t('Loading project…')}</div>
        {/if}
      {:else if contentView === 'publish'}
        <PublishView
          {publishService}
          pluginUrl={publishPluginUrl}
          projectId={currentWorkspaceId ?? 'publish'}
          activeIdentifier={currentWorkspaceState?.opf?.metadata?.identifier}
          onOpen={openPluginTarget}
          onImportEpub={isReadOnly ? undefined : importEpubFromPlugin}
          onPackage={packageCurrentBook}
          onPackageForSend={isReadOnly ? undefined : packageForSend}
          packaging={epubPackaging}
          {packageProgress}
          onGeneratePdf={canGeneratePdf ? handleGeneratePdf : undefined}
          {pdfGenerating}
          {pdfPluginUrl}
          onDescribeBook={describeBookForPdf}
          onRunScripts={askAboutScripts ? runBookScripts : undefined}
          onPackageWithoutSource={handleExportPlainEpub}
          packagingWithoutSource={plainEpubExporting}
          onPackageAsReadHtml={canPackageReadHtml ? handleExportReadHtml : undefined}
          readHtmlPackaging={readHtmlExporting}
          onPackageAsSeedHtml={canPackageReadHtml ? handleExportSeedHtml : undefined}
          seedHtmlPackaging={seedHtmlExporting}
          {isReadOnly}
        />
      {:else if contentView === 'published' && publishPluginUrl}
        <PublishedView
          pluginUrl={publishPluginUrl}
          getDirHandle={() => publishService.getOutputDirectoryHandle()}
          {knownIdentifiers}
          onOpen={openPluginTarget}
        />
      {:else}
        <div class="placeholder-content">
          <h3>{$t('Unknown View')}</h3>
          <p>{$t('View type')}: {contentView}</p>
        </div>
      {/if}
    {/snippet}

    {#snippet rightContent()}
      {#if contentView === 'metadata' && initialized && currentWorkspaceState}
        <OPFPreview
          workspace={currentWorkspaceState}
          focusedField={focusedMetadataField}
          tabFields={activeMetadataTabFields}
          readOnly={structureLocked}
          {workspaceService}
          coverSettings={appState?.epubSettings?.cover}
          onGenerateCover={handleGenerateCover}
        />
      {:else if contentView === 'manifest' && initialized && currentWorkspaceState}
        <ManifestPreview
          selectedItem={selectedManifestItem}
          selectedItemType={selectedManifestItemType}
          selectedItems={selectedManifestItems}
          workspace={currentWorkspaceState}
          {workspaceService}
          readOnly={structureLocked}
          onItemDelete={handleManifestItemDelete}
          onSourceDelete={handleSourceFileDelete}
          onFilesMoved={handleManifestFilesMoved}
          onWorkspaceUpdate={updatedWorkspace => {
            if (appState) appState.workspace = updatedWorkspace;
          }}
        />
      {:else if contentView === 'navigation'}
        <div class="nav-preview-pane">
          <PaneHeader>
            <span class="pane-title">{$t('Contents preview')}</span>
          </PaneHeader>
          {#if askAboutScripts}
            <ScriptQuestion onRun={runBookScripts} />
          {/if}
          {#if navigationPreviewContent}
            <ContentPreview
              content={heldNavigation?.html ?? navigationPreviewContent}
              onNavigate={handleNavigationClick}
              class="nav-preview-body"
            />
          {:else}
            <div class="placeholder-content">
              <h3>{$t('Contents preview')}</h3>
              <p>{$t('Making the contents from your chapters…')}</p>
            </div>
          {/if}
        </div>
      {:else if contentView === 'spine'}
        {#if spinePreviewData.spineItemId}
          <PreviewPane
            bind:this={previewPaneRef}
            xhtmlContent={spinePreviewData.xhtmlContent}
            persistedXhtml={spinePreviewData.persistedXhtml}
            isTransforming={spinePreviewData.isTransforming}
            transformError={spinePreviewData.transformError}
            transformWarnings={spinePreviewData.transformWarnings}
            executionTime={spinePreviewData.executionTime}
            onPreviewClick={handlePreviewClick}
            onNavigate={handleNavigationClick}
            pendingFragment={pendingPreviewFragment}
            onFragmentConsumed={() => (pendingPreviewFragment = null)}
            chapterId={spinePreviewData.spineItemId}
            printSettings={appState?.epubSettings?.print}
            projectIdentifier={currentWorkspaceState?.opf?.metadata?.identifier}
            onGeneratePdf={canGeneratePdf ? handleGenerateChapterPdf : undefined}
            onSavePreviewData={handleSavePreviewData}
            {getPagedStartPage}
            {spineNeighbors}
            previewHead={spinePreviewData.previewHead}
            extensionPreviewHead={spinePreviewData.extensionPreviewHead}
            previewPatchRules={spinePreviewData.previewPatchRules}
            baseUrl={previewBaseUrl}
            scripts={previewScripts}
            onScriptsHeld={noteHeldScripts}
            onRunScripts={askAboutScripts ? runBookScripts : undefined}
            previewAutoUpdate={appState?.epubSettings?.preview?.autoUpdate}
            previewIncludeHead={appState?.epubSettings?.preview?.includeHead}
            isFixedLayout={currentWorkspaceState?.opf?.metadata?.renditionLayout ===
              'pre-paginated'}
            renditionViewport={currentWorkspaceState?.opf?.metadata?.renditionViewport}
            pageDirection={bookPageDirection}
          />
        {:else if selectedSpineItemId}
          <!-- A chapter is open but its render hasn't arrived (a project just
               opened): an empty pane, not the last project's page. -->
          <div class="preview-awaiting" aria-busy="true"></div>
        {:else}
          <div class="placeholder-content">
            <h3>{$t('Spine Preview')}</h3>
            <p>{$t('Select a spine item to see the preview here')}</p>
          </div>
        {/if}
      {:else}
        <div class="placeholder-content">
          <h3>{$t('Preview Pane')}</h3>
          <p>{$t('Content preview will appear here based on the current view')}</p>
        </div>
      {/if}
    {/snippet}
  </LayoutManager>

  {#if aboutOpen}
    <AboutDialog onClose={() => closeOverlay('nav-about')} />
  {/if}

  <ConfirmDialog />

  {#if settingsOpen && appState}
    <SettingsView
      settingsService={appState.getSettingsService()}
      extensionManager={appState.getExtensionManager()}
      transformEngine={appState.getTransformEngine()}
      workspaceId={appState.currentWorkspaceId}
      workspace={currentWorkspaceState}
      onApplyPatchset={handleApplyPatchset}
      onTranslationAction={handleTranslationAction}
      {availableExtensions}
      {publishPluginUrl}
      getPublishDirHandle={() => publishService.getOutputDirectoryHandle()}
      readOnly={isReadOnly}
      onExtensionAssets={handleExtensionAssets}
      onWorkspaceFilesChanged={id => appState?.invalidateWorkspaceCache(id)}
      onSettingsChanged={() => {
        settingsRevision += 1;
        // Reload workspace + EPUB settings in AppState after they're changed in
        // SettingsView, so the print preview and PDF export see new print settings.
        if (appState?.currentWorkspaceId) {
          appState.loadWorkspaceSettings(appState.currentWorkspaceId);
          appState.loadEPUBSettings(appState.currentWorkspaceId);
        }
      }}
      onClose={() => closeOverlay('nav-settings')}
    />
  {/if}

  {#if showCreateDialog}
    <CreateProjectDialog
      {textFormats}
      defaultLanguage={$currentLocale}
      onCreate={async data => {
        await handleCreateProject(data);
        showCreateDialog = false;
      }}
      onClose={() => (showCreateDialog = false)}
    />
  {/if}
{/if}

<!-- Adding chapters (new, imported, folder sync) answers its buttons in every
     view, so it is mounted for the open book rather than inside one view. -->
{#if initialized && currentWorkspaceState && appState}
  <ChapterActions
    workspace={currentWorkspaceState}
    {spineService}
    selectedItemId={selectedSpineItemId ?? null}
    readOnly={structureLocked}
    settingsService={appState.getSettingsService()}
    {workspaceService}
    onWorkspaceUpdate={updatedWorkspace => {
      if (appState) appState.workspace = updatedWorkspace;
    }}
  />
{/if}

<!-- App-wide toast host for fleeting notifications (see Toast.svelte). -->
<Toast />
{#if duplicateOpen}
  <DuplicateProjectDialog
    defaultTitle={duplicateDefaultTitle}
    onDuplicate={duplicateCurrentBook}
    onClose={() => (duplicateOpen = false)}
  />
{/if}

{#if deleteOpen}
  <DeleteBookDialog
    title={workspaceTitle || $t('Untitled Project')}
    {chapterCount}
    coverUrl={deleteCoverUrl}
    onConfirm={deleteCurrentBook}
    onClose={() => (deleteOpen = false)}
  />
{/if}

{#if agentBridgeAvailable}
  <!-- Agent activity overlay mount: the bridge module paints into this. -->
  <div bind:this={agentMountEl}></div>
{/if}

<!-- In-app reader (standalone/installed-PWA mode only — a script-opened reader
     window would render without browser chrome there and strand the user). -->
{#if $readerOverlayUrl}
  <ReaderOverlay url={$readerOverlayUrl} onClose={() => readerOverlayUrl.set(null)} />
{/if}

<style>
  .loading-state,
  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100vh;
    text-align: center;
    padding: 2rem;
    background-color: var(--color-bg-primary);
    color: var(--color-text-primary);
  }

  .spinner {
    width: 40px;
    height: 40px;
    border: 3px solid var(--color-border-default);
    border-top-color: var(--color-accent-primary);
    border-radius: 50%;
    animation: spin 1s linear infinite;
    margin-bottom: 1rem;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .error-state {
    color: var(--color-error-text);
  }

  .error-state h2 {
    margin: 0 0 1rem 0;
    font-size: 1.5rem;
    font-weight: 600;
  }

  .error-state p {
    margin: 0.5rem 0;
    font-size: 1rem;
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }
  /* Navigation preview: a header over the rendered nav, matching the other panes. */
  .nav-preview-pane {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .nav-preview-pane .pane-title {
    font-weight: var(--font-semibold);
  }

  /* The preview fills the space under the header (its own rule is height:100%). */
  .nav-preview-pane :global(.nav-preview-body) {
    flex: 1;
    min-height: 0;
    height: auto;
  }

  .placeholder-content {
    padding: 1rem;
    color: var(--color-text-primary);
  }

  /* Collapsed sidebar is icon-only (48px) — its text placeholders ("No project
     selected", "Loading project…") would wrap one character per line, so hide
     them. Main-content placeholders aren't descendants of .sidebar, so they
     stay. Mirrors the .package-label collapsed rule below. */
  :global(.sidebar.collapsed) .placeholder-content {
    display: none;
  }

  .placeholder-content h3 {
    margin: 0 0 0.5rem 0;
    font-size: 1rem;
    font-weight: 600;
  }

  .placeholder-content p {
    margin: 0;
    font-size: 0.875rem;
  }

  .preview-awaiting {
    block-size: 100%;
  }

  .view-loading {
    padding: var(--space-4);
    color: var(--color-text-secondary);
    font-size: var(--text-sm);
  }

  /* Read-only EPUB notice shown above the view content. */
  .readonly-banner {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--space-2) var(--space-5);
    padding: var(--space-2) var(--space-4);
    background-color: var(--color-warning-surface, var(--color-bg-tertiary));
    color: var(--color-warning, var(--color-text-primary));
    border-block-end: 1px solid var(--color-warning, var(--color-border-default));
    font-size: var(--text-sm);
    text-align: center;
  }
</style>

/**
 * Enhanced AppState - Clean Service Architecture with Svelte 5 Runes
 *
 * Implements reactive state coordination using $derived and $effect patterns
 * with the new service layer (WorkspaceService, ContentService, SettingsService, EPUBProcessor).
 */

// Svelte 5 runes are globally available in .svelte.ts files
// No explicit import needed for $state, $effect, $derived
import type { FileStorageAPI } from './storage/index.js';
import { randomUUID } from './utils/uuid.js';
import { WorkspaceService } from './services/workspace/workspace.service.js';
import { ContentService } from './services/content/content.service.js';
import { SettingsService } from './services/settings/settings.service.js';
import { EPUBProcessor } from './services/epub/epub-processor.service.js';
import { AudioClipService } from './audio/audio-clip.service.js';
import type { WorkspaceState, WorkspaceInfo } from './services/workspace/workspace.service.js';
import type { BookLocks } from './storage/book-locks.js';
import type { BookScripts } from './preview/book-scripts.svelte.js';
import { discardUnsaved } from './editor/editor-saves.svelte.js';
import { restoreLocalCopies } from './editor/local-copy.js';
import { workspaceIsReadOnly } from './source/source-utils.js';
import { setReviewMode } from './track-changes/base-snapshot.js';
import { recoverPendingSwap, swapMetadataUpdates } from './translations/editions.js';
import type {
  GlobalSettings,
  WorkspaceSettings,
  EPUBSettings,
} from './services/settings/settings.service.js';
import type { TransformExecutor } from './transform/transform-executor.js';
import type { TransformEngine } from './infrastructure/transform-engine.js';
import type { ExtensionManager } from './extensions/extension-manager.js';

// Injected at build time from package.json (vite define); see vite.config.ts.
declare const __VERSION__: string;

// Storage keys for workspace state persistence (following navigationStore pattern)
const STORAGE_KEYS = {
  WORKSPACE_ID: 'seedhtml_app_workspace_id',
  SPINE_ITEM_ID: 'seedhtml_app_spine_item_id',
} as const;

interface I18nSystem {
  translate: (key: string, params?: Record<string, any>) => string;
  getCatalogs: () => any;
  isInitialized: () => boolean;
  getCurrentLocale: () => string;
}

interface ThemeStore {
  setTheme: (theme: 'light' | 'dark') => void;
  useSystemPreference: () => void;
  getCurrentTheme: () => string;
}

interface I18nStore {
  setLocale: (locale: string) => void;
  getCurrentLocale: () => string;
}

// Enhanced app state with reactive coordination
export class EnhancedAppState {
  // Infrastructure layer
  private fileStorage: FileStorageAPI;
  private transformEngine: TransformEngine;
  private extensionManager: ExtensionManager;

  // Service layer
  private workspaceService: WorkspaceService;
  private contentService: ContentService;
  private settingsService: SettingsService;
  private epubProcessor: EPUBProcessor;
  private audioClipService: AudioClipService;

  // Core reactive state - single source of truth
  workspace = $state<WorkspaceState | null>(null);
  selectedChapterId = $state<string | null>(null);
  selectedManifestItemId = $state<string | null>(null);

  // UI state
  initialized = $state(false);
  isLoading = $state(false);
  errorMessage = $state<string | null>(null);
  // True for a regular EPUB (no SOURCE/ files) — viewable but not editable.
  readOnly = $state(false);
  // True while another tab is editing this book: shown here, not changed here.
  editedElsewhere = $state(false);

  // Settings state
  globalSettings = $state<GlobalSettings | null>(null);
  workspaceSettings = $state<WorkspaceSettings | null>(null);
  epubSettings = $state<EPUBSettings | null>(null);

  /** Which books may run their scripts; set before `initialize()`. */
  bookScripts: BookScripts | null = null;

  /** Which books this tab may edit; null where the browser has no locks. */
  bookLocks: BookLocks | null = null;

  constructor(
    fileStorage: FileStorageAPI,
    transformExecutor: TransformExecutor,
    i18nSystem: I18nSystem,
    extensionManager: ExtensionManager,
    themeStore: ThemeStore,
    i18nStore: I18nStore,
    transformEngine: TransformEngine,
    private skipReactiveEffects = false
  ) {
    this.fileStorage = fileStorage;
    this.transformEngine = transformEngine;
    this.extensionManager = extensionManager;

    // Initialize services with dependency injection
    // Create services without circular dependencies first
    this.settingsService = new SettingsService(
      fileStorage,
      extensionManager,
      themeStore,
      i18nStore
    );
    this.epubProcessor = new EPUBProcessor(fileStorage);
    this.workspaceService = new WorkspaceService(fileStorage);

    // Create ContentService without dependencies (pure functions only)
    this.contentService = new ContentService(transformExecutor, i18nSystem);

    // Initialize AudioClipService with required dependencies
    this.audioClipService = new AudioClipService(
      this.fileStorage,
      this.workspaceService,
      this.settingsService
    );

    // Initialize global settings immediately
    this.loadGlobalSettings();

    // Set up reactive effects for state coordination (skip in tests)
    if (!skipReactiveEffects) {
      this.setupReactiveEffects();
    }
  }

  // ============================================================================
  // Computed Properties ($derived)
  // ============================================================================

  get currentWorkspaceId(): string | null {
    return this.workspace?.id || null;
  }

  get currentLocale(): string {
    return this.globalSettings?.locale || 'en';
  }

  // Infrastructure access for components
  getTransformEngine(): TransformEngine {
    return this.transformEngine;
  }

  getContentService(): ContentService {
    return this.contentService;
  }
  getSettingsService(): SettingsService {
    return this.settingsService;
  }

  getAudioClipService(): AudioClipService {
    return this.audioClipService;
  }

  getExtensionManager(): ExtensionManager {
    return this.extensionManager;
  }

  // ============================================================================
  // Reactive Effects ($effect)
  // ============================================================================

  private setupReactiveEffects(): void {
    // Create root effect scope for EnhancedAppState reactive effects
    // This allows $effect to work when created outside component initialization
    $effect.root(() => {
      // Effect: Load workspace settings when workspace changes
      $effect(() => {
        if (this.workspace?.id) {
          this.loadWorkspaceSettings(this.workspace.id);
          this.loadEPUBSettings(this.workspace.id);
        } else {
          this.workspaceSettings = null;
          this.epubSettings = null;
        }
      });

      // Effect: Update error state
      $effect(() => {
        if (this.errorMessage) {
          // Auto-clear error after 5 seconds
          setTimeout(() => {
            this.errorMessage = null;
          }, 5000);
        }
      });
    });
  }

  // ============================================================================
  // Public API Methods
  // ============================================================================

  async initialize(): Promise<void> {
    try {
      this.isLoading = true;
      this.errorMessage = null;

      // Initialize FileStorageAPI
      if (!this.fileStorage.isInitialized()) {
        await this.fileStorage.init();
      }

      // Restore workspace state from localStorage (following navigationStore pattern)
      await this.restoreWorkspaceState();

      this.initialized = true;
    } catch (error) {
      this.errorMessage = `Failed to initialize: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  // Workspace operations
  async listWorkspaces(): Promise<WorkspaceInfo[]> {
    try {
      this.isLoading = true;
      this.errorMessage = null;

      const workspaces = await this.workspaceService.listWorkspaces();
      return workspaces;
    } catch (error) {
      this.errorMessage = `Failed to list workspaces: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  /**
   * Load the per-row details (file count, extensions, cover thumbnail) for a
   * single workspace. Used by the Projects list to fill in each row after the
   * fast initial render.
   */
  async getWorkspaceRowDetails(id: string) {
    return this.workspaceService.getWorkspaceRowDetails(id);
  }

  /** Full-resolution cover bytes (Projects detail panel; cards use the thumbnail). */
  async getWorkspaceCoverImage(id: string) {
    return this.workspaceService.getWorkspaceCoverImage(id);
  }

  /**
   * Drop the cached Projects-list data for a workspace. Needed after writes
   * that don't touch the OPF (e.g. extension install/uninstall), which the
   * OPF-mtime freshness check can't see.
   */
  invalidateWorkspaceCache(id: string): void {
    this.workspaceService.invalidateWorkspaceCache(id);
  }

  async createWorkspace(title: string, language: string = 'en'): Promise<string> {
    try {
      this.isLoading = true;
      this.errorMessage = null;

      // Step 1: Generate sample content data (no file I/O). First, so that a
      // language it refuses doesn't leave an empty book behind.
      const sampleContentData = await this.contentService.generateSampleContentData(language);

      // Step 2: Create empty workspace
      const workspace = await this.workspaceService.createWorkspace({
        title,
        language: [language],
        identifier: `urn:uuid:${randomUUID()}`,
        // Stamp the producing app as a "Book producer" (MARC relator bkp) — the EPUB
        // convention for identifying the generating tool. Seeded only here, at user
        // creation, so it's editable/removable in the Metadata pane and is never added
        // to imported books.
        contributor: [{ name: `SEED.html v${__VERSION__}`, roles: ['bkp'] }],
      });

      // Step 3: Populate workspace with sample content (file I/O operation)
      const populatedWorkspace = await this.workspaceService.populateWithContent(
        workspace.id,
        sampleContentData
      );

      // Made here, so its scripts run.
      await this.bookScripts?.open(workspace.id);
      await this.bookScripts?.load(workspace.id);

      // Set the newly created workspace
      const previousId = this.workspace?.id;
      await this.bookLocks?.open(workspace.id);
      this.editedElsewhere = false;
      this.workspace = populatedWorkspace;
      if (previousId) this.bookLocks?.leave(previousId);
      // A freshly created project always has SOURCE/ — it's editable.
      this.readOnly = false;

      return workspace.id;
    } catch (error) {
      this.errorMessage = `Failed to create workspace: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  async duplicateWorkspace(srcId: string, title?: string): Promise<string> {
    try {
      this.isLoading = true;
      this.errorMessage = null;

      const copy = await this.workspaceService.duplicateWorkspace(srcId, title);
      await this.bookScripts?.copy(srcId, copy.id);
      return copy.id;
    } catch (error) {
      this.errorMessage = `Failed to duplicate workspace: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  /** Text typed just before the page last ended goes into the book first. */
  private async restoreUnstoredText(workspaceId: string): Promise<void> {
    try {
      await restoreLocalCopies(workspaceId, {
        listFiles: id => this.fileStorage.listFiles(id),
        getFileInfo: (id, path) => this.fileStorage.getFileInfo(id, path),
        writeFile: async (id, path, text) => {
          // Track changes has to know of the book's setting before the write.
          const settings = await this.settingsService.loadEPUBSettings(id);
          setReviewMode(id, settings.track_changes ?? false);
          await this.workspaceService.writeFile(id, path, text);
        },
      });
    } catch (error) {
      // The copies stay for the next time; the book still opens.
      console.error('Failed to put back unsaved text:', error);
    }
  }

  async loadWorkspace(workspaceId: string): Promise<void> {
    try {
      this.isLoading = true;
      this.errorMessage = null;

      // Before the book is read, so what is read can't change underneath.
      const editable = (await this.bookLocks?.open(workspaceId)) ?? true;
      // Only with the lock: the text may be the other tab's, and its own to save.
      if (editable) await this.restoreUnstoredText(workspaceId);
      const previousId = this.workspace?.id;
      let workspace: WorkspaceState;
      try {
        workspace = await this.workspaceService.loadWorkspace(workspaceId);
        // Before anything can show the book: whether its scripts may run.
        await this.bookScripts?.load(workspaceId);
      } catch (error) {
        if (previousId !== workspaceId) this.bookLocks?.leave(workspaceId);
        throw error;
      }
      this.editedElsewhere = !editable;
      this.workspace = workspace;
      if (previousId && previousId !== workspaceId) this.bookLocks?.leave(previousId);

      // Complete an interrupted language switch before the user can edit.
      // Failure is surfaced but doesn't block opening — the journal stays put
      // for another attempt on the next load.
      try {
        // In a book being edited elsewhere, a switch under way is not an interrupted one.
        const recovered =
          editable &&
          (await recoverPendingSwap(
            this.fileStorage,
            workspaceId,
            async (incoming, toTag, fromTag) => {
              if (!this.workspace) return;
              this.workspace = await this.workspaceService.updateMetadata(
                this.workspace,
                swapMetadataUpdates(this.workspace.opf.metadata, toTag, fromTag, incoming)
              );
            }
          ));
        if (recovered) {
          // App re-renders all chapters and refreshes open editors on this.
          window.dispatchEvent(
            new CustomEvent('seed:swap-recovered', { detail: { workspaceId, ...recovered } })
          );
        }
      } catch (error) {
        this.errorMessage = `Failed to complete interrupted language switch: ${error instanceof Error ? error.message : 'Unknown error'}`;
      }

      // A regular EPUB (no SOURCE/ files) opens read-only — viewable, not editable.
      try {
        const files = await this.fileStorage.listFiles(workspaceId);
        this.readOnly = workspaceIsReadOnly(files);
      } catch {
        this.readOnly = false;
      }

      // Clear selections when loading new workspace
      this.selectedChapterId = null;
      this.selectedManifestItemId = null;

      // Persist workspace state to localStorage (following navigationStore pattern)
      this.persistWorkspaceId(workspaceId);
    } catch (error) {
      this.errorMessage = `Failed to load workspace: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    try {
      this.isLoading = true;
      this.errorMessage = null;

      // A later retry would bring some of the book's files back.
      discardUnsaved(workspaceId);
      await this.workspaceService.deleteWorkspace(workspaceId);
      this.bookLocks?.leave(workspaceId);
      await this.bookScripts?.forget(workspaceId);

      // Clear current workspace if it was deleted
      if (this.workspace?.id === workspaceId) {
        this.workspace = null;
        this.selectedChapterId = null;
        this.selectedManifestItemId = null;
        // Clear persisted state when current workspace is deleted
        this.clearPersistedState();
      }
    } catch (error) {
      this.errorMessage = `Failed to delete workspace: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  // Selection methods
  selectChapter(chapterId: string | null): void {
    this.selectedChapterId = chapterId;
    // Persist spine item selection to localStorage (following navigationStore pattern)
    this.persistSpineItemId(chapterId);
  }

  // Settings operations
  private loadGlobalSettings(): void {
    try {
      this.globalSettings = this.settingsService.loadGlobalSettings();
    } catch (error) {
      console.warn('Failed to load global settings:', error);
      this.globalSettings = this.settingsService.getDefaultGlobalSettings();
    }
  }

  async loadWorkspaceSettings(workspaceId: string): Promise<void> {
    try {
      this.workspaceSettings = await this.settingsService.loadWorkspaceSettings(workspaceId);
    } catch (error) {
      console.warn('Failed to load workspace settings:', error);
      this.workspaceSettings = this.settingsService.getDefaultWorkspaceSettings();
    }
  }

  /** Review mode (track changes) for the current workspace. */
  get reviewMode(): boolean {
    return this.epubSettings?.track_changes ?? false;
  }

  async loadEPUBSettings(workspaceId: string): Promise<void> {
    try {
      this.epubSettings = await this.settingsService.loadEPUBSettings(workspaceId);
    } catch (error) {
      console.warn('Failed to load EPUB settings:', error);
      this.epubSettings = this.settingsService.getDefaultEPUBSettings();
    }
    // Keep the write-hook's review-mode registry in sync with the loaded setting.
    setReviewMode(workspaceId, this.epubSettings?.track_changes ?? false);
  }

  async updateEPUBSettings(settings: Partial<EPUBSettings>): Promise<void> {
    if (!this.workspace || !this.epubSettings) return;

    const updatedSettings = { ...this.epubSettings, ...settings };

    try {
      await this.settingsService.saveEPUBSettings(this.workspace.id, updatedSettings);
      this.epubSettings = updatedSettings;
      setReviewMode(this.workspace.id, updatedSettings.track_changes ?? false);
    } catch (error) {
      this.errorMessage = `Failed to save EPUB settings: ${error instanceof Error ? error.message : 'Unknown error'}`;
    }
  }

  // EPUB operations
  async packageEPUB(): Promise<Blob | null> {
    if (!this.workspace) {
      throw new Error('No workspace to package');
    }

    try {
      this.isLoading = true;
      this.errorMessage = null;

      const result = await this.epubProcessor.packageEPUB(this.workspace.id, {
        compressionLevel: 'balanced',
        validateStructure: true,
      });

      if (!result.success) {
        throw new Error(result.error || 'Package failed');
      }

      return result.blob || null;
    } catch (error) {
      this.errorMessage = `Failed to package EPUB: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  async unpackEPUB(file: File): Promise<string> {
    try {
      this.isLoading = true;
      this.errorMessage = null;

      const result = await this.epubProcessor.unpackEPUB(file, `workspace-${Date.now()}`);

      if (!result.success) {
        throw new Error(result.error || 'Unpack failed');
      }

      const workspaceId = result.workspaceId!;

      // Load the unpacked workspace
      await this.loadWorkspace(workspaceId);

      return workspaceId;
    } catch (error) {
      this.errorMessage = `Failed to unpack EPUB: ${error instanceof Error ? error.message : 'Unknown error'}`;
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  // ============================================================================
  // Private Persistence Methods (following navigationStore pattern)
  // ============================================================================

  /**
   * Restore workspace state from localStorage
   */
  private async restoreWorkspaceState(): Promise<void> {
    try {
      // Restore workspace ID
      const savedWorkspaceId = this.restored(STORAGE_KEYS.WORKSPACE_ID);
      if (savedWorkspaceId) {
        await this.loadWorkspace(savedWorkspaceId);

        // Restore spine item selection after workspace is loaded
        const savedSpineItemId = this.restored(STORAGE_KEYS.SPINE_ITEM_ID);
        if (savedSpineItemId) {
          this.selectedChapterId = savedSpineItemId;
        }
      }
    } catch (error) {
      // Ignore restoration errors and log warning (like navigationStore)
      console.warn('Failed to restore workspace state:', error);
      // Clear invalid stored state
      this.clearPersistedState();
    }
  }

  /**
   * What this tab had open, which a reload comes back to; in a new tab, what was
   * open last in any. Without the first, reloading one of two tabs would open
   * the other's book, where it is read-only.
   */
  private restored(key: string): string | null {
    return sessionStorage.getItem(key) ?? localStorage.getItem(key);
  }

  private persist(key: string, value: string | null): void {
    for (const storage of [sessionStorage, localStorage]) {
      if (value) storage.setItem(key, value);
      else storage.removeItem(key);
    }
  }

  /**
   * Persist workspace ID to localStorage
   */
  private persistWorkspaceId(workspaceId: string | null): void {
    try {
      this.persist(STORAGE_KEYS.WORKSPACE_ID, workspaceId);
    } catch (error) {
      console.warn('Failed to persist workspace ID:', error);
    }
  }

  /**
   * Persist spine item ID to localStorage
   */
  private persistSpineItemId(spineItemId: string | null): void {
    try {
      this.persist(STORAGE_KEYS.SPINE_ITEM_ID, spineItemId);
    } catch (error) {
      console.warn('Failed to persist spine item ID:', error);
    }
  }

  /**
   * Clear all persisted state
   */
  private clearPersistedState(): void {
    try {
      this.persist(STORAGE_KEYS.WORKSPACE_ID, null);
      this.persist(STORAGE_KEYS.SPINE_ITEM_ID, null);
    } catch (error) {
      console.warn('Failed to clear persisted state:', error);
    }
  }

  // Cleanup
  cleanup(): void {
    this.workspace = null;
    this.selectedChapterId = null;
    this.selectedManifestItemId = null;
    this.initialized = false;
    this.isLoading = false;
    this.errorMessage = null;
    this.readOnly = false;
    this.editedElsewhere = false;
  }
}

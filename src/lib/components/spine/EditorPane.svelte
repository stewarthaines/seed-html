<!--
  Editor Pane Component

  Left pane of the spine editor providing stacked editor panes with file dropdowns
  for editing different file types (text, CSS, JavaScript, transform scripts).

  Features:
  - Single/dual pane mode with toggle button
  - File dropdown selection for each pane
  - Metadata editor with chapter configuration
  - Transform status and error display
  - Manual preview update trigger
-->

<script lang="ts">
  import type { TransformError } from '$lib/types/spine-editor.js';
  import type { TextEditorStore } from '$lib/stores/index.js';
  import type { ContentService } from '$lib/services/content/content.service.js';
  import type { AudioClipService } from '$lib/audio/audio-clip.service.js';
  import type {
    WorkspaceService,
    WorkspaceState,
  } from '$lib/services/workspace/workspace.service.js';
  import type { SettingsService } from '$lib/services/settings/settings.service.js';
  import AudioClipEditor from '$lib/components/audio/AudioClipEditor.svelte';
  import PluginPanel from '$lib/components/plugins/PluginPanel.svelte';
  import { addPluginMedia } from '$lib/plugins/add-media.js';
  import GeneratorPanel from '$lib/components/spine/GeneratorPanel.svelte';
  import MediaBrowserPanel from '$lib/components/spine/MediaBrowserPanel.svelte';
  import LineNumberGutter from '$lib/components/spine/LineNumberGutter.svelte';
  import BookMenu, { type MenuItem } from '$lib/components/books/BookMenu.svelte';
  import { generatorsForOpenFiles, type GeneratorRunner } from '$lib/generators/generator-store.js';
  import { isRtlLanguage } from '$lib/epub/language-direction.js';
  import { primaryLanguage } from '$lib/epub/opf-utils.js';
  import { convertManifestPathToXHTMLPath } from '$lib/epub/path-utils.js';
  import { t } from '$lib/i18n';
  import { confirmDialog } from '$lib/components/confirm/confirm.svelte';
  import { RowsIcon, SquareIcon, ArrowUUpLeft, X, Lock } from 'phosphor-svelte';
  import { onMount, tick } from 'svelte';
  import { isMatchAt, nearestMatch } from '$lib/search/chapter-search.js';
  import { FileStorageAPI } from '$lib/storage/index.js';
  import {
    importFileToManifest,
    analyzeManifestCollision,
    overwriteManifestFile,
    reliableMediaType,
    formatImageSnippet,
    formatVideoSnippet,
    filenameStem,
    mediaDuration,
  } from '$lib/import/import-media.js';
  import { showToast } from '$lib/stores/toast.svelte.js';
  import { insertIntoTextarea } from '$lib/editor/insert-text.js';
  import { findBlock, newBlock } from '$lib/editor/fenced-block.js';
  import type { ExtensionEditor } from '$lib/extensions/extension-editors.js';
  import { BASE_PREFIX } from '$lib/track-changes/base-snapshot.js';
  import { diffSegments, applySelectedHunks, markIntraLine } from '$lib/track-changes/hunks.js';
  import { persisted, asInt } from '$lib/state/persisted.svelte.js';

  // Editor text size: a ladder of px steps applied to the editing textareas AND
  // the line-number gutter (both consume --editor-font-size, so code-file gutter
  // alignment holds). App-level preference, persisted across sessions. Sizes the
  // editing text only — never the preview or the book.
  const FONT_SIZES = [12, 13, 14, 16, 18, 20, 24];
  const DEFAULT_FONT_SIZE = 14;
  const editorFontSize = persisted(
    'seedhtml_editor_font_size',
    DEFAULT_FONT_SIZE,
    asInt({ min: FONT_SIZES[0], max: FONT_SIZES[FONT_SIZES.length - 1] })
  );
  // Snap a possibly hand-edited stored value to the nearest ladder step.
  const fontSizeStep = $derived(
    FONT_SIZES.reduce((a, b) =>
      Math.abs(b - editorFontSize.current) < Math.abs(a - editorFontSize.current) ? b : a
    )
  );
  function stepFontSize(dir: -1 | 1): void {
    const next = FONT_SIZES[FONT_SIZES.indexOf(fontSizeStep) + dir];
    if (next !== undefined) editorFontSize.current = next;
  }

  // Props using Svelte 5 runes syntax
  let {
    transformError = null,
    transformWarnings = [],
    availableFiles1 = [],
    availableFiles2 = [],
    editorMode = 'single',
    pane1SelectedFile = '',
    pane2SelectedFile = '',
    pane1Error = $bindable(),
    pane2Error = $bindable(),
    pane1FileStore = null,
    pane2FileStore = null,
    contentService,
    onPaneToggle,
    onFileSelect,
    onContentChange: _onContentChange,
    onPreviewClick: _onPreviewClick = null,
    // Audio clip editor integration props
    workspace = null,
    audioClipService = null,
    workspaceService = null,
    settingsService = null,
    generatorRunner = null,
    extensionEditors = [],
    onOpenExtensionEditor,
    audioPluginUrl = null,
    photoPluginUrl = null,
    placeMapsPluginUrl = null,
    midiPluginUrl = null,
    chapterId = null,
    onWorkspaceUpdate,
  }: {
    transformError?: TransformError | null;
    transformWarnings?: string[];
    availableFiles1?: Array<{
      value: string;
      label: string;
      path: string;
      /** Manifest href, for a file in the manifest. */
      href?: string;
      type:
        | 'text'
        | 'locale-text'
        | 'css'
        | 'javascript'
        | 'transform'
        | 'preview-head'
        | 'generator';
    }>;
    availableFiles2?: Array<{
      value: string;
      label: string;
      path: string;
      /** Manifest href, for a file in the manifest. */
      href?: string;
      type:
        | 'text'
        | 'locale-text'
        | 'css'
        | 'javascript'
        | 'transform'
        | 'preview-head'
        | 'generator';
    }>;
    editorMode?: 'single' | 'dual';
    pane1SelectedFile?: string;
    pane2SelectedFile?: string;
    pane1Error?: string | null;
    pane2Error?: string | null;
    pane1FileStore?: TextEditorStore | null;
    pane2FileStore?: TextEditorStore | null;
    contentService: ContentService;
    onPaneToggle?: () => void;
    onFileSelect?: (pane: 1 | 2, filePath: string, fileType: string) => void;
    onContentChange?: (pane: 1 | 2, content: string) => void;
    onPreviewClick?:
      | ((detail: { text: string; documentPosition: number; elementType: string }) => void)
      | null;
    // Audio clip editor integration props
    workspace?: WorkspaceState | null;
    audioClipService?: AudioClipService | null;
    workspaceService?: WorkspaceService | null;
    settingsService?: SettingsService | null;
    /** Available generators + how to run them; null/empty hides the Generators control. */
    generatorRunner?: GeneratorRunner | null;
    /** Editors the book's extensions bring for their own code blocks. */
    extensionEditors?: ExtensionEditor[];
    /** Put one of them in this pane's place, on the chapter's first such block. */
    onOpenExtensionEditor?: (editor: ExtensionEditor) => void;
    /** Resolved iframe src for the audio clip panel plugin; when set it supersedes
        the built-in AudioClipEditor (which stays as the load-failure fallback). */
    audioPluginUrl?: string | null;
    /** photo-regions plugin entry, when available + enabled; null hides the panel. */
    photoPluginUrl?: string | null;
    /** place-maps plugin entry, when available + enabled; null hides the panel. */
    placeMapsPluginUrl?: string | null;
    /** midi-note-entry plugin entry, when available + enabled; null hides the panel. */
    midiPluginUrl?: string | null;
    /** Spine item id of the open chapter — the photo-regions and place-maps
        panels scope to it. */
    chapterId?: string | null;
    /** Report a manifest change (drop-to-insert media import) back to app state —
        without it the next full-OPF save clobbers the added item. */
    onWorkspaceUpdate?: (workspace: WorkspaceState) => void;
  } = $props();

  // The files menu of a pane: the chapter's own text first, then the files that
  // shape every chapter, then the scripts that make chapters.
  const OPEN_SECOND_PANE = '__open-second-pane';
  const menuGroupOf = (type: string): 'chapter' | 'every' | 'made' =>
    type === 'text' || type === 'locale-text' ? 'chapter' : type === 'css' ? 'every' : 'made';
  function filesMenuItemsFor(pane: 1 | 2): MenuItem[] {
    const visible = pane === 1 ? availableFiles1 : availableFiles2;
    const selected = pane === 1 ? pane1SelectedFile : pane2SelectedFile;
    const groups: { key: 'chapter' | 'every' | 'made'; label: string }[] = [
      { key: 'chapter', label: $t('This chapter') },
      { key: 'every', label: $t('Every chapter') },
      { key: 'made', label: $t('How chapters are made') },
    ];
    const items: MenuItem[] = [];
    for (const group of groups) {
      const files = visible.filter(f => menuGroupOf(f.type) === group.key);
      if (files.length === 0) continue;
      items.push({ id: `heading-${group.key}`, label: group.label, heading: true });
      for (const file of files) {
        items.push({ id: file.value, label: file.label, checked: file.value === selected });
      }
    }
    if (pane === 1 && editorMode === 'single') {
      items.push({ id: OPEN_SECOND_PANE, label: $t('Open a second pane') });
    }
    return items;
  }
  const filesMenuItems = $derived(filesMenuItemsFor(1));
  const filesMenuItems2 = $derived(filesMenuItemsFor(2));
  // Each editor's accessible name is the file it holds (the visible
  // file-current label), not its pane number: a pane can stay on a stylesheet
  // or script while chapters switch, and a screen reader or an agent reading
  // the accessibility tree must know which file it is about to edit.
  const uid = $props.id();
  const pane1FileLabel = $derived(
    availableFiles1.find(f => f.value === pane1SelectedFile)?.label ?? pane1SelectedFile
  );
  const pane2FileLabel = $derived(
    availableFiles2.find(f => f.value === pane2SelectedFile)?.label ?? pane2SelectedFile
  );
  function handleFilesMenu(pane: 1 | 2, id: string): void {
    if (id === OPEN_SECOND_PANE) {
      onPaneToggle?.();
      return;
    }
    const available = pane === 1 ? availableFiles1 : availableFiles2;
    const selectedFile = available.find(f => f.value === id);
    if (selectedFile) onFileSelect?.(pane, selectedFile.path, selectedFile.type);
  }

  /**
   * Toggle between single and dual pane mode
   */
  function togglePaneMode(): void {
    onPaneToggle?.();
  }

  /**
   * Toggle an insert panel (audio clip editor / images / generators). One panel
   * at a time — selecting another closes the current, mirroring the preview's
   * Checks dropdown semantics.
   */
  function toggleInsertPanel(id: InsertPanelId | null): void {
    activeInsertPanel = activeInsertPanel === id ? null : id;
  }

  /**
   * Handle textarea selection change for audio editor
   */
  function handleTextareaSelection(pane: 1 | 2): void {
    const textarea = pane === 1 ? pane1Textarea : pane2Textarea;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    if (start !== end) {
      textareaSelection = { start, end };
    } else {
      textareaSelection = null;
    }
  }

  /**
   * The active workspace's root directory handle, handed to the audio panel
   * plugin in its `init` message (null on the IndexedDB storage fallback, which
   * makes the PluginPanel fail over to the built-in editor).
   */
  async function getWorkspaceDirHandle(): Promise<FileSystemDirectoryHandle | null> {
    if (!workspace) return null;
    return FileStorageAPI.getInstance().getWorkspaceDirectoryHandle(workspace.id);
  }

  /**
   * Insert clip directive at current cursor position
   */
  function insertClipDirective(clipText: string): void {
    const textarea = textContentPane === 1 ? pane1Textarea : pane2Textarea;
    if (!textarea || textarea.readOnly) return;
    // Through the browser's editing, so Cmd-Z can take it out again.
    insertIntoTextarea(textarea, clipText);
  }

  // A generator's stylesheet takes the place of the open one, through the
  // browser's editing so Cmd-Z brings the old one back.
  async function replaceStylesheet(href: string, css: string): Promise<void> {
    const pane = selectedFile1?.href === href ? 1 : 2;
    // The Changes view stands in for the textarea.
    if (pane === 1) showDiff1 = false;
    else showDiff2 = false;
    await tick();
    const textarea = pane === 1 ? pane1Textarea : pane2Textarea;
    if (!textarea || textarea.readOnly) throw new Error(`${href} is not open`);
    textarea.setSelectionRange(0, textarea.value.length);
    insertIntoTextarea(textarea, css);
  }

  // An extension's editor needs a block to work on, so a chapter without one
  // gets an empty one at the cursor first.
  async function openExtensionEditor(editor: ExtensionEditor): Promise<void> {
    if (!findBlock(textContent, editor.block)) {
      const textarea = await showText();
      if (!textarea || textarea.readOnly) return;
      const { at, text } = newBlock(textarea.value, textarea.selectionStart, editor.block);
      textarea.setSelectionRange(at, at);
      insertIntoTextarea(textarea, text);
    }
    activeInsertPanel = null;
    onOpenExtensionEditor?.(editor);
  }

  /** The chapter text's textarea, brought back if the Changes view stands in for it. */
  async function showText(): Promise<HTMLTextAreaElement | undefined> {
    if (textContentPane === 1) showDiff1 = false;
    else showDiff2 = false;
    await tick();
    return textContentPane === 1 ? pane1Textarea : pane2Textarea;
  }

  /**
   * Turn what an extension's editor did to the chapter into one step of the
   * browser's undo: the text goes quietly back to `before`, and the block is
   * then replaced through the browser's editing.
   */
  async function takeEditedBlock(before: string, after: string, label: string): Promise<void> {
    const textarea = await showText();
    const block = findBlock(before, label);
    if (!textarea || !block || textarea.value !== after) return;
    textarea.value = before;
    textarea.setSelectionRange(block.start, block.end);
    insertIntoTextarea(
      textarea,
      after.slice(block.start, after.length - before.length + block.end)
    );
  }

  // A recording from the audio plugin, or a map from the place-maps plugin,
  // joins the manifest like a dropped file; the plugin inserts its own
  // directive once it knows the href.
  async function addPluginMediaFile(
    filename: string,
    mediaType: string,
    bytes: ArrayBuffer,
    folder?: string
  ): Promise<string> {
    if (!workspace || !workspaceService) throw new Error('No book is open');
    const imported = await addPluginMedia(
      { filename, mediaType, bytes, folder },
      workspace,
      workspaceService
    );
    onWorkspaceUpdate?.(imported.workspace);
    return imported.href;
  }

  // --- Drop-to-insert media ------------------------------------------------
  // Dropping a file on a text pane does two things in one gesture: imports it
  // into the manifest (the same pipeline as the manifest view's drop, via
  // importFileToManifest) and inserts its plain-text representation at the
  // caret — image/video via the project's template settings, audio via the
  // audio clip template spanning the file's duration. Non-insertable files
  // (fonts, CSS, …) import to the manifest only, reported via toast.

  let dropTargetPane = $state<1 | 2 | null>(null);

  function paneAcceptsMediaDrop(pane: 1 | 2): boolean {
    const selected = pane === 1 ? pane1SelectedFile : pane2SelectedFile;
    return selected === 'text' && !!workspace && !!workspaceService && !!settingsService;
  }

  function handleEditorDragOver(pane: 1 | 2, event: DragEvent): void {
    if (!paneAcceptsMediaDrop(pane)) return;
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dropTargetPane = pane;
  }

  function handleEditorDragLeave(pane: 1 | 2, event: DragEvent): void {
    // dragleave fires when moving over children — only clear when genuinely
    // leaving the container.
    const container = event.currentTarget as HTMLElement;
    if (event.relatedTarget instanceof Node && container.contains(event.relatedTarget)) return;
    if (dropTargetPane === pane) dropTargetPane = null;
  }

  async function handleEditorDrop(pane: 1 | 2, event: DragEvent): Promise<void> {
    dropTargetPane = null;
    if (!paneAcceptsMediaDrop(pane)) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    if (!workspace || !workspaceService || !settingsService) return;

    let ws = workspace;
    let workspaceTouched = false;
    const epubSettings = await settingsService.loadEPUBSettings(ws.id);
    const snippets: string[] = [];
    let manifestOnly = 0;
    let failed = 0;
    // Single-image drop: leave the alt placeholder selected so typing replaces it.
    let selectAlt: string | null = null;

    for (const file of files) {
      const mediaType = reliableMediaType(file);
      try {
        // Filename collision with an existing manifest item: identical bytes are
        // a no-op for the manifest (just reference the existing href); changed
        // bytes need the user's explicit say-so to overwrite in place.
        const collision = await analyzeManifestCollision(ws, workspaceService, file, mediaType);
        let href: string;
        if (collision?.identical) {
          href = collision.existingHref;
        } else if (collision) {
          const overwrite = await confirmDialog({
            message: $t('{href} already exists with different content. Overwrite it?', {
              href: collision.existingHref,
            }),
            confirmLabel: $t('Overwrite'),
            danger: true,
          });
          if (!overwrite) continue;
          await overwriteManifestFile(
            ws,
            workspaceService,
            collision.existingHref,
            mediaType,
            file
          );
          href = collision.existingHref;
          workspaceTouched = true;
        } else {
          const imported = await importFileToManifest(ws, workspaceService, file, mediaType);
          ws = imported.workspace;
          href = imported.href;
          workspaceTouched = true;
        }

        // Every media reference in source markup is chapter-relative (the ../
        // hop from Text/) — images/video via contentHref here, the clip
        // directive via formatClipDirective's own conversion.
        const contentHref = convertManifestPathToXHTMLPath(href);
        if (mediaType.startsWith('image/')) {
          const alt = filenameStem(file.name);
          snippets.push(
            formatImageSnippet(epubSettings.image_template || '![<alt>](<href>)', {
              href: contentHref,
              alt,
            })
          );
          selectAlt = alt;
        } else if (mediaType.startsWith('audio/') && audioClipService) {
          // A whole-file clip directive; the audio clip editor refines the bounds.
          const duration = (await mediaDuration(file)) || 5;
          snippets.push(
            audioClipService.formatClipDirective(
              { href, startTime: 0, duration, endTime: duration, label: '' },
              await audioClipService.getTemplate(ws.id)
            )
          );
        } else if (mediaType.startsWith('video/')) {
          snippets.push(
            formatVideoSnippet(
              epubSettings.video_template || '<video src="<href>" controls="controls"></video>',
              { href: contentHref }
            )
          );
        } else if (collision?.identical) {
          // Already in the manifest with the same content and nothing to insert.
        } else {
          manifestOnly++;
        }
      } catch (err) {
        console.warn(`Failed to import dropped file ${file.name}:`, err);
        failed++;
      }
    }

    if (workspaceTouched) onWorkspaceUpdate?.(ws);

    if (snippets.length > 0) {
      const text = snippets.join('\n\n');
      let selection: { start: number; end: number } | undefined;
      if (snippets.length === 1 && selectAlt) {
        const altIndex = text.indexOf(selectAlt);
        if (altIndex !== -1) selection = { start: altIndex, end: altIndex + selectAlt.length };
      }
      insertDroppedText(pane, text, selection);
    }
    if (manifestOnly > 0) {
      showToast(
        manifestOnly === 1
          ? $t('1 file added to the manifest')
          : $t('{n} files added to the manifest', { n: manifestOnly })
      );
    }
    if (failed > 0) {
      showToast(
        failed === 1
          ? $t('Failed to import 1 dropped file')
          : $t('Failed to import {n} dropped files', { n: failed }),
        'error'
      );
    }
  }

  // Media browser pick: format the image snippet exactly like the drop path
  // (chapter-relative href, filename-stem alt left selected) and splice it at
  // the active text pane's caret.
  async function handleInsertImage(href: string): Promise<void> {
    const pane = textContentPane;
    if ((pane !== 1 && pane !== 2) || !workspace || !settingsService) return;
    const epubSettings = await settingsService.loadEPUBSettings(workspace.id);
    const alt = filenameStem(href.split('/').pop() ?? href);
    const snippet = formatImageSnippet(epubSettings.image_template || '![<alt>](<href>)', {
      href: convertManifestPathToXHTMLPath(href),
      alt,
    });
    let selection: { start: number; end: number } | undefined;
    const altIndex = alt ? snippet.indexOf(alt) : -1;
    if (altIndex !== -1) selection = { start: altIndex, end: altIndex + alt.length };
    insertDroppedText(pane, snippet, selection);
  }

  // insertClipDirective for a given pane, with an optional post-insert
  // selection (offsets relative to the inserted text).
  function insertDroppedText(
    pane: 1 | 2,
    text: string,
    select?: { start: number; end: number }
  ): void {
    const textarea = pane === 1 ? pane1Textarea : pane2Textarea;
    if (!textarea || textarea.readOnly) return;
    insertIntoTextarea(textarea, text, select);
  }

  /**
   * Handle pane 1 content input with validation-first logic
   */
  function handlePane1Input(event: Event): void {
    const content = (event.target as HTMLTextAreaElement).value;

    if (!pane1FileStore) {
      console.warn('🚫 No file store available for input in pane 1');
      return;
    }

    // Validation-first: validate before persistence
    const validationError = contentService.validateFileContent(content, pane1SelectedFile);

    if (validationError) {
      pane1Error = validationError;
      // Block persistence - store keeps last valid content
      return;
    } else {
      pane1Error = null;
    }

    // Only persist valid content (or non-validated content)
    pane1FileStore.updateContent(content);
  }

  /**
   * Handle pane 2 content input with validation-first logic
   */
  function handlePane2Input(event: Event): void {
    const content = (event.target as HTMLTextAreaElement).value;

    if (!pane2FileStore) {
      console.warn('🚫 No file store available for input in pane 2');
      return;
    }

    // Validation-first: validate before persistence
    const validationError = contentService.validateFileContent(content, pane2SelectedFile);

    if (validationError) {
      pane2Error = validationError;
      // Block persistence - store keeps last valid content
      return;
    } else {
      pane2Error = null;
    }

    // Only persist valid content (or non-validated content)
    pane2FileStore.updateContent(content);
  }

  /**
   * Get syntax highlighting class for textarea
   */
  function getSyntaxClass(fileType: string): string {
    if (fileType.includes('css')) return 'syntax-css';
    if (fileType.includes('javascript') || fileType.includes('js')) return 'syntax-js';
    if (fileType.includes('transform') || fileType.includes('generator')) return 'syntax-js';
    return 'syntax-text';
  }

  // Right-to-left book → edit prose right-to-left. Prose surfaces (the chapter text
  // and title) follow the book's language; code/style files always stay LTR.
  const bookIsRtl = $derived(isRtlLanguage(primaryLanguage(workspace?.opf?.metadata)));

  /**
   * Editing direction for a pane: the chapter text follows the book; a frozen
   * translation reference follows its own language (its value encodes the tag,
   * `locale-<tag>`); everything else (css/js/transform/generator) stays LTR.
   */
  function paneDir(fileValue: string): 'rtl' | 'ltr' {
    if (fileValue === 'text') return bookIsRtl ? 'rtl' : 'ltr';
    if (fileValue.startsWith('locale-')) {
      return isRtlLanguage(fileValue.slice('locale-'.length)) ? 'rtl' : 'ltr';
    }
    return 'ltr';
  }

  /**
   * Get appropriate placeholder text
   */
  function getPlaceholder(fileType: string): string {
    if (fileType === 'text') {
      return 'Enter your chapter content here...\n\nThis will be transformed to XHTML using your configured text transform script.';
    }
    if (fileType.includes('css')) {
      return '/* Stylesheet content */\n\nbody {\n  /* Your styles here */\n}';
    }
    if (fileType.includes('javascript') || fileType.includes('js') || fileType === 'generator') {
      return '// JavaScript content\n\n(function() {\n  // Your code here\n})();';
    }
    if (fileType.includes('transform')) {
      return '// Transform script\n\nfunction transform(input) {\n  // Your transform logic here\n  return input;\n}';
    }
    if (fileType === 'preview-head') {
      return '<!-- Preview-only <head> additions. Injected into the preview, never the\n     packaged EPUB. Use inline <style>/<script> to surface hidden markup. -->\n<style>\n  /* e.g. flag language-switch spans for a quick visual check: */\n  [lang] { outline: 1px dashed red; }\n</style>';
    }
    return '';
  }

  // Textarea references for navigation
  let pane1Textarea: HTMLTextAreaElement | undefined = $state();
  let pane2Textarea: HTMLTextAreaElement | undefined = $state();

  const selectedFile1 = $derived(availableFiles1.find(f => f.value === pane1SelectedFile) ?? null);
  const selectedFile2 = $derived(availableFiles2.find(f => f.value === pane2SelectedFile) ?? null);

  // Frozen translation references are read-only: the textarea rejects edits
  // (and workspaceService.writeFile rejects SOURCE/locale/** as the backstop).
  const pane1ReadOnly = $derived(selectedFile1?.type === 'locale-text');
  const pane2ReadOnly = $derived(selectedFile2?.type === 'locale-text');

  // Code panes (non-prose) get a line-number gutter and no soft-wrap; prose (the
  // chapter text and translation references) keeps wrapping and shows no gutter.
  const PROSE_TYPES = new Set(['text', 'locale-text']);
  const pane1IsCode = $derived(
    selectedFile1 ? !PROSE_TYPES.has(selectedFile1.type) : pane1SelectedFile !== 'text'
  );
  const pane2IsCode = $derived(
    selectedFile2 ? !PROSE_TYPES.has(selectedFile2.type) : pane2SelectedFile !== 'text'
  );
  const pane1Content = $derived(pane1FileStore ? ($pane1FileStore?.content ?? '') : '');
  const pane2Content = $derived(pane2FileStore ? ($pane2FileStore?.content ?? '') : '');
  const pane1LineCount = $derived(pane1IsCode ? pane1Content.split('\n').length : 1);
  const pane2LineCount = $derived(pane2IsCode ? pane2Content.split('\n').length : 1);

  // Track-changes "Changes" toggle: when a base snapshot exists for the selected
  // file, show an inline diff (base vs current) instead of the textarea. Per pane.
  const TRACKABLE_TYPES = new Set(['text', 'css', 'javascript']);
  // Base content if a snapshot exists for the pane's file, else null (no button).
  let base1 = $state<string | null>(null);
  let base2 = $state<string | null>(null);
  let showDiff1 = $state(false);
  let showDiff2 = $state(false);

  // Live current content per pane, and the base→current segments (with a revert
  // patch) shown in the Changes view. The "Changes" button only shows when the
  // current content actually differs from the saved base.
  const cur1 = $derived(pane1FileStore ? ($pane1FileStore?.content ?? '') : '');
  const cur2 = $derived(pane2FileStore ? ($pane2FileStore?.content ?? '') : '');
  const hasDiff1 = $derived(base1 !== null && cur1 !== base1);
  const hasDiff2 = $derived(base2 !== null && cur2 !== base2);
  const diff1 = $derived(showDiff1 && hasDiff1 ? diffSegments(base1 ?? '', cur1) : null);
  const diff2 = $derived(showDiff2 && hasDiff2 ? diffSegments(base2 ?? '', cur2) : null);

  // When a pane has no remaining changes (e.g. after reverting the last one), drop
  // out of the diff view — otherwise the next keystroke (which re-creates a diff)
  // would snap the pane back from the textarea into the Changes view.
  $effect(() => {
    if (!hasDiff1) showDiff1 = false;
  });
  $effect(() => {
    if (!hasDiff2) showDiff2 = false;
  });

  // Revert one change region back to the saved base, leaving other edits intact.
  function revert(pane: 1 | 2, index: number) {
    const store = pane === 1 ? pane1FileStore : pane2FileStore;
    const base = pane === 1 ? base1 : base2;
    if (!store || base === null) return;
    const cur = pane === 1 ? cur1 : cur2;
    const { revertPatch } = diffSegments(base, cur);
    const next = applySelectedHunks(
      cur,
      revertPatch,
      revertPatch.hunks.map((_, i) => i === index)
    );
    store.updateContent(next);
  }

  async function loadBase(file: { path: string; type: string } | null): Promise<string | null> {
    if (!workspace || !file || !TRACKABLE_TYPES.has(file.type)) return null;
    const storage = FileStorageAPI.getInstance();
    const basePath = BASE_PREFIX + file.path;
    try {
      if (!(await storage.fileExists(workspace.id, basePath))) return null;
      return await storage.readTextFile(workspace.id, basePath);
    } catch {
      return null;
    }
  }

  // Reload the base (and reset the diff view) whenever the pane's file changes.
  $effect(() => {
    const file = selectedFile1;
    showDiff1 = false;
    let cancelled = false;
    void loadBase(file).then(content => {
      if (!cancelled) base1 = content;
    });
    return () => {
      cancelled = true;
    };
  });
  $effect(() => {
    const file = selectedFile2;
    showDiff2 = false;
    let cancelled = false;
    void loadBase(file).then(content => {
      if (!cancelled) base2 = content;
    });
    return () => {
      cancelled = true;
    };
  });

  // A base is created lazily on the first real edit; refresh the affected pane so
  // its "Changes" button appears without needing to reselect the file.
  onMount(() => {
    const handler = (event: Event) => {
      const path = (event as CustomEvent<{ path?: string }>).detail?.path;
      if (!path) return;
      if (selectedFile1?.path === path) void loadBase(selectedFile1).then(c => (base1 = c));
      if (selectedFile2?.path === path) void loadBase(selectedFile2).then(c => (base2 = c));
    };
    window.addEventListener('seed:base-captured', handler);
    return () => window.removeEventListener('seed:base-captured', handler);
  });

  // Insert panels (audio clip editor / images / generators): one active at a
  // time. The per-panel `…Visible` names survive as deriveds so the render
  // blocks read as before.
  type InsertPanelId = 'audio' | 'images' | 'regions' | 'places' | 'midi' | 'generators';
  let activeInsertPanel = $state<InsertPanelId | null>(null);
  const audioEditorVisible = $derived(activeInsertPanel === 'audio');
  const mediaBrowserVisible = $derived(activeInsertPanel === 'images');
  const photoRegionsVisible = $derived(activeInsertPanel === 'regions');
  const placeMapsVisible = $derived(activeInsertPanel === 'places');
  const midiVisible = $derived(activeInsertPanel === 'midi');
  const generatorPanelVisible = $derived(activeInsertPanel === 'generators');

  let textareaSelection = $state<{ start: number; end: number } | null>(null);

  // A text source pane is active (so inserting at the caret makes sense).
  let textPaneActive = $derived(
    (pane1SelectedFile === 'text' && editorMode === 'single') ||
      (editorMode === 'dual' && (pane1SelectedFile === 'text' || pane2SelectedFile === 'text'))
  );

  // The files in the visible panes, by manifest href.
  const openHrefs = $derived(
    [selectedFile1?.href, editorMode === 'dual' ? selectedFile2?.href : undefined].filter(
      (href): href is string => !!href
    )
  );
  const offeredGenerators = $derived(
    generatorsForOpenFiles(generatorRunner?.generators ?? [], textPaneActive, openHrefs)
  );

  // Check if workspace has audio files (derived reactive)
  let hasAudioFiles = $derived(
    (() => {
      if (!workspace?.opf?.manifest) return false;
      return workspace.opf.manifest.some(
        item => item.mediaType && item.mediaType.startsWith('audio/')
      );
    })()
  );

  // The audio clip editor plugin's panel can switch to the built-in editor.
  let audioBasic = $state(false);
  const audioBasicAvailable = $derived(!!audioPluginUrl && hasAudioFiles && !!audioClipService);

  // Media browser: thumbnails of the manifest's images, click to insert.
  let hasImageFiles = $derived(
    !!workspace?.opf?.manifest?.some(item => item.mediaType?.startsWith('image/'))
  );

  // The insert panels currently offerable, in display order. When more than one
  // is available they collapse into a single "Insert" dropdown (same pattern as
  // the preview's Checks dropdown).
  const availableInsertPanels = $derived.by(() => {
    const list: { id: InsertPanelId; label: string }[] = [];
    // The plugin records, so it is offered before the book has any audio; the
    // built-in editor needs a file to work on.
    if (textPaneActive && workspace && (audioPluginUrl || (hasAudioFiles && audioClipService))) {
      list.push({ id: 'audio', label: $t('Audio Clip Editor') });
    }
    if (textPaneActive && hasImageFiles && workspace && workspaceService) {
      list.push({ id: 'images', label: $t('Images') });
    }
    // Only with the plugin available: unlike the others there is no built-in
    // fallback for it.
    if (textPaneActive && hasImageFiles && workspace && photoPluginUrl) {
      list.push({ id: 'regions', label: $t('Photo Regions') });
    }
    // Plugin-only too. Offered without any images: it makes the map files.
    if (textPaneActive && workspace && placeMapsPluginUrl) {
      list.push({ id: 'places', label: $t('Place Maps') });
    }
    // Plugin-only; it reads no book files.
    if (textPaneActive && midiPluginUrl) {
      list.push({ id: 'midi', label: $t('MIDI Note Entry') });
    }
    if (offeredGenerators.length > 0) {
      list.push({ id: 'generators', label: $t('Generators') });
    }
    return list;
  });

  // Close a panel whose prerequisites vanished (file switched away from text,
  // media removed, …) so a stale panel doesn't linger.
  $effect(() => {
    if (activeInsertPanel && !availableInsertPanels.some(p => p.id === activeInsertPanel)) {
      activeInsertPanel = null;
    }
  });

  // Determine which pane has text content
  let textContentPane = $derived(
    (() => {
      if (pane1SelectedFile === 'text') return 1;
      if (pane2SelectedFile === 'text') return 2;
      return null;
    })()
  );

  // Text content for audio editor (bindable)
  let textContent = $derived.by(() => {
    const pane = textContentPane;
    if (pane === 1) return pane1FileStore ? $pane1FileStore?.content || '' : '';
    if (pane === 2) return pane2FileStore ? $pane2FileStore?.content || '' : '';
    return '';
  });

  /**
   * Normalize text for better matching by removing/standardizing punctuation and whitespace
   */
  function normalizeText(text: string): string {
    // Use character code approach for apostrophe normalization
    let result = text.trim();

    // Convert curly quotes to straight quotes using character codes
    result = result
      .split('')
      .map(char => {
        const code = char.charCodeAt(0);
        if (code === 8217 || code === 8216) {
          // ' and ' (apostrophes)
          return "'";
        }
        if (code === 8221 || code === 8220) {
          // " and " (double quotes)
          return '"';
        }
        return char;
      })
      .join('');

    // Normalize other quote variants
    result = result.replace(/[""„‚]/g, '"');

    // Normalize whitespace
    result = result.replace(/\s+/g, ' ');

    return result;
  }

  /**
   * Find and select text in the editor based on preview click
   */
  function findAndSelectText(detail: {
    text: string;
    documentPosition: number;
    elementType: string;
  }): void {
    // Try both panes to find content
    let textarea: HTMLTextAreaElement | null = null;
    let content = '';

    // Check pane 1 first
    if (pane1FileStore && pane1SelectedFile && pane1Textarea && $pane1FileStore?.content) {
      textarea = pane1Textarea;
      content = $pane1FileStore.content;
    }
    // Then check pane 2
    else if (pane2FileStore && pane2SelectedFile && pane2Textarea && $pane2FileStore?.content) {
      textarea = pane2Textarea;
      content = $pane2FileStore.content;
    }

    if (!textarea || !content) return;

    const contentLower = content.toLowerCase();

    // Try the snippet, then progressively shorter windows (the preview's edge
    // words can be altered by the transform — entities, smart quotes). Longest
    // (most specific) first; the first candidate found wins.
    for (const candidate of buildSearchCandidates(detail.text)) {
      const index = findNearestIndex(
        contentLower,
        candidate.toLowerCase(),
        detail.documentPosition
      );
      if (index !== -1) {
        selectTextRange(textarea, index, index + candidate.length);
        return;
      }
    }

    // No good match found - fail silently rather than select wrong text
  }

  /**
   * Candidate search strings for a clicked snippet, longest/most-specific first:
   * the normalized snippet, the raw text, then progressively shorter word windows
   * anchored at each end (down to 2 words). Deduped; only >= 3 chars.
   */
  function buildSearchCandidates(text: string): string[] {
    const normalized = normalizeText(text);
    const words = normalized.split(' ').filter(Boolean);
    const out: string[] = [];
    const add = (s: string) => {
      const v = s.trim();
      if (v.length >= 3 && !out.includes(v)) out.push(v);
    };

    add(normalized);
    add(text.trim());
    for (let len = words.length - 1; len >= 2; len--) {
      add(words.slice(0, len).join(' ')); // drop trailing word(s)
      add(words.slice(words.length - len).join(' ')); // drop leading word(s)
    }
    return out;
  }

  /**
   * Index of `needle` in `haystack`, preferring the occurrence nearest `hint`
   * (a rough source-position estimate) when there is more than one. -1 if absent.
   */
  function findNearestIndex(haystack: string, needle: string, hint: number): number {
    if (needle.length < 3) return -1;
    let index = haystack.indexOf(needle);
    if (index === -1) return -1;

    let best = index;
    const target = Math.max(0, Math.min(hint || 0, haystack.length));
    let bestDistance = Math.abs(index - target);
    while ((index = haystack.indexOf(needle, index + 1)) !== -1) {
      const distance = Math.abs(index - target);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return best;
  }

  /**
   * Vertical pixel offset of `index` in the textarea's content, measured with
   * an offscreen mirror of the text up to that point. Counting hard newlines
   * against a guessed line-height under-estimates badly once long source lines
   * soft-wrap, which used to leave preview-click selections pinned to the
   * bottom edge instead of centered.
   */
  function measureOffsetY(textarea: HTMLTextAreaElement, index: number): number {
    const cs = getComputedStyle(textarea);
    const probe = document.createElement('div');
    for (const prop of [
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'letterSpacing',
      'lineHeight',
      'tabSize',
      'textIndent',
      'textTransform',
      'wordSpacing',
      'paddingLeft',
      'paddingRight',
      'paddingTop',
    ] as const) {
      probe.style[prop] = cs[prop];
    }
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.whiteSpace = 'pre-wrap'; // a textarea's soft wrap
    probe.style.overflowWrap = 'break-word';
    probe.style.boxSizing = 'border-box';
    // clientWidth = the textarea's content + padding, minus any scrollbar —
    // the width its text actually wraps at.
    probe.style.width = `${textarea.clientWidth}px`;
    // The prefix's rendered height IS the y of the selection's line; the
    // zero-width-space sentinel keeps a trailing newline's empty line measurable.
    probe.textContent = textarea.value.slice(0, index) + '\u200b';
    document.body.appendChild(probe);
    const y = probe.offsetHeight;
    probe.remove();
    return y;
  }

  /**
   * Select text range in textarea and center it vertically
   */
  function selectTextRange(textarea: HTMLTextAreaElement, start: number, end: number): void {
    // Focus the textarea
    textarea.focus();

    // Set selection
    textarea.setSelectionRange(start, end);

    // Center the selection, overriding the browser's minimal edge-scroll.
    const y = measureOffsetY(textarea, start);
    textarea.scrollTop = Math.max(0, y - textarea.clientHeight / 2);
  }

  /**
   * Select a chapter-search hit in `pane` (process/CHAPTER_SEARCH.md). The
   * Changes view is closed first so the textarea exists. The range is checked
   * against the textarea's current text; when an edit has moved the hit, the
   * nearest occurrence of the query is selected instead, or the cursor goes
   * to `start` when there is none.
   */
  async function selectRange(pane: 1 | 2, start: number, end: number, query: string) {
    if (pane === 1) showDiff1 = false;
    else showDiff2 = false;
    await tick();
    const textarea = pane === 1 ? pane1Textarea : pane2Textarea;
    if (!textarea) return;
    const text = textarea.value;
    let range: { start: number; end: number } | null = isMatchAt(text, query, start, end)
      ? { start, end }
      : nearestMatch(text, query, start);
    if (!range) {
      const at = Math.min(start, text.length);
      range = { start: at, end: at };
    }
    selectTextRange(textarea, range.start, range.end);
  }

  // Export for parent component access
  export { findAndSelectText, selectRange, takeEditedBlock };
</script>

<!-- Grouped <option>s for a file picker: the chapter plain text as a bare
     leading option, then one <optgroup> per non-empty kind. -->

<!-- Padlock shown beside a pane's file picker when its file is a frozen
     translation reference. -->
{#snippet readOnlyBadge(pane: 1 | 2)}
  {#if pane === 1 ? pane1ReadOnly : pane2ReadOnly}
    <span
      class="readonly-badge"
      role="img"
      aria-label={$t('Read-only')}
      title={$t('Translation reference — read-only')}
    >
      <Lock size={14} weight="fill" aria-hidden="true" />
    </span>
  {/if}
{/snippet}

<!-- Pane 1's file picker. Lives in the header row in single-pane mode; moves
     into pane 1's own header in dual mode (next to its editor). -->
{#snippet pane1FileSelector()}
  <span class="file-current" id="{uid}-pane1-file" title={pane1FileLabel}>{pane1FileLabel}</span>
  {@render readOnlyBadge(1)}
  <BookMenu
    label={$t('Files for this chapter')}
    triggerText={$t('Also in this chapter')}
    items={filesMenuItems}
    onSelect={id => handleFilesMenu(1, id)}
    menuWidth="280px"
    align="start"
  />
{/snippet}

<!-- Track-changes diff toggle for a pane, shown only when the file has a base snapshot. -->
{#snippet changesToggle(pane: 1 | 2)}
  {#if pane === 1 ? hasDiff1 : hasDiff2}
    <button
      type="button"
      class="changes-toggle-btn"
      class:active={pane === 1 ? showDiff1 : showDiff2}
      onclick={() => (pane === 1 ? (showDiff1 = !showDiff1) : (showDiff2 = !showDiff2))}
      title={$t('Show your changes against the saved version')}
    >
      {$t('Changes')}
    </button>
  {/if}
{/snippet}

<!-- Base→current diff with a per-change revert button (right edge of each change).
     Changed lines carry intra-line marks: word-granular for prose (reads as
     edited words), character-granular for code files (a one-character change
     shows exactly). Whole-line color still carries removed/added. -->
{#snippet revertableDiff(segments: import('$lib/track-changes/hunks.js').DiffSegment[], pane: 1 | 2)}
  {@const granularity =
    (pane === 1 ? pane1SelectedFile : pane2SelectedFile) === 'text' ? 'word' : 'char'}
  <div class="diff-view">
    {#each segments as seg, si (si)}
      {#if seg.type === 'context'}
        {#each seg.lines as line, li (li)}
          <div class="diff-line diff-context">
            <span class="diff-sign" aria-hidden="true"> </span><span class="diff-text"
              >{line || ' '}</span
            >
          </div>
        {/each}
      {:else}
        {@const marks = markIntraLine(seg.removed, seg.added, granularity)}
        <div class="change-region">
          <div class="change-lines">
            {#each marks.removed as runs, li (li)}
              <div class="diff-line diff-remove">
                <span class="diff-sign" aria-hidden="true">-</span><span class="diff-text"
                  >{#each runs as run, ri (ri)}<span class:diff-mark={run.changed}>{run.text}</span
                    >{:else}{' '}{/each}</span
                >
              </div>
            {/each}
            {#each marks.added as runs, li (li)}
              <div class="diff-line diff-add">
                <span class="diff-sign" aria-hidden="true">+</span><span class="diff-text"
                  >{#each runs as run, ri (ri)}<span class:diff-mark={run.changed}>{run.text}</span
                    >{:else}{' '}{/each}</span
                >
              </div>
            {/each}
          </div>
          <button
            type="button"
            class="revert-btn"
            title={$t('Revert this change')}
            aria-label={$t('Revert this change')}
            onclick={() => revert(pane, seg.index)}
          >
            <ArrowUUpLeft size={16} aria-hidden="true" />
          </button>
        </div>
      {/if}
    {/each}
  </div>
{/snippet}

<!-- The chapter title belongs to the chapter, not a pane, so it stays in the
     header row in both single and dual mode. -->

<!-- Each insert panel's corner controls: an optional Basic switch to the
     panel's built-in version, then the X, styled like the checks panels' close
     in the preview header (btn-icon + Phosphor X). -->
{#snippet insertPanelClose(name: string, basic?: { on: boolean; toggle: () => void })}
  <div class="insert-panel-corner" class:in-flow={!!basic}>
    {#if basic}
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        aria-pressed={basic.on}
        onclick={basic.toggle}
        title={$t('Show the basic version')}
      >
        {$t('Basic')}
      </button>
    {/if}
    <button
      type="button"
      class="btn btn-icon"
      onclick={() => (activeInsertPanel = null)}
      aria-label={$t('Close {name}', { name })}
      title={$t('Close')}
    >
      <X size={16} aria-hidden="true" />
    </button>
  </div>
{/snippet}

{#snippet builtinAudioEditor()}
  {#if hasAudioFiles && audioClipService && workspace && settingsService && workspaceService}
    <AudioClipEditor
      {workspace}
      {audioClipService}
      {workspaceService}
      {settingsService}
      {textContent}
      {textareaSelection}
      onInsertClip={insertClipDirective}
    />
  {/if}
{/snippet}

<!-- The audio panel for a text pane: the audio-clip-editor plugin when available
     (built-in editor as its load-failure fallback, and on the panel's Basic
     switch), the built-in editor otherwise. -->
{#snippet audioPanel(paneSelectedFile: string)}
  {#if paneSelectedFile === 'text' && audioEditorVisible && (hasAudioFiles || audioPluginUrl) && workspace}
    <div class="audio-editor-panel">
      {@render insertPanelClose(
        $t('Audio Clip Editor'),
        audioBasicAvailable
          ? { on: audioBasic, toggle: () => (audioBasic = !audioBasic) }
          : undefined
      )}
      {#if audioPluginUrl && !(audioBasic && audioBasicAvailable)}
        <PluginPanel
          pluginUrl={audioPluginUrl}
          projectId={workspace.id}
          getDirHandle={getWorkspaceDirHandle}
          onInsert={insertClipDirective}
          onAddMedia={addPluginMediaFile}
          title={$t('Audio Clip Editor')}
        >
          {#snippet fallback()}
            {@render builtinAudioEditor()}
          {/snippet}
        </PluginPanel>
      {:else}
        {@render builtinAudioEditor()}
      {/if}
    </div>
  {/if}
{/snippet}

<div
  class="editor-pane-container"
  style="--editor-font-size: max(var(--editor-min-font-size, 0px), {fontSizeStep}px)"
>
  <!-- Single header row: pane toggle, pane-1 file picker + chapter title
       (single-pane mode), audio toggle, and the transform status. -->
  <div class="editor-header">
    <div class="editor-controls">
      <button
        type="button"
        class="btn btn-icon btn-icon-lg"
        onclick={togglePaneMode}
        title={editorMode === 'single' ? $t('Add second editor pane') : $t('Switch to single pane')}
      >
        <span class="toggle-icon" aria-hidden="true">
          {#if editorMode === 'single'}
            <RowsIcon size={16} />
          {:else}
            <SquareIcon size={16} />
          {/if}
        </span>
      </button>

      {#if editorMode === 'single'}
        {@render pane1FileSelector()}
      {/if}

      <div class="font-size-controls" role="group" aria-label={$t('Editor text size')}>
        <button
          type="button"
          class="btn btn-icon btn-icon-lg font-size-btn"
          onclick={() => stepFontSize(-1)}
          disabled={fontSizeStep === FONT_SIZES[0]}
          aria-label={$t('Smaller editor text')}
          title={$t('Smaller editor text')}
        >
          −
        </button>
        <button
          type="button"
          class="btn btn-icon btn-icon-lg font-size-btn"
          onclick={() => (editorFontSize.current = DEFAULT_FONT_SIZE)}
          disabled={fontSizeStep === DEFAULT_FONT_SIZE}
          aria-label={$t('Reset editor text size')}
          title={$t('Reset editor text size')}
        >
          Aa
        </button>
        <button
          type="button"
          class="btn btn-icon btn-icon-lg font-size-btn"
          onclick={() => stepFontSize(1)}
          disabled={fontSizeStep === FONT_SIZES[FONT_SIZES.length - 1]}
          aria-label={$t('Larger editor text')}
          title={$t('Larger editor text')}
        >
          +
        </button>
      </div>

      {#if availableInsertPanels.length >= 2}
        <!-- More than one insert panel available: collapse into a single
             dropdown, with an "Insert" entry as the none-open state (same
             pattern as the preview's Checks dropdown). -->
        <select
          class="insert-selector"
          value={activeInsertPanel ?? ''}
          onchange={e =>
            (activeInsertPanel = ((e.currentTarget as HTMLSelectElement).value ||
              null) as InsertPanelId | null)}
          aria-label={$t('Insert panel')}
        >
          <option value="">{$t('Insert')}</option>
          {#each availableInsertPanels as panel (panel.id)}
            <option value={panel.id}>{panel.label}</option>
          {/each}
        </select>
      {:else if availableInsertPanels.length === 1}
        {@const panel = availableInsertPanels[0]}
        <button
          type="button"
          class={panel.id === 'audio' ? 'audio-toggle-btn' : 'generator-toggle-btn'}
          class:active={activeInsertPanel === panel.id}
          onclick={() => toggleInsertPanel(panel.id)}
          aria-pressed={activeInsertPanel === panel.id}
          title={activeInsertPanel === panel.id
            ? $t('Hide {name}', { name: panel.label })
            : $t('Show {name}', { name: panel.label })}
        >
          {panel.label}
        </button>
      {/if}

      {#if textPaneActive}
        {#each extensionEditors as editor (`${editor.extension}/${editor.id}`)}
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            onclick={() => openExtensionEditor(editor)}
          >
            {findBlock(textContent, editor.block)
              ? $t('Edit {name}', { name: editor.name })
              : $t('New {name}', { name: editor.name })}
          </button>
        {/each}
      {/if}

      {#if editorMode === 'single'}
        {@render changesToggle(1)}
      {/if}
    </div>
  </div>

  {#if mediaBrowserVisible && hasImageFiles && textPaneActive && workspace && workspaceService}
    <div class="insert-panel-host">
      {@render insertPanelClose($t('Images'))}
      <MediaBrowserPanel {workspace} {workspaceService} onPick={handleInsertImage} />
    </div>
  {/if}

  <!-- Photo regions: draw boxes over the faces in one of this chapter's images
       and insert the resulting `photos:` block. Plugin-only — no built-in
       equivalent, so the panel is simply absent when the plugin is not enabled. -->
  {#if photoRegionsVisible && photoPluginUrl && hasImageFiles && textPaneActive && workspace}
    <div class="insert-panel-host">
      {@render insertPanelClose($t('Photo Regions'))}
      <PluginPanel
        pluginUrl={photoPluginUrl}
        projectId={workspace.id}
        getDirHandle={getWorkspaceDirHandle}
        onInsert={insertClipDirective}
        activeChapterId={chapterId ?? undefined}
        title={$t('Photo Regions')}
      />
    </div>
  {/if}

  <!-- Place maps: locate the places this chapter names and add a small
       locator map for each. Plugin-only, like photo regions. -->
  {#if placeMapsVisible && placeMapsPluginUrl && textPaneActive && workspace}
    <div class="insert-panel-host">
      {@render insertPanelClose($t('Place Maps'))}
      <PluginPanel
        pluginUrl={placeMapsPluginUrl}
        projectId={workspace.id}
        getDirHandle={getWorkspaceDirHandle}
        onInsert={insertClipDirective}
        onAddMedia={addPluginMediaFile}
        activeChapterId={chapterId ?? undefined}
        title={$t('Place Maps')}
      />
    </div>
  {/if}

  <!-- MIDI note entry: writes the notes played on a MIDI keyboard at the
       cursor. Plugin-only; it reads no book files, so it gets no handle. -->
  {#if midiVisible && midiPluginUrl && textPaneActive && workspace}
    <div class="insert-panel-host">
      {@render insertPanelClose($t('MIDI Note Entry'))}
      <PluginPanel
        pluginUrl={midiPluginUrl}
        projectId={workspace.id}
        onInsert={insertClipDirective}
        title={$t('MIDI Note Entry')}
      />
    </div>
  {/if}

  {#if generatorPanelVisible && generatorRunner && offeredGenerators.length > 0}
    <div class="generator-editor-panel">
      {@render insertPanelClose($t('Generators'))}
      <GeneratorPanel
        runner={generatorRunner}
        generators={offeredGenerators}
        onInsert={insertClipDirective}
        onApply={replaceStylesheet}
      />
    </div>
  {/if}

  <!-- Stacked editor panes -->
  <div class="editor-content">
    <div class="editor-panes" class:dual-mode={editorMode === 'dual'}>
      <!-- Pane 2 (top when in dual mode) -->
      {#if editorMode === 'dual'}
        <div class="editor-pane pane-2">
          <div class="pane-header">
            <div class="pane-header-content">
              <span class="file-current" id="{uid}-pane2-file" title={pane2FileLabel}
                >{pane2FileLabel}</span
              >
              {@render readOnlyBadge(2)}
              <BookMenu
                label={$t('Files for this chapter')}
                triggerText={$t('Also in this chapter')}
                items={filesMenuItems2}
                onSelect={id => handleFilesMenu(2, id)}
                menuWidth="280px"
                align="start"
              />
              {@render changesToggle(2)}
            </div>

            {@render audioPanel(pane2SelectedFile)}
          </div>

          <div class="textarea-container" style="--gutter-digits: {String(pane2LineCount).length}">
            {#if diff2}
              {@render revertableDiff(diff2.segments, 2)}
            {:else}
              {#if pane2IsCode}
                <LineNumberGutter lineCount={pane2LineCount} target={pane2Textarea} />
              {/if}
              <textarea
                bind:this={pane2Textarea}
                class="content-textarea {getSyntaxClass(pane2SelectedFile)}"
                class:has-error={pane2Error}
                class:with-gutter={pane2IsCode}
                class:drop-target={dropTargetPane === 2}
                class:readonly={pane2ReadOnly || !pane2FileStore}
                readonly={pane2ReadOnly || !pane2FileStore}
                ondragover={e => handleEditorDragOver(2, e)}
                ondragleave={e => handleEditorDragLeave(2, e)}
                ondrop={e => handleEditorDrop(2, e)}
                value={pane2FileStore ? $pane2FileStore?.content || '' : ''}
                placeholder={pane2FileStore ? getPlaceholder(pane2SelectedFile) : ''}
                oninput={handlePane2Input}
                onselect={() => pane2SelectedFile === 'text' && handleTextareaSelection(2)}
                onmouseup={() => pane2SelectedFile === 'text' && handleTextareaSelection(2)}
                onkeyup={() => pane2SelectedFile === 'text' && handleTextareaSelection(2)}
                spellcheck={pane2SelectedFile === 'text'}
                autocomplete="off"
                autocapitalize="off"
                aria-labelledby="{uid}-pane2-file"
                dir={paneDir(pane2SelectedFile)}
              ></textarea>
            {/if}
            {#if pane2Error}
              <div class="pane-error-overlay">
                <span class="error-icon" aria-hidden="true">⚠️</span>
                <span class="error-message">{pane2Error}</span>
              </div>
            {/if}
          </div>
        </div>
      {/if}

      <!-- Pane 1 (always visible, bottom when in dual mode) -->
      <div class="editor-pane pane-1">
        {#if editorMode === 'dual'}
          <!-- In dual mode pane 1 gets its own header (controls aren't in the
               top row, which is shared with pane 2). -->
          <div class="pane-header">
            <div class="pane-header-content">
              {@render pane1FileSelector()}
              {@render changesToggle(1)}
            </div>
            {@render audioPanel(pane1SelectedFile)}
          </div>
        {:else}
          {@render audioPanel(pane1SelectedFile)}
        {/if}

        <div class="textarea-container" style="--gutter-digits: {String(pane1LineCount).length}">
          {#if diff1}
            {@render revertableDiff(diff1.segments, 1)}
          {:else}
            {#if pane1IsCode}
              <LineNumberGutter lineCount={pane1LineCount} target={pane1Textarea} />
            {/if}
            <textarea
              bind:this={pane1Textarea}
              class="content-textarea {getSyntaxClass(pane1SelectedFile)}"
              class:has-error={pane1Error}
              class:with-gutter={pane1IsCode}
              class:drop-target={dropTargetPane === 1}
              class:readonly={pane1ReadOnly || !pane1FileStore}
              readonly={pane1ReadOnly || !pane1FileStore}
              ondragover={e => handleEditorDragOver(1, e)}
              ondragleave={e => handleEditorDragLeave(1, e)}
              ondrop={e => handleEditorDrop(1, e)}
              value={pane1FileStore ? $pane1FileStore?.content || '' : ''}
              placeholder={pane1FileStore ? getPlaceholder(pane1SelectedFile) : ''}
              oninput={handlePane1Input}
              onselect={() => pane1SelectedFile === 'text' && handleTextareaSelection(1)}
              onmouseup={() => pane1SelectedFile === 'text' && handleTextareaSelection(1)}
              onkeyup={() => pane1SelectedFile === 'text' && handleTextareaSelection(1)}
              spellcheck={pane1SelectedFile === 'text'}
              autocomplete="off"
              autocapitalize="off"
              aria-labelledby="{uid}-pane1-file"
              dir={paneDir(pane1SelectedFile)}
            ></textarea>
          {/if}
          {#if pane1Error}
            <div class="pane-error-overlay">
              <span class="error-icon" aria-hidden="true">⚠️</span>
              <span class="error-message">{pane1Error}</span>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>

  <!-- Global error display (suppress for pane-specific syntax errors) -->
  {#if transformError && transformError.stage !== 'syntax-validation'}
    <div class="error-display">
      <div class="error-header">
        <span class="error-icon" aria-hidden="true">🚨</span>
        <strong>{$t('Transform Error ({stage})', { stage: transformError.stage })}</strong>
      </div>
      <div class="error-message">{transformError.message}</div>
      {#if transformError.stack}
        <details class="error-stack">
          <summary>{$t('Stack Trace')}</summary>
          <pre>{transformError.stack}</pre>
        </details>
      {/if}
    </div>
  {/if}

  <!-- Warnings display -->
  {#if transformWarnings.length > 0}
    <div class="warnings-display">
      <div class="warnings-header">
        <span class="warning-icon" aria-hidden="true">⚠️</span>
        <strong>{$t('{count} Warnings', { count: transformWarnings.length })}</strong>
      </div>
      <ul class="warnings-list">
        {#each transformWarnings as warning}
          <li>{warning}</li>
        {/each}
      </ul>
    </div>
  {/if}
</div>

<style>
  .editor-pane-container {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--color-bg-secondary);
  }

  .editor-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    /* Match the sidebar header height + grey (see PaneHeader) so all top bars align. */
    min-height: var(--touch-target-min);
    padding: 0 var(--space-3) 0 0;
    border-bottom: 1px solid var(--color-border-default);
    background: var(--color-bg-tertiary);
    box-sizing: border-box;
  }

  .editor-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    /* Grow so the file picker + chapter title fill the row and the status
       indicator sits at the far right. */
    flex: 1;
    min-width: 0;
  }

  .toggle-icon {
    display: inline-flex;
    align-items: center;
  }

  .editor-content {
    flex: 1;
    overflow: hidden;
  }

  .editor-panes {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  .editor-pane {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0; /* Allow flex shrinking */
  }

  .editor-panes.dual-mode .editor-pane {
    /* Equal height distribution in dual mode */
    flex: 1;
  }

  .pane-2 {
    border-bottom: 1px solid var(--color-border-default);
  }

  .pane-header {
    /* Match the surrounding header greys (see .editor-header). */
    background: var(--color-bg-tertiary);
    border-bottom: 1px solid var(--color-border-default);
  }

  .pane-header-content {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-2);
  }

  .file-current {
    display: inline-block;
    max-inline-size: 14rem;
    padding-block: var(--space-1);
    padding-inline: var(--space-2);
    border: 1px solid var(--color-text-primary);
    border-radius: var(--radius-sm);
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
    font-size: var(--text-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .audio-toggle-btn {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: var(--text-sm);
    font-weight: var(--font-medium);
    cursor: pointer;
    transition: all var(--duration-fast) ease;
    white-space: nowrap;
  }

  .audio-toggle-btn:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-accent-primary);
  }

  .audio-toggle-btn:focus-visible {
    outline: var(--focus-ring-width) var(--focus-ring-style) var(--color-focus);
    outline-offset: var(--focus-ring-offset);
  }

  .audio-toggle-btn.active {
    background: var(--color-accent-primary);
    color: var(--color-accent-contrast);
    border-color: var(--color-accent-primary);
  }

  /* Track-changes "Changes" toggle — shares the toolbar button look, pinned right. */
  .changes-toggle-btn {
    margin-inline-start: auto;
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: var(--text-sm);
    font-weight: var(--font-medium);
    cursor: pointer;
    white-space: nowrap;
  }

  .changes-toggle-btn:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-accent-primary);
  }

  .changes-toggle-btn.active {
    background: var(--color-accent-primary);
    color: var(--color-accent-contrast);
    border-color: var(--color-accent-primary);
  }

  .diff-view {
    block-size: 100%;
    overflow: auto;
    background-color: var(--color-surface-primary);
    font-family: var(--font-mono, monospace);
    font-size: var(--text-sm);
    line-height: 1.5;
  }

  .diff-line {
    display: flex;
    gap: var(--space-2);
    padding-inline: var(--space-2);
    white-space: pre-wrap;
    word-break: break-word;
  }

  .diff-sign {
    flex-shrink: 0;
    inline-size: 1ch;
    color: var(--color-text-tertiary);
    user-select: none;
  }

  .diff-text {
    flex: 1;
  }

  .diff-context {
    color: var(--color-text-secondary);
  }

  .diff-add {
    background-color: var(--color-success-bg, rgb(0 128 0 / 0.12));
    color: var(--color-success-text, inherit);
  }

  .diff-remove {
    background-color: var(--color-error-bg, rgb(200 0 0 / 0.12));
    color: var(--color-error-text, inherit);
  }

  /* The intra-line changed runs: a stronger wash over the line's tint, so the
     eye lands on what actually changed within the line. */
  .diff-add .diff-mark {
    background-color: rgb(0 160 0 / 0.28);
    border-radius: 2px;
  }

  .diff-remove .diff-mark {
    background-color: rgb(220 0 0 / 0.25);
    border-radius: 2px;
    text-decoration: line-through;
    text-decoration-thickness: 1px;
  }

  /* A change region: its diff lines, with a revert button pinned to the right. */
  .change-region {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
  }

  .change-lines {
    flex: 1;
    min-inline-size: 0;
  }

  .revert-btn {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    margin-block: 2px;
    margin-inline-end: var(--space-2);
    padding: var(--space-1);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .revert-btn:hover {
    background: var(--color-bg-hover);
    border-color: var(--color-accent-primary);
    color: var(--color-text-primary);
  }

  .audio-editor-panel {
    position: relative;
    border-top: 1px solid var(--color-border-default);
  }

  /* Host for insert panels that don't bring their own container (media browser). */
  .insert-panel-host {
    position: relative;
  }

  /* The panel-corner controls; the panel containers are position:relative. */
  .insert-panel-corner {
    position: absolute;
    inset-block-start: var(--space-1);
    inset-inline-end: var(--space-1);
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  /* With a Basic button the corner is too wide to float over the panel's own
     controls, so it takes a row of its own above them. */
  .insert-panel-corner.in-flow {
    position: static;
    justify-content: flex-end;
    padding: var(--space-1) var(--space-1) 0;
  }

  /* The Generators toggle shares the toolbar button look; the panel itself
     (GeneratorPanel) carries its own, fresher styling. */
  .generator-toggle-btn {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: var(--text-sm);
    font-weight: var(--font-medium);
    cursor: pointer;
    transition: all var(--duration-fast) ease;
    white-space: nowrap;
  }

  .generator-toggle-btn:hover {
    color: var(--color-on-accent);
    background: var(--color-hover-accent);
    border-color: var(--color-accent-primary);
  }

  .generator-toggle-btn:focus-visible {
    outline: var(--focus-ring-width) var(--focus-ring-style) var(--color-focus);
    outline-offset: var(--focus-ring-offset);
  }

  .generator-toggle-btn.active {
    background: var(--color-accent-primary);
    color: var(--color-accent-contrast);
    border-color: var(--color-accent-primary);
  }

  .generator-editor-panel {
    position: relative;
    padding: var(--space-3);
    border-top: 1px solid var(--color-border-default);
    background: var(--color-bg-primary);
  }

  .textarea-container {
    flex: 1;
    overflow: hidden;
    position: relative; /* For absolute positioning of error overlay */
  }

  /* Collapsed insert-panel dropdown — mirrors the preview's Checks dropdown
     (.panel-selector in PreviewPane.svelte). */
  .insert-selector {
    padding: var(--space-2);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: var(--text-sm);
    cursor: pointer;
  }

  .insert-selector:focus {
    outline: none;
    border-color: var(--color-accent-primary);
    box-shadow: 0 0 0 var(--focus-ring-width) var(--color-focus);
  }

  /* Media-file drag hover: about to import + insert at the caret. */
  .content-textarea.drop-target {
    outline: 2px dashed var(--color-interactive-primary);
    outline-offset: -2px;
  }

  .content-textarea {
    width: 100%;
    height: 100%;
    padding: var(--space-3);
    border: 1px solid var(--color-border-default);
    border-top-width: 0;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-family: var(--font-mono);
    font-size: var(--editor-font-size, var(--text-sm));
    line-height: var(--leading-relaxed);
    resize: none;
    outline-offset: -2px;
  }

  /* Frozen translation reference: visibly not an editing surface, but text
     stays selectable/copyable (readonly, not disabled). */
  .content-textarea.readonly {
    background: var(--color-surface-secondary);
    color: var(--color-text-secondary);
  }

  .readonly-badge {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    color: var(--color-text-secondary);
  }

  .font-size-controls {
    display: flex;
    flex-shrink: 0;
  }

  /* Full header height (the hover fill runs edge to edge like the other header
     buttons) but narrower than the 44px square — three of those crowd the row
     and push the insert controls onto a second line. */
  .font-size-btn {
    inline-size: 2rem;
    font-size: var(--text-sm);
    font-weight: var(--font-semibold);
    color: var(--color-text-secondary);
  }

  /* Code panes: don't soft-wrap (one line = one row, so the gutter stays aligned;
     long lines scroll horizontally) and pad the text clear of the line-number gutter. */
  .content-textarea.with-gutter {
    white-space: pre;
    overflow: auto;
    padding-left: calc(var(--gutter-digits, 2) * 1ch + 2 * var(--space-2) + var(--space-3));
  }

  /* Focus ring on the pane (not the textarea): an overlay above the line-number gutter
     so the ring surrounds the whole pane — gutter included — instead of being clipped
     by the opaque gutter on the left. */
  .textarea-container::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
    box-shadow: inset 0 0 0 var(--focus-ring-width) var(--color-accent);
    opacity: 0;
  }
  .textarea-container:focus-within::after {
    opacity: 1;
  }

  .content-textarea.has-error {
    border-color: var(--color-error-border);
  }
  .textarea-container:has(.content-textarea.has-error):focus-within::after {
    box-shadow: inset 0 0 0 var(--focus-ring-width) var(--color-error-border);
  }

  .pane-error-overlay {
    position: absolute;
    bottom: var(--space-3);
    left: var(--space-3);
    right: var(--space-3);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    background: var(--color-error-bg);
    border: 1px solid var(--color-error-border);
    border-radius: var(--radius-sm);
    color: var(--color-error-text);
    font-size: var(--text-sm);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
    z-index: 10;
  }

  .pane-error-overlay .error-icon {
    font-size: var(--text-base);
    flex-shrink: 0;
  }

  .pane-error-overlay .error-message {
    flex: 1;
    font-family: var(--font-mono);
  }

  .error-display,
  .warnings-display {
    margin: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius-md);
  }

  .error-display {
    background: var(--color-error-bg);
    border: 1px solid var(--color-error-border);
    color: var(--color-error-text);
  }

  .warnings-display {
    background: var(--color-warning-bg);
    border: 1px solid var(--color-warning-border);
    color: var(--color-warning-text);
  }

  .error-header,
  .warnings-header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }

  .error-message {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }

  .error-stack {
    margin-top: var(--space-2);
  }

  .error-stack pre {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    overflow-x: auto;
    margin: var(--space-1) 0 0;
  }

  .warnings-list {
    margin: 0;
    padding-left: var(--space-4);
    font-size: var(--text-sm);
    /* A transform that reports per record (the family-history findings) can
       emit dozens of lines; the list scrolls inside a few lines' height so
       the editor underneath stays reachable. */
    max-height: 9em;
    overflow-y: auto;
  }

  .warnings-list li {
    margin-bottom: var(--space-1);
  }

  /* Reduced motion support */
  @media (prefers-reduced-motion: reduce) {
    .pane-toggle-btn {
      transition: none;
    }
  }
  /* Phones: the editor's text never drops under 16px, whatever size step is
     chosen, so iOS Safari does not zoom into it on focus. The textarea and
     the line-number gutter both read --editor-font-size, so the floor is
     applied where that variable is set. */
  @media (max-width: 720px) {
    .editor-pane-container {
      --editor-min-font-size: 1rem;
    }
  }
</style>

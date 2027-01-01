<script lang="ts" module>
  /** What the author chose alongside a package action. */
  export interface PackageOptions {
    /** Render every chapter first, so the package carries current output. */
    rerender: boolean;
  }
</script>

<script lang="ts">
  import ScriptQuestion from '$lib/components/preview/ScriptQuestion.svelte';
  import { t, currentLocale } from '$lib/i18n';
  import { confirmDialog } from '$lib/components/confirm/confirm.svelte';
  import { saveBlob } from '$lib/zip/index.js';
  import type { PublishService, PublishedEpub } from '$lib/services/publish/publish.service.js';
  import type { ImportEpubHandler, OpenMessage } from '$lib/plugins/contract';
  import PluginFrame from '$lib/components/plugins/PluginFrame.svelte';
  import type { BookDescription } from '$lib/pdf/accessible-pdf';
  import { isHttpContext, openEpubInReader, openEpubUrlInReader } from '$lib/reader/open-in-reader';

  interface Props {
    publishService: PublishService;
    /** Resolved iframe src for the publish plugin, or null to use the core feature. */
    pluginUrl?: string | null;
    /** Identifier echoed to the plugin in its `init` message. */
    projectId?: string;
    /** The open project's dc:identifier, for outlining its published row(s). */
    activeIdentifier?: string;
    /** The plugin asks for the Published page or the Destinations settings. */
    onOpen?: (target: OpenMessage['target']) => void;
    /** Update: the plugin fetched a newer copy of the open book. */
    onImportEpub?: ImportEpubHandler;
    /** Package the open book as a SEED EPUB (kept in this browser, listed below). */
    onPackage?: (options: PackageOptions) => void;
    /** The same package for the Send band's "Package and send": resolves to
     *  the new package's filename, rejects with why there is none. */
    onPackageForSend?: (options: PackageOptions) => Promise<string>;
    packaging?: boolean;
    /** 0..1 while `packaging`; null until the files are being read. */
    packageProgress?: number | null;
    /** The other outputs a book can be shared as; each is shown only when passed. */
    onGeneratePdf?: () => void;
    /** Set while the book's scripts are held and there is a question to ask. */
    onRunScripts?: () => void;
    pdfGenerating?: boolean;
    /**
     * The accessible-pdf plugin, which takes the Make a PDF card's place when on
     * (process/ACCESSIBLE_PDF_PDFKIT.md); null keeps the card's Save as PDF.
     */
    pdfPluginUrl?: string | null;
    onDescribeBook?: () => Promise<BookDescription>;
    onPackageWithoutSource?: (options: PackageOptions) => void;
    packagingWithoutSource?: boolean;
    onPackageAsReadHtml?: (options: PackageOptions) => void;
    readHtmlPackaging?: boolean;
    onPackageAsSeedHtml?: (options: PackageOptions) => void;
    seedHtmlPackaging?: boolean;
    /** The open book is read-only (not a SEED EPUB): it cannot be repackaged. */
    isReadOnly?: boolean;
  }

  let {
    publishService,
    pluginUrl = null,
    projectId = 'publish',
    activeIdentifier = undefined,
    onOpen,
    onImportEpub,
    onPackage,
    onPackageForSend,
    packaging = false,
    packageProgress = null,
    onGeneratePdf,
    onRunScripts,
    pdfGenerating = false,
    pdfPluginUrl = null,
    onDescribeBook,
    onPackageWithoutSource,
    packagingWithoutSource = false,
    onPackageAsReadHtml,
    readHtmlPackaging = false,
    onPackageAsSeedHtml,
    seedHtmlPackaging = false,
    isReadOnly = false,
  }: Props = $props();

  // One choice for every package action on the page; it unticks after each
  // package, so a slow whole-book render never becomes the habit by accident.
  let rerender = $state(false);
  const anyPackaging = $derived(
    packaging || packagingWithoutSource || readHtmlPackaging || seedHtmlPackaging
  );
  function packageWith(action: ((options: PackageOptions) => void) | undefined): void {
    if (!action) return;
    const options = { rerender };
    rerender = false;
    action(options);
  }

  // "Package and send" on a destination row takes the page's render choice too.
  function packageForSend(): Promise<string> {
    if (!onPackageForSend) return Promise.reject(new Error($t('This book cannot be packaged.')));
    const options = { rerender };
    rerender = false;
    return onPackageForSend(options);
  }

  let epubs = $state<PublishedEpub[]>([]);
  let loading = $state(true);
  let error = $state<string | null>(null);

  // Cover thumbnail blob URLs, keyed by filename. Rebuilt (and revoked) whenever
  // the list reloads.
  let coverUrls = $state<Record<string, string>>({});
  $effect(() => {
    const created: string[] = [];
    const map: Record<string, string> = {};
    for (const epub of epubs) {
      if (epub.coverImageData) {
        const url = URL.createObjectURL(
          new Blob([epub.coverImageData.buffer], { type: epub.coverImageData.mediaType })
        );
        map[epub.filename] = url;
        created.push(url);
      }
    }
    coverUrls = map;
    return () => created.forEach(u => URL.revokeObjectURL(u));
  });

  async function load() {
    loading = true;
    error = null;
    try {
      epubs = await publishService.listPublishedEpubs();
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to load published EPUBs';
    } finally {
      loading = false;
    }
  }

  // Packaging stays on the status line until the list holds the new package, so
  // the previous package's line does not flash in between.
  let finishing = $state(false);
  $effect(() => {
    if (packaging) finishing = true;
    else if (!loading) finishing = false;
  });

  // List packaged epubs, refreshing as new ones are packaged. The plugin band
  // re-reads the directory on the same signal (PluginFrame's refreshKey).
  let packagedCount = $state(0);
  $effect(() => {
    load();
    const onPackaged = () => {
      packagedCount += 1;
      load();
    };
    window.addEventListener('epub-packaged', onPackaged);
    return () => window.removeEventListener('epub-packaged', onPackaged);
  });

  // The plugin asks to open a chapter flagged by epubcheck: reuse the core's
  // spine selection event. The id is the file basename, which also drops any
  // OEBPS/ prefix.
  function handlePluginNavigate(path: string): void {
    const match = path.match(/([^/]+)\.xhtml(?:#.*)?$/);
    if (match) {
      window.dispatchEvent(new CustomEvent('select-spine-item', { detail: { itemId: match[1] } }));
    }
  }

  function handlePluginRead(source: { filename?: string; url?: string }): void {
    if (source.url) {
      openEpubUrlInReader(source.url);
    } else if (source.filename) {
      void handleRead(source.filename);
    }
  }

  // Reading in the vendored READ.html tab needs dist/read/ served over HTTP.
  const canRead = isHttpContext();

  async function handleRead(filename: string) {
    error = null;
    try {
      await openEpubInReader(() => publishService.getPublishedEpubBlob(filename));
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to open the reader';
    }
  }

  async function handleDownload(filename: string) {
    try {
      // saveBlob opens the native Save dialog (when available) inside this click
      // gesture, then lazily reads the epub bytes — so the file keeps its real name
      // even on the standalone file:// build in Chrome. Falls back to a download.
      await saveBlob(
        filename,
        () => publishService.getPublishedEpubBlob(filename),
        'application/epub+zip'
      );
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to download';
    }
  }

  async function handleDelete(filename: string) {
    const confirmed = await confirmDialog({
      message: $t('Delete {filename}? This cannot be undone.', { filename }),
      confirmLabel: $t('Delete'),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await publishService.deletePublishedEpub(filename);
      await load();
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to delete';
    }
  }

  // This book's packages (matched by dc:identifier), newest first.
  const mine = $derived(
    activeIdentifier
      ? epubs
          .filter(e => e.identifier === activeIdentifier)
          .sort((a, b) => new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime())
      : []
  );
  const latest = $derived(mine[0] ?? null);
  const totalSize = $derived(epubs.reduce((sum, e) => sum + e.size, 0));
  const showReadCard = $derived(!!(onPackageAsReadHtml || onPackageAsSeedHtml));

  function relativeTime(date: Date): string {
    const seconds = (new Date(date).getTime() - Date.now()) / 1000;
    const abs = Math.abs(seconds);
    const rtf = new Intl.RelativeTimeFormat($currentLocale, { numeric: 'auto' });
    if (abs < 60) return rtf.format(Math.round(seconds), 'second');
    if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
    if (abs < 86400 * 30) return rtf.format(Math.round(seconds / 86400), 'day');
    return new Date(date).toLocaleDateString($currentLocale);
  }

  function formatSize(bytes: number): string {
    const kb = bytes / 1024;
    if (kb < 1024) return `${Math.round(kb)} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
  }
</script>

{#snippet packageButtons(primary: boolean)}
  {#if onPackage}
    <button
      type="button"
      class={primary ? 'btn btn-primary' : 'btn btn-link'}
      onclick={() => packageWith(onPackage)}
      disabled={packaging || isReadOnly}
    >
      {packaging ? $t('Packaging…') : primary ? $t('Package EPUB') : $t('Package again')}
    </button>
  {/if}
{/snippet}

<div class="share-view">
  <div class="share-page">
    <h1 class="page-title">{$t('Share')}</h1>
    <p class="status-line" aria-live="polite">
      {#if packaging || finishing}
        {$t('Packaging…')}
        {#if packageProgress === null}
          <progress class="package-progress" aria-hidden="true"></progress>
        {:else}
          <progress class="package-progress" max="1" value={packageProgress} aria-hidden="true"
          ></progress>
        {/if}
      {:else if loading && epubs.length === 0}
        {$t('Loading…')}
      {:else if latest}
        {$t('Packaged {when}', { when: relativeTime(latest.lastModified) })} · {formatSize(
          latest.size
        )}
      {:else}
        {$t('Not packaged yet')}
      {/if}
    </p>

    {#if error}
      <p class="status error" role="alert">{error}</p>
    {/if}

    <h2 class="label">{$t('Get the book')}</h2>
    {#if onPackage}
      <label class="rerender-option">
        <input type="checkbox" bind:checked={rerender} disabled={anyPackaging || isReadOnly} />
        {$t('Re-render every chapter first')}
      </label>
    {/if}
    <div class="cards">
      <article class="card primary">
        <h3>{$t('Download the EPUB')}</h3>
        <p>{$t('For any reading app.')}</p>
        {#if latest}
          <small class="file-line">{latest.filename} · {formatSize(latest.size)}</small>
          <div class="card-actions">
            <button
              type="button"
              class="btn btn-primary"
              onclick={() => handleDownload(latest.filename)}
            >
              {$t('Download')}
            </button>
            {#if canRead}
              <button
                type="button"
                class="btn btn-secondary"
                onclick={() => handleRead(latest.filename)}
              >
                {$t('Read')}
              </button>
            {/if}
          </div>
          <div class="card-more">
            {@render packageButtons(false)}
            {#if onPackageWithoutSource}
              <button
                type="button"
                class="btn btn-link"
                onclick={() => packageWith(onPackageWithoutSource)}
                disabled={packagingWithoutSource || isReadOnly}
              >
                {packagingWithoutSource ? $t('Packaging…') : $t('Package EPUB without source')}
              </button>
            {/if}
          </div>
        {:else}
          <small class="file-line">{$t('Not made yet')}</small>
          <div class="card-actions">
            {@render packageButtons(true)}
          </div>
          {#if onPackageWithoutSource}
            <div class="card-more">
              <button
                type="button"
                class="btn btn-link"
                onclick={() => packageWith(onPackageWithoutSource)}
                disabled={packagingWithoutSource || isReadOnly}
              >
                {packagingWithoutSource ? $t('Packaging…') : $t('Package EPUB without source')}
              </button>
            </div>
          {/if}
        {/if}
      </article>

      {#if showReadCard}
        <article class="card">
          <h3>{$t('Read it in the browser')}</h3>
          <p>{$t('One page, no app needed.')}</p>
          <div class="card-actions">
            {#if onPackageAsReadHtml}
              <button
                type="button"
                class="btn btn-secondary"
                onclick={() => packageWith(onPackageAsReadHtml)}
                disabled={readHtmlPackaging || isReadOnly}
              >
                {readHtmlPackaging ? $t('Packaging…') : $t('Package as READ.html')}
              </button>
            {/if}
          </div>
          {#if onPackageAsSeedHtml}
            <div class="card-more">
              <button
                type="button"
                class="btn btn-link"
                onclick={() => packageWith(onPackageAsSeedHtml)}
                disabled={seedHtmlPackaging || isReadOnly}
              >
                {seedHtmlPackaging ? $t('Packaging…') : $t('Package as SEED.html')}
              </button>
            </div>
          {/if}
        </article>
      {/if}

      {#snippet savePdfCard()}
        <article class="card">
          <h3>{$t('Make a PDF')}</h3>
          <p>{$t('For printing.')}</p>
          <div class="card-actions">
            <button
              type="button"
              class="btn btn-secondary"
              onclick={onGeneratePdf}
              disabled={pdfGenerating || isReadOnly}
            >
              {pdfGenerating ? $t('Preparing…') : $t('Generate PDF')}
            </button>
          </div>
        </article>
      {/snippet}

      {#if pdfPluginUrl && onDescribeBook}
        <div class="card-slot">
          <PluginFrame
            pluginUrl={pdfPluginUrl}
            surface="pdf"
            {projectId}
            getDirHandle={() => publishService.getOutputDirectoryHandle()}
            title={$t('Make a PDF')}
            {onDescribeBook}
            failureText={$t('The PDF plugin could not be loaded.')}
            fallback={onGeneratePdf ? savePdfCard : undefined}
          />
        </div>
      {:else if onGeneratePdf}
        {@render savePdfCard()}
      {/if}
    </div>
    {#if onRunScripts && onGeneratePdf}
      <ScriptQuestion onRun={onRunScripts} pdf />
    {/if}

    {#if pluginUrl}
      <section class="publish-band" aria-labelledby="publish-web-title">
        <h2 id="publish-web-title" class="label">{$t('Publish to the web')}</h2>
        <PluginFrame
          {pluginUrl}
          surface="send"
          {projectId}
          getDirHandle={() => publishService.getOutputDirectoryHandle()}
          {activeIdentifier}
          title={$t('Publish to the web')}
          refreshKey={packagedCount}
          onPackage={packageForSend}
          onNavigate={handlePluginNavigate}
          onReadEpub={handlePluginRead}
          {onOpen}
          {onImportEpub}
        />
      </section>
    {/if}

    <section class="packaged" aria-labelledby="packaged-title">
      <div class="section-head">
        <h2 id="packaged-title" class="label">
          {$t('Packaged files')}
          {#if epubs.length > 0}
            <span class="label-detail">
              {$t('Kept in this browser')} · {formatSize(totalSize)}
            </span>
          {/if}
        </h2>
        <button type="button" class="btn btn-secondary btn-sm" onclick={load}>
          {$t('Refresh')}
        </button>
      </div>
      {#if loading && epubs.length === 0}
        <p class="status">{$t('Loading…')}</p>
      {:else if epubs.length === 0}
        <p class="status">{$t('No packaged EPUBs yet.')}</p>
      {:else}
        <table class="epub-table">
          <thead>
            <tr>
              <th class="cover"><span class="sr-only">{$t('Cover')}</span></th>
              <th>{$t('File')}</th>
              <th class="num">{$t('Size')}</th>
              <th class="num">{$t('Made')}</th>
              <th class="actions"><span class="sr-only">{$t('Actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {#each epubs as epub (epub.filename)}
              <tr class:current={!!activeIdentifier && epub.identifier === activeIdentifier}>
                <td class="cover">
                  {#if coverUrls[epub.filename]}
                    <img src={coverUrls[epub.filename]} alt="" class="cover-thumb" />
                  {/if}
                </td>
                <td class="name">
                  <span class="name-title">{epub.title || epub.filename}</span>
                  <span class="name-file">{epub.filename}</span>
                </td>
                <td class="num">{formatSize(epub.size)}</td>
                <td class="num">{relativeTime(epub.lastModified)}</td>
                <td class="actions">
                  <div class="action-buttons">
                    {#if canRead}
                      <button
                        type="button"
                        class="btn btn-link"
                        onclick={() => handleRead(epub.filename)}
                      >
                        {$t('Read')}
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="btn btn-link"
                      onclick={() => handleDownload(epub.filename)}
                    >
                      {$t('Download')}
                    </button>
                    <button
                      type="button"
                      class="btn btn-link danger"
                      onclick={() => handleDelete(epub.filename)}
                    >
                      {$t('Delete')}
                    </button>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </section>
  </div>
</div>

<style>
  .share-view {
    min-block-size: 100%;
    background: var(--color-bg-primary);
  }

  .share-page {
    max-inline-size: 1040px;
    margin-inline: auto;
    padding-block: var(--space-8);
    padding-inline: var(--space-6);
  }

  .page-title {
    margin: 0 0 var(--space-1);
    font-size: var(--text-4xl);
    font-weight: var(--font-bold);
    letter-spacing: -0.01em;
    color: var(--color-text-primary);
  }

  .status-line {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0 0 var(--space-6);
    color: var(--color-text-secondary);
  }

  .package-progress {
    inline-size: calc(var(--space-8) * 5);
    block-size: var(--space-2);
    accent-color: var(--color-interactive-primary);
  }

  .label {
    margin: 0 0 var(--space-3);
    font-size: var(--text-xs);
    font-weight: var(--font-bold);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  .label-detail {
    margin-inline-start: var(--space-3);
    font-weight: var(--font-normal);
    letter-spacing: 0;
    text-transform: none;
    font-size: var(--text-sm);
  }

  .status {
    margin: 0;
    color: var(--color-text-secondary);
  }

  .status.error {
    margin-block-end: var(--space-4);
    color: var(--color-error-text, var(--color-text-primary));
  }

  .rerender-option {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin-block-end: var(--space-3);
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .rerender-option input {
    accent-color: var(--color-interactive-primary);
  }

  /* Outcome cards */
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: var(--space-5);
    margin-block-end: var(--space-8);
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-block-size: 170px;
    padding: var(--space-5) var(--space-5) var(--space-4);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
    background: var(--color-bg-primary);
  }

  .card.primary {
    border-color: var(--color-interactive-primary);
    box-shadow: inset 0 0 0 1px var(--color-interactive-primary);
  }

  .card h3 {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: var(--font-semibold);
    color: var(--color-text-primary);
  }

  /* Whatever follows the description sits at the foot of every card. */
  .card p {
    margin: 0 0 auto;
    color: var(--color-text-primary);
  }

  .file-line {
    color: var(--color-text-secondary);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }

  /* The PDF plugin draws its own card; the slot only holds its grid cell. */
  .card-slot {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .card-more {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
  }

  .card-more .btn-link {
    padding-inline: 0;
    font-size: var(--text-sm);
  }

  /* Publish to the web: the plugin lives inside the band */
  .publish-band {
    margin-block-end: var(--space-8);
  }

  /* Packaged files */
  .section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
  }

  .epub-table {
    inline-size: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
  }

  .epub-table th {
    padding: 0 var(--space-2) var(--space-2) 0;
    border-block-end: 1px solid var(--color-border-default);
    text-align: start;
    font-size: var(--text-xs);
    font-weight: var(--font-bold);
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  .epub-table td {
    padding: var(--space-3) var(--space-2) var(--space-3) 0;
    border-block-end: 1px solid var(--color-border-default);
    vertical-align: middle;
  }

  .epub-table .num {
    text-align: end;
    white-space: nowrap;
    color: var(--color-text-secondary);
  }

  .epub-table .actions {
    text-align: end;
    white-space: nowrap;
  }

  .epub-table .cover {
    inline-size: 32px;
  }

  .cover-thumb {
    display: block;
    inline-size: 24px;
    block-size: 32px;
    object-fit: cover;
    border: 1px solid var(--color-border-default);
  }

  .epub-table tr.current td {
    background: var(--color-bg-tertiary);
  }

  .name {
    display: table-cell;
  }

  .name-title {
    display: block;
    font-weight: var(--font-semibold);
    color: var(--color-text-primary);
  }

  .name-file {
    display: block;
    color: var(--color-text-secondary);
    overflow-wrap: anywhere;
  }

  .action-buttons {
    display: inline-flex;
    gap: var(--space-4);
  }

  .action-buttons .btn-link {
    padding-inline: 0;
  }

  .btn-link.danger {
    color: var(--color-error-text, var(--color-text-primary));
  }

  @media (max-width: 720px) {
    .share-page {
      padding-block: var(--space-6);
      padding-inline: var(--space-4);
    }

    .card {
      min-block-size: 0;
    }

    .epub-table .cover,
    .epub-table .num:nth-child(3) {
      display: none;
    }
  }
</style>

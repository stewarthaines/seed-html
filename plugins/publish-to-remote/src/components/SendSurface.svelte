<!--
  The Send band on Share: what the open book's latest package is doing on each
  destination, one Send per row, an "In the catalog" switch where the
  destination has a catalog (one switch per catalog when it carries several). The head names the latest package with its
  epubcheck state; the foot links to the host's Published page and to the
  Destinations settings (process/PUBLISH_REWORK.md).
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { t, translate } from '../i18n.js';
  import { dirHandle, activeIdentifier, validateRequests } from '../store.js';
  import { remotesStore, remotesLoaded, contentVersions } from '../remotes.js';
  import {
    loadLocalPackages,
    latestPackageFor,
    type LocalPackage,
  } from '../local-packages.js';
  import {
    listRemote,
    sendStateFor,
    identifiersOnRemote,
    newerThere,
    type RemoteListing,
    type SendState,
  } from '../remote-status.js';
  import {
    exchangesFor,
    recordExchange,
    type Exchange,
  } from '../exchanges.js';
  import { requestImport } from '../host-import.js';
  import { reportStatus } from '../status-post.js';
  import { downloadFile } from '../remote-ops.js';
  import { hasCatalog, loadCatalogs, type CatalogInfo } from '../catalog.js';
  import { sendPackage, setInCatalog } from '../send.js';
  import { requestPackage } from '../host-package.js';
  import {
    reconnectDevice,
    reconnectRemoteStorage,
    reconnectSolid,
  } from '../reconnect.js';
  import { showStatus } from '../status.js';
  import {
    canShareLinks,
    copyShareLink,
    readerLinkTemplate,
  } from '../share-links.js';
  import { formatFileSize, relativeTime } from '../format.js';
  import {
    validateEpub,
    saveValidationReport,
    loadReportForPackage,
    publishLatestReport,
    summarizeReport,
    type ValidationReport,
  } from '../epub-validation.js';
  import type {
    NavigateMessage,
    OpenMessage,
    RemoteConfig,
    ValidatedMessage,
  } from '../types.js';
  import DestinationBadge from './DestinationBadge.svelte';
  import Switch from './Switch.svelte';
  import ValidationModal from './ValidationModal.svelte';

  // --- This book's packages ------------------------------------------------
  let packages = $state<LocalPackage[]>([]);
  const latest = $derived(latestPackageFor(packages, $activeIdentifier));

  // Reload on every hand-over of the directory (the host re-sends init after
  // packaging), and when the open book changes.
  $effect(() => {
    const dir = $dirHandle;
    if (!dir) return;
    void reloadPackages(dir);
  });

  async function reloadPackages(dir: FileSystemDirectoryHandle) {
    try {
      packages = await loadLocalPackages(dir);
    } catch (error) {
      showStatus(
        translate('Failed to load EPUBs: {error}', { error: String(error) }),
        'error',
      );
    }
  }

  // --- Validation of the latest package -------------------------------------
  let report = $state<ValidationReport | null>(null);
  let validating = $state(false);
  let showReport = $state(false);
  const summary = $derived(report ? summarizeReport(report) : null);

  // Counts finished validations, so a load that started before one finished
  // doesn't replace its report. Not reactive: only compared, never shown.
  let validationsDone = 0;

  $effect(() => {
    const current = latest;
    report = null;
    if (!current) return;
    const doneAtStart = validationsDone;
    void (async () => {
      try {
        const saved = await loadReportForPackage(
          current.name,
          current.lastModified,
        );
        if (latest === current && validationsDone === doneAtStart)
          report = saved;
      } catch (error) {
        console.error('Failed to load the validation report:', error);
      }
    })();
  });

  /** Check `pkg`, keep the report where the host reads it, and show it. */
  async function runValidation(
    pkg: LocalPackage,
    /** When to open the report: on warnings or errors, on errors only, or
     *  never (the band's summary still shows the counts). */
    openOn: 'warnings' | 'errors' | 'never' = 'warnings',
  ): Promise<ValidationReport> {
    validating = true;
    try {
      const result = await validateEpub(pkg.file, pkg.identifier);
      await saveValidationReport(result);
      publishLatestReport(result);
      validationsDone += 1;
      report = result;
      const opens =
        openOn === 'warnings'
          ? result.errorCount + result.warningCount > 0
          : openOn === 'errors' && result.errorCount > 0;
      if (opens) showReport = true;
      return result;
    } finally {
      validating = false;
    }
  }

  async function validate() {
    if (!latest) return;
    try {
      await runValidation(latest);
    } catch (error) {
      showStatus(
        translate('Validation failed: {error}', { error: String(error) }),
        'error',
      );
    }
  }

  // The host asks for the same check the button runs (the agent bridge's
  // seed_validate, process/BRIDGE_HANDOVER_TOOLS.md). The request can arrive
  // straight after the handshake, before the directory hand-over has loaded
  // this book's packages, so wait for those first.
  async function answerValidate(requestId: string) {
    let reply: ValidatedMessage;
    try {
      const dir = await waitForDirHandle();
      if (!dir) throw new Error('The packages folder was not handed over.');
      await reloadPackages(dir);
      if (!latest) throw new Error('This book has no package yet.');
      reply = {
        type: 'validated',
        requestId,
        report: await runValidation(latest),
      };
    } catch (error) {
      reply = {
        type: 'validated',
        requestId,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    window.parent.postMessage(reply, window.origin);
  }

  function waitForDirHandle(): Promise<FileSystemDirectoryHandle | null> {
    return new Promise((resolve) => {
      let unsubscribe = () => {};
      const timer = setTimeout(() => {
        unsubscribe();
        resolve(null);
      }, 10_000);
      unsubscribe = dirHandle.subscribe((dir) => {
        if (!dir) return;
        clearTimeout(timer);
        queueMicrotask(() => unsubscribe());
        resolve(dir);
      });
    });
  }

  // Answer queued requests (the entry point queues them; see store.ts).
  $effect(() => {
    const queue = $validateRequests;
    if (queue.length === 0) return;
    untrack(() => {
      validateRequests.set([]);
      for (const requestId of queue) void answerValidate(requestId);
    });
  });

  function openReport() {
    if (!report) return;
    publishLatestReport(report);
    showReport = true;
  }

  function onValidationNavigate(path: string) {
    const message: NavigateMessage = { type: 'navigate', path };
    window.parent.postMessage(message, window.origin);
  }

  // --- Each destination's listing and catalog --------------------------------
  interface RowData {
    listing: RemoteListing | null;
    /** Every feed on the destination, its own first; empty until listed. */
    catalogs: CatalogInfo[];
    sending: number | null;
    /** What a send is doing besides the upload: packaging and checking (for
     *  Package and send) before it, the catalogs after it. */
    stage: 'packaging' | 'validating' | 'catalog' | 'getting' | null;
    /** The feed being rewritten, by file. */
    toggling: string | null;
    /** A send held back because the destination has a newer copy of the
     *  book than this browser last sent or got: the package waiting for
     *  the author's answer. */
    confirmOverwrite: LocalPackage | null;
  }
  const rows: Map<string, RowData> = new SvelteMap();

  function rowFor(id: string): RowData {
    return (
      rows.get(id) ?? {
        listing: null,
        catalogs: [],
        sending: null,
        stage: null,
        toggling: null,
        confirmOverwrite: null,
      }
    );
  }

  // The open book's exchange record, by destination id (exchanges.ts).
  let exchanges = $state<Record<string, Exchange>>({});
  async function reloadExchanges(): Promise<void> {
    const identifier = $activeIdentifier;
    exchanges = identifier ? await exchangesFor(identifier) : {};
    void reportStatus();
  }
  $effect(() => {
    void $activeIdentifier;
    untrack(() => void reloadExchanges());
  });

  async function refreshRow(remote: RemoteConfig) {
    void reloadExchanges();
    const listing = await listRemote(remote);
    const catalogs =
      hasCatalog(remote) && listing.reach === 'ok'
        ? await loadCatalogs(remote, listing.objects)
        : [];
    rows.set(remote.id, { ...rowFor(remote.id), listing, catalogs });
  }

  // Entries from every feed, for matching a book that only a feed names.
  function entriesOf(row: RowData) {
    return row.catalogs.flatMap((c) => c.entries);
  }

  // List every destination once the list is known, and again when another
  // frame changes one (a send from Published, a removal in Settings). Only
  // the destinations and the change counters are tracked: `rows` is read
  // untracked, or every listing that lands would re-list the ones still
  // pending (five destinations became fifteen listings).
  const listedVersions = new Map<string, number>();
  $effect(() => {
    if (!$remotesLoaded) return;
    const versions = $contentVersions;
    const remotes = $remotesStore.remotes;
    untrack(() => {
      for (const remote of remotes) {
        const version = versions[remote.id] ?? 0;
        if (listedVersions.get(remote.id) === version) continue;
        listedVersions.set(remote.id, version);
        void refreshRow(remote);
      }
      for (const id of [...rows.keys()]) {
        if (!remotes.some((r) => r.id === id)) {
          rows.delete(id);
          listedVersions.delete(id);
        }
      }
    });
  });

  function stateFor(remote: RemoteConfig, row: RowData): SendState | null {
    if (!row.listing || row.listing.reach !== 'ok') return null;
    return sendStateFor(
      remote,
      row.listing.objects,
      packages,
      entriesOf(row),
      $activeIdentifier,
      exchanges[remote.id],
    );
  }

  // The keys of this book's packages on a destination (for the switch).
  function keysOfBook(remote: RemoteConfig, row: RowData): string[] {
    if (!row.listing || !$activeIdentifier) return [];
    const ids = identifiersOnRemote(
      remote,
      row.listing.objects,
      packages,
      entriesOf(row),
    );
    return [...ids]
      .filter(([, id]) => id === $activeIdentifier)
      .map(([key]) => key);
  }

  function inCatalog(
    remote: RemoteConfig,
    row: RowData,
    catalog: CatalogInfo,
  ): boolean {
    return keysOfBook(remote, row).some((key) => catalog.keys.has(key));
  }

  // --- Actions ----------------------------------------------------------------
  // Whether the destination holds a newer copy of the book than this browser
  // last sent or got, read fresh: another browser or person may have sent
  // since the row was listed.
  async function newerCopyThere(
    remote: RemoteConfig,
    pkg: LocalPackage,
  ): Promise<{ newer: boolean; listing: RemoteListing }> {
    const listing = await listRemote(remote);
    if (listing.reach !== 'ok' || !pkg.identifier) return { newer: false, listing };
    const exchange = (await exchangesFor(pkg.identifier))[remote.id];
    const ids = identifiersOnRemote(
      remote,
      listing.objects,
      packages,
      entriesOf(rowFor(remote.id)),
    );
    const mine = listing.objects.filter((o) => ids.get(o.key) === pkg.identifier);
    return { newer: newerThere(mine, exchange) !== null, listing };
  }

  async function send(
    remote: RemoteConfig,
    pkg: LocalPackage | null = latest,
    replaceNewer = false,
  ) {
    if (!pkg) return;
    rows.set(remote.id, { ...rowFor(remote.id), confirmOverwrite: null });
    if (!replaceNewer) {
      const check = await newerCopyThere(remote, pkg);
      rows.set(remote.id, { ...rowFor(remote.id), listing: check.listing });
      if (check.newer) {
        rows.set(remote.id, { ...rowFor(remote.id), confirmOverwrite: pkg });
        return;
      }
    }
    rows.set(remote.id, { ...rowFor(remote.id), stage: null, sending: 0 });
    const result = await sendPackage(
      remote,
      pkg,
      packages,
      (percent) => {
        rows.set(remote.id, { ...rowFor(remote.id), sending: percent });
      },
      rowFor(remote.id).listing,
      () => {
        rows.set(remote.id, {
          ...rowFor(remote.id),
          sending: null,
          stage: 'catalog',
        });
      },
    );
    rows.set(remote.id, {
      ...rowFor(remote.id),
      sending: null,
      stage: null,
      listing: result.listing ?? rowFor(remote.id).listing,
    });
    // The send hands back every feed as it left them — read after the
    // writes, or, when one could not be read, as read with nothing written.
    if (result.listing?.reach === 'ok' && hasCatalog(remote)) {
      const catalogs =
        result.catalogs ?? (await loadCatalogs(remote, result.listing.objects));
      rows.set(remote.id, { ...rowFor(remote.id), catalogs });
    }
    void reloadExchanges();
    if (result.success) {
      showStatus(
        remote.type === 'device'
          ? translate(
              '{name} copied — eject the device to finish adding the book',
              {
                name: pkg.name,
              },
            )
          : translate('Sent to {name}', { name: remote.name }),
        'success',
      );
    } else {
      showStatus(result.error || translate('Upload failed'), 'error');
      if (result.listing?.reach !== 'ok') void refreshRow(remote);
    }
  }

  // Update: get the newer copy from the destination and have the host replace
  // the open book with it (the host asks first). A got is recorded only when
  // the host says the book was replaced.
  async function update(remote: RemoteConfig, key: string, remoteModified: string) {
    const identifier = $activeIdentifier;
    if (!identifier) return;
    rows.set(remote.id, { ...rowFor(remote.id), stage: 'getting' });
    try {
      const result = await downloadFile(remote, key);
      if (result.error || !result.blob) {
        showStatus(result.error || translate('Could not read that file'), 'error');
        return;
      }
      const answer = await requestImport(key, await result.blob.arrayBuffer(), {
        identifier,
        source: remote.name,
      });
      if (answer.outcome !== 'updated') return;
      await recordExchange(identifier, remote.id, {
        key,
        direction: 'got',
        at: new Date().toISOString(),
        remoteModified,
      }).catch((error: unknown) => console.warn('Could not record the update:', error));
      await reloadExchanges();
    } finally {
      rows.set(remote.id, { ...rowFor(remote.id), stage: null });
    }
  }

  // Package and send: the host packages the open book, this band checks the
  // new file and sends it. The check advises and never stops the send: the
  // band's summary shows what it found (process/PAVED_REMOTE_WORKFLOW.md,
  // Validation). One at a time.
  let packagingForSend = $state(false);
  async function packageAndSend(remote: RemoteConfig) {
    if (packagingForSend) return;
    packagingForSend = true;
    const setStage = (stage: RowData['stage']) =>
      rows.set(remote.id, { ...rowFor(remote.id), stage });
    setStage('packaging');
    try {
      let filename: string;
      try {
        filename = await requestPackage();
      } catch (error) {
        showStatus(
          translate('Packaging failed: {error}', {
            error: error instanceof Error ? error.message : String(error),
          }),
          'error',
        );
        return;
      }
      const dir = $dirHandle;
      if (dir) await reloadPackages(dir);
      const pkg = packages.find((p) => p.name === filename);
      if (!pkg) {
        showStatus(
          translate('The new package {name} was not found.', {
            name: filename,
          }),
          'error',
        );
        return;
      }
      setStage('validating');
      try {
        await runValidation(pkg, 'never');
      } catch (error) {
        console.warn('The check could not run:', error);
      }
      await send(remote, pkg);
    } finally {
      setStage(null);
      packagingForSend = false;
    }
  }

  async function toggleCatalog(
    remote: RemoteConfig,
    catalog: CatalogInfo,
    include: boolean,
  ) {
    const row = rowFor(remote.id);
    if (!row.listing) return;
    rows.set(remote.id, { ...row, toggling: catalog.file });
    const result = await setInCatalog(
      remote,
      row.listing,
      catalog,
      keysOfBook(remote, row),
      include,
      packages,
    );
    const after = rowFor(remote.id);
    rows.set(remote.id, {
      ...after,
      toggling: null,
      catalogs: result.catalog
        ? after.catalogs.map((c) =>
            c.file === catalog.file ? result.catalog! : c,
          )
        : after.catalogs,
    });
    if (!result.success)
      showStatus(result.error || translate('Catalog update failed'), 'error');
  }

  async function reconnect(remote: RemoteConfig) {
    try {
      if (remote.type === 'solid') {
        await reconnectSolid(remote);
      } else if (remote.type === 'remotestorage') {
        await reconnectRemoteStorage(remote);
      } else if (remote.type === 'device') {
        const ok = await reconnectDevice(remote);
        if (!ok) {
          showStatus(
            translate('Choose the device again in Settings › Destinations.'),
            'info',
          );
          return;
        }
      }
      const current =
        $remotesStore.remotes.find((r) => r.id === remote.id) ?? remote;
      await refreshRow(current);
    } catch (error) {
      showStatus(
        translate('Authorization failed: {error}', { error: String(error) }),
        'error',
      );
    }
  }

  function open(target: OpenMessage['target']) {
    const message: OpenMessage = { type: 'open', target };
    window.parent.postMessage(message, window.origin);
  }
</script>

<div class="send-surface">
  <div class="head">
    {#if latest}
      <span class="package-name">{latest.name}</span>
      <span class="muted">· {formatFileSize(latest.size)}</span>
      {#if summary}
        {#if summary.error > 0}
          <span class="check invalid">
            {summary.error === 1
              ? $t('{n} error', { n: summary.error })
              : $t('{n} errors', { n: summary.error })}
          </span>
        {:else if summary.warning > 0}
          <span class="check warning">
            {summary.warning === 1
              ? $t('{n} warning', { n: summary.warning })
              : $t('{n} warnings', { n: summary.warning })}
          </span>
        {:else}
          <span class="check valid">{$t('Valid EPUB')}</span>
        {/if}
        <button type="button" class="btn btn-link" onclick={openReport}
          >{$t('Report')}</button
        >
      {:else}
        <span class="muted">· {$t('Not checked')}</span>
        <button
          type="button"
          class="btn btn-link"
          onclick={validate}
          disabled={validating}
        >
          {validating ? $t('Validating...') : $t('Validate')}
        </button>
      {/if}
    {:else}
      <span class="muted">{$t('No package yet.')}</span>
    {/if}
  </div>

  {#if !$remotesLoaded}
    <p class="empty">{$t('Loading…')}</p>
  {:else if $remotesStore.remotes.length === 0}
    <p class="empty">
      {$t('No destinations yet.')}
      <button
        type="button"
        class="btn btn-link"
        onclick={() => open('destinations')}
      >
        {$t('Add a destination…')}
      </button>
    </p>
  {:else}
    <ul class="rows">
      {#each $remotesStore.remotes as remote (remote.id)}
        {@const row = rowFor(remote.id)}
        {@const state = stateFor(remote, row)}
        {@const reach = row.listing?.reach ?? null}
        {@const linkKey =
          state && state.kind !== 'not-sent' && canShareLinks(remote)
            ? state.key
            : null}
        <li class="row">
          <DestinationBadge {remote} />
          <div class="text">
            <span class="name-line">
              <b class="name">{remote.name}</b>
              {#if linkKey}
                <button
                  type="button"
                  class="btn btn-link"
                  title={linkKey}
                  onclick={() =>
                    copyShareLink(
                      remote,
                      linkKey,
                      'file',
                    )}
                >
                  {$t('Copy link')}
                </button>
                {#if readerLinkTemplate(remote)}
                  <button
                    type="button"
                    class="btn btn-link"
                    title={linkKey}
                    onclick={() =>
                      copyShareLink(
                        remote,
                        linkKey,
                        'reader',
                      )}
                  >
                    {$t('Copy reader link')}
                  </button>
                {/if}
              {/if}
            </span>
            <span
              class="status"
              class:warn={state?.kind === 'newer-here' ||
                state?.kind === 'newer-there'}
            >
              {#if row.stage === 'packaging'}
                {$t('Packaging…')}
              {:else if row.stage === 'validating'}
                {$t('Checking the package…')}
              {:else if row.stage === 'getting'}
                {$t('Getting the newer copy…')}
              {:else if row.sending !== null}
                {$t('Sending…')}
                <progress
                  class="progress"
                  max="100"
                  value={row.sending}
                  aria-hidden="true"
                ></progress>
              {:else if row.stage === 'catalog' || row.toggling !== null}
                {$t('Updating the catalog…')}
              {:else if !row.listing}
                {$t('Checking…')}
              {:else if reach === 'sign-in'}
                {$t('Sign in needed')}
              {:else if reach === 'reconnect'}
                {$t('Needs permission')}
              {:else if reach === 'unplugged'}
                {$t('Not plugged in · plug the reader in to send')}
              {:else if reach === 'error'}
                {row.listing.error}
              {:else if state?.kind === 'current'}
                {$t('Sent {when} · this is the latest package', {
                  when: relativeTime(state.sentAt),
                })}
              {:else if state?.kind === 'newer-here'}
                {$t('Sent {when} · a newer package is here', {
                  when: relativeTime(state.sentAt),
                })}
              {:else if state?.kind === 'newer-there'}
                {$t('Newer copy on {destination} · sent {when}', {
                  destination: remote.name,
                  when: relativeTime(state.sentAt),
                })}
              {:else}
                {$t('Not sent')}
              {/if}
            </span>
          </div>
          {#if hasCatalog(remote)}
            <div class="switches">
              {#each row.catalogs as catalog (catalog.file)}
                <Switch
                  checked={inCatalog(remote, row, catalog)}
                  label={row.catalogs.length > 1
                    ? $t('In {catalog}', { catalog: catalog.identity.title })
                    : $t('In the catalog')}
                  disabled={!state ||
                    state.kind === 'not-sent' ||
                    !!catalog.error}
                  busy={row.toggling === catalog.file}
                  title={catalog.error
                    ? catalog.error
                    : !state || state.kind === 'not-sent'
                      ? $t('Send the book first')
                      : catalog.file}
                  onChange={(next) => toggleCatalog(remote, catalog, next)}
                />
              {/each}
            </div>
          {:else}
            <span class="no-catalog">{$t('No catalog')}</span>
          {/if}
          {#if reach === 'sign-in' || reach === 'reconnect'}
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              onclick={() => reconnect(remote)}
            >
              {reach === 'sign-in' ? $t('Connect') : $t('Reconnect')}
            </button>
          {:else if row.confirmOverwrite}
            {@const waiting = row.confirmOverwrite}
            <span class="acts confirm" role="group" aria-label={$t('Send')}>
              <span class="confirm-text">
                {$t('The copy on {destination} is newer than yours. Sending replaces it.', {
                  destination: remote.name,
                })}
              </span>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                onclick={() => send(remote, waiting, true)}
              >
                {$t('Send anyway')}
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                onclick={() =>
                  rows.set(remote.id, {
                    ...rowFor(remote.id),
                    confirmOverwrite: null,
                  })}
              >
                {$t('Cancel')}
              </button>
            </span>
          {:else}
            <span class="acts">
              {#if state?.kind === 'newer-there'}
                {@const newer = state}
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  disabled={row.sending !== null || row.stage !== null}
                  onclick={() => update(remote, newer.key, newer.sentAt)}
                >
                  {$t('Update')}
                </button>
              {/if}
              <button
                type="button"
                class="btn btn-sm"
                class:btn-primary={state?.kind !== 'current' &&
                  state?.kind !== 'newer-there'}
                class:btn-secondary={state?.kind === 'current' ||
                  state?.kind === 'newer-there'}
                disabled={!latest ||
                  row.sending !== null ||
                  row.stage !== null ||
                  !row.listing ||
                  reach !== 'ok'}
                onclick={() => send(remote)}
              >
                {state?.kind === 'current' ? $t('Send again') : $t('Send')}
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                disabled={packagingForSend ||
                  row.sending !== null ||
                  row.stage !== null ||
                  !row.listing ||
                  reach !== 'ok'}
                onclick={() => packageAndSend(remote)}
              >
                {$t('Package and send')}
              </button>
            </span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <div class="foot">
    <button
      type="button"
      class="btn btn-link"
      onclick={() => open('published')}
    >
      {$t('Published — every book on a destination')}
    </button>
    <button
      type="button"
      class="btn btn-link"
      onclick={() => open('destinations')}
    >
      {$t('Destinations…')}
    </button>
  </div>

  <ValidationModal
    {report}
    show={showReport}
    onClose={() => (showReport = false)}
    onNavigate={onValidationNavigate}
  />
</div>

<style>
  .send-surface {
    border: 1px solid var(--color-border-strong);
    border-radius: 2px;
    background: var(--color-surface-primary);
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    padding: 10px 20px;
    border-block-end: 1px solid var(--color-border-default);
    font-size: 13px;
  }

  .package-name {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .muted {
    color: var(--color-text-secondary);
  }

  .check {
    padding: 1px 8px;
    border-radius: 10px;
    font-size: 11px;
    font-weight: 600;
  }

  .check.valid {
    background: var(--color-success-bg);
    color: var(--color-success-text);
  }

  .check.warning {
    background: var(--color-warning-bg);
    color: var(--color-warning-text);
  }

  .check.invalid {
    background: var(--color-error-bg);
    color: var(--color-error-text);
  }

  .empty {
    margin: 0;
    padding: 16px 20px;
    color: var(--color-text-secondary);
  }

  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    padding: 12px 20px;
    border-block-end: 1px solid var(--color-border-default);
  }

  .acts {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .confirm-text {
    flex: 1 1 100%;
  }

  .text {
    flex: 1 1 240px;
    min-inline-size: 0;
    display: flex;
    flex-direction: column;
  }

  .name {
    overflow-wrap: anywhere;
  }

  .name-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 12px;
  }

  .status {
    font-size: 13px;
    color: var(--color-text-secondary);
    overflow-wrap: anywhere;
  }

  .status.warn {
    color: var(--color-warning-text);
  }

  .switches {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
  }

  .no-catalog {
    font-size: 13px;
    color: var(--color-text-tertiary);
  }

  .foot {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
    padding: 10px 20px;
    background: var(--color-surface-secondary);
    font-size: 13px;
  }

  .foot .btn-link,
  .head .btn-link,
  .empty .btn-link {
    font-size: inherit;
    text-decoration: none;
  }

  .foot .btn-link:hover,
  .head .btn-link:hover,
  .empty .btn-link:hover {
    text-decoration: underline;
  }
</style>

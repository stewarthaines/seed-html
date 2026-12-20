<!--
  The `status` surface: mounted hidden on the host's Books view, it reports
  the destinations and this browser's exchange record, lists the destinations
  Books asks for, and gets a book for Get it (process/PAVED_REMOTE_WORKFLOW.md,
  step 5). It shows nothing; the host caches what it says.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { get } from 'svelte/store';
  import { dirHandle, knownIdentifiers, statusRequests } from '../store.js';
  import { remotesStore } from '../remotes.js';
  import { listRemote, shelfFor } from '../remote-status.js';
  import { hasCatalog, loadCatalogs } from '../catalog.js';
  import { loadLocalPackages, type LocalPackage } from '../local-packages.js';
  import { readExchanges, recordExchange } from '../exchanges.js';
  import { downloadFile } from '../remote-ops.js';
  import { requestImport } from '../host-import.js';
  import { remoteBooksFrom } from '../status-report.js';
  import type {
    GetBookMessage,
    GotBookMessage,
    RemoteConfig,
    RemoteShelfMessage,
    RemoteStatusMessage,
  } from '../types.js';

  const post = (
    message: RemoteStatusMessage | RemoteShelfMessage | GotBookMessage,
  ) => window.parent.postMessage(message, window.origin);

  async function reportStatus(): Promise<void> {
    post({
      type: 'remote-status',
      destinations: get(remotesStore).remotes.map(({ id, name }) => ({
        id,
        name,
      })),
      exchanges: await readExchanges(),
    });
  }

  async function localPackages(): Promise<LocalPackage[]> {
    const dir = get(dirHandle);
    if (!dir) return [];
    try {
      return await loadLocalPackages(dir);
    } catch {
      return [];
    }
  }

  // The destination's time for each file, from the latest listing, for the
  // exchange a get records.
  const listedTimes = new Map<string, Map<string, string>>();

  async function reportShelf(remote: RemoteConfig): Promise<void> {
    const listing = await listRemote(remote);
    if (listing.reach !== 'ok') {
      post({
        type: 'remote-shelf',
        remoteId: remote.id,
        reach: listing.reach,
        books: [],
      });
      return;
    }
    listedTimes.set(
      remote.id,
      new Map(listing.objects.map((o) => [o.key, o.lastModified])),
    );
    const catalogs = hasCatalog(remote)
      ? await loadCatalogs(remote, listing.objects).catch(() => [])
      : [];
    const shelf = shelfFor(
      remote,
      listing.objects,
      await localPackages(),
      catalogs.flatMap((c) => c.entries),
      new Set(),
      get(knownIdentifiers),
    );
    post({
      type: 'remote-shelf',
      remoteId: remote.id,
      reach: 'ok',
      books: remoteBooksFrom(remote, shelf.onDestination),
    });
  }

  async function getBook(request: GetBookMessage): Promise<void> {
    const answer = (outcome: GotBookMessage['outcome'], error?: string) =>
      post({ type: 'got-book', requestId: request.requestId, outcome, error });
    const remote = get(remotesStore).remotes.find(
      (r) => r.id === request.remoteId,
    );
    if (!remote) return answer('failed');
    const result = await downloadFile(remote, request.key);
    if (result.error || !result.blob) return answer('failed', result.error);
    const imported = await requestImport(
      request.key,
      await result.blob.arrayBuffer(),
    );
    if (imported.outcome === 'imported' && imported.identifier) {
      await recordExchange(imported.identifier, remote.id, {
        key: request.key,
        direction: 'got',
        at: new Date().toISOString(),
        remoteModified: listedTimes.get(remote.id)?.get(request.key),
      }).catch((error: unknown) =>
        console.warn('Could not record the get:', error),
      );
      await reportStatus();
    }
    answer(imported.outcome);
  }

  void reportStatus();

  $effect(() => {
    const queue = $statusRequests;
    if (queue.length === 0) return;
    untrack(() => {
      statusRequests.set([]);
      for (const request of queue) {
        if (request.type === 'get-book') {
          void getBook(request);
          continue;
        }
        const remotes = get(remotesStore).remotes;
        for (const id of request.remoteIds) {
          const remote = remotes.find((r) => r.id === id);
          if (remote) void reportShelf(remote);
        }
      }
    });
  });
</script>

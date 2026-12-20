/**
 * `remote-status` to the host: the destinations by name and the whole
 * exchange record. The host caches it for Books and the Share dot, so every
 * surface that changes the record reports it.
 */
import { get } from 'svelte/store';
import { remotesStore } from './remotes.js';
import { readExchanges } from './exchanges.js';
import type { RemoteStatusMessage } from './types.js';

export async function reportStatus(): Promise<void> {
  const message: RemoteStatusMessage = {
    type: 'remote-status',
    destinations: get(remotesStore).remotes.map(({ id, name }) => ({
      id,
      name,
    })),
    exchanges: await readExchanges(),
  };
  window.parent.postMessage(message, window.origin);
}

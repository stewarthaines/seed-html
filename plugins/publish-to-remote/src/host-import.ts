/**
 * Handing the host an EPUB fetched from a destination: importing is the
 * host's, so the plugin posts `import-epub` and waits for `imported`, which
 * says whether the bytes became a book here (src/lib/plugins/API.md in the
 * host repo). No time limit: the host may be waiting on the author's answer
 * to "already a project in this browser".
 */
import type { ImportEpubMessage, ImportedMessage } from './types.js';

function isImported(
  value: unknown,
  requestId: string,
): value is ImportedMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'imported' &&
    (value as { requestId?: unknown }).requestId === requestId
  );
}

/** Resolves to the host's answer. The bytes are transferred, not copied. */
export function requestImport(
  filename: string,
  bytes: ArrayBuffer,
  /** Update: replace the open book with this identifier, got from `source`. */
  replace?: { identifier: string; source: string },
  target: Window = window.parent,
  self: Window = window,
): Promise<Pick<ImportedMessage, 'outcome' | 'identifier'>> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== self.origin) return;
      if (!isImported(event.data, requestId)) return;
      self.removeEventListener('message', onMessage);
      resolve({
        outcome: event.data.outcome,
        identifier: event.data.identifier,
      });
    };
    self.addEventListener('message', onMessage);
    const message: ImportEpubMessage = {
      type: 'import-epub',
      requestId,
      filename,
      bytes,
      ...(replace && { replace: replace.identifier, source: replace.source }),
    };
    target.postMessage(message, self.origin, [bytes]);
  });
}

/**
 * Asking the host to package the open book, for "Package and send": packaging
 * is the host's, so the plugin posts `package` and waits for `packaged`
 * (src/lib/plugins/API.md in the host repo). No time limit: a whole-book
 * render first can take minutes, and the host always answers.
 */
import type { PackageMessage, PackagedMessage } from './types.js';

function isPackaged(
  value: unknown,
  requestId: string,
): value is PackagedMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'packaged' &&
    (value as { requestId?: unknown }).requestId === requestId
  );
}

/** Resolves to the new package's filename; rejects with the host's reason. */
export function requestPackage(
  target: Window = window.parent,
  self: Window = window,
): Promise<string> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== self.origin) return;
      if (!isPackaged(event.data, requestId)) return;
      self.removeEventListener('message', onMessage);
      const reply = event.data;
      if ('error' in reply) reject(new Error(reply.error));
      else resolve(reply.filename);
    };
    self.addEventListener('message', onMessage);
    const message: PackageMessage = { type: 'package', requestId };
    target.postMessage(message, self.origin);
  });
}

import type { WorkspaceService } from '../services/workspace/workspace.service.js';
import { dropLocalCopy, forgetLocalCopies, keepLocalCopies } from './local-copy.js';
import { createPendingSaves, type PendingSaves, type UnsavedFile } from './pending-saves.js';

/** Files whose latest text could not be stored; the app says so until they are. */
export const unsavedFiles = $state<UnsavedFile[]>([]);

const managers = new Map<WorkspaceService, PendingSaves>();

/**
 * The editor's saves. They outlast the Write view, so text that could not be
 * stored is still tried again, in order with later edits, once the author has
 * gone to another part of the app.
 */
export function editorSaves(workspaceService: WorkspaceService): PendingSaves {
  const existing = managers.get(workspaceService);
  if (existing) return existing;
  const saves = createPendingSaves({
    write: async (workspaceId, path, content) => {
      await workspaceService.writeFile(workspaceId, path, content);
      dropLocalCopy(workspaceId, path, content);
      // Chapter search re-reads saved chapter sources; the bridge's
      // seed:source-files-changed does not fire for the editor's own saves.
      window.dispatchEvent(
        new CustomEvent('seed:source-text-saved', { detail: { workspaceId, path } })
      );
    },
    // The book is another tab's now. Its text is newer than what was typed here,
    // which a later try would put in its place.
    isRefusal: error =>
      error instanceof Error &&
      error.cause instanceof Error &&
      error.cause.name === 'BookOpenElsewhereError',
    onUnsavedChange: files => {
      unsavedFiles.splice(0, unsavedFiles.length, ...files);
    },
  });
  managers.set(workspaceService, saves);
  // The page may be about to end: closed, reloaded, or put in the background of
  // a phone or tablet that then drops it.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') keepLocalCopies(saves.saveNow());
  });
  return saves;
}

/** Drop text waiting to be saved to a book that is being deleted or replaced. */
export function discardUnsaved(workspaceId: string): void {
  for (const saves of managers.values()) saves.discardWorkspace(workspaceId);
  forgetLocalCopies(workspaceId);
}

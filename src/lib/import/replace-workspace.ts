/**
 * Replacing a book's contents with a newer copy of the same book (Update from a
 * destination, process/PAVED_REMOTE_WORKFLOW.md). The project keeps its id, so
 * its place in Books, its linked folder and its open state stay; everything
 * that travels in the EPUB is replaced, SOURCE/ included.
 *
 * The EPUB is unpacked into a staging project first: a download that will not
 * unpack changes nothing. Only then are the project's files swapped. If the
 * swap fails part way, the staging project is left in place, a whole copy of
 * the newer book that Books lists.
 */

/** The files a book in this browser keeps that are not part of its EPUB. */
export const LOCAL_ONLY_FILES = ['.workspace-metadata.json'];

export interface ReplaceStorage {
  listFiles(workspaceId: string): Promise<string[]>;
  readFile(workspaceId: string, path: string): Promise<ArrayBuffer>;
  writeFile(workspaceId: string, path: string, content: ArrayBuffer): Promise<void>;
  deleteFile(workspaceId: string, path: string): Promise<void>;
  deleteWorkspace(id: string): Promise<void>;
}

export interface Unpack {
  (file: File, workspaceId: string): Promise<{ success: boolean; error?: string }>;
}

export async function replaceWorkspaceContents(
  storage: ReplaceStorage,
  unpack: Unpack,
  workspaceId: string,
  file: File,
  stagingId: string,
  /** Called once the newer copy has unpacked, before the first file changes. */
  beforeReplace: () => Promise<void>
): Promise<void> {
  const unpacked = await unpack(file, stagingId);
  if (!unpacked.success) {
    await storage.deleteWorkspace(stagingId).catch(() => {});
    throw new Error(unpacked.error || 'Failed to unpack EPUB');
  }
  const incoming = (await storage.listFiles(stagingId)).filter(
    path => !LOCAL_ONLY_FILES.includes(path)
  );
  const outgoing = (await storage.listFiles(workspaceId)).filter(
    path => !LOCAL_ONLY_FILES.includes(path)
  );
  await beforeReplace();
  for (const path of outgoing) await storage.deleteFile(workspaceId, path);
  for (const path of incoming) {
    await storage.writeFile(workspaceId, path, await storage.readFile(stagingId, path));
  }
  await storage.deleteWorkspace(stagingId);
}

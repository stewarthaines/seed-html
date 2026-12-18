/**
 * The per-project clip library: named regions per audio file, persisted as
 * SOURCE/plugins/audio-clip-editor/clips.json inside the project workspace so
 * it rides along in the book's SOURCE/ folder (survives packaging,
 * export/import, moving machines). Written directly through the workspace handle, publish-plugin
 * style; the schema is plugin-private and the host never reads it.
 */

import { writeOpfsFile } from './opfs-write.js';

export interface ClipRegion {
  id: string;
  /** Seconds. */
  begin: number;
  /** Seconds. */
  end: number;
  label: string;
  /** Playback rate; unset (or 1) emits no rate attribute in the directive. */
  rate?: number;
}

export interface ClipStore {
  version: 1;
  /** OPF-relative audio href → its saved clips. */
  files: Record<string, ClipRegion[]>;
}

const DATA_DIR = ['SOURCE', 'plugins', 'audio-clip-editor'];
const FILENAME = 'clips.json';

export function emptyStore(): ClipStore {
  return { version: 1, files: {} };
}

async function dataDir(
  root: FileSystemDirectoryHandle,
  create: boolean,
): Promise<FileSystemDirectoryHandle> {
  let dir = root;
  for (const segment of DATA_DIR) {
    dir = await dir.getDirectoryHandle(segment, { create });
  }
  return dir;
}

export async function loadClips(root: FileSystemDirectoryHandle): Promise<ClipStore> {
  try {
    const dir = await dataDir(root, false);
    const file = await (await dir.getFileHandle(FILENAME)).getFile();
    const parsed = JSON.parse(await file.text());
    if (parsed && parsed.version === 1 && parsed.files && typeof parsed.files === 'object') {
      return parsed as ClipStore;
    }
  } catch {
    // No library yet (or unreadable) — start empty.
  }
  return emptyStore();
}

export async function saveClips(
  root: FileSystemDirectoryHandle,
  rootPath: string[] | null,
  store: ClipStore,
): Promise<void> {
  const json = JSON.stringify(store, null, 2);
  const dir = await dataDir(root, true);
  const fileHandle = await dir.getFileHandle(FILENAME, { create: true });
  if (typeof fileHandle.createWritable === 'function') {
    const writable = await fileHandle.createWritable();
    await writable.write(json);
    await writable.close();
    return;
  }
  // Safari main thread lacks createWritable — write through the sync-access
  // worker, which needs the absolute OPFS path (init's opfsDirPath + ours).
  if (!rootPath) throw new Error('createWritable unavailable and no OPFS path known');
  await writeOpfsFile([...rootPath, ...DATA_DIR, FILENAME], json);
}

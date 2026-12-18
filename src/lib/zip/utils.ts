/**
 * Utility functions for ZIP library operations
 */

/**
 * Converts an ArrayBuffer to a ReadableStream
 */
export function bufferToStream(arrayBuffer: ArrayBuffer): ReadableStream<ArrayBuffer> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(arrayBuffer);
      controller.close();
    },
  });
}

/**
 * Triggers download of an ArrayBuffer as a file
 */
export function downloadArrayBuffer(arrayBuffer: ArrayBuffer, fileName: string): void {
  const blob = new Blob([arrayBuffer]);
  downloadBlob(blob, fileName);
}

/**
 * Triggers download of a Blob as a file.
 *
 * The anchor is appended to the document and the object URL is revoked on a timer
 * rather than synchronously: click() only schedules the download and returns, so a
 * synchronous revoke (and a detached anchor) races the browser's filename resolution
 * — on standalone file:// builds in Chrome that leaves the file named after the blob
 * UUID with no extension instead of `fileName`.
 */
export function downloadBlob(blob: Blob, fileName: string = 'download.x'): void {
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 10_000);
}

/**
 * Save a Blob to disk, letting the user choose the location via the File System
 * Access API (`showSaveFilePicker`) when available, falling back to `downloadBlob`
 * (the `<a download>` anchor) otherwise.
 *
 * This exists because the standalone file:// build in Chrome ignores the `<a
 * download>` filename and saves the file under the blob's UUID with no extension;
 * the picker preserves the real name. The picker is Chrome/Edge-only — Safari and
 * Firefox take the anchor fallback.
 *
 * `getBlob` is lazy so the picker can open inside the click gesture *before* any
 * async work (reading the blob) consumes it. A user cancel (AbortError) resolves
 * silently; any other picker failure falls back to the anchor download.
 */
export async function saveBlob(
  fileName: string,
  getBlob: () => Blob | Promise<Blob>,
  mimeType: string = 'application/octet-stream'
): Promise<void> {
  const showSaveFilePicker = (
    window as unknown as {
      showSaveFilePicker?: (opts: unknown) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;

  if (typeof showSaveFilePicker === 'function') {
    const ext = fileName.includes('.') ? `.${fileName.split('.').pop()}` : '';
    let handle: FileSystemFileHandle | null = null;
    try {
      handle = await showSaveFilePicker({
        suggestedName: fileName,
        types: ext ? [{ accept: { [mimeType]: [ext] } }] : undefined,
      });
    } catch (err) {
      if ((err as { name?: string } | null)?.name === 'AbortError') return; // user cancelled
      handle = null; // any other picker failure → fall back to the anchor download
    }
    if (handle) {
      const writable = await handle.createWritable();
      try {
        await writable.write(await getBlob());
      } finally {
        await writable.close();
      }
      return;
    }
  }

  downloadBlob(await getBlob(), fileName);
}

/**
 * Converts a ReadableStream to a Blob
 */
export async function streamToBlob(stream: ReadableStream, type?: string): Promise<Blob> {
  const reader = stream.getReader();
  let done = false;
  const data: Uint8Array[] = [];

  while (!done) {
    const result = await reader.read();
    done = result.done;
    if (result.value) {
      data.push(result.value);
    }
  }

  return new Blob(data, { type });
}

/**
 * Converts Unix timestamp to JavaScript Date
 */
export function unixTimestampToDate(timestamp: number): Date {
  return new Date(timestamp * 1000);
}

/**
 * Reads a string of specified length from DataView at given offset
 */
export function readString(dataView: DataView, offset: number, length: number): string {
  const str: string[] = [];
  for (let i = 0; i < length; i++) {
    str.push(String.fromCharCode(dataView.getUint8(offset + i)));
  }
  return str.join('');
}

/** ZIP general-purpose flag bit 11: the entry's name is UTF-8. */
export const ZIP_FLAG_UTF8 = 0x0800;

/**
 * Read an entry name. Names flagged UTF-8 (bit 11) are decoded as UTF-8; an
 * unflagged name is decoded as UTF-8 too when its bytes are valid UTF-8, since
 * many writers (SEED.html's own, before it set the flag) emit UTF-8 without the
 * flag. Otherwise each byte is one character, as before.
 */
export function readFileName(
  dataView: DataView,
  offset: number,
  length: number,
  flags: number
): string {
  const bytes = new Uint8Array(dataView.buffer, dataView.byteOffset + offset, length);
  try {
    return new TextDecoder('utf-8', { fatal: (flags & ZIP_FLAG_UTF8) === 0 }).decode(bytes);
  } catch {
    return readString(dataView, offset, length);
  }
}

/**
 * Reads a null-terminated string from DataView at given offset
 */
export function readTerminatedString(dataView: DataView, offset: number): string {
  const str: string[] = [];
  let val: number = 1; // Initialize to non-zero value
  let i = 0;

  while (val !== 0) {
    val = dataView.getUint8(offset + i);
    if (val !== 0) {
      str.push(String.fromCharCode(val));
    }
    i++;
  }
  return str.join('');
}

/**
 * Reads an array of bytes from DataView at given offset
 */
export function readBytes(dataView: DataView, offset: number, length: number): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < length; i++) {
    bytes.push(dataView.getUint8(offset + i));
  }
  return bytes;
}

/**
 * Reads flag bits from DataView and returns an object with named flags
 */
export function readFlags(
  dataView: DataView,
  offset: number,
  flagLabels: string[]
): Record<string, boolean> {
  const flags: Record<string, boolean> = {};

  for (let i = 0; i < flagLabels.length; i++) {
    const byte = dataView.getUint8(offset + Math.floor(i / 8));
    flags[flagLabels[i]] = ((1 << i) & byte) >> i === 1;
  }

  return flags;
}

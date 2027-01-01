/**
 * The Write view over a real book in the browser's own storage, for tests of what
 * happens to an author's text. Chromium only (npm run test:plugins).
 */
import { mount, unmount } from 'svelte';
import { vi } from 'vitest';
import { TransformEngine } from '../infrastructure/transform-engine.js';
import SpineView from '../navigation/views/SpineView.svelte';
import { ContentService } from '../services/content/content.service.js';
import { SpineService } from '../services/spine/spine.service.js';
import { WorkspaceService } from '../services/workspace/workspace.service.js';
import { FileStorageAPI } from '../storage/index.js';

const BOOK = 'write-view-book';

const page = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>x</p></body></html>`;

/** Chapters by id; null is a chapter with no source file yet. */
type Chapters = Record<string, string | null>;

function bookFiles(chapters: Chapters): Record<string, string> {
  const ids = Object.keys(chapters);
  return {
    'META-INF/container.xml': `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:x</dc:identifier><dc:title>Book</dc:title><dc:language>en</dc:language></metadata><manifest>${ids.map(id => `<item id="${id}" href="Text/${id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${ids.map(id => `<itemref idref="${id}"/>`).join('')}</spine></package>`,
    'SOURCE/settings.json': JSON.stringify({
      text_transform: 'SOURCE/scripts/text.js',
      dom_transforms: [],
    }),
    'SOURCE/scripts/text.js': 'function transformText(text) { return "<p>" + text + "</p>"; }',
    ...Object.fromEntries(ids.map(id => [`OEBPS/Text/${id}.xhtml`, page])),
    ...Object.fromEntries(
      Object.entries(chapters).flatMap(([id, text]) =>
        text === null ? [] : [[`SOURCE/text/${id}.txt`, text]]
      )
    ),
  };
}

/** Open a book made of these chapters at its first one. */
export async function openWriteView(chapters: Chapters) {
  const storage = FileStorageAPI.getInstance();
  await storage.init();
  await storage.deleteWorkspace(BOOK);
  await storage.createWorkspace(BOOK);
  for (const [path, text] of Object.entries(bookFiles(chapters)))
    await storage.writeTextFile(BOOK, path, text);

  const workspaceService = new WorkspaceService(storage);
  const workspace = await workspaceService.loadWorkspace(BOOK);
  const transformEngine = new TransformEngine();
  await transformEngine.initialize();
  const props = $state({
    workspace,
    workspaceService,
    spineService: new SpineService(workspaceService),
    contentService: new ContentService({} as any, {} as any),
    audioClipService: null,
    transformEngine,
    selectedItemId: Object.keys(chapters)[0],
  });
  const view = mount(SpineView, { target: document.body, props });

  return {
    select(id: string) {
      props.selectedItemId = id;
    },
    close: () => unmount(view),
    stored: (id: string) => storage.readTextFile(BOOK, `SOURCE/text/${id}.txt`),
    /** The editor, once it shows this text. */
    textarea: (text: string) =>
      vi.waitFor(
        () => {
          const area = document.querySelector<HTMLTextAreaElement>('textarea.content-textarea');
          if (area?.value !== text) throw new Error(`the editor shows ${area?.value}`);
          return area;
        },
        { timeout: 5000 }
      ),
  };
}

/** Typing as the browser does it, which a read-only textarea refuses. */
export function type(area: HTMLTextAreaElement, text: string): void {
  area.focus();
  area.select();
  document.execCommand('insertText', false, text);
}

/** Make one of the browser's own file operations fail for files of this name. */
export function failOn(operation: 'getFile' | 'createWritable', name: string): () => void {
  const real = FileSystemFileHandle.prototype[operation] as () => Promise<any>;
  const spy = vi.spyOn(FileSystemFileHandle.prototype, operation).mockImplementation(function (
    this: FileSystemFileHandle
  ) {
    if (this.name === name) return Promise.reject(new DOMException('Injected', 'UnknownError'));
    return real.call(this);
  });
  return () => spy.mockRestore();
}

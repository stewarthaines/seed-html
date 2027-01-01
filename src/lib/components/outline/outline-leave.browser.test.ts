import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import OutlineView from './OutlineView.svelte';

const NAV_TXT = 'SOURCE/text/nav.txt';

/** The Contents section over files in memory; `transform` stands in for the book's. */
function open(transform: (text: string) => Promise<string>) {
  const files = new Map([[NAV_TXT, 'saved before']]);
  const workspace = {
    id: 'book-a',
    pathInfo: { basePath: 'OEBPS' },
    opf: {
      manifest: [{ id: 'nav', href: 'nav.xhtml', properties: ['nav'] }],
      spine: [],
      metadata: { language: ['en'] },
    },
  };
  const workspaceService = {
    loadWorkspace: async () => workspace,
    fileExists: async (_id: string, path: string) => files.has(path),
    readFile: async (_id: string, path: string) => new TextEncoder().encode(files.get(path)).buffer,
    writeFile: async (id: string, path: string, content: string) => {
      expect(id).toBe('book-a');
      files.set(path, content);
    },
    removeManifestItem: async () => workspace,
    addManifestItem: async () => workspace,
  };
  const view = mount(OutlineView, {
    target: document.body,
    props: {
      workspace,
      workspaceService,
      spineService: { loadSpineItems: async () => [] },
      transformEngine: {
        setWorkspaceExtensions: async () => {},
        setTransformScripts: async () => {},
        executeTransform: async (text: string) => ({ success: true, html: await transform(text) }),
      },
      settingsService: { loadEPUBSettings: async () => ({}) },
      fileStorage: {
        fileExists: async () => false,
        deleteFile: async () => {},
        writeTextFile: async () => {},
      },
      extensionManager: {},
      blobURLManager: {},
    } as any,
  });
  return { view, files };
}

const asList = async (text: string) => `<body><ol><li><a href="#x">${text}</a></li></ol></body>`;

async function editor(text: string): Promise<HTMLTextAreaElement> {
  return vi.waitFor(() => {
    const area = document.querySelector('textarea');
    if (area?.value !== text) throw new Error('not loaded yet');
    return area;
  });
}

function type(area: HTMLTextAreaElement, text: string) {
  area.value = text;
  area.dispatchEvent(new InputEvent('input', { bubbles: true }));
}

describe('leaving the Contents section', () => {
  afterEach(() => document.body.replaceChildren());

  it('saves an edit made just before', async () => {
    const { view, files } = open(asList);
    type(await editor('saved before'), 'last words');
    await unmount(view);

    await vi.waitFor(() => expect(files.get(NAV_TXT)).toBe('last words'));
  });

  it('is not undone by an earlier edit still being processed', async () => {
    let release = () => {};
    const held = new Promise<void>(resolve => (release = resolve));
    const transform = vi.fn(async (text: string) => {
      if (text === 'first') await held;
      return asList(text);
    });
    const { view, files } = open(transform);
    const area = await editor('saved before');
    type(area, 'first');
    await vi.waitFor(() => expect(transform.mock.calls.map(c => c[0])).toContain('first'));
    type(area, 'second');
    await unmount(view);
    release();

    await vi.waitFor(() => expect(files.get(NAV_TXT)).toBe('second'));
    expect(files.get('OEBPS/nav.xhtml')).toContain('first');
  });

  it('writes nothing when nothing was typed', async () => {
    const { view, files } = open(asList);
    await editor('saved before');
    await vi.waitFor(() => expect(files.has('OEBPS/nav.xhtml')).toBe(true));
    await unmount(view);
    const write = vi.spyOn(files, 'set');
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(write).not.toHaveBeenCalled();
  });
});

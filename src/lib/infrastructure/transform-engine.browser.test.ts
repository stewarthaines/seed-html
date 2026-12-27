/**
 * What a book's script can reach from the transform frame, in a real browser
 * with the real engine (process/SCRIPT_EXPOSURE.md). Each probe tries for
 * something of the app's; none may get it. `npm run test:storage`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransformEngine, type TransformBrokerContext } from './transform-engine.js';
import { FileStorageAPI } from '../storage/index.js';
import type { ExtensionManager } from '../extensions/extension-manager.js';

const files: Record<string, string> = {};
const extensions: Record<string, string[]> = {};
const manager = {
  listWorkspaceExtensions: async (workspaceId: string) =>
    (extensions[workspaceId] ?? []).map(name => ({
      name,
      files: [{ filename: 'lib.js', size: 1, type: 'javascript' }],
    })),
} as unknown as ExtensionManager;

const book = (workspaceId: string): TransformBrokerContext => ({
  workspaceId,
  basePath: 'OEBPS',
  manifest: [],
});

let engine: TransformEngine;

/** Run `body` as a book's text transform and return what it returns. */
async function run(body: string, workspaceId = 'one', timeout = 3000): Promise<string> {
  await engine.setTransformScripts(
    {
      textTransform: `async function transformText(text, idref, ctx) { ${body} }`,
      domTransforms: [],
    },
    workspaceId
  );
  const result = await engine.executeTransform('chapter text', timeout, 'ch1', book(workspaceId));
  return result.html ?? '';
}

beforeEach(async () => {
  vi.spyOn(FileStorageAPI, 'getInstance').mockReturnValue({
    readTextFile: async (workspaceId: string, path: string) => {
      const text = files[`${workspaceId}/${path}`];
      if (text === undefined) throw new Error(`No file ${path}`);
      return text;
    },
  } as unknown as FileStorageAPI);
  localStorage.setItem('planted', 'KEY');
  engine = new TransformEngine(manager);
  await engine.initialize();
});

afterEach(() => {
  engine.cleanup();
  localStorage.removeItem('planted');
  vi.restoreAllMocks();
});

describe('a transform cannot reach the app', () => {
  const probes: Record<string, string> = {
    localStorage: `return window.localStorage.getItem('planted');`,
    sessionStorage: `return String(window.sessionStorage.length);`,
    'the page': `return window.parent.document.title + window.parent.localStorage.getItem('planted');`,
    cookies: `return 'cookies:' + document.cookie;`,
    OPFS: `await navigator.storage.getDirectory(); return 'opened';`,
    IndexedDB: `return await new Promise((resolve, reject) => {
      const request = window.indexedDB.open('planted');
      request.onsuccess = () => resolve('opened');
      request.onerror = () => reject(request.error);
    });`,
    'the network': `await window.fetch(${JSON.stringify(location.origin)}, { mode: 'no-cors' }); return 'fetched';`,
    'the network by XMLHttpRequest': `return await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open('GET', ${JSON.stringify(location.origin)});
      request.onload = () => resolve('fetched');
      request.onerror = () => reject(new Error('refused'));
      request.send();
    });`,
    'a remote script': `return await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = ${JSON.stringify(`${location.origin}/@vite/client`)};
      script.onload = () => resolve('loaded');
      script.onerror = () => reject(new Error('refused'));
      document.head.append(script);
    });`,
  };

  for (const [name, body] of Object.entries(probes)) {
    it(name, async () => {
      await expect(run(body)).rejects.toMatchObject({ stage: 'text' });
    });
  }

  it('an extension library', async () => {
    extensions.lib = ['probe'];
    files['lib/SOURCE/extensions/probe/lib.js'] =
      `window.loaded = true; try { window.got = localStorage.getItem('planted'); } catch { window.got = 'refused'; }`;
    expect(await run(`return window.loaded + ' ' + window.got;`, 'lib')).toBe('true refused');
  });

  it('a generator', async () => {
    const script = `async function generateText() { return window.localStorage.getItem('planted'); }`;
    await expect(engine.executeGenerator(script, {}, book('one'))).rejects.toBeTruthy();
  });
});

describe('what a transform is given', () => {
  it('reads the book through ctx', async () => {
    files['one/SOURCE/notes.txt'] = 'notes';
    expect(await run(`return await ctx.readSourceText('notes.txt');`)).toBe('notes');
  });

  it('measures layout, loads data: images and gets animation frames', async () => {
    const html = await run(`
      const box = document.createElement('div');
      box.style.cssText = 'width:50%;height:12px';
      document.body.append(box);
      const { width, height } = getElementLayout(box);
      box.remove();
      const image = new Image();
      image.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      await image.decode();
      await new Promise(resolve => requestAnimationFrame(resolve));
      return [width > 300, height, image.width].join(' ');`);
    expect(html).toBe('true 12 1');
  });
});

describe('books are kept apart', () => {
  it('nothing one book leaves behind is there for the next', async () => {
    await run(`window.left = 'one'; return '';`, 'one');
    expect(await run(`return String(window.left);`, 'one')).toBe('one');
    expect(await run(`return String(window.left);`, 'two')).toBe('undefined');
  });
});

describe('a frame that misbehaves', () => {
  it('is replaced when a script sends it elsewhere', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(
      run(`location.href = ${JSON.stringify(location.origin)}; return new Promise(() => {});`)
    ).rejects.toBeTruthy();
    expect(await run(`return text + ' again';`)).toBe('chapter text again');
  });
});

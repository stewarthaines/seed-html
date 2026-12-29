import { describe, it, expect, vi } from 'vitest';
import type { FileStorageAPI } from '../storage/index.js';
import type { EPUBSettings } from '../services/settings/settings.service.js';
import { ExtensionManager } from './extension-manager.js';
import { updateInstalledExtension } from './update-extension.js';

const enc = new TextEncoder();
const dec = new TextDecoder();
const DIR = 'SOURCE/extensions/demo';

/** A book holding `book`, and a server holding `served` (paths within extensions/). */
function setup(options: {
  book: Record<string, string>;
  served: Record<string, string>;
  dom_transforms?: string[];
  text_transform?: string;
}) {
  const files = new Map(Object.entries(options.book));
  const fileStorage = {
    writeFile: vi.fn(async (_ws: string, path: string, content: ArrayBuffer) => {
      files.set(path, dec.decode(content));
    }),
    writeTextFile: vi.fn(async (_ws: string, path: string, content: string) => {
      files.set(path, content);
    }),
    readTextFile: vi.fn(async (_ws: string, path: string) => {
      const text = files.get(path);
      if (text === undefined) throw new Error(`not found: ${path}`);
      return text;
    }),
    deleteFile: vi.fn(async (_ws: string, path: string) => {
      files.delete(path);
    }),
    fileExists: vi.fn(async (_ws: string, path: string) => files.has(path)),
    listFiles: vi.fn(async () => [...files.keys()]),
  } as unknown as FileStorageAPI;

  let saved = {
    text_transform: options.text_transform ?? 'transformText.js',
    dom_transforms: options.dom_transforms ?? [],
  } as unknown as EPUBSettings;
  const settings = {
    loadEPUBSettings: async () => saved,
    saveEPUBSettings: vi.fn(async (_ws: string, next: EPUBSettings) => {
      saved = next;
    }),
    getDefaultEPUBSettings: () =>
      ({ text_transform: 'transformText.js' }) as unknown as EPUBSettings,
  };

  const fetchImpl = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const body = options.served[String(input).replace('https://x/extensions/', '')];
    if (body === undefined) return new Response(null, { status: 404 });
    return new Response(enc.encode(body));
  });

  const run = () =>
    updateInstalledExtension({
      workspaceId: 'ws',
      id: 'demo',
      extensionManager: new ExtensionManager(fileStorage),
      fileStorage,
      settings,
      fetch: fetchImpl as unknown as typeof fetch,
      baseUrl: 'https://x/',
    });
  return { files, settings, fetchImpl, run, saved: () => saved };
}

const manifest = (fields: object) => ({ id: 'demo', name: 'Demo', ...fields });

/** What the server offers for one extension: the catalog, its manifest and files. */
function serve(fields: object, files: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {
    'manifest.json': JSON.stringify([manifest(fields)]),
    'demo/extension.json': JSON.stringify(manifest(fields)),
  };
  for (const [name, body] of Object.entries(files)) out[`demo/${name}`] = body;
  return out;
}

describe('updateInstalledExtension', () => {
  it('replaces the files, past the browser cache, and brings new manifest fields', async () => {
    const { files, fetchImpl, settings, run } = setup({
      book: {
        [`${DIR}/extension.json`]: JSON.stringify(manifest({ domTransforms: ['t.js'] })),
        [`${DIR}/t.js`]: 'OLD',
      },
      served: serve(
        { domTransforms: ['t.js'], files: ['data.json'] },
        { 't.js': 'NEW', 'data.json': '{}' }
      ),
      dom_transforms: [`${DIR}/t.js`],
    });

    const result = await run();

    expect(files.get(`${DIR}/t.js`)).toBe('NEW');
    expect(files.get(`${DIR}/data.json`)).toBe('{}');
    expect(JSON.parse(files.get(`${DIR}/extension.json`)!).files).toEqual(['data.json']);
    expect(result.changedPaths).toContain(`${DIR}/extension.json`);
    expect(fetchImpl.mock.calls.every(([, init]) => init?.cache === 'no-store')).toBe(true);
    expect(settings.saveEPUBSettings).not.toHaveBeenCalled();
  });

  it('changes nothing in the book when a file is missing', async () => {
    const { files, run } = setup({
      book: {
        [`${DIR}/extension.json`]: JSON.stringify(manifest({ domTransforms: ['t.js'] })),
        [`${DIR}/t.js`]: 'OLD',
      },
      served: serve(
        {
          domTransforms: ['t.js'],
          assets: [{ file: 'gone.css', target: 'Styles/demo.css' }],
        },
        { 't.js': 'NEW' }
      ),
    });
    const before = new Map(files);

    await expect(run()).rejects.toThrow(/gone\.css/);

    expect(files).toEqual(before);
  });

  it('deletes what is no longer declared, but not licenses or the author’s own files', async () => {
    const { files, run } = setup({
      book: {
        [`${DIR}/extension.json`]: JSON.stringify(
          manifest({ scripts: [{ file: 'lib.js', license: 'LICENSE-lib.txt' }], domTransforms: ['t.js'] })
        ),
        [`${DIR}/lib.js`]: 'LIB',
        [`${DIR}/LICENSE-lib.txt`]: 'MIT',
        [`${DIR}/t.js`]: 'OLD',
        [`${DIR}/mine.js`]: 'MINE',
      },
      served: serve({ domTransforms: ['t.js'] }, { 't.js': 'NEW' }),
    });

    await run();

    expect(files.has(`${DIR}/lib.js`)).toBe(false);
    expect(files.get(`${DIR}/LICENSE-lib.txt`)).toBe('MIT');
    expect(files.get(`${DIR}/mine.js`)).toBe('MINE');
  });

  it('keeps the order, leaves a switched-off transform off, and follows gains and losses', async () => {
    const { run, saved } = setup({
      book: {
        [`${DIR}/extension.json`]: JSON.stringify(
          manifest({ domTransforms: ['a.js', 'off.js', 'lost.js'] })
        ),
      },
      served: serve(
        { domTransforms: ['a.js', 'off.js', 'new.js'] },
        { 'a.js': 'A', 'off.js': 'O', 'new.js': 'N' }
      ),
      dom_transforms: [
        `${DIR}/lost.js`,
        'SOURCE/scripts/mine.js',
        `${DIR}/a.js`,
        'SOURCE/scripts/last.js',
      ],
    });

    await run();

    expect(saved().dom_transforms).toEqual([
      'SOURCE/scripts/mine.js',
      `${DIR}/a.js`,
      'SOURCE/scripts/last.js',
      `${DIR}/new.js`,
    ]);
  });

  it('follows a renamed text transform only when the book uses it', async () => {
    const book = {
      [`${DIR}/extension.json`]: JSON.stringify(manifest({ textTransforms: ['old.js'] })),
    };
    const served = serve({ textTransforms: ['new.js'] }, { 'new.js': 'N' });

    const using = setup({ book, served, text_transform: `${DIR}/old.js` });
    await using.run();
    expect(using.saved().text_transform).toBe(`${DIR}/new.js`);

    const other = setup({ book, served });
    await other.run();
    expect(other.saved().text_transform).toBe('transformText.js');
  });

  it('refuses an extension the server does not offer', async () => {
    const { run } = setup({ book: {}, served: { 'manifest.json': '[]' } });
    await expect(run()).rejects.toThrow(/not in the catalog/);
  });
});

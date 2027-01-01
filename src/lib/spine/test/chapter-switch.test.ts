import { describe, it, expect, beforeEach, vi, type MockInstance } from 'vitest';
import { MockFileStorage } from '../../test/mocks/file-storage.mock.js';
import type { FileStorageAPI } from '../../storage/index.js';
import type { SettingsService, EPUBSettings } from '../../services/settings/settings.service.js';
import type { ExtensionManager } from '../../extensions/extension-manager.js';
import { SpineService } from '../../services/spine/spine.service.js';
import type {
  WorkspaceService,
  WorkspaceState,
} from '../../services/workspace/workspace.service.js';
import type { SpineItemWithSource } from '../types.js';
import { buildSwitchContext, performSwitch } from '../chapter-switch.service.js';

// The counts in these tests are the acceptance criteria of
// process/CHAPTER_SWITCH_SERVICE.md: a switch performs ONE workspace
// enumeration, shared by every consumer. Raising a count here needs a
// justification in review.

const SETTINGS: EPUBSettings = {
  text_transform: 'SOURCE/transforms/transformText.js',
  dom_transforms: ['SOURCE/transforms/transformDom.js'],
  preview: { head: 'preview/head.xml' },
} as unknown as EPUBSettings;

describe('buildSwitchContext', () => {
  const ws = 'ws1';
  let storage: FileStorageAPI;
  let listFilesSpy: MockInstance<MockFileStorage['listFiles']>;
  let settingsService: SettingsService;
  let extensionManager: ExtensionManager;
  let extensionKnownFiles: string[] | undefined;

  beforeEach(async () => {
    const mock = new MockFileStorage();
    storage = mock as unknown as FileStorageAPI;
    await storage.writeTextFile(ws, 'SOURCE/preview/head.xml', '<style>p{}</style>');
    await storage.writeTextFile(
      ws,
      'SOURCE/generators/lorem/generator.json',
      JSON.stringify({ id: 'lorem', name: 'Lorem', script: 'lorem.js' })
    );
    await storage.writeTextFile(ws, 'SOURCE/generators/lorem/lorem.js', '//');
    listFilesSpy = vi.spyOn(mock, 'listFiles');

    settingsService = {
      loadEPUBSettings: vi.fn().mockResolvedValue(SETTINGS),
    } as unknown as SettingsService;

    extensionKnownFiles = undefined;
    extensionManager = {
      listWorkspaceExtensions: vi.fn(async (_id: string, knownFiles?: string[]) => {
        extensionKnownFiles = knownFiles;
        return [];
      }),
    } as unknown as ExtensionManager;
  });

  function deps() {
    return { fileStorage: storage, settingsService, extensionManager, workspaceId: ws };
  }

  it('enumerates the workspace exactly once and shares the list', async () => {
    const context = await buildSwitchContext(deps());

    expect(listFilesSpy).toHaveBeenCalledTimes(1);
    // Extensions received the shared enumeration instead of walking again.
    expect(extensionKnownFiles).toBe(context.files);
    // Generators were discovered from the same list.
    expect(context.generators.map(g => g.manifest.id)).toEqual(['lorem']);
  });

  it('loads settings and the preview head fragment', async () => {
    const context = await buildSwitchContext(deps());

    expect(settingsService.loadEPUBSettings).toHaveBeenCalledTimes(1);
    expect(context.settings).toBe(SETTINGS);
    expect(context.previewHeadPath).toBe('SOURCE/preview/head.xml');
    expect(context.previewHeadContent).toBe('<style>p{}</style>');
  });

  it('degrades each field independently on failure', async () => {
    settingsService = {
      loadEPUBSettings: vi.fn().mockRejectedValue(new Error('no settings')),
    } as unknown as SettingsService;
    extensionManager = {
      listWorkspaceExtensions: vi.fn().mockRejectedValue(new Error('boom')),
    } as unknown as ExtensionManager;

    const context = await buildSwitchContext(deps());

    expect(context.settings).toBeNull();
    expect(context.extensionPreviewHead).toBe('');
    // The default head path still applies without settings.
    expect(context.previewHeadPath).toBe('SOURCE/preview/head.xml');
    // Generators still resolved from the enumeration.
    expect(context.generators).toHaveLength(1);
  });

  it('yields empty fields when the workspace cannot be enumerated', async () => {
    const failing = {
      listFiles: vi.fn().mockRejectedValue(new Error('gone')),
      readTextFile: vi.fn().mockRejectedValue(new Error('gone')),
    } as unknown as FileStorageAPI;

    const context = await buildSwitchContext({ ...deps(), fileStorage: failing });

    expect(context.files).toEqual([]);
    expect(context.generators).toEqual([]);
    expect(context.previewHeadContent).toBe('');
  });

  describe('performSwitch', () => {
    const item = (id: string): SpineItemWithSource => ({
      idref: id,
      linear: true,
      id,
      href: `text/${id}.xhtml`,
      mediaType: 'application/xhtml+xml',
      hasSourceFile: true,
    });
    const workspace = { id: ws } as WorkspaceState;
    let spineService: SpineService;

    beforeEach(async () => {
      await storage.writeTextFile(ws, 'SOURCE/text/ch2.txt', '# Chapter Two');
      spineService = {
        loadSpineItem: vi.fn(async (_ws: WorkspaceState, id: string) =>
          ['ch1', 'ch2'].includes(id) ? item(id) : null
        ),
      } as unknown as SpineService;
    });

    function switchDeps(selectedItemId: string) {
      return { ...deps(), spineService, workspace, selectedItemId };
    }

    it('tells a chapter that cannot be read from one with no source file', async () => {
      // Both the read and the stat fail, as they do for a file that isn't there.
      const mock = storage as unknown as MockFileStorage;
      vi.spyOn(mock, 'readTextFile').mockRejectedValue(new Error('timed out'));
      vi.spyOn(mock, 'fileExists').mockResolvedValue(false);

      expect((await performSwitch(switchDeps('ch2'))).source.state).toBe('error');
      expect((await performSwitch(switchDeps('ch1'))).source.state).toBe('missing');
    });

    it('never calls a chapter missing when the workspace cannot be enumerated', async () => {
      const mock = storage as unknown as MockFileStorage;
      listFilesSpy.mockRejectedValue(new Error('gone'));
      expect((await performSwitch(switchDeps('ch2'))).source.state).toBe('loaded');
      vi.spyOn(mock, 'readTextFile').mockRejectedValue(new Error('gone'));
      expect((await performSwitch(switchDeps('ch2'))).source.state).toBe('error');
    });

    it('reads the chapter source exactly once and enumerates exactly once', async () => {
      const readSpy = vi.spyOn(storage as unknown as MockFileStorage, 'readTextFile');

      const result = await performSwitch(switchDeps('ch2'));

      expect(result.selectedItem?.id).toBe('ch2');
      expect(result.source).toEqual({ state: 'loaded', text: '# Chapter Two' });
      const sourceReads = readSpy.mock.calls.filter(c => c[1] === 'SOURCE/text/ch2.txt');
      expect(sourceReads).toHaveLength(1);
      expect(listFilesSpy).toHaveBeenCalledTimes(1);
    });

    it('reports a missing source without failing the switch', async () => {
      const result = await performSwitch(switchDeps('ch1'));

      expect(result.selectedItem?.id).toBe('ch1');
      expect(result.source).toEqual({ state: 'missing' });
    });

    it('makes the same number of storage calls however long the book is', async () => {
      const callsToSwitch = async (chapters: number, sources: boolean) => {
        const mock = new MockFileStorage();
        const ids = Array.from({ length: chapters }, (_, i) => `ch${i + 1}`);
        for (const id of ids) {
          await mock.writeTextFile(ws, `OEBPS/text/${id}.xhtml`, '<title>T</title>');
          if (sources) await mock.writeTextFile(ws, `SOURCE/text/${id}.txt`, 'text');
        }
        const book = {
          id: ws,
          pathInfo: { basePath: 'OEBPS' },
          opf: {
            manifest: ids.map(id => ({
              id,
              href: `text/${id}.xhtml`,
              mediaType: 'application/xhtml+xml',
            })),
            spine: ids.map(idref => ({ idref })),
          },
        } as unknown as WorkspaceState;
        const before = mock.getOperationCount();
        const result = await performSwitch({
          ...switchDeps(`ch${chapters}`),
          fileStorage: mock as unknown as FileStorageAPI,
          spineService: new SpineService(mock as unknown as WorkspaceService),
          workspace: book,
        });
        expect(result.selectedItem?.hasSourceFile).toBe(sources);
        return mock.getOperationCount() - before;
      };

      expect(await callsToSwitch(200, true)).toBe(await callsToSwitch(2, true));
      // Without sources a chapter's title is read from its XHTML: one, not all.
      expect(await callsToSwitch(200, false)).toBe(await callsToSwitch(2, false));
    });

    it('returns a null selection for an id not in the spine', async () => {
      const result = await performSwitch(switchDeps('nope'));

      expect(result.selectedItem).toBeNull();
    });
  });
});

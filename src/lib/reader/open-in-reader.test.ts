import { afterEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { openEpubInReader, readerOverlayUrl } from './open-in-reader';

const book = new Blob(['epub']);

function fakeTab() {
  return { closed: false, close: vi.fn(), location: { replace: vi.fn() } };
}

function stubOpen(tab: ReturnType<typeof fakeTab> | null) {
  return vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window | null);
}

describe('openEpubInReader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    readerOverlayUrl.set(null);
  });

  it('opens the tab within the click, before the book is read', async () => {
    const tab = fakeTab();
    const open = stubOpen(tab);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/book');
    let finishReading!: (blob: Blob) => void;

    const opening = openEpubInReader(() => new Promise(resolve => (finishReading = resolve)));

    expect(open).toHaveBeenCalledOnce();
    expect(tab.location.replace).not.toHaveBeenCalled();

    finishReading(book);
    await opening;
    expect(tab.location.replace).toHaveBeenCalledWith(
      expect.stringMatching(/\/READ\.html\?book=blob:http:\/\/localhost\/book$/)
    );
  });

  it('says so when the tab is blocked, without reading the book', async () => {
    stubOpen(null);
    const loadEpub = vi.fn();

    await expect(openEpubInReader(loadEpub)).rejects.toThrow('Allow pop-ups');
    expect(loadEpub).not.toHaveBeenCalled();
  });

  it('closes the tab when the book cannot be read', async () => {
    const tab = fakeTab();
    stubOpen(tab);

    await expect(openEpubInReader(() => Promise.reject(new Error('gone')))).rejects.toThrow('gone');
    expect(tab.close).toHaveBeenCalledOnce();
  });

  it('uses the overlay, not a tab, in the installed app', async () => {
    const open = stubOpen(null);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/book');

    await openEpubInReader(() => Promise.resolve(book));

    expect(open).not.toHaveBeenCalled();
    expect(get(readerOverlayUrl)).toContain('READ.html?book=blob:');
  });
});

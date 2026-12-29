import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorSession, type EditorMessage, type EditorPage } from './editor-session';
import { extensionEditors } from './extension-editors';
import { createTextEditorStore } from '../stores/text-editor-store';
import type { TextEditorStore } from '../stores/index';

const chapter = (lines: string) => `Before\n\n\`\`\` picklet\n${lines}\n\`\`\`\n\nAfter\n`;
let count = 0;
let sent: EditorMessage[];
let open: Set<TextEditorStore>;
let shown: boolean[];
const onUnreadable = vi.fn();
const onDone = vi.fn();
let session: EditorSession;

function pageOf(text: string): EditorPage {
  const store = createTextEditorStore(`session-test-${count++}`, text);
  open.add(store);
  return { store, size: { width: 320, height: 480 }, images: [{ href: 'Images/a.png', mediaType: 'image/png' }] };
}
const last = () => sent[sent.length - 1] as Extract<EditorMessage, { type: 'open' }>;

beforeEach(() => {
  sent = [];
  open = new Set();
  shown = [];
  onUnreadable.mockClear();
  onDone.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  session = new EditorSession({
    block: 'picklet',
    send: message => sent.push(message),
    look: () => ({ dark: false, colors: { text: '#000' } }),
    readImage: async () => new ArrayBuffer(3),
    isOpen: store => open.has(store),
    onShown: value => shown.push(value),
    onUnreadable,
    onDone,
  });
});
afterEach(() => vi.restoreAllMocks());

describe('EditorSession', () => {
  it('sends the block alone, and writes a change into the chapter', async () => {
    const page = pageOf(chapter('a 1,2'));
    session.show(page);
    expect(last()).toMatchObject({ type: 'open', page: 1, text: 'a 1,2', size: page.size });
    expect(JSON.stringify(sent)).not.toContain('Before');
    await session.receive({ type: 'change', page: 1, text: 'a 9,2' });
    expect(page.store.getContent()).toBe(chapter('a 9,2'));
    expect(sent).toHaveLength(1);
  });

  it('gives back the text as it was when the page was opened, for undo', async () => {
    const page = pageOf(chapter('a 1,2'));
    session.show(page);
    await session.receive({ type: 'change', page: 1, text: 'a 2,2' });
    session.refresh();
    await session.receive({ type: 'change', page: 2, text: 'a 3,2' });
    expect(session.close()).toEqual({
      store: page.store,
      before: chapter('a 1,2'),
      after: chapter('a 3,2'),
    });
  });

  it('writes a late change to the page it was made on', async () => {
    const one = pageOf(chapter('a 1,2'));
    const two = pageOf(chapter('b 1,2'));
    session.show(one);
    session.show(two);
    await session.receive({ type: 'change', page: 1, text: 'a 9,2' });
    expect(one.store.getContent()).toBe(chapter('a 9,2'));
    expect(two.store.getContent()).toBe(chapter('b 1,2'));
    expect(session.close()).toBeNull();
  });

  it('drops a change to a chapter that has gone', async () => {
    const one = pageOf(chapter('a 1,2'));
    session.show(one);
    session.show(pageOf(chapter('b 1,2')));
    open.delete(one.store);
    await session.receive({ type: 'change', page: 1, text: 'a 9,2' });
    expect(one.store.getContent()).toBe(chapter('a 1,2'));
  });

  it('sends the page again when its text changes some other way, and drops what came before', async () => {
    const page = pageOf(chapter('a 1,2'));
    session.show(page);
    page.store.updateContent(chapter('a 5,5'));
    expect(last()).toMatchObject({ page: 2, text: 'a 5,5' });
    await session.receive({ type: 'change', page: 1, text: 'a 9,2' });
    expect(page.store.getContent()).toBe(chapter('a 5,5'));
    await session.receive({ type: 'change', page: 2, text: 'a 6,5' });
    expect(session.close()?.before).toBe(chapter('a 5,5'));
  });

  it('refuses text that would end the block, and sends the page again', async () => {
    const page = pageOf(chapter('a 1,2'));
    session.show(page);
    await session.receive({ type: 'change', page: 1, text: 'a\n```\nout' });
    expect(page.store.getContent()).toBe(chapter('a 1,2'));
    expect(last().page).toBe(2);
  });

  it('gives way to the text on a page without a block, and stays away while it is typed', () => {
    const page = pageOf('Words');
    session.show(page);
    expect(shown).toEqual([false]);
    page.store.updateContent(chapter('a 1,2'));
    expect(sent).toEqual([]);
    session.show({ ...page, images: [] });
    expect(sent).toEqual([]);
    session.show(pageOf(chapter('b 1,2')));
    expect(shown).toEqual([false, true]);
  });

  it('gives way on a line it can’t read, and does not come back while it is fixed', async () => {
    const page = pageOf(chapter('a ?'));
    session.show(page);
    await session.receive({ type: 'unreadable', page: 1, line: 1 });
    expect(shown).toEqual([true, false]);
    expect(onUnreadable).toHaveBeenCalledWith(1);
    page.store.updateContent(chapter('a 1,2'));
    expect(sent).toHaveLength(1);
  });

  it('gives only pictures it has listed', async () => {
    session.show(pageOf(chapter('a 1,2')));
    await session.receive({ type: 'want-image', href: '../SOURCE/text/secret.txt' });
    expect(sent).toHaveLength(1);
    await session.receive({ type: 'want-image', href: 'Images/a.png' });
    expect(sent[1]).toMatchObject({ type: 'image', href: 'Images/a.png', mediaType: 'image/png' });
  });

  it('ignores nonsense', async () => {
    session.show(pageOf(chapter('a 1,2')));
    for (const message of [null, 3, {}, { type: 'change', page: 1 }, { type: 'change', page: 7, text: 'x' }])
      await session.receive(message);
    expect(sent).toHaveLength(1);
    expect(session.close()).toBeNull();
  });
});

describe('extensionEditors', () => {
  const entry = { id: 'p', name: 'Picklet', block: 'picklet', scripts: ['e.js'], api: 1 };
  it('reads the editors an extension declares', () => {
    expect(extensionEditors('picklets', { editors: [entry] })).toEqual([
      { extension: 'picklets', id: 'p', name: 'Picklet', block: 'picklet', scripts: ['e.js'], styles: [] },
    ]);
  });
  it.each([
    ['none', undefined],
    ['a newer version', { ...entry, api: 2 }],
    ['no scripts', { ...entry, scripts: [] }],
    ['a file outside the extension', { ...entry, scripts: ['../other/e.js'] }],
    ['a label of two words', { ...entry, block: 'a b' }],
  ])('leaves out %s', (_name, declared) => {
    expect(extensionEditors('picklets', { editors: declared && [declared] })).toEqual([]);
  });
});

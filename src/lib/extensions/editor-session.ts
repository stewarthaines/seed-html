/**
 * What an extension's editor may see and change: one code block of the chapter
 * being shown, and the book's pictures. The app's half of the messages in
 * docs/EXTENSIONS.md; the frame itself is ExtensionEditor.svelte.
 *
 * Each page sent to the editor gets a number of its own, which every change
 * carries. The number leads to the chapter's open text store, not its id: ids
 * are reused after a delete, and `chapter01` exists in many books.
 */
import type { TextEditorStore } from '../stores/index.js';
import { findBlock, replaceBlock } from '../editor/fenced-block.js';

export interface EditorPage {
  /** The chapter's open text. */
  store: TextEditorStore;
  /** The book's page size, or null for a book without one. */
  size: { width: number; height: number } | null;
  /** The book's pictures, by manifest href. */
  images: { href: string; mediaType: string }[];
}

/** The app's look, so that the editor can match it. */
export interface EditorLook {
  dark: boolean;
  colors: Record<string, string>;
}

export type EditorMessage =
  | ({
      type: 'open';
      page: number;
      text: string;
      size: EditorPage['size'];
      images: EditorPage['images'];
    } & EditorLook)
  | { type: 'image'; href: string; mediaType: string; bytes: ArrayBuffer };

export interface EditorSessionDeps {
  /** The label of the block being edited. */
  block: string;
  send: (message: EditorMessage, transfer?: Transferable[]) => void;
  look: () => EditorLook;
  readImage: (href: string) => Promise<ArrayBuffer>;
  /** Is this still the open text of a chapter of this book? */
  isOpen: (store: TextEditorStore) => boolean;
  /** Whether the editor has something to show: false when the chapter has no block. */
  onShown: (shown: boolean) => void;
  /** The block's line, from 1, that the editor can't read. */
  onUnreadable: (line: number) => void;
  onDone: () => void;
}

/** A chapter's text before and after the editor had it, for one step of undo. */
export interface EditedText {
  store: TextEditorStore;
  before: string;
  after: string;
}

interface Opened {
  page: EditorPage;
  /** The chapter's text when the author came to this page. */
  before: string;
}

export class EditorSession {
  private opened = new Map<number, Opened>();
  private number = 0;
  private current: Opened | null = null;
  /** The chapter last asked for, shown or not. */
  private store: TextEditorStore | null = null;
  private stopWatching = () => {};
  /** The text this session last saw or wrote; anything else came from elsewhere. */
  private known = '';

  constructor(private deps: EditorSessionDeps) {}

  /**
   * Show a chapter's block, or nothing. A chapter that turned out to have no
   * block the editor can read is left to the author: the editor doesn't come
   * back over the text while they type.
   */
  show(page: EditorPage | null): void {
    if (page && this.store === page.store) {
      // The same chapter, with other pictures or another page size.
      if (this.current) this.current.page = page;
      this.sendPage();
      return;
    }
    this.leave();
    this.store = page?.store ?? null;
    if (!page) {
      this.deps.onShown(false);
      return;
    }
    this.open(page);
    if (!this.current) return;
    this.stopWatching = page.store.subscribe(({ content }) => {
      if (this.current && content !== this.known) this.open(this.current.page);
    });
  }

  private leave(): void {
    this.stopWatching();
    this.stopWatching = () => {};
    this.current = null;
  }

  /** Send the page again, after the app's look changed. */
  refresh(): void {
    if (this.current) this.sendPage();
  }

  private open(page: EditorPage): void {
    this.known = page.store.getContent();
    this.current = { page, before: this.known };
    this.sendPage();
  }

  private sendPage(): void {
    const { current } = this;
    if (!current) return;
    const block = findBlock(this.known, this.deps.block);
    if (block) {
      const { store, size, images } = current.page;
      // A change sent for an earlier showing of this chapter is out of date.
      for (const [number, { page }] of this.opened) {
        if (page.store === store) this.opened.delete(number);
      }
      this.opened.set(++this.number, current);
      this.deps.send({
        type: 'open',
        page: this.number,
        text: block.text,
        size,
        images,
        ...this.deps.look(),
      });
    }
    if (!block) this.leave();
    this.deps.onShown(!!block);
  }

  /** Act on a message from the editor. It is a book's code: trust none of it. */
  async receive(message: unknown): Promise<void> {
    const { type, page, text, line, href } = (message ?? {}) as Record<string, unknown>;
    if (type === 'done') {
      this.deps.onDone();
    } else if (type === 'change' && typeof text === 'string') {
      this.change(page as number, text);
    } else if (type === 'unreadable' && page === this.number && this.current) {
      this.leave();
      this.deps.onShown(false);
      this.deps.onUnreadable(typeof line === 'number' && line >= 1 ? Math.floor(line) : 1);
    } else if (type === 'want-image') {
      const image = this.current?.page.images.find(item => item.href === href);
      if (!image) return;
      try {
        const bytes = await this.deps.readImage(image.href);
        this.deps.send({ type: 'image', ...image, bytes }, [bytes]);
      } catch (error) {
        console.warn(`The editor's picture ${image.href} could not be read:`, error);
      }
    }
  }

  private change(number: number, text: string): void {
    const opened = this.opened.get(number);
    if (!opened) return;
    const { store } = opened.page;
    if (!this.deps.isOpen(store)) {
      this.opened.delete(number);
      return;
    }
    const isCurrent = opened === this.current;
    const result = replaceBlock(store.getContent(), this.deps.block, text);
    if (result === undefined) {
      console.warn('An editor sent text that would end its block early; it was not used.');
      if (isCurrent) this.sendPage();
      return;
    }
    if (isCurrent) this.known = result;
    store.updateContent(result);
  }

  /** Stop, and say what was done to the chapter being shown. */
  close(): EditedText | null {
    const { current, known } = this;
    this.leave();
    this.opened.clear();
    if (!current || current.before === known || !this.deps.isOpen(current.page.store)) return null;
    return { store: current.page.store, before: current.before, after: known };
  }
}

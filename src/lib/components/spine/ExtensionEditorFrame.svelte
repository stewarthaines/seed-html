<!--
  An extension's own editor, standing over the editor pane (docs/EXTENSIONS.md,
  process/PICKLETS_EXTENSION.md). It runs in a fenced frame made for one book;
  editor-session.ts decides what it may see and change. While the next chapter
  loads, the page before stays in view and can't be used.
-->
<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { t } from '$lib/i18n';
  import { themeStore } from '$lib/stores/theme.js';
  import type { TextEditorStore } from '$lib/stores/index.js';
  import type { ExtensionEditor } from '$lib/extensions/extension-editors.js';
  import {
    EditorSession,
    type EditedText,
    type EditorLook,
    type EditorPage,
  } from '$lib/extensions/editor-session.js';
  import { createFencedFrame, type FencedFrame } from '$lib/infrastructure/fenced-frame.js';
  import starterJs from '../../../assets/iframe/extension-editor.js?raw';

  interface Props {
    editor: ExtensionEditor;
    /** The chapter to work on; null shows the text pane beneath. */
    page: EditorPage | null;
    /** The chosen chapter is on its way, so `page` may still be the last one. */
    isLoading: boolean;
    /** Whether the editor is in view. */
    shown: boolean;
    /** Read one of the book's own files, by its path in the book. */
    readFile: (path: string) => Promise<string>;
    readImage: (href: string) => Promise<ArrayBuffer>;
    isOpen: (store: TextEditorStore) => boolean;
    onUnreadable: (line: number) => void;
    onFailed: () => void;
    onDone: () => void;
  }

  let {
    editor,
    page,
    isLoading,
    shown = $bindable(),
    readFile,
    readImage,
    isOpen,
    onUnreadable,
    onFailed,
    onDone,
  }: Props = $props();

  const READY_TIMEOUT_MS = 10000;

  /** The colours an editor is given, and the tokens they come from. */
  const COLORS = {
    background: '--color-bg-primary',
    panel: '--color-bg-secondary',
    text: '--color-text-primary',
    quietText: '--color-text-secondary',
    border: '--color-border-default',
    accent: '--color-interactive-primary',
    focus: '--color-border-focus',
  };

  let host = $state<HTMLElement>();
  let fenced: FencedFrame | null = null;
  let session = $state.raw<EditorSession | null>(null);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;

  function look(): EditorLook {
    const style = getComputedStyle(host!);
    const colors = Object.entries(COLORS).map(([name, token]) => [
      name,
      style.getPropertyValue(token).trim(),
    ]);
    return { dark: $themeStore.current === 'dark', colors: Object.fromEntries(colors) };
  }

  function fail(reason: unknown): void {
    if (destroyed) return;
    console.error(`The ${editor.name} editor stopped:`, reason);
    onFailed();
  }

  onMount(async () => {
    const read = (files: string[]) =>
      Promise.all(
        files.map(async name => ({
          name,
          text: await readFile(`SOURCE/extensions/${editor.extension}/${name}`),
        }))
      );
    try {
      const [styles, scripts] = await Promise.all([read(editor.styles), read(editor.scripts)]);
      if (destroyed) return;
      const frame = createFencedFrame({ title: 'Extension editor', script: starterJs }, () =>
        fail('it tried to leave its page')
      );
      fenced = frame;
      frame.element.title = editor.name;
      frame.port.onmessage = ({ data }) => {
        if (data?.type === 'failed') fail(data.message);
        else if (data?.type === 'ready') start(frame);
        else void session?.receive(data);
      };
      timeout = setTimeout(() => fail('it did not start'), READY_TIMEOUT_MS);
      host!.append(frame.element);
      frame.port.postMessage({ styles: styles.map(({ text }) => text), scripts });
    } catch (error) {
      fail(error);
    }
  });

  function start(frame: FencedFrame): void {
    clearTimeout(timeout);
    session ??= new EditorSession({
      block: editor.block,
      send: (message, transfer = []) => frame.port.postMessage(message, transfer),
      look,
      readImage,
      isOpen,
      onShown: value => (shown = value),
      onUnreadable,
      onDone,
    });
  }

  $effect(() => {
    if (!session || isLoading) return;
    const next = page;
    untrack(() => session!.show(next));
  });

  // The tokens change with the theme attribute, which may be set after the store.
  let theme = $themeStore.current;
  $effect(() => {
    if ($themeStore.current === theme) return;
    theme = $themeStore.current;
    void tick().then(() => session?.refresh());
  });

  /** Stop the editor, and give what it did to the chapter it was showing. */
  export function finish(): EditedText | null {
    return session?.close() ?? null;
  }

  onDestroy(() => {
    destroyed = true;
    clearTimeout(timeout);
    session?.close();
    fenced?.close();
    shown = false;
  });
</script>

<div
  bind:this={host}
  class="extension-editor"
  class:shown
  inert={!shown || isLoading}
  aria-busy={isLoading}
  role="region"
  aria-label={$t('{name} editor', { name: editor.name })}
></div>

<style>
  .extension-editor {
    position: absolute;
    inset: 0;
    visibility: hidden;
    background: var(--color-bg-primary);
  }

  .extension-editor.shown {
    visibility: visible;
  }

  .extension-editor :global(iframe) {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    border: 0;
  }
</style>

<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '$lib/i18n';
  import type { TextEditorStore } from '../../stores/index.js';
  import './outline-editor.css';

  // Props interface matching API specification
  let {
    editorStore,
    placeholder = '',
    onContentChanged,
    onLeave,
  }: {
    editorStore: TextEditorStore;
    placeholder?: string;
    onContentChanged?: (detail: { editorId: string; timestamp: number; isEmpty: boolean }) => void;
    /** Text typed too late for the store: the editor closed before its debounce fired. */
    onLeave?: (content: string) => void;
  } = $props();

  // Debouncing timer for content updates
  let debounceTimer: ReturnType<typeof setTimeout>;
  let waiting: string | null = null;

  // Subscribe to store for textarea synchronization
  const currentContent = $derived($editorStore.content);

  function handleTextareaInput(event: Event) {
    const target = event.target as HTMLTextAreaElement;

    // Clear existing timer
    clearTimeout(debounceTimer);
    waiting = target.value;

    // Debounce content updates (300ms per API specification)
    debounceTimer = setTimeout(() => {
      waiting = null;
      editorStore.updateContent(target.value);

      // Emit lightweight event without content duplication
      onContentChanged?.({
        editorId: 'outline-nav',
        timestamp: Date.now(),
        isEmpty: target.value.trim() === '',
      });
    }, 300);
  }

  onDestroy(() => {
    clearTimeout(debounceTimer);
    if (waiting !== null) onLeave?.(waiting);
  });
</script>

<div class="outline-editor">
  <textarea
    class="outline-editor__textarea"
    value={currentContent}
    {placeholder}
    oninput={handleTextareaInput}
    aria-label={$t('Navigation content editor')}
    aria-describedby="editor-help"
    spellcheck="false"
    aria-multiline="true"
  ></textarea>

  <!-- Hidden help text for screen readers -->
  <div id="editor-help" class="sr-only">
    {$t(
      'Plain text navigation; leave empty to auto-generate from chapter titles. Press Ctrl+Enter (Cmd+Enter on Mac) to save.'
    )}
  </div>
</div>

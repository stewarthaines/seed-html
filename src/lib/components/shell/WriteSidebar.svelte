<!--
  WriteSidebar — the chapter column beside the editor: a header with the
  collapse toggle, the Chapters (or Pages) heading that opens the Contents
  view, the search toggle and the append button; then the chapter list the
  app passes in, or the search results while a search is open with a query
  (process/CHAPTER_SEARCH.md). Collapsed, it is a 48px rail with the toggle,
  the append button and the search toggle.
-->
<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { t } from '../../i18n';
  import { CaretLeft, CaretRight, Plus, MagnifyingGlass, X } from 'phosphor-svelte';
  import { chapterSearch } from '../../search/chapter-search-store.svelte';
  import { isSearchableQuery, SEARCH_RESULT_LIMIT } from '../../search/chapter-search';
  import ChapterSearchResults from '../search/ChapterSearchResults.svelte';

  let {
    isExpanded = true,
    readOnly = false,
    canSearch = true,
    label,
    count = 0,
    onToggle,
    onOpenContents,
    onAppend,
    children,
  }: {
    isExpanded?: boolean;
    readOnly?: boolean;
    /** False for a book with no chapter sources (a read-only EPUB). */
    canSearch?: boolean;
    /** "Chapters" for reflowable books, "Pages" for fixed layout. */
    label: string;
    count?: number;
    onToggle: () => void;
    onOpenContents: () => void;
    onAppend: () => void;
    children?: Snippet;
  } = $props();

  let searchButton = $state<HTMLButtonElement>();
  let searchInput = $state<HTMLInputElement>();
  let resultsList = $state<ReturnType<typeof ChapterSearchResults>>();

  const searchOpen = $derived(canSearch && chapterSearch.open);
  const showResults = $derived(
    searchOpen && isSearchableQuery(chapterSearch.query) && chapterSearch.result !== null
  );

  async function toggleSearch() {
    if (searchOpen && isExpanded) {
      closeSearch();
      return;
    }
    if (!isExpanded) onToggle();
    chapterSearch.setOpen(true);
    await tick();
    searchInput?.focus();
  }

  function closeSearch() {
    chapterSearch.setOpen(false);
    searchButton?.focus();
  }

  function onSearchKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (chapterSearch.query) chapterSearch.clear();
      else closeSearch();
    } else if (event.key === 'ArrowDown' && showResults) {
      event.preventDefault();
      resultsList?.focusList();
    }
  }

  function clearSearch() {
    chapterSearch.clear();
    searchInput?.focus();
  }

  // Cmd+G / Shift+Cmd+G (Ctrl elsewhere) step through hits while the search
  // has results; otherwise the browser keeps the keys.
  function onWindowKeydown(event: KeyboardEvent) {
    if (!showResults || event.altKey || !(event.metaKey || event.ctrlKey)) return;
    if (event.key.toLowerCase() !== 'g') return;
    const hit = chapterSearch.neighbour(event.shiftKey ? -1 : 1);
    if (!hit) return;
    event.preventDefault();
    chapterSearch.openHit(hit);
  }

  function openRef(ref: { chapterId: string; ordinal: number }) {
    const hit = chapterSearch.hitFor(ref);
    if (hit) chapterSearch.openHit(hit);
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

<aside class="write-sidebar" class:collapsed={!isExpanded} aria-label={label}>
  <div class="header">
    <button
      type="button"
      class="btn btn-icon btn-icon-lg toggle"
      onclick={onToggle}
      aria-expanded={isExpanded}
      aria-label={$t('Toggle sidebar')}
    >
      {#if isExpanded}<CaretLeft size={16} aria-hidden="true" />{:else}<CaretRight
          size={16}
          aria-hidden="true"
        />{/if}
    </button>
    {#if isExpanded}
      <button
        type="button"
        class="heading"
        onclick={onOpenContents}
        title={$t('Manage chapter order')}
        data-testid="nav-chapters"
      >
        {label}
        <span class="count">[ {count} ]</span>
      </button>
    {/if}
    {#if !readOnly}
      <button
        type="button"
        class="btn btn-icon btn-icon-lg append"
        onclick={onAppend}
        aria-label={$t('Append Item')}
        title={$t('Append Item')}
      >
        <Plus size={14} aria-hidden="true" />
      </button>
    {/if}
    {#if canSearch}
      <button
        type="button"
        class="btn btn-icon btn-icon-lg search-toggle"
        bind:this={searchButton}
        onclick={toggleSearch}
        aria-expanded={searchOpen && isExpanded}
        aria-controls={searchOpen && isExpanded ? 'chapter-search-row' : undefined}
        aria-label={$t('Search')}
        title={$t('Search')}
        data-testid="chapter-search-toggle"
      >
        <MagnifyingGlass size={14} aria-hidden="true" />
      </button>
    {/if}
  </div>
  {#if searchOpen && isExpanded}
    <div class="search-row" id="chapter-search-row" role="search">
      <input
        bind:this={searchInput}
        class="search-input"
        type="text"
        dir="auto"
        autocomplete="off"
        spellcheck="false"
        value={chapterSearch.query}
        oninput={e => chapterSearch.setQuery(e.currentTarget.value)}
        onkeydown={onSearchKeydown}
        placeholder={$t('Search')}
        aria-label={$t('Search')}
        data-testid="chapter-search-input"
      />
      {#if chapterSearch.query}
        <button
          type="button"
          class="btn btn-icon clear"
          onclick={clearSearch}
          aria-label={$t('Clear search')}
          title={$t('Clear search')}
        >
          <X size={14} aria-hidden="true" />
        </button>
      {/if}
    </div>
  {/if}
  <div class="list">
    {#if showResults && isExpanded && chapterSearch.result}
      <ChapterSearchResults
        bind:this={resultsList}
        result={chapterSearch.result}
        current={chapterSearch.current}
        limit={SEARCH_RESULT_LIMIT}
        onOpen={openRef}
        onEscape={() => searchInput?.focus()}
      />
    {:else}
      {@render children?.()}
    {/if}
  </div>
</aside>

<style>
  .write-sidebar {
    display: flex;
    flex-direction: column;
    block-size: 100%;
    min-block-size: 0;
    background: var(--color-sidebar-bg);
    border-inline-end: 1px solid var(--color-border-default);
    overflow: hidden;
  }

  .header {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    min-block-size: var(--touch-target-min);
    background: var(--color-bg-tertiary);
  }

  .collapsed .header {
    flex-direction: column;
  }

  .header .btn {
    border-radius: 0;
    inline-size: var(--touch-target-min);
    min-block-size: var(--touch-target-min);
  }

  .heading {
    flex: 1;
    min-inline-size: 0;
    border: 0;
    background: transparent;
    padding-inline: var(--space-2);
    min-block-size: var(--touch-target-min);
    text-align: start;
    font: inherit;
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    white-space: nowrap;
    cursor: pointer;
  }

  .heading:hover {
    background: var(--color-hover-accent);
    color: var(--color-on-accent);
  }

  .heading:focus-visible {
    outline: var(--focus-ring-width) var(--focus-ring-style) var(--color-focus);
    outline-offset: calc(-1 * var(--focus-ring-width));
  }

  .count {
    margin-inline-start: var(--space-2);
    color: var(--color-text-secondary);
  }

  .heading:hover .count {
    color: inherit;
  }

  .search-row {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    background: var(--color-bg-tertiary);
    border-block-start: 1px solid var(--color-border-subtle);
  }

  .search-input {
    flex: 1;
    min-inline-size: 0;
    padding-block: var(--space-1);
    padding-inline: var(--space-2);
    border: 1px solid var(--color-input-border);
    border-radius: var(--radius-input);
    background: var(--color-input-bg);
    color: var(--color-input-text);
    font: inherit;
    font-size: var(--input-text-size);
  }

  .search-input::placeholder {
    color: var(--color-input-placeholder);
  }

  .search-input:focus-visible {
    outline: var(--focus-ring-width) var(--focus-ring-style) var(--color-focus);
    outline-offset: 0;
    border-color: var(--color-input-border-focus);
  }

  .search-row .clear {
    flex-shrink: 0;
  }

  .list {
    flex: 1;
    min-block-size: 0;
    overflow-y: auto;
    overflow-x: hidden;
    background: var(--color-bg-secondary);
  }
</style>

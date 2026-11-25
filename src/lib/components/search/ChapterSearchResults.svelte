<!--
  ChapterSearchResults — the Write sidebar's search hits, grouped under a
  heading per chapter (process/CHAPTER_SEARCH.md). One tab stop: the current
  hit (or the first) takes focus; Up/Down move between hits; Enter or click
  opens one; Escape hands focus back to the search field.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '../../i18n';
  import type { SearchResult } from '../../search/chapter-search';
  import type { SearchHitRef } from '../../search/chapter-search-store.svelte';

  let {
    result,
    current = null,
    limit,
    onOpen,
    onEscape,
  }: {
    result: SearchResult;
    current?: SearchHitRef | null;
    /** The cap on listed hits, for the cut-short notice. */
    limit: number;
    onOpen: (ref: SearchHitRef) => void;
    onEscape: () => void;
  } = $props();

  let container = $state<HTMLElement>();

  const listed = $derived(result.groups.reduce((n, g) => n + g.matches.length, 0));
  const announcement = $derived(
    listed === 0
      ? $t('No matches.')
      : result.truncated
        ? $t('Showing the first {count} matches.', { count: limit })
        : matchCount(listed)
  );

  function matchCount(count: number): string {
    return count === 1 ? $t('1 match') : $t('{count} matches', { count });
  }

  /** The hit that holds the single tab stop. */
  const tabStop = $derived.by((): SearchHitRef | null => {
    if (current && result.groups.some(g => g.id === current.chapterId)) return current;
    const first = result.groups[0];
    return first ? { chapterId: first.id, ordinal: 0 } : null;
  });

  function isRef(ref: SearchHitRef | null, chapterId: string, ordinal: number): boolean {
    return ref?.chapterId === chapterId && ref.ordinal === ordinal;
  }

  function hitButtons(): HTMLButtonElement[] {
    return [...(container?.querySelectorAll<HTMLButtonElement>('button.hit') ?? [])];
  }

  /** Move focus into the list, at the current hit or the first. */
  export function focusList(): void {
    const buttons = hitButtons();
    (buttons.find(b => b.tabIndex === 0) ?? buttons[0])?.focus();
  }

  function onHitKeydown(event: KeyboardEvent): void {
    const buttons = hitButtons();
    const index = buttons.indexOf(event.currentTarget as HTMLButtonElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = Math.min(index + 1, buttons.length - 1);
    else if (event.key === 'ArrowUp') next = Math.max(index - 1, 0);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape();
      return;
    }
    if (next === -1) return;
    event.preventDefault();
    buttons[next]?.focus();
  }

  // Keep the current hit in view when it changes from outside (Cmd+G).
  $effect(() => {
    const ref = current;
    if (!ref || !container) return;
    void tick().then(() => {
      container
        ?.querySelector(
          `button.hit[data-chapter="${CSS.escape(ref.chapterId)}"][data-ordinal="${ref.ordinal}"]`
        )
        ?.scrollIntoView({ block: 'nearest' });
    });
  });
</script>

<div class="results" bind:this={container}>
  <p class="sr-only" aria-live="polite">{announcement}</p>
  {#if listed === 0}
    <p class="notice">{$t('No matches.')}</p>
  {:else}
    <ul class="groups" aria-label={$t('Search results')}>
      {#each result.groups as group (group.id)}
        <li class="group">
          <h3 class="group-heading" id="search-group-{group.id}">
            <span class="chapter-id">{group.id}</span>
            <span class="count" aria-label={matchCount(group.count)}>[ {group.count} ]</span>
          </h3>
          <ul class="hits" aria-labelledby="search-group-{group.id}">
            {#each group.matches as hit, ordinal (ordinal)}
              <li>
                <button
                  type="button"
                  class="hit"
                  class:current={isRef(current, group.id, ordinal)}
                  aria-current={isRef(current, group.id, ordinal) ? 'true' : undefined}
                  tabindex={isRef(tabStop, group.id, ordinal) ? 0 : -1}
                  data-chapter={group.id}
                  data-ordinal={ordinal}
                  onclick={() => onOpen({ chapterId: group.id, ordinal })}
                  onkeydown={onHitKeydown}
                >
                  <span class="context" dir="auto"
                    >{hit.before}<mark>{hit.match}</mark>{hit.after}</span
                  >
                </button>
              </li>
            {/each}
          </ul>
        </li>
      {/each}
    </ul>
    {#if result.truncated}
      <p class="notice">{$t('Showing the first {count} matches.', { count: limit })}</p>
    {/if}
  {/if}
</div>

<style>
  .results {
    display: flex;
    flex-direction: column;
  }

  .groups,
  .hits {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .group-heading {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin: 0;
    padding-block: var(--space-1);
    padding-inline: var(--space-2);
    font-size: var(--text-xs);
    font-weight: var(--font-semibold);
    color: var(--color-text-secondary);
    background: var(--color-bg-tertiary);
    border-block-start: 1px solid var(--color-border-subtle);
  }

  .chapter-id {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count {
    font-weight: var(--font-normal);
  }

  .hit {
    display: block;
    inline-size: 100%;
    min-block-size: var(--touch-target-min);
    padding-block: var(--space-1);
    padding-inline: var(--space-3) var(--space-2);
    border: 0;
    background: transparent;
    color: var(--color-text-primary);
    font: inherit;
    font-size: var(--text-sm);
    line-height: var(--leading-tight);
    text-align: start;
    cursor: pointer;
  }

  .context {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  mark {
    background: var(--color-warning-bg);
    color: inherit;
    font-weight: var(--font-semibold);
  }

  .hit:hover:not(.current) {
    background: var(--color-hover-accent);
    color: var(--color-on-accent);
  }

  .hit:hover:not(.current) mark {
    background: transparent;
    text-decoration: underline;
  }

  .hit.current {
    background: var(--color-bg-primary);
    box-shadow: inset 3px 0 0 var(--color-accent);
  }

  .hit:focus-visible {
    outline: var(--focus-ring-width) var(--focus-ring-style) var(--color-focus);
    outline-offset: calc(-1 * var(--focus-ring-width));
  }

  .notice {
    margin: 0;
    padding: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }
</style>

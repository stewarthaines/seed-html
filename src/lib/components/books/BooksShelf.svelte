<script lang="ts">
  import { t } from '../../i18n';
  import BookCover from './BookCover.svelte';
  import BookMenu from './BookMenu.svelte';
  import { filterBooks } from './filter-books';

  interface Book {
    id: string;
    title: string;
    author?: string;
    lastModified: Date;
    coverUrl: string | null;
    readOnly?: boolean;
    hasError?: boolean;
    /** The listed destinations that hold this book, by name. */
    on?: { destination: string; newer: boolean }[];
    /** Only on a destination: the card offers Get it instead of Open. */
    thereOnly?: boolean;
    link?: string;
    readerLink?: string;
  }

  let {
    books,
    currentBookId,
    isLoading,
    onOpen,
    onDuplicate,
    onDelete,
    onGet,
    onUpdate,
    onCopy,
    fetching = [],
  }: {
    books: Book[];
    currentBookId: string | null;
    isLoading: boolean;
    onOpen: (id: string) => void;
    onDuplicate: (id: string) => void;
    onDelete: (id: string) => void;
    /** Get a book that is only on a destination. */
    onGet?: (id: string) => void;
    /** Update a book here from the destination holding a newer copy. */
    onUpdate?: (id: string, destination: string) => void;
    onCopy?: (text: string) => void;
    /** Books being fetched from a destination; their Get it or Update waits. */
    fetching?: string[];
  } = $props();

  // Copied verbatim from WorkspaceItem.svelte's getRelativeTime so no new
  // translations are needed for these relative-time strings.
  function getRelativeTime(date: Date): string {
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);

    if (hours < 1) {
      return $t('Just now');
    } else if (hours < 24) {
      return $t('{count}h ago', { count: hours });
    } else if (days === 1) {
      return $t('1 day ago');
    } else if (days < 7) {
      return $t('{count} days ago', { count: days });
    } else {
      return $t('{count}w ago', { count: Math.floor(days / 7) });
    }
  }

  // Author and relative time, joined with ' · '; author is omitted when absent.
  function secondaryLine(book: Book): string {
    return [book.author, getRelativeTime(book.lastModified)]
      .filter((part): part is string => Boolean(part))
      .join(' · ');
  }

  function menuItems(book: Book): { id: string; label: string; danger?: boolean }[] {
    const links = [
      ...(book.link ? [{ id: 'copy-link', label: $t('Copy link') }] : []),
      ...(book.readerLink ? [{ id: 'copy-reader-link', label: $t('Copy reader link') }] : []),
    ];
    if (book.thereOnly) return [{ id: 'get', label: $t('Get it') }, ...links];
    const updates = (book.on ?? [])
      .filter(place => place.newer)
      .map(place => ({
        id: `update:${place.destination}`,
        label: $t('Update from {destination}', { destination: place.destination }),
      }));
    return [
      { id: 'open', label: $t('Open') },
      ...updates,
      { id: 'duplicate', label: $t('Duplicate') },
      ...links,
      { id: 'delete', label: $t('Delete…'), danger: true },
    ];
  }

  // Narrow the shelf by title or author (filter-books.ts).
  let query = $state('');
  const shownBooks = $derived(filterBooks(books, query));

  function handleFilterKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      query = '';
    }
  }

  function handleMenuSelect(book: Book, actionId: string) {
    if (actionId === 'open') onOpen(book.id);
    else if (actionId === 'get') onGet?.(book.id);
    else if (actionId.startsWith('update:')) onUpdate?.(book.id, actionId.slice(7));
    else if (actionId === 'duplicate') onDuplicate(book.id);
    else if (actionId === 'delete') onDelete(book.id);
    else if (actionId === 'copy-link' && book.link) onCopy?.(book.link);
    else if (actionId === 'copy-reader-link' && book.readerLink) onCopy?.(book.readerLink);
  }
</script>

<div class="shelf-head">
  <p class="label">{$t('Your books')}</p>
  {#if !isLoading && books.length > 0}
    <input
      type="search"
      class="input shelf-filter"
      bind:value={query}
      onkeydown={handleFilterKeydown}
      placeholder={$t('Filter by title or author')}
      aria-label={$t('Filter by title or author')}
      data-testid="books-filter"
    />
  {/if}
</div>

{#if isLoading}
  <div class="books-grid">
    {#each [0, 1, 2, 3] as skeletonIndex (skeletonIndex)}
      <div class="book-skeleton"></div>
    {/each}
  </div>
{:else if books.length === 0}
  <p class="books-empty">{$t('No books yet.')}</p>
{:else if shownBooks.length === 0}
  <p class="books-empty" role="status">{$t('No books match “{query}”.', { query })}</p>
{:else}
  <div class="books-grid">
    {#each shownBooks as book (book.id)}
      <article class="book">
        <button
          type="button"
          class="book-open"
          class:current={book.id === currentBookId}
          onclick={() => (book.thereOnly ? onGet?.(book.id) : onOpen(book.id))}
          aria-label={book.thereOnly
            ? $t('Get {title}', { title: book.title })
            : $t('Open {title}', { title: book.title })}
        >
          <BookCover title={book.title} coverUrl={book.coverUrl} />
        </button>

        <div class="book-row">
          <p class="book-title">{book.title}</p>
          <BookMenu
            label={$t('More actions for {title}', { title: book.title })}
            items={menuItems(book)}
            onSelect={actionId => handleMenuSelect(book, actionId)}
            visible={book.id === currentBookId}
          />
        </div>

        <p class="book-secondary">
          <span>{secondaryLine(book)}</span>
          {#if book.readOnly}
            <span class="book-tag">{$t('Read-only')}</span>
          {/if}
          {#if book.hasError}
            <span class="book-error">{$t('Error')}</span>
          {/if}
          {#each book.on ?? [] as place (place.destination)}
            {#if place.newer}
              <span class="book-tag newer"
                >{$t('Newer copy on {destination}', { destination: place.destination })}</span
              >
            {:else}
              <span>{$t('On {destination}', { destination: place.destination })}</span>
            {/if}
          {/each}
        </p>
        {#if book.thereOnly}
          {@const busy = fetching.includes(book.id)}
          <button
            type="button"
            class="btn btn-secondary btn-sm get"
            aria-disabled={busy}
            onclick={() => !busy && onGet?.(book.id)}
          >
            {busy ? $t('Getting…') : $t('Get it')}
          </button>
        {:else}
          {#each (book.on ?? []).filter(place => place.newer) as place (place.destination)}
            {@const busy = fetching.includes(book.id)}
            <button
              type="button"
              class="btn btn-secondary btn-sm get"
              aria-disabled={busy}
              onclick={() => !busy && onUpdate?.(book.id, place.destination)}
            >
              {busy
                ? $t('Getting the newer copy…')
                : $t('Update from {destination}', { destination: place.destination })}
            </button>
          {/each}
        {/if}
      </article>
    {/each}
  </div>
{/if}

<!-- Says a download has started; the button keeps focus but changes quietly. -->
<p class="sr-only" role="status">
  {#each books.filter(book => fetching.includes(book.id)) as book (book.id)}
    {book.thereOnly ? $t('Getting…') : $t('Getting the newer copy…')}
  {/each}
</p>

<style>
  .shelf-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    margin-block-end: var(--space-4);
  }

  .shelf-filter {
    inline-size: auto;
    flex: 0 1 16rem;
    min-inline-size: 0;
  }

  /* Phone: the filter takes its own full-width line under the heading. */
  @media (max-width: 480px) {
    .shelf-filter {
      flex-basis: 100%;
    }
  }

  .label {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--font-bold);
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--color-text-secondary);
  }

  .books-empty {
    margin: 0;
    padding-block-start: var(--space-4);
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .books-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-8) var(--space-8);
    border-block-start: 1px solid var(--color-border-subtle);
    padding-block-start: var(--space-6);
  }

  @media (max-width: 1100px) {
    .books-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 800px) {
    .books-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  /* Phone: two covers across, a tighter gutter. */
  @media (max-width: 480px) {
    .books-grid {
      gap: var(--space-6) var(--space-4);
    }
  }

  .book-skeleton {
    aspect-ratio: 2 / 3;
    background-color: var(--color-bg-secondary);
    border-radius: var(--radius-sm);
  }

  .book {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .book-open {
    display: block;
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
    border-radius: var(--radius-sm);
  }

  .book-open.current {
    outline: 3px solid var(--color-interactive-primary);
    outline-offset: 3px;
  }

  .book-open:focus-visible {
    outline: 3px solid var(--color-focus-ring);
    outline-offset: 3px;
  }

  .book-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .book-title {
    margin: 0;
    min-width: 0;
    font-size: var(--text-sm);
    font-weight: var(--font-bold);
    color: var(--color-text-primary);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .book-secondary {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--color-text-secondary);
  }

  .book-tag {
    padding-inline: var(--space-1);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-xs);
    color: var(--color-text-secondary);
  }

  .book-error {
    color: var(--color-error-text);
  }

  .book-tag.newer {
    border-color: var(--color-warning-text);
    color: var(--color-warning-text);
  }

  .get {
    align-self: flex-start;
  }

  /* Fetching: stays focusable (aria-disabled, not disabled) so focus isn't lost. */
  .get[aria-disabled='true'] {
    opacity: 0.5;
    cursor: progress;
  }

  /* Reveal a book's menu trigger when its card is hovered or has focus within,
     even when it isn't the current book (BookMenu itself keeps the trigger
     visible unconditionally for the current book via its `visible` prop). */
  :global(.book:hover .book-menu .book-menu-trigger),
  :global(.book:focus-within .book-menu .book-menu-trigger) {
    opacity: 1;
    pointer-events: auto;
  }
</style>

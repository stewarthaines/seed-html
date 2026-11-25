<!-- Sidebar-width frame around ChapterSearchResults for its stories. -->
<script lang="ts">
  import ChapterSearchResults from '../../lib/components/search/ChapterSearchResults.svelte';
  import { searchChapters, SEARCH_RESULT_LIMIT } from '../../lib/search/chapter-search';
  import type { SearchHitRef } from '../../lib/search/chapter-search-store.svelte';

  let {
    chapters,
    query,
    limit = SEARCH_RESULT_LIMIT,
  }: { chapters: { id: string; text: string }[]; query: string; limit?: number } = $props();

  let current = $state<SearchHitRef | null>(null);
  const result = $derived(searchChapters(chapters, query, limit));
</script>

<div class="frame">
  <ChapterSearchResults
    {result}
    {current}
    {limit}
    onOpen={ref => (current = ref)}
    onEscape={() => {}}
  />
</div>

<style>
  .frame {
    inline-size: 260px;
    block-size: 480px;
    overflow-y: auto;
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border-default);
  }
</style>

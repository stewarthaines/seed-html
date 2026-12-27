<!--
  Asks whether a held book's scripts may run (process/SCRIPT_EXPOSURE.md).
  Shown above a preview, or on Share, when something was held back.
-->
<script lang="ts">
  import { t } from '$lib/i18n';

  let { onRun, pdf = false }: { onRun: () => void; pdf?: boolean } = $props();
</script>

<div class="script-question">
  <p role="status">
    {$t(
      'This book has scripts that are new to this browser. They could read your other books and storage sign-ins.'
    )}
    {#if pdf}
      {$t('A PDF is made without them.')}
    {/if}
  </p>
  <button type="button" class="btn btn-secondary" onclick={onRun}>{$t('Run scripts')}</button>
</div>

<style>
  .script-question {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-2) var(--space-4);
    background-color: var(--color-warning-surface, var(--color-bg-tertiary));
    color: var(--color-warning, var(--color-text-primary));
    border-block-end: 1px solid var(--color-warning, var(--color-border-default));
    font-size: var(--text-sm);
  }

  p {
    margin: 0;
    flex: 1 1 20ch;
  }
</style>

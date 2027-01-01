<script lang="ts">
  import type { ExtensionInfo } from '../../extensions/types.js';
  import type { ExtensionManager } from '../../extensions/extension-manager.js';
  import { t } from '../../i18n';
  import { ArrowSquareOut } from 'phosphor-svelte';

  interface Props {
    extension: ExtensionInfo;
    workspaceId: string;
    /** Read-only book: the licence and removal are locked. */
    readOnly?: boolean;
    extensionManager: ExtensionManager;
    onRemove: () => void;
    /** Replace the book's copy with the server's. Development builds only. */
    onUpdate?: () => void;
    /** The extension being updated, if any: every Update button waits for it. */
    updatingId?: string | null;
  }

  const {
    extension,
    workspaceId,
    readOnly = false,
    extensionManager,
    onRemove,
    onUpdate,
    updatingId = null,
  }: Props = $props();

  // State
  let showLicense = $state(false);
  let licenseText = $state('');
  let isLoading = $state(false);
  // Inline delete-confirm: Remove swaps to a "Confirm delete?" + Yes/No prompt.
  let confirming = $state(false);

  // Derived state for license preview (first line)
  const licensePreview = $derived.by(() => {
    if (!licenseText || !licenseText.trim()) return '';
    const firstLine = licenseText.split('\n')[0].trim();
    return firstLine.length > 60 ? firstLine.substring(0, 57) + '...' : firstLine;
  });

  // Debounced save function
  let saveTimeout: ReturnType<typeof setTimeout> | null = null;

  // Load license text when component mounts or extension changes
  $effect(() => {
    if (workspaceId && extension.name) {
      loadLicenseText();
    }
  });

  async function loadLicenseText(): Promise<void> {
    try {
      isLoading = true;
      licenseText = await extensionManager.getExtensionLicense(workspaceId, extension.name);
    } catch (error) {
      console.error('Failed to load license text:', error);
      licenseText = '';
    } finally {
      isLoading = false;
    }
  }

  function toggleLicense(): void {
    showLicense = !showLicense;
  }

  function handleLicenseChange(): void {
    if (readOnly) return;

    // Clear existing timeout
    if (saveTimeout) {
      clearTimeout(saveTimeout);
    }

    // Set new debounced save
    saveTimeout = setTimeout(() => {
      saveLicenseText();
    }, 500);
  }

  async function saveLicenseText(): Promise<void> {
    try {
      await extensionManager.saveExtensionLicense(workspaceId, extension.name, licenseText);
    } catch (error) {
      console.error('Failed to save license text:', error);
    }
  }

  // Cleanup timeout on unmount
  $effect(() => {
    return () => {
      if (saveTimeout) {
        clearTimeout(saveTimeout);
      }
    };
  });
</script>

<li class="extension-item">
  <div class="extension-header">
    <span class="extension-name">
      {extension.name}
      {#if extension.url}
        <a
          class="btn btn-icon btn-icon-sm extension-link"
          href={extension.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={$t('{name} website', { name: extension.name })}
          title={$t('{name} website', { name: extension.name })}
        >
          <ArrowSquareOut size={14} aria-hidden="true" />
        </a>
      {/if}
    </span>
    <div class="extension-actions">
      {#if (import.meta.env.DEV || import.meta.env.STAGING) && onUpdate}
        <!-- Never in a released build, so not translated. -->
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          onclick={onUpdate}
          disabled={updatingId !== null || readOnly}
          aria-label={`Update ${extension.name}`}
          title="Replaces this book's copy, including changes made to it here"
        >
          {updatingId === extension.name ? 'Updating…' : 'Update'}
        </button>
      {/if}
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        onclick={toggleLicense}
        disabled={isLoading}
      >
        {$t('License')}
      </button>
      {#if confirming}
        <span class="delete-confirm">
          <span class="delete-confirm-label">{$t('Confirm delete?')}</span>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            onclick={() => {
              onRemove();
              confirming = false;
            }}
          >
            {$t('Yes')}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            onclick={() => (confirming = false)}
          >
            {$t('No')}
          </button>
        </span>
      {:else}
        <button
          type="button"
          class="btn btn-danger btn-sm"
          onclick={() => (confirming = true)}
          disabled={readOnly}
        >
          {$t('Remove')}
        </button>
      {/if}
    </div>
  </div>

  {#if licensePreview}
    <div class="license-preview">
      <span class="license-preview-text">{licensePreview}</span>
    </div>
  {/if}

  {#if showLicense}
    <div class="license-section">
      <textarea
        class="license-textarea"
        placeholder={$t('Paste {name} license text here', { name: extension.name })}
        readonly={readOnly}
        bind:value={licenseText}
        oninput={handleLicenseChange}
        disabled={isLoading}
      ></textarea>
    </div>
  {/if}
</li>

<style>
  .extension-item {
    border: 1px solid var(--color-border-default);
    border-radius: 0.25rem;
    margin-bottom: 0.5rem;
    background: var(--color-bg-primary);
    overflow: hidden;
  }

  .extension-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.75rem;
  }

  .extension-name {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-weight: 500;
    color: var(--color-text-primary);
  }

  .extension-link {
    color: var(--color-text-secondary);
  }

  .extension-actions {
    display: flex;
    gap: 0.5rem;
  }

  .delete-confirm {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
  }

  .license-preview {
    padding: 0.5rem 0.75rem 0 0.75rem;
    border-bottom: 1px solid var(--color-border-subtle, #e9ecef);
  }

  .license-preview-text {
    font-size: 0.75rem;
    color: var(--color-text-secondary);
    font-style: italic;
    line-height: 1.3;
  }

  .license-section {
    border-top: 1px solid var(--color-border-default);
    padding: 0.75rem;
    background: var(--color-bg-secondary, #f8f9fa);
  }

  .license-textarea {
    width: 100%;
    min-height: 120px;
    padding: 0.5rem;
    border: 1px solid var(--color-border-default);
    border-radius: 0.25rem;
    font-family: var(--font-mono, monospace);
    font-size: 0.875rem;
    line-height: 1.4;
    resize: vertical;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
  }

  .license-textarea:focus {
    outline: 2px solid var(--color-focus);
    outline-offset: 2px;
    border-color: var(--color-focus);
  }

  .license-textarea:read-only {
    background: var(--color-bg-tertiary, #f1f3f4);
    cursor: not-allowed;
  }

  .license-textarea:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Responsive adjustments */
  @media (max-width: 640px) {
    .extension-header {
      flex-direction: column;
      align-items: flex-start;
      gap: 0.5rem;
    }

    .extension-actions {
      align-self: stretch;
      justify-content: flex-end;
    }
  }
</style>

<!--
  Generator Panel

  Reveals in the spine editor (like the audio-clip inserter) so the user can run a
  Generator and insert its produced source text at the caret, or, for a generator
  with a `target`, replace the contents of that stylesheet. Picks a generator,
  renders its `options` as a small form, runs it, and calls `onInsert` or `onApply`
  with the result. Decoupled from storage/the engine via the GeneratorRunner contract.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '$lib/i18n';
  import type { GeneratorRunner, InstalledGenerator } from '$lib/generators/generator-store.js';
  import type { GeneratorOption } from '$lib/extensions/extension-catalog.js';

  let {
    runner,
    generators,
    onInsert,
    onApply,
  }: {
    runner: GeneratorRunner;
    /** The runner's generators that suit the open files. */
    generators: InstalledGenerator[];
    onInsert: (text: string) => void;
    /** Replace the contents of the stylesheet with this manifest href. */
    onApply: (target: string, text: string) => Promise<void>;
  } = $props();

  // Empty until the user picks; `selected` falls back to the first generator, so the
  // panel works before any explicit choice (and across generator-list changes).
  let selectedId = $state('');
  const selected = $derived(
    generators.find(g => g.manifest.id === selectedId) ?? generators[0] ?? null
  );

  // Current option values for the selected generator (defaults overlaid with the
  // last-used values, loaded lazily when the selection changes).
  let values = $state<Record<string, unknown>>({});
  let busy = $state(false);
  let error = $state<string | null>(null);
  // Transient "Copied" feedback for the Copy action.
  let copied = $state(false);
  let runButton: HTMLButtonElement | undefined = $state();
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  function fallbackFor(opt: GeneratorOption): unknown {
    if (opt.type === 'boolean') return false;
    if (opt.type === 'select') return opt.options?.[0]?.value ?? '';
    return '';
  }

  // Seed defaults then overlay the saved values whenever the selected generator changes.
  $effect(() => {
    const gen = selected;
    if (!gen) return;
    let cancelled = false;
    error = null;
    void runner.loadValues(gen.manifest.id).then(saved => {
      if (cancelled) return;
      const seeded: Record<string, unknown> = {};
      for (const opt of gen.manifest.options) {
        seeded[opt.name] = opt.default ?? fallbackFor(opt);
      }
      values = { ...seeded, ...saved };
    });
    return () => {
      cancelled = true;
    };
  });

  function setValue(name: string, value: unknown): void {
    values = { ...values, [name]: value };
    copied = false;
  }

  // A failed generator run rejects with a plain error object ({ stage, message, … }
  // from the transform engine), not an Error — so read its message rather than
  // String()-ing the object into an unhelpful "[object Object]".
  function messageOf(e: unknown): string {
    if (e instanceof Error) return e.message;
    if (e && typeof e === 'object' && 'message' in e) {
      const m = (e as { message?: unknown }).message;
      if (typeof m === 'string' && m) return m;
    }
    return String(e);
  }

  async function generate(): Promise<void> {
    const gen = selected;
    if (!gen || busy) return;
    busy = true;
    error = null;
    copied = false;
    try {
      const text = await runner.run(gen, values);
      await runner.saveValues(gen.manifest.id, values);
      if (gen.manifest.target) await onApply(gen.manifest.target, text);
      else onInsert(text);
    } catch (e) {
      error = messageOf(e);
    } finally {
      busy = false;
    }
    // Applying puts the focus in the stylesheet; bring it back, so another choice
    // can be tried straight away.
    if (gen.manifest.target) {
      await tick();
      runButton?.focus();
    }
  }

  // Copy the generated text to the clipboard instead of inserting it — for
  // snippets that belong somewhere other than the chapter (e.g. a preview/head.xml
  // fragment): copy here, switch the file dropdown, and paste.
  async function copy(): Promise<void> {
    const gen = selected;
    if (!gen || busy) return;
    busy = true;
    error = null;
    copied = false;
    try {
      const text = await runner.run(gen, values);
      await runner.saveValues(gen.manifest.id, values);
      await navigator.clipboard.writeText(text);
      copied = true;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = false), 1500);
    } catch (e) {
      error = messageOf(e);
    } finally {
      busy = false;
    }
  }
</script>

<div class="generator-panel">
  <div class="gp-head">
    <span class="gp-title">{$t('Generators')}</span>
    {#if generators.length > 1}
      <select
        class="gp-select"
        value={selected?.manifest.id ?? ''}
        onchange={e => (selectedId = e.currentTarget.value)}
        aria-label={$t('Choose a generator')}
      >
        {#each generators as g (g.manifest.id)}
          <option value={g.manifest.id}>{g.manifest.name}</option>
        {/each}
      </select>
    {:else if selected}
      <span class="gp-name">{selected.manifest.name}</span>
    {/if}
  </div>

  {#if selected}
    {#if selected.manifest.description}
      <p class="gp-desc">{selected.manifest.description}</p>
    {/if}

    {#if selected.manifest.options.length > 0}
      <div class="gp-options">
        {#each selected.manifest.options as opt (opt.name)}
          <div class="gp-field" class:inline={opt.type === 'boolean'}>
            {#if opt.type === 'boolean'}
              <label class="gp-check">
                <input
                  type="checkbox"
                  checked={Boolean(values[opt.name])}
                  onchange={e => setValue(opt.name, e.currentTarget.checked)}
                />
                <span>{opt.label}</span>
              </label>
            {:else}
              <label class="gp-label" for={`gp-opt-${opt.name}`}>{opt.label}</label>
              {#if opt.type === 'select'}
                <select
                  id={`gp-opt-${opt.name}`}
                  class="gp-input"
                  value={String(values[opt.name] ?? '')}
                  onchange={e => setValue(opt.name, e.currentTarget.value)}
                >
                  {#each opt.options ?? [] as choice (choice.value)}
                    <option value={choice.value}>{choice.label}</option>
                  {/each}
                </select>
              {:else}
                <input
                  id={`gp-opt-${opt.name}`}
                  class="gp-input"
                  type={opt.type === 'number' ? 'number' : 'text'}
                  value={String(values[opt.name] ?? '')}
                  placeholder={opt.placeholder ?? ''}
                  oninput={e =>
                    setValue(
                      opt.name,
                      opt.type === 'number'
                        ? e.currentTarget.value === ''
                          ? ''
                          : Number(e.currentTarget.value)
                        : e.currentTarget.value
                    )}
                />
              {/if}
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if error}
      <p class="gp-error" role="alert">{error}</p>
    {/if}

    <div class="gp-actions">
      <button
        bind:this={runButton}
        type="button"
        class="btn btn-primary"
        onclick={generate}
        disabled={busy}
      >
        {#if busy}
          {$t('Generating…')}
        {:else if selected.manifest.target}
          {$t('Apply')}
        {:else}
          {$t('Insert at cursor')}
        {/if}
      </button>
      {#if !selected.manifest.target}
        <button type="button" class="btn btn-secondary" onclick={copy} disabled={busy}>
          {copied ? $t('Copied') : $t('Copy')}
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .generator-panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-md);
  }

  .gp-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .gp-title {
    font-size: var(--text-sm);
    font-weight: var(--font-semibold);
    color: var(--color-text-primary);
  }

  .gp-name {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .gp-desc {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  /* Narrow label/control columns that flow to fill the pane width — the form
     is a single column in a narrow pane and packs side by side as space
     allows, with no per-generator layout configuration. */
  .gp-options {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    gap: var(--space-3);
    align-items: end;
  }

  .gp-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .gp-field.inline {
    flex-direction: row;
    align-items: center;
    /* Sit level with the neighbouring controls, not their floating labels. */
    padding-block-end: var(--space-2);
  }

  .gp-label {
    font-size: var(--text-xs);
    font-weight: var(--font-medium);
    color: var(--color-text-secondary);
  }

  .gp-input,
  .gp-select {
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border-default);
    border-radius: var(--radius-sm);
  }

  .gp-input:focus,
  .gp-select:focus {
    outline: none;
    border-color: var(--color-border-focus);
    box-shadow: 0 0 0 3px var(--color-focus-ring);
  }

  .gp-check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    cursor: pointer;
  }

  .gp-error {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--color-status-error);
  }

  .gp-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>

<!--
  BrandBar — the bar above the Books screen: the mark and the app name, then
  Published, Docs (the hosted manuals, in a new tab), About (a dialog),
  Settings (a sheet) and the theme toggle. On a phone the mark stands alone. Inside a book the TopBar
  takes its place.
-->
<script lang="ts">
  import { t } from '../../i18n';
  import type { ViewType } from '../../navigation/types';
  import ThemeToggle from '../../ThemeToggle.svelte';
  import ReaditInaBookMark from '../icons/ReaditInaBookMark.svelte';
  import { ArrowSquareOut } from 'phosphor-svelte';
  import { DOCS_URL } from '../../docs/docs-url.js';

  let {
    currentView,
    settingsOpen = false,
    aboutOpen = false,
    publishedAvailable = false,
    onNavigate,
  }: {
    currentView: ViewType;
    /** The Settings sheet is open over this view. */
    settingsOpen?: boolean;
    /** The About dialog is open over this view. */
    aboutOpen?: boolean;
    /** The publish plugin is available: show the Published page's link. */
    publishedAvailable?: boolean;
    onNavigate: (view: ViewType) => void;
  } = $props();

  // The hosted site shows the platform brand; every other copy (localhost,
  // preview deploys, the standalone file, inside an EPUB) shows the app name.
  const isBrandHost =
    typeof window !== 'undefined' && /(^|\.)readitinabook\.com$/i.test(window.location.hostname);
</script>

<header class="brand-bar">
  <button
    type="button"
    class="brand"
    onclick={() => onNavigate('workspace')}
    aria-current={currentView === 'workspace' ? 'page' : undefined}
    data-testid="nav-workspace"
  >
    <span class="mark"><ReaditInaBookMark size={22} /></span>
    <span class="name">{isBrandHost ? 'ReaditInaBook.com' : 'SEED.html'}</span>
  </button>
  <nav class="links" aria-label={$t('Main navigation')}>
    {#if publishedAvailable}
      <button
        type="button"
        class="link"
        class:active={currentView === 'published'}
        aria-current={currentView === 'published' ? 'page' : undefined}
        onclick={() => onNavigate('published')}
        data-testid="nav-published"
      >
        {$t('Published')}
      </button>
    {/if}
    <!-- The one item here that leaves the app: an icon shows it, and the
         accessible name says so. -->
    <a
      class="link"
      href={DOCS_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="nav-docs"
    >
      {$t('Docs')}<ArrowSquareOut size={14} aria-hidden="true" />
      <span class="sr-only">{$t('(opens in a new tab)')}</span>
    </a>
    <button
      type="button"
      class="link"
      class:active={aboutOpen}
      aria-expanded={aboutOpen}
      onclick={() => onNavigate('about')}
      data-testid="nav-about"
    >
      <span class="text">{$t('About SEED.html')}</span>
      <span class="phone-only">{$t('About')}</span>
    </button>
    <button
      type="button"
      class="link"
      class:active={settingsOpen}
      aria-expanded={settingsOpen}
      onclick={() => onNavigate('settings')}
      data-testid="nav-settings"
    >
      {$t('Settings')}
    </button>
    <ThemeToggle size="small" showLabel={false} />
  </nav>
</header>

<style>
  .brand-bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--space-5);
    block-size: var(--bar-height);
    padding-inline: var(--space-6);
    background: var(--color-bg-primary);
    border-block-end: 1px solid var(--color-border-default);
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    border: 0;
    background: transparent;
    padding: 0;
    min-block-size: var(--touch-target-min);
    font: inherit;
    font-size: var(--text-lg);
    font-weight: var(--font-bold);
    color: var(--color-text-primary);
    cursor: pointer;
  }

  .mark {
    flex-shrink: 0;
    display: inline-flex;
    color: var(--color-text-primary);
  }

  .links {
    margin-inline-start: auto;
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }

  .link {
    border: 0;
    background: transparent;
    padding: 0;
    min-block-size: var(--touch-target-min);
    font: inherit;
    font-size: var(--text-base);
    color: var(--color-text-link);
    cursor: pointer;
  }

  a.link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    text-decoration: none;
  }

  .link:hover {
    color: var(--color-text-link-hover);
    text-decoration: underline;
  }

  .link.active {
    color: var(--color-text-primary);
    font-weight: var(--font-bold);
  }

  .brand:focus-visible,
  .link:focus-visible {
    outline: var(--focus-ring-width) var(--focus-ring-style) var(--color-focus);
    outline-offset: var(--focus-ring-offset);
  }
  .phone-only {
    display: none;
  }

  @media (max-width: 720px) {
    .text {
      display: none;
    }

    /* Phones: the 16px gutter, tighter gaps, and the mark alone (it is the home
       button; the name stays for screen readers), so every link fits at 360px. */
    .brand-bar {
      gap: var(--space-3);
      padding-inline: var(--space-4);
    }

    .links {
      gap: var(--space-3);
    }

    .name {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      margin: -1px;
      overflow: hidden;
      clip: var(--sr-only-clip);
      white-space: nowrap;
    }

    .phone-only {
      display: inline;
    }
  }
</style>

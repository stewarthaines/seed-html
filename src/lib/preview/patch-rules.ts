/**
 * Which content the book's reading-system scripts enhance, from each installed
 * extension's `enhances` selector (docs/EXTENSIONS.md). The preview patches a
 * change only outside that content, and only on a page whose every script is
 * accounted for (process/PREVIEW_HOT_RELOAD.md).
 */

export interface PreviewPatchRules {
  /** A declaring extension's script asset target (`Scripts/clip-player.js`)
   *  → the selector its script enhances ('' when it enhances nothing). */
  scripts: Record<string, string>;
  /** The text of inline scripts in declaring extensions' preview heads. */
  headScripts: string[];
}

export const NO_PATCH_RULES: PreviewPatchRules = { scripts: {}, headScripts: [] };

/** An installed extension's extension.json, as far as patching reads it. */
export interface ExtensionPatchMeta {
  enhances?: unknown;
  assets?: unknown;
}

/** Inline script texts in a preview-head fragment, read as the preview's HTML
 *  parser will read them once the fragment is written into the page. */
function inlineScripts(fragment: string): string[] {
  const doc = new DOMParser().parseFromString(
    `<!DOCTYPE html><html><head>${fragment}</head><body></body></html>`,
    'text/html'
  );
  return Array.from(doc.querySelectorAll('script:not([src])'), s => (s.textContent ?? '').trim());
}

/**
 * Add one installed extension to the rules. Extensions without an `enhances`
 * declaration add nothing, so their scripts keep the page on full rewrites.
 */
export function addExtensionRules(
  rules: PreviewPatchRules,
  meta: ExtensionPatchMeta,
  previewHeadFragment: string
): void {
  if (typeof meta.enhances !== 'string') return;
  const enhances = meta.enhances.trim();
  const assets = Array.isArray(meta.assets) ? meta.assets : [];
  for (const asset of assets) {
    const target = (asset as { target?: unknown })?.target;
    if (typeof target === 'string' && /\.m?js$/.test(target)) rules.scripts[target] = enhances;
  }
  if (previewHeadFragment) rules.headScripts.push(...inlineScripts(previewHeadFragment));
}

/**
 * The selector for everything this page's scripts enhance, or null when the
 * page carries a script no installed extension accounts for (an author's own
 * script, or an extension that declares nothing): such a page is always
 * rewritten in full.
 */
export function enhancedSelector(page: Document, rules: PreviewPatchRules): string | null {
  const selectors = new Set<string>();
  for (const script of Array.from(page.querySelectorAll('script'))) {
    const href = script.getAttribute('data-source-href');
    if (href !== null) {
      const selector = rules.scripts[href];
      if (selector === undefined) return null;
      if (selector) selectors.add(selector);
      continue;
    }
    if (
      !script.hasAttribute('src') &&
      rules.headScripts.includes((script.textContent ?? '').trim())
    )
      continue;
    return null;
  }
  return [...selectors].join(', ');
}

/**
 * Says which version a staging build is, in a small label over the page. Only Cloudflare's build of the `staging` branch has it
 * (docs/CLOUD_WORKFLOW.md); any other build is left as it is.
 */
import { execFileSync } from 'node:child_process';

/** @param {string} format */
const lastCommit = format =>
  execFileSync('git', ['log', '-1', `--format=${format}`], { encoding: 'utf8' }).trim();

/**
 * The tags for a label reading `text`.
 * @param {string} text
 * @returns {import('vite').HtmlTagDescriptor[]}
 */
export function stagingTags(text) {
  return [
    { tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' },
    {
      tag: 'style',
      // Above everything, and never in the way of a tap. Not the app's tokens:
      // it must show even when the app doesn't start.
      children:
        '#staging-label{position:fixed;inset-block-end:0;inset-inline:0;margin-inline:auto;' +
        'inline-size:fit-content;max-inline-size:90vw;padding:1px 8px;overflow:hidden;' +
        'white-space:nowrap;text-overflow:ellipsis;font:11px/1.5 system-ui,sans-serif;' +
        'color:#000;background:#ffd54a;z-index:2147483647;pointer-events:none}' +
        '@media print{#staging-label{display:none}}',
      injectTo: 'head',
    },
    { tag: 'div', attrs: { id: 'staging-label' }, children: escapeHtml(text), injectTo: 'body' },
  ];
}

/** @param {string} text */
const escapeHtml = text =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * @param {string | undefined} branch The branch being built.
 * @returns {import('vite').Plugin | null}
 */
export function stagingLabel(branch) {
  if (branch !== 'staging') return null;
  return {
    name: 'staging-label',
    apply: 'build',
    // The subject names what was put on staging (scripts/staging.mjs).
    transformIndexHtml: () => stagingTags(lastCommit('%s · %h · %cs')),
  };
}

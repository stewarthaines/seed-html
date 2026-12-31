// Minifies the scripts and styles the app carries as text (`?raw` imports it
// puts into frames and workers), which the bundler otherwise copies in with all
// their comments. vite.config.ts uses this for builds only, so the dev server
// serves them as written; vitest.config.storage.ts uses it so the escape tests
// run on the code that ships. Plain JS so vite.config.ts can import it
// (tsconfig.node.json does not allow JS); types in minify-embedded.d.ts.
//
// src/assets/universal/ stays out: authors get those files as starters.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { transformWithEsbuild } from 'vite';

const EMBEDDED = [
  'src/assets/iframe/editor.js',
  'src/assets/iframe/fence.js',
  'src/assets/iframe/extension-editor.js',
  'src/assets/iframe/editor.css',
  'src/lib/storage/opfs-worker.js',
];

/** @returns {import('vite').Plugin} */
export function minifyEmbedded() {
  /** @type {string[]} */
  let files = [];
  return {
    name: 'minify-embedded',
    // Ahead of Vite's own handling of `?raw`.
    enforce: 'pre',
    configResolved(config) {
      files = EMBEDDED.map(file => path.join(config.root, file));
    },
    // A moved file would otherwise ship unminified without a word.
    async buildStart() {
      for (const file of files) {
        await fs.access(file).catch(() => {
          throw new Error(`${file} is missing`);
        });
      }
    },
    async load(id) {
      const file = files.find(candidate => id === `${candidate}?raw`);
      if (!file) return null;
      const { code } = await transformWithEsbuild(await fs.readFile(file, 'utf8'), file, {
        minify: true,
        target: 'es2022',
        sourcemap: false,
      });
      return `export default ${JSON.stringify(code)}`;
    },
  };
}

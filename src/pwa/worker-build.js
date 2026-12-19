// Builds the two service workers from their templates (vite.config.ts uses
// this for dist/ and for the dev server): SEED.html's sw.js and the reader's
// READ.sw.js. Each template carries the line `// @include book-relay.js`,
// replaced here by the shared relay, and a `__SW_VERSION__` placeholder.
// process/READ_OFFLINE_WORKER.md. Plain JS so vite.config.ts can import it
// (tsconfig.node.json does not allow JS); types in worker-build.d.ts.

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const INCLUDE = '// @include book-relay.js';

/**
 * Replace the template's include line with the relay; throws if it is not there exactly once.
 * @param {string} template
 * @param {string} relay
 * @param {string} [name]
 * @returns {string}
 */
export function inlineRelay(template, relay, name = 'template') {
  const count = template.split(INCLUDE).length - 1;
  if (count !== 1) {
    throw new Error(`${name}: expected one "${INCLUDE}" line, found ${count}`);
  }
  return template.replace(INCLUDE, relay.trimEnd());
}

/**
 * The worker source for `src/pwa/<templateName>`, relay inlined and version stamped.
 * @param {string} root
 * @param {string} templateName
 * @param {string} version
 * @returns {Promise<string>}
 */
export async function workerSource(root, templateName, version) {
  const pwa = path.join(root, 'src', 'pwa');
  const [template, relay] = await Promise.all([
    fs.readFile(path.join(pwa, templateName), 'utf8'),
    fs.readFile(path.join(pwa, 'book-relay.js'), 'utf8'),
  ]);
  return inlineRelay(template, relay, templateName).replaceAll('__SW_VERSION__', version);
}

// What the reader's worker caches and is made of: when none of these
// change, neither does its version, so an editor release leaves installed
// readers alone.
export const READER_WORKER_INPUTS = [
  'public/read/READ.html',
  'public/READ.webmanifest',
  'public/icons/read-192.png',
  'public/icons/read-512.png',
  'src/pwa/read-sw-template.js',
  'src/pwa/book-relay.js',
];

/**
 * A content hash of the reader worker's inputs, for its cache version.
 * @param {string} root
 * @returns {Promise<string>}
 */
export async function readerWorkerVersion(root) {
  const hash = createHash('sha256');
  for (const file of READER_WORKER_INPUTS) {
    hash.update(file);
    hash.update(await fs.readFile(path.join(root, file)));
  }
  return hash.digest('hex').slice(0, 16);
}

// Keeps the code that measures a book for the accessible PDF beside the app, at
// pdf/measure.js, and not in it: it only works over http (src/lib/pdf/measure.ts;
// process/SMALLER_BUILD.md). The dev server serves the source at that address,
// and a build bundles it into one file.
//
// A build asks for it with a hash of its contents, `pdf/measure.js?v=…`, in the
// app and in the service worker's list. Browsers may keep the file for hours, so
// without that a new app could run the last release's measuring code.
//
// Plain JS so vite.config.ts can import it (tsconfig.node.json does not allow
// JS); types in pdf-measure.d.ts.

import { createHash } from 'node:crypto';
import path from 'node:path';
import { build } from 'vite';

const SOURCE = 'src/lib/pdf/measure.ts';
const FILE = 'pdf/measure.js';

/** The one bundled file, from a build of its own: the single-file inliner takes the app's chunks. */
async function bundle(/** @type {string} */ root) {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'warn',
    build: {
      write: false,
      target: 'es2022',
      modulePreload: false,
      rollupOptions: {
        input: path.join(root, SOURCE),
        preserveEntrySignatures: 'strict',
      },
    },
  });
  const output = 'output' in result ? result.output : [];
  if (output.length !== 1) throw new Error(`${SOURCE} should build into one file`);
  return output[0].code;
}

/** @returns {import('vite').Plugin} */
export function pdfMeasure() {
  let code = '';
  let address = FILE;
  return {
    name: 'pdf-measure',
    async config(config, { command }) {
      if (command === 'build') {
        code = await bundle(path.resolve(config.root ?? '.'));
        address = `${FILE}?v=${createHash('sha256').update(code).digest('hex').slice(0, 12)}`;
      }
      return { define: { __PDF_MEASURE__: JSON.stringify(address) } };
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url?.split('?')[0] === `/${FILE}`) req.url = `/${SOURCE}`;
        next();
      });
    },
    generateBundle: {
      order: 'post',
      handler(_options, output) {
        this.emitFile({ type: 'asset', fileName: FILE, source: code });
        const worker = output['sw.js'];
        const parts = worker?.type === 'asset' ? String(worker.source).split(`'/${FILE}'`) : [];
        if (parts.length !== 2 || worker?.type !== 'asset') {
          throw new Error(`sw.js should list /${FILE} once`);
        }
        worker.source = parts.join(`'/${address}'`);
      },
    },
  };
}

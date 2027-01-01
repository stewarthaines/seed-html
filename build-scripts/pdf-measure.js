// Keeps the code that measures a book for the accessible PDF beside the app, at
// pdf/measure.js, and not in it: it only works over http (src/lib/pdf/measure.ts;
// process/SMALLER_BUILD.md). The dev server serves the source at that address,
// and a build bundles it into one file. Plain JS so vite.config.ts can import it
// (tsconfig.node.json does not allow JS); types in pdf-measure.d.ts.

import path from 'node:path';
import { build } from 'vite';

const SOURCE = 'src/lib/pdf/measure.ts';
const FILE = 'pdf/measure.js';

/** @returns {import('vite').Plugin} */
export function pdfMeasure() {
  let root = '';
  return {
    name: 'pdf-measure',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url?.split('?')[0] === `/${FILE}`) req.url = `/${SOURCE}`;
        next();
      });
    },
    async generateBundle() {
      // A build of its own: the single-file inliner takes the app's own chunks.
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
      this.emitFile({ type: 'asset', fileName: FILE, source: output[0].code });
    },
  };
}

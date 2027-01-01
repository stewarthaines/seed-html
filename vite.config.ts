import path from "node:path";
import { promises as fs } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { viteSingleFile } from "vite-plugin-singlefile";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { visualizer } from "rollup-plugin-visualizer";
import analyzer from "rollup-plugin-analyzer";
import checker from "vite-plugin-checker";
import packageJson from "./package.json";
import { isDomTransformStage } from "./src/lib/extensions/stages.js";
import { readerWorkerVersion, workerSource } from "./src/pwa/worker-build.js";
import { minifyEmbedded } from "./build-scripts/minify-embedded.js";
import { pdfMeasure } from "./build-scripts/pdf-measure.js";
import { stagingLabel } from "./build-scripts/staging-label.js";

const dirname =
  typeof __dirname !== "undefined"
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  // Listen on all interfaces so devices on the LAN (e.g. an iPad running
  // Safari, remote-inspected from desktop Safari) can reach the dev server
  // at http://<machine-ip>:5173.
  server: {
    host: true,
  },
  resolve: {
    alias: {
      '$lib': path.resolve(dirname, 'src/lib'),
      // Icon subset: 'phosphor-svelte' resolves to the generated single-weight
      // components (scripts/generate-icons.js) so the build ships only the
      // icons/weights the app uses. Mirrored in vitest.config.unit.ts,
      // tsconfig.app.json paths, and .storybook/main.ts. Delete this line to
      // fall back to the stock package.
      'phosphor-svelte': path.resolve(dirname, 'src/lib/icons/generated/index.ts')
    }
  },
  build: {
    target: 'es2022',
    minify: true,
    rollupOptions: {
      // DO NOT enable aggressive treeshaking - it breaks Svelte 5's reactivity system
      // Svelte 5 requires runtime side effects for signal registration and context initialization
      // Aggressive treeshaking removes these "invisible" dependencies, causing runtime errors
      // Use Vite's default treeshaking instead, which is tuned for Svelte compatibility
    }
  },
  optimizeDeps: {
    // Only scan the core app's own entry for dependency pre-bundling. Otherwise
    // Vite crawls every .html under the project root — including the workspace
    // plugin's plugin.html / plugin-test.html — and tries to pre-bundle its heavy
    // deps (epubcheck-ts → libxml2-wasm, which uses top-level await), which aborts
    // dep optimization and leaves the dev server serving a blank app.
    entries: ['index.html'],
    // When the plugin iframe is opened in dev, the core server serves the plugin
    // source and optimizes its deps on demand; es2022 lets that handle top-level
    // await (libxml2-wasm). Matches the core build target.
    esbuildOptions: { target: 'es2022' },
  },
  define: {
    // Exclude development-only code from production builds
    __DEV__: process.env.NODE_ENV !== 'production',
    // Inject package.json version at build time
    __VERSION__: JSON.stringify(packageJson.version),
    // The staging site (docs/CLOUD_WORKFLOW.md) keeps what helps to try a change out.
    'import.meta.env.STAGING': JSON.stringify(process.env.CF_PAGES_BRANCH === 'staging'),
  },
  plugins: [
    // Cloudflare names the branch it builds.
    stagingLabel(process.env.CF_PAGES_BRANCH),
    // TypeScript checking during development - this will catch API mismatches!
    checker({
      typescript: {
        tsconfigPath: 'tsconfig.app.json'
      },
      overlay: {
        initialIsOpen: false,
      },
    }),
    svelte(),
    { ...minifyEmbedded(), apply: 'build' },
    // Inject the i18n bundle anchor. The base build carries NO catalog bytes —
    // English resolves from msgids, other locales arrive over http (locales/
    // sidecar) or are spliced into this exact assignment when the app embeds a
    // localized SEED.html into an EPUB at package time (see src/lib/epub/
    // seed-html.ts). Keep the marker text stable: it is the injection target.
    {
      name: 'i18n-inline-anchor',
      transformIndexHtml(html) {
        return html.replace(
          '</head>',
          `<script id="seedhtml-i18n-bundle">window.__SEEDHTML_I18N_BUNDLE__=null;</script></head>`
        );
      },
    },
    viteSingleFile(),
    pdfMeasure(),
    // Dev only: serve both workers from their templates with a `dev-`
    // version, in which they only serve books (/__book/…, /READ.html/__book/…)
    // and never cache — see src/pwa/sw-template.js, read-sw-template.js and
    // process/PREVIEW_SERVED_BOOK.md.
    {
      name: 'serve-service-worker-dev',
      apply: 'serve',
      configureServer(server) {
        const serveWorker = (url: string, template: string) =>
          server.middlewares.use(url, async (_req, res) => {
            res.setHeader('Content-Type', 'text/javascript');
            res.setHeader('Cache-Control', 'no-store');
            res.end(await workerSource(dirname, template, `dev-${Date.now()}`));
          });
        serveWorker('/sw.js', 'sw-template.js');
        serveWorker('/READ.sw.js', 'read-sw-template.js');
      },
    },
    // Build only: emit dist/sw.js (SEED.html's offline worker), stamped per
    // build so each deploy supersedes the previous offline cache, and
    // dist/READ.sw.js (the reader's), stamped with a hash of the reader and
    // its own sources so it reinstalls only when those change
    // (process/READ_OFFLINE_WORKER.md).
    {
      name: 'emit-service-worker',
      apply: 'build',
      async generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: await workerSource(
            dirname,
            'sw-template.js',
            `${packageJson.version}-${Date.now()}`
          ),
        });
        this.emitFile({
          type: 'asset',
          fileName: 'READ.sw.js',
          source: await workerSource(
            dirname,
            'read-sw-template.js',
            await readerWorkerVersion(dirname)
          ),
        });
      },
    },
    // Dev only: synthesize plugins/manifest.json by scanning workspace plugins, so
    // the host can discover them against the live dev server (the built manifest is
    // generated into dist/, which the dev server doesn't serve). The plugin source
    // itself is served by Vite at plugins/<id>/<file> — same path the built manifest
    // entry resolves to, so the host needs no dev/prod branch.
    {
      name: 'serve-plugins-manifest-dev',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use('/plugins/manifest.json', async (_req, res) => {
          const pluginsRoot = path.join(dirname, 'plugins');
          const manifest: Array<{
            id: string;
            name: string;
            entry: string;
            presentation: string;
          }> = [];
          let names: string[] = [];
          try {
            names = await fs.readdir(pluginsRoot);
          } catch {
            // no plugins/ directory — nothing to serve
          }
          for (const name of names) {
            try {
              const pkg = JSON.parse(
                await fs.readFile(path.join(pluginsRoot, name, 'package.json'), 'utf8')
              );
              const m = pkg.seedhtmlPlugin;
              if (
                m &&
                m.id &&
                m.name &&
                (m.presentation === 'panel' || m.presentation === 'view') &&
                m.buildEntry
              ) {
                manifest.push({
                  id: m.id,
                  name: m.name,
                  entry: `${m.id}/${path.basename(m.buildEntry)}`,
                  presentation: m.presentation,
                });
              }
            } catch {
              // not a plugin package — skip
            }
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(manifest));
        });
      },
    },
    // Dev only: serve the extensions catalog (mirrors the plugins middleware).
    // Synthesize extensions/manifest.json from extensions/<id>/extension.json, and
    // serve the raw extension files at extensions/<id>/<file> — raw so Vite never
    // transforms the 3rd-party lib JS the host fetches at runtime.
    {
      name: 'serve-extensions-dev',
      apply: 'serve',
      configureServer(server) {
        const extensionsRoot = path.join(dirname, 'extensions');

        server.middlewares.use('/extensions/manifest.json', async (_req, res) => {
          const manifest: Array<Record<string, unknown>> = [];
          let names: string[] = [];
          try {
            names = await fs.readdir(extensionsRoot);
          } catch {
            // no extensions/ directory — nothing to serve
          }
          for (const name of names) {
            try {
              const m = JSON.parse(
                await fs.readFile(path.join(extensionsRoot, name, 'extension.json'), 'utf8')
              );
              // A scripts entry is a bare filename or { file, license? }; flatten.
              const scriptFile = (s: unknown): string | null =>
                typeof s === 'string'
                  ? s
                  : s && typeof (s as Record<string, unknown>).file === 'string'
                    ? ((s as Record<string, unknown>).file as string)
                    : null;
              const rawScripts = Array.isArray(m.scripts) ? m.scripts : [];
              const scripts = rawScripts.map(scriptFile).filter(Boolean);
              const domTransforms = Array.isArray(m.domTransforms) ? m.domTransforms : [];
              const textTransforms = Array.isArray(m.textTransforms) ? m.textTransforms : [];
              // DOM-transform stage — keep in sync with
              // scripts/generate-extensions-manifest.js (which fails the build
              // on a missing or unknown one; here it warns and installs unplaced).
              const stage =
                domTransforms.length > 0 && isDomTransformStage(m.stage) ? m.stage : undefined;
              if (domTransforms.length > 0 && !stage) {
                console.warn(`extensions/${name}: domTransforms need a valid stage`);
              }
              const generators = (Array.isArray(m.generators) ? m.generators : []).filter(
                (g: unknown) =>
                  !!g &&
                  typeof (g as Record<string, unknown>).id === 'string' &&
                  typeof (g as Record<string, unknown>).name === 'string' &&
                  typeof (g as Record<string, unknown>).script === 'string'
              );
              const assets = (Array.isArray(m.assets) ? m.assets : []).filter(
                (a: unknown) =>
                  !!a &&
                  typeof (a as Record<string, unknown>).file === 'string' &&
                  typeof (a as Record<string, unknown>).target === 'string'
              );
              // Every license file to bundle: extension-wide + per-script + per-asset, deduped.
              const licenses = [
                ...new Set(
                  [
                    m.license,
                    ...rawScripts.map((s: unknown) =>
                      s && typeof s === 'object' && scriptFile(s)
                        ? (s as Record<string, unknown>).license
                        : null
                    ),
                    ...assets.map((a: Record<string, unknown>) => a.license),
                    ...generators.map((g: Record<string, unknown>) =>
                      typeof g.license === 'string' ? g.license : null
                    ),
                  ].filter((l: unknown) => typeof l === 'string' && l)
                ),
              ];
              const chapter = typeof m.chapter === 'string' ? m.chapter : undefined;
              // Editorial sub-group key for the settings catalog (presentational only).
              const category = typeof m.category === 'string' ? m.category : undefined;
              // Per-format insertion templates — keep in sync with
              // scripts/generate-extensions-manifest.js.
              const rawTemplates =
                m.templates && typeof m.templates === 'object'
                  ? (m.templates as Record<string, unknown>)
                  : undefined;
              const templates = rawTemplates
                ? Object.fromEntries(
                    ['image', 'video', 'audioClip']
                      .filter(k => typeof rawTemplates[k] === 'string' && rawTemplates[k])
                      .map(k => [k, rawTemplates[k]])
                  )
                : undefined;
              // Optional preview-head fragment filename — keep in sync with
              // scripts/generate-extensions-manifest.js.
              const previewHead = typeof m.previewHead === 'string' ? m.previewHead : undefined;
              // Extra data files copied on install — keep in sync with
              // scripts/generate-extensions-manifest.js.
              const files =
                Array.isArray(m.files) &&
                m.files.every((f: unknown) => typeof f === 'string') &&
                m.files.length > 0
                  ? (m.files as string[])
                  : undefined;
              // An extension must bring at least one of: a lib, a transform, a
              // generator, an EPUB asset, or a preview-head fragment (mirrors
              // generate-extensions-manifest.js).
              const isEmpty =
                scripts.length === 0 &&
                domTransforms.length === 0 &&
                textTransforms.length === 0 &&
                generators.length === 0 &&
                assets.length === 0 &&
                !previewHead;
              if (m.id && m.name && !isEmpty) {
                manifest.push({
                  id: m.id,
                  name: m.name,
                  description: m.description,
                  category,
                  url: m.url,
                  license: m.license,
                  licenseName: m.licenseName,
                  scripts,
                  domTransforms,
                  stage,
                  textTransforms,
                  generators,
                  assets,
                  previewHead,
                  files,
                  licenses,
                  chapter,
                  templates:
                    templates && Object.keys(templates).length > 0 ? templates : undefined,
                });
              }
            } catch {
              // not an extension — skip
            }
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(manifest));
        });

        server.middlewares.use('/extensions/', async (req, res, next) => {
          // Connect strips the '/extensions/' mount prefix, so req.url is the path
          // *within* extensions/ (e.g. '/prism/prism.js'). Resolve against
          // extensionsRoot and serve raw, so Vite never transforms the lib JS
          // (which would append a sourceMappingURL comment).
          const rel = (req.url || '').split('?')[0].replace(/^\//, '');
          const target = path.join(extensionsRoot, rel);
          // Block path traversal; only serve files under extensions/.
          if (!target.startsWith(extensionsRoot + path.sep)) {
            next();
            return;
          }
          try {
            const data = await fs.readFile(target);
            const ext = path.extname(target);
            const type =
              ext === '.js'
                ? 'application/javascript'
                : ext === '.json'
                  ? 'application/json'
                  : 'text/plain; charset=utf-8';
            res.setHeader('Content-Type', type);
            res.end(data);
          } catch {
            // Vite's fallback would answer with the app's own page, 200 OK, and
            // an install would save that into the book as the script it asked for.
            res.statusCode = 404;
            res.end();
          }
        });
      },
    },
    // Serve (dev) / copy (build) the agent bridge module (process/AGENT_BRIDGE.md).
    // The module is an app-realm asset fetched when the author clicks "Allow
    // agent assistance" — the button shows only when the app is served from
    // localhost (dev server, `npx seed-html`), so the hosted site carries the
    // files inert. The module is served raw, so it has no bundler and no
    // bare-specifier resolution: anything it imports must live alongside it at
    // a URL resolving relative to /agent-bridge/ — which is why cuelume is
    // vendored next to it rather than installed as a dependency.
    {
      name: 'serve-agent-bridge-dev',
      apply: 'serve',
      configureServer(server) {
        for (const asset of ['module.js', 'cuelume.js']) {
          server.middlewares.use(`/agent-bridge/${asset}`, async (_req, res) => {
            const file = await fs.readFile(
              path.join(dirname, 'src', 'lib', 'agent-bridge', asset)
            );
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
            res.end(file);
          });
        }
      },
    },
    {
      name: 'copy-agent-bridge-build',
      apply: 'build',
      async closeBundle() {
        // Not emitFile: the single-file inliner consumes emitted chunks, and
        // these must stay external files exactly as the dev middleware serves
        // them.
        const outDir = path.join(dirname, 'dist', 'agent-bridge');
        await fs.mkdir(outDir, { recursive: true });
        for (const asset of ['module.js', 'cuelume.js']) {
          await fs.copyFile(
            path.join(dirname, 'src', 'lib', 'agent-bridge', asset),
            path.join(outDir, asset)
          );
        }
      },
    },
    // Dev only: serve the vendored reader at its branded root URL. In production
    // functions/READ.html/[[path]].ts (a Pages Function) owns /READ.html; Vite doesn't run
    // Pages Functions, so without this the request falls through to the SPA HTML
    // fallback and the editor answers — whose ?book= handler then captures reader
    // links. The underlying asset stays served by Vite at /read/READ.html.
    {
      name: 'serve-read-html-dev',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use('/READ.html', async (_req, res) => {
          const html = await fs.readFile(path.join(dirname, 'public', 'read', 'READ.html'));
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          // Match the production Function's Save As filename.
          res.setHeader('Content-Disposition', 'inline; filename="READ.html"');
          res.end(html);
        });
      },
    },
    // Dev only: serve the locales sidecar (mirrors serve-extensions-dev). The
    // manifest is synthesized from the compiled catalogs in src/lib/i18n/locales/
    // (run `npm run i18n:convert` once) + locale-meta.js, so dev exercises the
    // exact http on-demand path the hosted build uses. Production equivalents are
    // generated into dist/locales/ by scripts/generate-locales-dist.js.
    {
      name: 'serve-locales-dev',
      apply: 'serve',
      configureServer(server) {
        const localesDir = path.join(dirname, 'src', 'lib', 'i18n', 'locales');
        const metaUrl = pathToFileURL(path.join(dirname, 'src', 'lib', 'i18n', 'locale-meta.js'))
          .href;

        server.middlewares.use('/locales/manifest.json', async (_req, res) => {
          const { ENABLED_LOCALES, LOCALE_CONFIGS } = await import(metaUrl);
          const locales: Array<Record<string, unknown>> = [];
          for (const code of ENABLED_LOCALES as string[]) {
            if (code === 'en') continue; // English needs no catalog (msgid fallback)
            try {
              const data = await fs.readFile(path.join(localesDir, `${code}.json`));
              const config = LOCALE_CONFIGS[code] ?? {};
              locales.push({
                code,
                name: config.name ?? code,
                englishName: config.englishName ?? code,
                direction: config.direction ?? 'ltr',
                file: `${code}.json`,
                bytes: data.length,
                // Dev needs no content addressing — the mtime stands in for a hash.
                hash: `dev-${(await fs.stat(path.join(localesDir, `${code}.json`))).mtimeMs}`,
              });
            } catch {
              // catalog not compiled — run `npm run i18n:convert`
            }
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ version: packageJson.version, locales }));
        });

        server.middlewares.use('/locales/', async (req, res, next) => {
          const rel = (req.url || '').split('?')[0].replace(/^\//, '');
          const target = path.join(localesDir, rel);
          // Block path traversal; only serve catalog JSON files.
          if (!target.startsWith(localesDir + path.sep) || !target.endsWith('.json')) {
            next();
            return;
          }
          try {
            const data = await fs.readFile(target);
            res.setHeader('Content-Type', 'application/json');
            res.end(data);
          } catch {
            next();
          }
        });
      },
    },
    // Dev only: a same-origin WebDAV proxy at /dav, mirroring the Cloudflare
    // Pages Function (functions/dav.ts) so the plugin's proxy path works under
    // `npm run dev` exactly as in production. The request contract below
    // (X-DAV-URL / X-DAV-Method + the forwarded header allowlist) matches the
    // authoritative, tested guard in functions/_shared/dav-proxy-core.ts. The
    // node project (tsconfig.node, composite) can't import across to functions/,
    // so this dev shim is intentionally standalone and lenient — it allows http
    // and local targets, since it only ever serves localhost. Keep the contract
    // in sync with the shared core if you change the header names.
    {
      name: 'serve-dav-proxy-dev',
      apply: 'serve',
      configureServer(server) {
        const FORWARD = ['authorization', 'depth', 'content-type', 'destination', 'overwrite'];
        const METHODS = ['GET', 'HEAD', 'PUT', 'DELETE', 'PROPFIND', 'MKCOL', 'MOVE', 'COPY'];
        const header = (
          headers: Record<string, string | string[] | undefined>,
          name: string
        ): string | undefined => {
          const v = headers[name];
          return Array.isArray(v) ? v[0] : v;
        };
        server.middlewares.use('/dav', (req, res) => {
          if (req.method === 'GET' || req.method === 'HEAD') {
            res.statusCode = 204;
            res.end();
            return;
          }
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.end('Method Not Allowed');
            return;
          }
          const method = (header(req.headers, 'x-dav-method') || '').toUpperCase();
          if (!METHODS.includes(method)) {
            res.statusCode = 400;
            res.end('Missing or unsupported X-DAV-Method');
            return;
          }
          let target: URL;
          try {
            target = new URL(header(req.headers, 'x-dav-url') || '');
          } catch {
            res.statusCode = 400;
            res.end('Invalid target URL');
            return;
          }
          if (target.protocol !== 'https:' && target.protocol !== 'http:') {
            res.statusCode = 400;
            res.end('Target must use http(s)');
            return;
          }
          const forwarded: Record<string, string> = {};
          for (const name of FORWARD) {
            const v = header(req.headers, name);
            if (v !== undefined) forwarded[name] = v;
          }
          const chunks: Buffer[] = [];
          req.on('data', (chunk: Buffer) => chunks.push(chunk));
          req.on('end', () => {
            const body = chunks.length ? Buffer.concat(chunks) : undefined;
            fetch(target.toString(), {
              method,
              headers: forwarded,
              body,
              redirect: 'manual',
            })
              .then(async upstream => {
                res.statusCode = upstream.status;
                const ct = upstream.headers.get('content-type');
                if (ct) res.setHeader('content-type', ct);
                res.end(Buffer.from(await upstream.arrayBuffer()));
              })
              .catch((err: unknown) => {
                res.statusCode = 502;
                res.end(`Proxy request failed: ${String(err)}`);
              });
          });
        });
      },
    },
    // Bundle analysis plugins — only when ANALYZE is set (via `npm run analyze`),
    // so a plain `npm run build` stays clean and emits no stats.html.
    ...(process.env.ANALYZE
      ? [
          visualizer({
            filename: 'dist/stats.html',
            template: 'treemap',
            open: false,
            gzipSize: true,
            brotliSize: true,
          }),
          analyzer({ summaryOnly: true, limit: 20 }),
        ]
      : []),
  ],
  test: {
    projects: [
      // Main project tests. Extends the root config so a bare `vitest run`
      // matches `npm run test` (vitest.config.unit.ts): without it this project
      // gets neither the svelte plugin ($state in .svelte.ts modules) nor the
      // `define` block (__VERSION__), and dozens of tests fail spuriously.
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.{test,spec}.{js,ts}"],
          // Browser-mode contract tests run separately (npm run test:plugins).
          exclude: ["**/node_modules/**", "**/dist/**", "**/*.browser.{test,spec}.{js,ts}"],
          environment: "happy-dom",
        },
      },
      // Storybook tests
      {
        extends: "vite.config.ts",
        plugins: [
          storybookTest({ configDir: path.join(dirname, ".storybook") }),
        ],
        test: {
          name: "storybook",
          browser: {
            enabled: true,
            headless: true,
            provider: "playwright",
            instances: [
              { browser: "chromium", viewport: { width: 800, height: 600 } },
            ],
          },
          setupFiles: [".storybook/vitest.setup.ts"],
        },
      },
    ],
  },
});

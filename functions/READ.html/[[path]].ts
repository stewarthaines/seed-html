/**
 * The reader at its branded root URL, and a plain 404 for everything under
 * it — Cloudflare Pages Function, routes `/READ.html` and `/READ.html/*`.
 *
 * `/READ.html`: Pages force-normalizes `.html` asset URLs, so the branded path
 * must be owned by a Function (Functions run before asset routing) — the same
 * arrangement as functions/SEED.html.ts. The two products live side by side
 * at the origin root: /SEED.html makes books, /READ.html reads them. The query
 * string (`?book=`, `?catalog=`) rides along untouched.
 *
 * Anything under `/READ.html/`: a 404. The reader's served-book route lives at
 * /READ.html/__book/… and is answered by the reader's own service worker
 * (src/pwa/read-sw-template.js), never by the network. A request that does
 * reach the network (no worker in control, a hard reload, the worker being
 * retired) would otherwise fall to Pages' not-found fallback, which serves the
 * SEED.html app with a 200 — loading the whole editor into a book's frame.
 * process/READ_OFFLINE_WORKER.md.
 *
 * One Function owns both: an optional catch-all also matches `/READ.html`
 * itself, ahead of a sibling `functions/READ.html.ts`.
 */

// The slice of the Workers runtime's HTMLRewriter used below (the repo carries
// no workers types).
declare class HTMLRewriter {
  on(
    selector: string,
    handlers: { element(el: { append(content: string, options: { html: boolean }): void }): void }
  ): HTMLRewriter;
  transform(response: Response): Response;
}

interface Env {
  ASSETS: { fetch: (input: URL | Request) => Promise<Response> };
}

// onRequest (not onRequestGet) so HEAD behaves like GET; ASSETS.fetch
// preserves the original method.
export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const url = new URL(context.request.url);
  if (url.pathname !== '/READ.html') {
    return new Response('Not Found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const asset = new URL(url);
  asset.pathname = '/read/READ'; // the vendored file's normalized asset path
  const response = await context.env.ASSETS.fetch(new Request(asset, context.request));
  // A saved copy of this page IS a working READ.html (empty payload slot), so
  // name it that when the browser derives a Save As filename. `inline` keeps
  // normal rendering.
  const headers = new Headers(response.headers);
  headers.set('Content-Disposition', 'inline; filename="READ.html"');
  // The installed app shows the reader in a frame (ReaderOverlay.svelte).
  // The header is the one the editor's page explains (SEED.html.ts).
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  const page = new Response(response.body, { status: response.status, headers });
  // The reader ships no icon of its own (the host supplies it), so name this
  // site's for a page opened in a tab. Navigations only: Package as READ.html
  // fetches this same file, and a link carried into a packaged book would
  // dangle. No Sec-Fetch-Mode means no link, the safe side.
  // process/SITE_NOT_FOUND_AND_READ_ICON.md.
  const navigate = context.request.headers.get('Sec-Fetch-Mode') === 'navigate';
  const isHtml = (response.headers.get('Content-Type') ?? '').includes('text/html');
  if (!navigate || response.status !== 200 || !isHtml) return page;
  return new HTMLRewriter()
    .on('head', {
      element(head) {
        head.append('<link rel="icon" href="/icons/read-192.png" type="image/png">', {
          html: true,
        });
      },
    })
    .transform(page);
}

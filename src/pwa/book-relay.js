// The served book's relay, shared by both service workers: SEED.html's
// (sw-template.js, route /__book/) and the reader's (read-sw-template.js,
// route /READ.html/__book/). The build inlines this file into each worker
// at the template's include line (src/pwa/worker-build.js), so each worker stays
// one self-contained script with its own version. Plain function
// declarations only: it is pasted into a classic worker script.
//
// `GET <route><book>/<path>` is answered by asking the pages for the bytes
// over a message channel (SEED.html: src/lib/book-server/book-server.ts;
// READ.html: read-html's src/lib/reader/book-server.ts). The worker holds
// nothing.

const BOOK_REPLY_TIMEOUT_MS = 10000;
const BOOK_NOT_FOUND_GRACE_MS = 400;

/** `{ workspaceId, path }` for a pathname under `route`, or null. */
function parseBookRoute(pathname, route) {
  if (!pathname.startsWith(route)) return null;
  const rest = pathname.slice(route.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const path = rest
    .slice(slash + 1)
    .split('/')
    .map(s => decodeURIComponent(s))
    .filter(s => s !== '' && s !== '.');
  if (path.some(s => s === '..')) return null;
  return { workspaceId: decodeURIComponent(rest.slice(0, slash)), path: path.join('/') };
}

// Whether a window client is a page that may answer: under the worker's
// scope, and not itself a served document. A book's own frames (and the
// preview's) live under a `/__book/` route and never answer, so counting
// them would keep "every page said not-mine" from ever settling.
function isRelayClient(clientUrl, scopePath) {
  const { pathname } = new URL(clientUrl);
  return pathname.startsWith(scopePath) && !pathname.includes('/__book/');
}

// Ask every page. The page holding the book answers `ok`, or "not found"
// when it holds the book but not the file; a page holding other books
// answers "not mine". The first `ok` wins. A "not found" settles a 404
// after a short grace for another page to say `ok`; "not mine" from every
// page settles a 404 at once; silence throughout is a 504.
async function askPageForBookFile(workspaceId, path, scopePath) {
  const windows = (
    await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  ).filter(client => isRelayClient(client.url, scopePath));
  if (windows.length === 0) return { ok: false, status: 404 };
  return new Promise(resolve => {
    let settled = false;
    let grace = null;
    let notMine = 0;
    const settle = reply => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      resolve(reply);
    };
    const timer = setTimeout(() => settle({ ok: false, status: 504 }), BOOK_REPLY_TIMEOUT_MS);
    for (const client of windows) {
      const channel = new MessageChannel();
      channel.port1.onmessage = event => {
        const reply = event.data;
        if (reply && reply.ok) settle(reply);
        else if (reply && reply.reason === 'not-mine') {
          if (++notMine === windows.length) settle({ ok: false, status: 404 });
        } else if (grace === null) {
          grace = setTimeout(() => settle({ ok: false, status: 404 }), BOOK_NOT_FOUND_GRACE_MS);
        }
      };
      try {
        client.postMessage({ type: 'book-file', workspaceId, path, policies: true }, [
          channel.port2,
        ]);
      } catch {
        // A client that cannot be reached is one that will not answer.
      }
    }
  });
}

// A Range request (media) gets the slice with a 206; anything else the whole
// file. WebKit refuses to play media from a server that ignores Range.
// `policy` is a Content-Security-Policy to send with it, or nothing.
function bookFileResponse(request, reply, policy) {
  if (!reply.ok)
    return new Response('', {
      status: reply.status,
      statusText: reply.status === 404 ? 'Not Found' : 'Book unavailable',
    });
  const bytes = reply.bytes;
  const total = bytes.byteLength;
  const headers = {
    'Content-Type': reply.contentType || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  };
  if (policy) headers['Content-Security-Policy'] = policy;
  const range = request.headers.get('Range');
  const match = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (match && (match[1] !== '' || match[2] !== '')) {
    let start = match[1] === '' ? Math.max(0, total - Number(match[2])) : Number(match[1]);
    let end =
      match[1] === ''
        ? total - 1
        : match[2] === ''
          ? total - 1
          : Math.min(Number(match[2]), total - 1);
    if (start > end || start >= total) {
      return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
    }
    return new Response(bytes.slice(start, end + 1), {
      status: 206,
      headers: {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': String(end - start + 1),
      },
    });
  }
  return new Response(bytes, {
    status: 200,
    headers: { ...headers, 'Content-Length': String(total) },
  });
}

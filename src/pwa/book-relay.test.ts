import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inlineRelay } from './worker-build.js';

// The relay is a classic-script fragment the build pastes into each worker,
// so the tests evaluate it the same way rather than import it.
interface Relay {
  parseBookRoute(pathname: string, route: string): { workspaceId: string; path: string } | null;
  isRelayClient(clientUrl: string, scopePath: string): boolean;
  bookFileResponse(
    request: Request,
    reply: { ok: true; bytes: ArrayBuffer; contentType: string } | { ok: false; status: number },
    policy?: string | null
  ): Response;
}
const relaySource = readFileSync('src/pwa/book-relay.js', 'utf8');
const relay = new Function(
  `${relaySource}\nreturn { parseBookRoute, isRelayClient, bookFileResponse };`
)() as Relay;

describe('the book route', () => {
  it('parses a path under either worker’s route', () => {
    expect(relay.parseBookRoute('/__book/ws1/OEBPS/a%20b.xhtml', '/__book/')).toEqual({
      workspaceId: 'ws1',
      path: 'OEBPS/a b.xhtml',
    });
    expect(
      relay.parseBookRoute('/READ.html/__book/abc/OEBPS/./x.png', '/READ.html/__book/')
    ).toEqual({ workspaceId: 'abc', path: 'OEBPS/x.png' });
  });

  it('refuses another route, a missing book id and a climb out of the book', () => {
    expect(relay.parseBookRoute('/READ.html/__book/abc/x', '/__book/')).toBeNull();
    expect(relay.parseBookRoute('/__book//x', '/__book/')).toBeNull();
    expect(relay.parseBookRoute('/__book/ws/../SEED.html', '/__book/')).toBeNull();
  });
});

describe('which clients are asked', () => {
  it('asks pages under the scope, never served frames', () => {
    expect(relay.isRelayClient('https://o.example/SEED.html', '/')).toBe(true);
    expect(relay.isRelayClient('https://o.example/READ.html?book=x', '/')).toBe(true);
    expect(relay.isRelayClient('https://o.example/READ.html?book=x', '/READ.html')).toBe(true);
    // A book's frames never answer; counting them kept "all not-mine" from settling.
    expect(relay.isRelayClient('https://o.example/__book/ws/OEBPS/a.xhtml', '/')).toBe(false);
    expect(relay.isRelayClient('https://o.example/READ.html/__book/id/a.xhtml', '/')).toBe(false);
    expect(relay.isRelayClient('https://o.example/READ.html/__book/id/a.xhtml', '/READ.html')).toBe(
      false
    );
    // The editor is outside the reader's scope.
    expect(relay.isRelayClient('https://o.example/SEED.html', '/READ.html')).toBe(false);
  });
});

describe('the response', () => {
  const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).buffer;
  const ok = { ok: true as const, bytes, contentType: 'video/mp4' };

  it('answers a Range request with the slice', async () => {
    const response = relay.bookFileResponse(
      new Request('https://o.example/x', { headers: { Range: 'bytes=2-4' } }),
      ok
    );
    expect(response.status).toBe(206);
    expect(response.headers.get('Content-Range')).toBe('bytes 2-4/10');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([2, 3, 4]);
  });

  it('carries a policy only when given one', () => {
    const request = new Request('https://o.example/x');
    const header = (policy?: string) =>
      relay.bookFileResponse(request, ok, policy).headers.get('Content-Security-Policy');
    expect(header("script-src 'none'")).toBe("script-src 'none'");
    expect(header()).toBeNull();
  });

  it('answers a whole file, an unsatisfiable range and a miss', () => {
    expect(relay.bookFileResponse(new Request('https://o.example/x'), ok).status).toBe(200);
    const beyond = new Request('https://o.example/x', { headers: { Range: 'bytes=20-' } });
    expect(relay.bookFileResponse(beyond, ok).status).toBe(416);
    expect(
      relay.bookFileResponse(new Request('https://o.example/x'), { ok: false, status: 404 }).status
    ).toBe(404);
  });
});

describe('inlining the relay', () => {
  it('replaces the include line in both templates', () => {
    for (const name of ['sw-template.js', 'read-sw-template.js']) {
      const template = readFileSync(`src/pwa/${name}`, 'utf8');
      const built = inlineRelay(template, relaySource, name);
      expect(built).not.toContain('// @include');
      expect(built).toContain('function askPageForBookFile(');
    }
  });

  it('fails loudly on a template without exactly one include', () => {
    expect(() => inlineRelay('const x = 1;', relaySource, 't.js')).toThrow(/found 0/);
  });
});

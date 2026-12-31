import { describe, expect, it } from 'vitest';
import { onRequest as editor } from '../SEED.html.js';
import { onRequest as reader } from '../READ.html/[[path]].js';

const env = { ASSETS: { fetch: async () => new Response('page') } };
const framing = async (respond: typeof editor, path: string) =>
  (await respond({ request: new Request(`https://x.example${path}`), env })).headers.get(
    'X-Frame-Options'
  );

describe('where the pages may be framed', () => {
  it('the editor nowhere, the reader on its own site', async () => {
    expect(await framing(editor, '/SEED.html')).toBe('DENY');
    expect(await framing(reader, '/READ.html')).toBe('SAMEORIGIN');
  });
});

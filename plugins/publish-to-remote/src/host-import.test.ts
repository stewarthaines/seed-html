// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { requestImport } from './host-import.js';

function reply(data: unknown, origin = window.origin) {
  window.dispatchEvent(new MessageEvent('message', { data, origin }));
}

describe('requestImport', () => {
  it('posts the bytes with a request id and resolves with the host answer', async () => {
    const target = { postMessage: vi.fn() } as unknown as Window;
    const bytes = new ArrayBuffer(4);
    const pending = requestImport('book.epub', bytes, undefined, target);
    const [message, , transfer] = vi.mocked(target.postMessage).mock
      .calls[0] as unknown as [
      { type: string; requestId: string; filename: string },
      string,
      Transferable[],
    ];
    expect(message.type).toBe('import-epub');
    expect(message.filename).toBe('book.epub');
    expect(transfer).toEqual([bytes]);
    // Another request's answer and a foreign origin are ignored.
    reply({ type: 'imported', requestId: 'other', outcome: 'failed' });
    reply(
      { type: 'imported', requestId: message.requestId, outcome: 'failed' },
      'https://elsewhere.example',
    );
    reply({
      type: 'imported',
      requestId: message.requestId,
      outcome: 'imported',
      identifier: 'urn:uuid:a',
    });
    await expect(pending).resolves.toEqual({
      outcome: 'imported',
      identifier: 'urn:uuid:a',
    });
  });

  it('asks for an Update with the open book and the destination', () => {
    const target = { postMessage: vi.fn() } as unknown as Window;
    void requestImport(
      'book.epub',
      new ArrayBuffer(4),
      { identifier: 'urn:uuid:a', source: 'Gorani' },
      target,
    );
    const [message] = vi.mocked(target.postMessage).mock.calls[0] as [
      { replace?: string; source?: string },
    ];
    expect(message.replace).toBe('urn:uuid:a');
    expect(message.source).toBe('Gorani');
  });
});
